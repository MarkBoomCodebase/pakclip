import { NextResponse } from "next/server";
import { z } from "zod";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";
import {
  computeApprovalPayloadHash,
  runPrePublishValidation,
} from "@/lib/domain/publish-engine";
import {
  checkConnectionCapability,
  getPlatformAdapter,
} from "@/server/providers/adapters";
import { formatThbFromSatang } from "@/lib/domain/commission";
import type { PlatformId } from "@/lib/config";

const validateSchema = z.object({
  projectId: z.string().min(1),
  connectionId: z.string().min(1),
  productAnchorTitle: z.string().max(100).optional(),
  captionFinal: z.string().max(3000).optional(),
  scheduledAt: z.string().nullable().optional(),
  aiAssisted: z.boolean().optional(),
  aiDisclosureConfirmed: z.boolean().default(false),
  aigcLabel: z.string().nullable().optional(),
  productMatchConfirmed: z.boolean().default(false),
  mediaRightsConfirmed: z.boolean().default(false),
  subtitlesPreviewOnly: z.boolean().default(false),
});

/**
 * Strictly read-only against external posting. Re-verifies product freshness from source
 * and returns a full checklist + single contextual primary CTA + approval payload hash.
 */
export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = validateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "ข้อมูลตรวจสอบก่อนโพสต์ไม่ถูกต้อง" },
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
    return NextResponse.json(
      { error: "INVALID_CONNECTION", messageTh: "ไม่พบบัญชีปลายทางนี้ในแพลตฟอร์มของงาน" },
      { status: 404 }
    );
  }

  const activeSv = project.active_script_version_id
    ? await db.get<Record<string, unknown>>(
        `SELECT * FROM script_versions WHERE id = ?`,
        String(project.active_script_version_id)
      )
    : undefined;

  const activeMedia = project.active_media_asset_id
    ? await db.get<Record<string, unknown>>(
        `SELECT * FROM media_assets WHERE id = ? AND workspace_id = ? AND upload_status = 'completed'`,
        String(project.active_media_asset_id),
        auth.session.workspaceId
      )
    : undefined;

  // Re-verify fresh product data from provider adapter
  const adapter = getPlatformAdapter(platform);
  const fresh = await adapter.verifyProductFreshness(
    auth.session.workspaceId,
    String(project.external_product_id),
    project.sku_id ? String(project.sku_id) : null
  );

  const snapshot = JSON.parse(String(project.product_snapshot_json || "{}"));
  const diffParts: string[] = [];
  if (fresh.found) {
    if (fresh.listPriceSatang !== snapshot.listPriceSatang) {
      diffParts.push(
        `ราคาตั้งเปลี่ยนจาก ${formatThbFromSatang(snapshot.listPriceSatang)} → ${formatThbFromSatang(fresh.listPriceSatang)}`
      );
    }
    if (fresh.commissionBps !== snapshot.commissionBps) {
      diffParts.push(
        `คอมมิชชันเปลี่ยนจาก ${snapshot.commissionBps !== null ? snapshot.commissionBps / 100 : "—"}% → ${fresh.commissionBps !== null ? fresh.commissionBps / 100 : "—"}%`
      );
    }
    if (fresh.stock === 0 && snapshot.stock !== 0) {
      diffParts.push("สินค้าหมดสต๊อกแล้ว (0 ชิ้น)");
    }
  }
  const priceChangedSinceDraft = diffParts.length > 0 || Boolean(project.price_stale_flag);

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

  const finalAnchor = d.productAnchorTitle ?? String(project.product_anchor_title || activeSv?.product_anchor_title || "");
  const finalCaption = d.captionFinal ?? String(activeSv?.caption_long || "");
  const aiAssisted = d.aiAssisted ?? Boolean(project.ai_assisted);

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
    priceDiffSummaryTh: diffParts.join(" • "),
    productAnchorTitle: finalAnchor,
    captionFinal: finalCaption,
    hasActualVideoFile: Boolean(activeMedia),
    videoSizeBytes: activeMedia ? Number(activeMedia.size_bytes) : null,
    videoDurationSec: activeMedia && activeMedia.duration_sec !== null ? Number(activeMedia.duration_sec) : null,
    subtitlesPreviewOnly: d.subtitlesPreviewOnly,
    aiAssisted,
    aiDisclosureConfirmed: d.aiDisclosureConfirmed,
    aigcLabel: d.aigcLabel ?? null,
    productMatchConfirmed: d.productMatchConfirmed,
    mediaRightsConfirmed: d.mediaRightsConfirmed,
  });

  const approvalPayloadHash = computeApprovalPayloadHash({
    platform,
    connectionId: d.connectionId,
    accountId: String(conn.external_account_id),
    externalProductId: String(project.external_product_id),
    skuId: project.sku_id ? String(project.sku_id) : null,
    productAnchorTitle: finalAnchor,
    captionFinal: finalCaption,
    mediaAssetId: activeMedia ? String(activeMedia.id) : null,
    mediaChecksum: activeMedia ? String(activeMedia.sha256_checksum) : null,
    coverAssetId: null,
    scheduledAt: d.scheduledAt ?? null,
    aiDisclosureConfirmed: d.aiDisclosureConfirmed,
    aigcLabel: d.aigcLabel ?? null,
  });

  await recordUsage(auth.session.workspaceId, { rowsRead: 5 });

  return NextResponse.json({
    ok: true,
    platform,
    connection: {
      id: String(conn.id),
      accountDisplayName: String(conn.account_display_name),
      externalAccountId: String(conn.external_account_id),
      accountRole: String(conn.account_role),
      mode: String(conn.mode),
      status: String(conn.status),
    },
    freshness: {
      verifiedAt: fresh.observedAt,
      priceChangedSinceDraft,
      diffSummaryTh: diffParts.join(" • "),
      currentPriceSatang: fresh.listPriceSatang,
      currentCommissionBps: fresh.commissionBps,
      currentStock: fresh.stock,
      currentCanAttach: fresh.canAttach,
    },
    capabilities: {
      videoPublish: publishCap,
      productAttach: attachCap,
    },
    attachGranularityNoteTh:
      "แพลตฟอร์มรองรับการแนบสินค้าในตะกร้าระดับสินค้าหลัก (product_id) เป็นหลัก หากมีหลาย SKU โปรดระบุรุ่น/สีในคลิปและตรวจสอบในแอป",
    approvalPayloadHash,
    validation,
  });
}
