import { NextResponse } from "next/server";
import { z } from "zod";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent } from "@/server/db/client";
import { evaluateCartVerification } from "@/lib/domain/publish-engine";
import { getPlatformAdapter } from "@/server/providers/adapters";
import { randomToken } from "@/server/crypto";
import type { PlatformId } from "@/lib/config";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const job = await db.get<Record<string, unknown>>(`SELECT * FROM publication_jobs WHERE id = ?`, id);
  if (!job) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบงานเผยแพร่นี้" }, { status: 404 });
  }
  const forbidden = assertWorkspaceOwnership(auth.session, String(job.workspace_id));
  if (forbidden) return forbidden;

  const events = await db.all<Record<string, unknown>>(
    `SELECT id, provider_key, external_event_id, event_type, event_seq, payload_redacted_json, received_at
     FROM publication_events WHERE publication_job_id = ? ORDER BY received_at ASC`,
    id
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: 1 + events.length });
  return NextResponse.json({ publicationJob: job, events });
}

const actionSchema = z.object({
  action: z.enum(["reconcile", "record_manual_post_url"]),
  userReportedPostUrl: z.string().url("รูปแบบลิงก์คลิปไม่ถูกต้อง").optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const job = await db.get<Record<string, unknown>>(`SELECT * FROM publication_jobs WHERE id = ?`, id);
  if (!job) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบงานเผยแพร่นี้" }, { status: 404 });
  }
  const forbidden = assertWorkspaceOwnership(auth.session, String(job.workspace_id));
  if (forbidden) return forbidden;

  const body = await request.json();
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: parsed.error.issues[0]?.message || "ข้อมูลไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const ts = nowIso();

  if (parsed.data.action === "record_manual_post_url") {
    if (!parsed.data.userReportedPostUrl) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", messageTh: "กรุณาวางลิงก์คลิปหลังโพสต์เอง" },
        { status: 400 }
      );
    }
    // Master Spec Section 03 S06: user-reported URL is NEVER treated as verified cart!
    await db.run(
      `UPDATE publication_jobs
       SET user_reported_post_url = ?, user_reported_at = ?,
           cart_status = CASE WHEN cart_status = 'VERIFIED' THEN 'VERIFIED' ELSE 'UNVERIFIED' END,
           updated_at = ?
       WHERE id = ?`,
      parsed.data.userReportedPostUrl,
      ts,
      ts,
      id
    );

    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: "publication.manual_url_recorded",
      resourceType: "publication_job",
      resourceId: id,
      platform: String(job.platform),
      summaryTh: "บันทึก URL คลิปที่ผู้ใช้แจ้งว่าโพสต์เองแล้ว (สถานะตะกร้ายังคง UNVERIFIED จนกว่าจะตรวจหลักฐานได้)",
    });

    const updated = await db.get<Record<string, unknown>>(
      `SELECT * FROM publication_jobs WHERE id = ?`,
      id
    );
    return NextResponse.json({
      ok: true,
      publicationJob: updated,
      messageTh:
        "บันทึกเป็น 'ผู้ใช้แจ้งว่าโพสต์แล้ว' เรียบร้อย (แยกจากสถานะ 'ตรวจการปักตะกร้าแล้ว' ซึ่งยังคง UNVERIFIED จนกว่าจะมีหลักฐาน)",
    });
  }

  // Reconcile UNKNOWN or UNVERIFIED job via read-only API check (never retries POST!)
  const platform = String(job.platform) as PlatformId;
  const adapter = getPlatformAdapter(platform);
  const rec = await adapter.reconcilePublication({
    externalTaskId: String(job.external_task_id || job.id),
    externalPostId: job.external_post_id ? String(job.external_post_id) : null,
    expectedProductId: String(job.external_product_id),
  });

  const cartEval = evaluateCartVerification({
    externalPostId: rec.externalPostId,
    expectedProductId: String(job.external_product_id),
    verifiedProductIds: rec.verifiedProductIds,
  });

  await db.batch([
    {
      sql: `UPDATE publication_jobs SET
              publication_status = ?,
              cart_status = ?,
              external_post_id = COALESCE(?, external_post_id),
              external_post_url = COALESCE(?, external_post_url),
              external_request_id = ?,
              verified_product_ids_json = ?,
              error_message_th = NULL,
              updated_at = ?
            WHERE id = ?`,
      params: [
        rec.published ? "PUBLISHED" : String(job.publication_status),
        cartEval.cartStatus,
        rec.externalPostId ?? null,
        rec.externalPostUrl ?? null,
        rec.requestId,
        JSON.stringify(rec.verifiedProductIds ?? []),
        ts,
        id,
      ],
    },
    {
      sql: `INSERT INTO publication_events (
              id, workspace_id, publication_job_id, provider_key, external_event_id,
              event_type, event_seq, payload_redacted_json, received_at
            ) VALUES (?, ?, ?, ?, ?, 'reconcile.checked', 2, ?, ?)`,
      params: [
        `pe_${randomToken(6)}`,
        auth.session.workspaceId,
        id,
        adapter.providerKey,
        `reconcile_${rec.requestId}`,
        JSON.stringify({
          requestId: rec.requestId,
          externalPostId: rec.externalPostId,
          verifiedProductIds: rec.verifiedProductIds,
          cartStatus: cartEval.cartStatus,
        }),
        ts,
      ],
    },
  ]);

  await recordUsage(auth.session.workspaceId, { rowsWritten: 2 });
  const updated = await db.get<Record<string, unknown>>(
    `SELECT * FROM publication_jobs WHERE id = ?`,
    id
  );
  return NextResponse.json({
    ok: true,
    publicationJob: updated,
    messageTh: `ตรวจสถานะเดิมสำเร็จ (ไม่ส่งซ้ำ): ${cartEval.reasonTh}`,
  });
}
