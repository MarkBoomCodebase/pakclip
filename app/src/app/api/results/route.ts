import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import { isValidPlatform, type PlatformId } from "@/lib/config";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform") || "tiktok_shop";
  const platform: PlatformId = isValidPlatform(rawPlatform) ? rawPlatform : "tiktok_shop";
  const db = await getDb();

  const reports = await db.all<Record<string, unknown>>(
    `SELECT * FROM performance_reports
     WHERE workspace_id = ? AND platform = ?
     ORDER BY report_date DESC, id DESC`,
    auth.session.workspaceId,
    platform
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(reports.length, 1) });

  return NextResponse.json({
    platform,
    methodologyNoteTh:
      "แยกค่าคอมฯ ประมาณการ / รออนุมัติ / ยืนยันแล้ว / ถูกหักคืนจากสินค้าตีกลับชัดเจน รายงานที่ยังไม่พร้อมแสดง 'รอรายงาน' (ไม่แสดงเป็น 0) และไม่นำยอดขายทั้งร้านมาอ้างเป็นยอดของคลิปเดียว การเทียบคลิปใช้ช่วงอายุหลังโพสต์ที่เท่ากันเท่านั้น",
    reports: reports.map((r) => ({
      id: String(r.id),
      platform: String(r.platform),
      accountId: String(r.account_id),
      externalPostId: r.external_post_id ? String(r.external_post_id) : null,
      externalProductId: String(r.external_product_id),
      productTitle: String(r.product_title),
      hookVersion: String(r.hook_version),
      reportDate: String(r.report_date),
      postAgeDays: Number(r.post_age_days),
      attributionWindow: String(r.attribution_window),
      providerTimezone: String(r.provider_timezone),
      views: r.views === null ? null : Number(r.views),
      productClicks: r.product_clicks === null ? null : Number(r.product_clicks),
      orders: r.orders === null ? null : Number(r.orders),
      cancelledOrders: r.cancelled_orders === null ? null : Number(r.cancelled_orders),
      gmvSatang: r.gmv_satang === null ? null : Number(r.gmv_satang),
      commissionEstimatedSatang:
        r.commission_estimated_satang === null ? null : Number(r.commission_estimated_satang),
      commissionPendingSatang:
        r.commission_pending_satang === null ? null : Number(r.commission_pending_satang),
      commissionConfirmedSatang:
        r.commission_confirmed_satang === null ? null : Number(r.commission_confirmed_satang),
      commissionClawbackSatang:
        r.commission_clawback_satang === null ? null : Number(r.commission_clawback_satang),
      productionCostSatang:
        r.production_cost_satang === null ? null : Number(r.production_cost_satang),
      reportStatus: String(r.report_status),
      source: String(r.source),
      dataAsOf: String(r.data_as_of),
    })),
  });
}

const manualPerfSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  externalProductId: z.string().min(1),
  productTitle: z.string().min(1).max(200),
  hookVersion: z.string().min(1).max(120),
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  postAgeDays: z.number().int().min(0).max(365).default(7),
  views: z.number().int().min(0).nullable().optional(),
  productClicks: z.number().int().min(0).nullable().optional(),
  orders: z.number().int().min(0).nullable().optional(),
  cancelledOrders: z.number().int().min(0).nullable().optional(),
  commissionEstimatedBaht: z.number().min(0).nullable().optional(),
  commissionConfirmedBaht: z.number().min(0).nullable().optional(),
  productionCostBaht: z.number().min(0).nullable().optional(),
  reportStatus: z
    .enum(["waiting_report", "estimated", "pending_approval", "confirmed", "returned"])
    .default("estimated"),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = manualPerfSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "ข้อมูลรายงานผลงานไม่ถูกต้อง" }, { status: 400 });
  }

  const d = parsed.data;
  const id = `perf_${randomToken(6)}`;
  const ts = nowIso();
  const db = await getDb();

  await db.run(
    `INSERT INTO performance_reports (
       id, workspace_id, platform, account_id, external_product_id, product_title,
       hook_version, report_date, post_age_days, attribution_window, provider_timezone,
       views, product_clicks, orders, cancelled_orders,
       commission_estimated_satang, commission_confirmed_satang, production_cost_satang,
       currency, report_status, source, observed_at, data_as_of
     ) VALUES (?, ?, ?, 'manual_creator_log', ?, ?, ?, ?, ?, '7d_video_direct', 'Asia/Bangkok', ?, ?, ?, ?, ?, ?, ?, 'THB', ?, 'MANUAL_ENTRY', ?, ?)`,
    id,
    auth.session.workspaceId,
    d.platform,
    d.externalProductId,
    d.productTitle,
    d.hookVersion,
    d.reportDate,
    d.postAgeDays,
    d.views ?? null,
    d.productClicks ?? null,
    d.orders ?? null,
    d.cancelledOrders ?? null,
    d.commissionEstimatedBaht != null ? Math.round(d.commissionEstimatedBaht * 100) : null,
    d.commissionConfirmedBaht != null ? Math.round(d.commissionConfirmedBaht * 100) : null,
    d.productionCostBaht != null ? Math.round(d.productionCostBaht * 100) : null,
    d.reportStatus,
    ts,
    d.reportDate
  );

  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true, id }, { status: 201 });
}
