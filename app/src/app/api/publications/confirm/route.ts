import { NextResponse } from "next/server";
import { z } from "zod";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent, type DbStatement } from "@/server/db/client";
import {
  computeApprovalPayloadHash,
  computePublishIdempotencyKey,
  evaluateCartVerification,
  runPrePublishValidation,
  type PublicationStatus,
} from "@/lib/domain/publish-engine";
import {
  checkConnectionCapability,
  getPlatformAdapter,
} from "@/server/providers/adapters";
import { APP_CONFIG, type PlatformId } from "@/lib/config";
import { randomToken } from "@/server/crypto";

const confirmSchema = z.object({
  projectId: z.string().min(1),
  connectionId: z.string().min(1),
  mode: z.enum(["api_publish", "manual_handoff"]),
  productAnchorTitle: z.string().max(100),
  captionFinal: z.string().max(3000),
  expectedApprovalHash: z.string().optional(),
  scheduledAt: z.string().nullable().optional(),
  aiAssisted: z.boolean().default(false),
  aiDisclosureConfirmed: z.boolean().default(false),
  aigcLabel: z.string().nullable().optional(),
  productMatchConfirmed: z.boolean().default(false),
  mediaRightsConfirmed: z.boolean().default(false),
  subtitlesPreviewOnly: z.boolean().default(false),
  simulateBehavior: z
    .enum(["normal_verified", "timeout_unknown", "posted_cart_unverified", "posted_cart_mismatch"])
    .optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "ข้อมูลยืนยันการโพสต์ไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = await getDb();
  const project = await db.get<Record<string, unknown>>(
    `SELECT * FROM creative_projects WHERE id = ?`,
    d.projectId
  );
  if (!project) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบงานบรีฟนี้" }, { status: 404 });
  }
  const forbidden = assertWorkspaceOwnership(auth.session, String(project.workspace_id));
  if (forbidden) return forbidden;

  const platform = String(project.platform) as PlatformId;
  const conn = await db.get<Record<string, unknown>>(
    `SELECT * FROM connections WHERE id = ? AND workspace_id = ? AND platform = ?`,
    d.connectionId,
    auth.session.workspaceId,
    platform
  );

  if (!conn) {
    return NextResponse.json({ error: "INVALID_CONNECTION", messageTh: "ไม่พบบัญชีปลายทาง" }, { status: 404 });
  }

  const activeMedia = project.active_media_asset_id
    ? await db.get<Record<string, unknown>>(
        `SELECT * FROM media_assets WHERE id = ? AND workspace_id = ? AND upload_status = 'completed'`,
        String(project.active_media_asset_id),
        auth.session.workspaceId
      )
    : undefined;

  const approvalPayloadHash = computeApprovalPayloadHash({
    platform,
    connectionId: d.connectionId,
    accountId: String(conn.external_account_id),
    externalProductId: String(project.external_product_id),
    skuId: project.sku_id ? String(project.sku_id) : null,
    productAnchorTitle: d.productAnchorTitle,
    captionFinal: d.captionFinal,
    mediaAssetId: activeMedia ? String(activeMedia.id) : null,
    mediaChecksum: activeMedia ? String(activeMedia.sha256_checksum) : null,
    coverAssetId: null,
    scheduledAt: d.scheduledAt ?? null,
    aiDisclosureConfirmed: d.aiDisclosureConfirmed,
    aigcLabel: d.aigcLabel ?? null,
  });

  if (d.expectedApprovalHash && d.expectedApprovalHash !== approvalPayloadHash) {
    return NextResponse.json(
      {
        error: "APPROVAL_STALE",
        messageTh: "ข้อมูลงานถูกแก้ไขหลังตรวจสอบครั้งล่าสุด การอนุมัติเดิมใช้ไม่ได้ กรุณาตรวจข้อมูลใหม่ก่อนยืนยัน",
      },
      { status: 409 }
    );
  }

  const ts = nowIso();
  const idempotencyKey = computePublishIdempotencyKey({
    workspaceId: auth.session.workspaceId,
    platform,
    accountId: String(conn.external_account_id),
    projectId: d.projectId,
    mediaAssetId: activeMedia ? String(activeMedia.id) : "manual_no_media",
    approvalPayloadHash,
  });

  // 1. Check idempotency key FIRST (prevents duplicate submissions on double-click / concurrent submits — Test Case #13)
  const existingJob = await db.get<Record<string, unknown>>(
    `SELECT * FROM publication_jobs WHERE idempotency_key = ? AND workspace_id = ?`,
    idempotencyKey,
    auth.session.workspaceId
  );

  if (existingJob) {
    return NextResponse.json({
      ok: true,
      deduplicated: true,
      publicationJob: existingJob,
      messageTh:
        "ตรวจพบคำขอชุดเดียวกันแล้ว (Idempotency Guard) — ส่งคืนงานเดิมโดยไม่ส่งโพสต์ซ้ำ",
    });
  }

  // 2. Manual Handoff mode (always allowed when user exports to post manually)
  if (d.mode === "manual_handoff") {
    const jobId = `pub_${randomToken(8)}`;
    await db.batch([
      {
        sql: `INSERT INTO publication_jobs (
                id, workspace_id, project_id, platform, connection_id, account_id,
                external_product_id, sku_id, product_anchor_title, caption_final,
                media_asset_id, project_revision, approval_payload_hash, approved_by_user_id,
                approved_at, ai_disclosure_confirmed, aigc_label, scheduled_at,
                idempotency_key, publication_status, cart_status, cart_attach_granularity,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MANUAL_HANDOFF', 'UNVERIFIED', 'product_only', ?, ?)`,
        params: [
          jobId,
          auth.session.workspaceId,
          d.projectId,
          platform,
          d.connectionId,
          String(conn.external_account_id),
          String(project.external_product_id),
          project.sku_id ? String(project.sku_id) : null,
          d.productAnchorTitle,
          d.captionFinal,
          activeMedia ? String(activeMedia.id) : null,
          Number(project.version),
          approvalPayloadHash,
          auth.session.userId,
          ts,
          d.aiDisclosureConfirmed ? 1 : 0,
          d.aigcLabel ?? null,
          d.scheduledAt ?? null,
          idempotencyKey,
          ts,
          ts,
        ],
      },
      {
        sql: `UPDATE creative_projects SET stage = 'manual_handoff', updated_at = ? WHERE id = ?`,
        params: [ts, d.projectId],
      },
    ]);

    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: "publication.manual_handoff",
      resourceType: "publication_job",
      resourceId: jobId,
      platform,
      summaryTh: `สร้างชุดส่งออกโพสต์เอง (MANUAL_HANDOFF) สำหรับสินค้า ${String(project.external_product_id)}`,
    });

    const job = await db.get<Record<string, unknown>>(`SELECT * FROM publication_jobs WHERE id = ?`, jobId);
    return NextResponse.json({
      ok: true,
      deduplicated: false,
      publicationJob: job,
      messageTh:
        "เตรียมชุดพร้อมโพสต์เอง (MANUAL_HANDOFF) เรียบร้อย — หลังลงในแอปจริงให้วางลิงก์คลิปเพื่อบันทึกสถานะแยกจากการตรวจตะกร้า",
    });
  }

  // 3. Server-side strict enforcement for API publish (Test Case #10: never trust UI alone!)
  if (String(conn.mode) === "LIVE" && !APP_CONFIG.allowLiveExternalPublish) {
    return NextResponse.json(
      {
        error: "LIVE_PUBLISH_BLOCKED_IN_LOCAL_ROUND",
        messageTh:
          "ระบบปิดการโพสต์จริงออกสู่ภายนอกในรอบทดสอบเครื่องนี้ กรุณาใช้บัญชีทดสอบ Sandbox หรือโหมดส่งออกชุดโพสต์เอง (MANUAL_HANDOFF)",
      },
      { status: 403 }
    );
  }

  const publishCap = await checkConnectionCapability(
    auth.session.workspaceId,
    d.connectionId,
    "video_publish"
  );
  const attachCap = await checkConnectionCapability(
    auth.session.workspaceId,
    d.connectionId,
    "product_attach"
  );
  if (!publishCap.allowed || !attachCap.allowed) {
    return NextResponse.json(
      {
        error: "CAPABILITY_DENIED",
        messageTh: `เซิร์ฟเวอร์ปฏิเสธคำขอโพสต์: ${!publishCap.allowed ? publishCap.reasonTh : attachCap.reasonTh}`,
        remediationTh: "ใช้ปุ่ม 'ส่งไปลงเอง (MANUAL_HANDOFF)' หรือขออนุมัติสิทธิ์เพิ่มก่อน",
      },
      { status: 403 }
    );
  }

  const adapter = getPlatformAdapter(platform);
  const fresh = await adapter.verifyProductFreshness(
    auth.session.workspaceId,
    String(project.external_product_id),
    project.sku_id ? String(project.sku_id) : null
  );
  const snapshot = JSON.parse(String(project.product_snapshot_json || "{}"));
  const priceChangedSinceDraft =
    (fresh.found &&
      (fresh.listPriceSatang !== snapshot.listPriceSatang ||
        fresh.commissionBps !== snapshot.commissionBps ||
        (fresh.stock === 0 && snapshot.stock !== 0))) ||
    Boolean(project.price_stale_flag);

  const validation = runPrePublishValidation({
    platform,
    source: String(project.source),
    connectionStatus: String(conn.status),
    accountRole: String(conn.account_role),
    externalAccountId: String(conn.external_account_id),
    canPublishCapability: publishCap.allowed,
    canAttachCapability: attachCap.allowed,
    productStock: fresh.found ? fresh.stock : snapshot.stock ?? null,
    productCanAttach: fresh.found ? fresh.canAttach : (snapshot.canAttach || "unknown"),
    isAuctionOnly: false,
    priceChangedSinceDraft,
    productAnchorTitle: d.productAnchorTitle,
    captionFinal: d.captionFinal,
    hasActualVideoFile: Boolean(activeMedia),
    videoSizeBytes: activeMedia ? Number(activeMedia.size_bytes) : null,
    videoDurationSec: activeMedia && activeMedia.duration_sec !== null ? Number(activeMedia.duration_sec) : null,
    subtitlesPreviewOnly: d.subtitlesPreviewOnly,
    aiAssisted: d.aiAssisted,
    aiDisclosureConfirmed: d.aiDisclosureConfirmed,
    aigcLabel: d.aigcLabel ?? null,
    productMatchConfirmed: d.productMatchConfirmed,
    mediaRightsConfirmed: d.mediaRightsConfirmed,
  });

  if (!validation.canSubmitApi) {
    return NextResponse.json(
      {
        error: "PRE_PUBLISH_VALIDATION_FAILED",
        messageTh: "ไม่ผ่านเงื่อนไขตรวจสอบก่อนโพสต์ กรุณาแก้ไขรายการที่ไม่ผ่านก่อนยืนยันใหม่",
        validation,
      },
      { status: 422 }
    );
  }

  // Insert job with SUBMITTING + short lease lock inside unique constraint (atomic dedup guard)
  const jobId = `pub_${randomToken(8)}`;
  const lockUntil = new Date(Date.now() + 60_000).toISOString();

  try {
    await db.run(
      `INSERT INTO publication_jobs (
         id, workspace_id, project_id, platform, connection_id, account_id,
         external_product_id, sku_id, product_anchor_title, caption_final,
         media_asset_id, project_revision, approval_payload_hash, approved_by_user_id,
         approved_at, ai_disclosure_confirmed, aigc_label, scheduled_at,
         idempotency_key, publication_status, cart_status, cart_attach_granularity,
         locked_until, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTING', 'UNVERIFIED', 'product_only', ?, ?, ?)`,
      jobId,
      auth.session.workspaceId,
      d.projectId,
      platform,
      d.connectionId,
      String(conn.external_account_id),
      String(project.external_product_id),
      project.sku_id ? String(project.sku_id) : null,
      d.productAnchorTitle,
      d.captionFinal,
      activeMedia ? String(activeMedia.id) : null,
      Number(project.version),
      approvalPayloadHash,
      auth.session.userId,
      ts,
      d.aiDisclosureConfirmed ? 1 : 0,
      d.aigcLabel ?? null,
      d.scheduledAt ?? null,
      idempotencyKey,
      lockUntil,
      ts,
      ts
    );
  } catch {
    // Concurrent race hit UNIQUE(idempotency_key) -> return existing job cleanly
    const raced = await db.get<Record<string, unknown>>(
      `SELECT * FROM publication_jobs WHERE idempotency_key = ?`,
      idempotencyKey
    );
    return NextResponse.json({
      ok: true,
      deduplicated: true,
      publicationJob: raced,
      messageTh: "ป้องกันการส่งซ้ำพร้อมกันสำเร็จ — คืนค่างานเดิมที่มีอยู่แล้ว",
    });
  }

  // Execute Sandbox/Mock adapter flow (upload -> optional precheck -> publish)
  const uploadRes = await adapter.uploadVideo({
    sizeBytes: Number(activeMedia!.size_bytes),
    sha256: String(activeMedia!.sha256_checksum),
    filename: String(activeMedia!.filename),
    mode: "SANDBOX",
  });

  if ("runPrecheck" in adapter && typeof adapter.runPrecheck === "function") {
    await adapter.runPrecheck({
      externalFileId: uploadRes.externalFileId,
      externalProductId: String(project.external_product_id),
    });
  }

  const pubRes = await adapter.publishShoppableVideo({
    workspaceId: auth.session.workspaceId,
    platform,
    connectionId: d.connectionId,
    accountId: String(conn.external_account_id),
    externalProductId: String(project.external_product_id),
    skuId: project.sku_id ? String(project.sku_id) : null,
    productAnchorTitle: d.productAnchorTitle,
    captionFinal: d.captionFinal,
    externalFileId: uploadRes.externalFileId,
    aiAssisted: d.aiAssisted,
    aigcLabel: d.aigcLabel ?? null,
    idempotencyKey,
    simulateBehavior: d.simulateBehavior,
  });

  let finalPubStatus: PublicationStatus = "UNKNOWN";
  if (pubRes.outcome === "published") finalPubStatus = "PUBLISHED";
  else if (pubRes.outcome === "timeout_unknown") finalPubStatus = "UNKNOWN";
  else finalPubStatus = "FAILED";

  const cartEval = evaluateCartVerification({
    externalPostId: pubRes.externalPostId,
    expectedProductId: String(project.external_product_id),
    verifiedProductIds: pubRes.verifiedProductIds,
  });

  const endTs = nowIso();
  const postSubmitStmts: DbStatement[] = [
    {
      sql: `UPDATE publication_jobs SET
              publication_status = ?,
              cart_status = ?,
              cart_attach_granularity = ?,
              external_task_id = ?,
              external_post_id = ?,
              external_post_url = ?,
              external_request_id = ?,
              verified_product_ids_json = ?,
              locked_until = NULL,
              error_message_th = ?,
              updated_at = ?
            WHERE id = ?`,
      params: [
        finalPubStatus,
        cartEval.cartStatus,
        pubRes.attachGranularity,
        pubRes.externalTaskId ?? null,
        pubRes.externalPostId ?? null,
        pubRes.externalPostUrl ?? null,
        pubRes.externalRequestId ?? null,
        JSON.stringify(pubRes.verifiedProductIds ?? []),
        pubRes.outcome === "timeout_unknown" ? pubRes.messageTh : null,
        endTs,
        jobId,
      ],
    },
    {
      sql: `INSERT INTO publication_events (
              id, workspace_id, publication_job_id, provider_key, external_event_id,
              event_type, event_seq, payload_redacted_json, received_at
            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      params: [
        `pe_${randomToken(6)}`,
        auth.session.workspaceId,
        jobId,
        adapter.providerKey,
        `submit_${pubRes.externalRequestId}`,
        `submit.${pubRes.outcome}`,
        JSON.stringify({
          requestId: pubRes.externalRequestId,
          uploadStrategy: uploadRes.uploadStrategy,
          publicationStatus: finalPubStatus,
          cartStatus: cartEval.cartStatus,
          verifiedProductIds: pubRes.verifiedProductIds,
        }),
        endTs,
      ],
    },
  ];

  if (finalPubStatus === "PUBLISHED") {
    postSubmitStmts.push({
      sql: `UPDATE creative_projects SET stage = 'published', updated_at = ? WHERE id = ?`,
      params: [endTs, d.projectId],
    });
  }

  await db.batch(postSubmitStmts);
  await recordUsage(auth.session.workspaceId, { rowsWritten: 4 });
  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "publication.confirm_sandbox",
    resourceType: "publication_job",
    resourceId: jobId,
    platform,
    summaryTh: `ยืนยันส่งคลิป Sandbox (${platform}): สถานะคลิป=${finalPubStatus}, สถานะตะกร้า=${cartEval.cartStatus}`,
  });

  const savedJob = await db.get<Record<string, unknown>>(
    `SELECT * FROM publication_jobs WHERE id = ?`,
    jobId
  );
  return NextResponse.json({
    ok: true,
    deduplicated: false,
    publicationJob: savedJob,
    cartReasonTh: cartEval.reasonTh,
    messageTh: pubRes.messageTh,
  });
}
