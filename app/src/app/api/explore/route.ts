import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";
import { isValidPlatform, type PlatformId } from "@/lib/config";
import { buildCanonicalProductUrl } from "@/lib/domain/url-resolver";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform") || "tiktok_shop";
  const platform: PlatformId = isValidPlatform(rawPlatform) ? rawPlatform : "tiktok_shop";
  const preset = searchParams.get("preset") || "";
  const db = await getDb();

  const ongoingProjects = await db.all<Record<string, unknown>>(
    `SELECT id, title, external_product_id, sku_id, stage, duration_sec, price_stale_flag, source, updated_at
     FROM creative_projects
     WHERE workspace_id = ? AND platform = ? AND stage != 'published'
     ORDER BY updated_at DESC LIMIT 5`,
    auth.session.workspaceId,
    platform
  );

  const urgentAlerts = await db.all<Record<string, unknown>>(
    `SELECT ci.id, p.id AS product_pk, p.external_product_id, p.shop_id, p.source, p.title, p.total_stock, p.attach_status,
            p.image_media_id, p.source_url, p.product_url, p.affiliate_url,
            ci.last_change_alert_json, ci.stage
     FROM collection_items ci
     JOIN products p ON p.id = ci.product_pk
     WHERE ci.workspace_id = ? AND ci.platform = ?
       AND (p.total_stock = 0 OR p.attach_status = 'no' OR ci.last_change_alert_json IS NOT NULL)
     ORDER BY ci.updated_at DESC LIMIT 5`,
    auth.session.workspaceId,
    platform
  );

  let presetWhere = "p.attach_status = 'yes' AND COALESCE(p.total_stock, 0) > 0";
  let presetRuleTh = "แสดงสินค้าที่พร้อมแนบตะกร้าและมีสต๊อกในขอบเขตบัญชีนี้";
  if (preset === "demo_3s") {
    presetWhere = "p.demo_shot_idea IS NOT NULL AND p.attach_status = 'yes' AND COALESCE(p.total_stock, 0) > 0";
    presetRuleTh = "เงื่อนไข: มีแนวทางสาธิตเห็นผลใน 3 วิแรก + สถานะปักได้ + มีสต๊อก";
  } else if (preset === "faceless") {
    presetWhere = "p.category_l1 IN ('โต๊ะทำงาน','อุปกรณ์ถ่ายคลิป','ครัว','จัดบ้าน') AND p.demo_shot_idea IS NOT NULL";
    presetRuleTh = "เงื่อนไข: หมวดสาธิตด้วยมือบนโต๊ะ/บ้าน ไม่จำเป็นต้องออกหน้ากล้อง";
  } else if (preset === "high_commission") {
    presetWhere = "p.max_est_commission_satang >= 3000";
    presetRuleTh = "เงื่อนไข: ค่าคอมมิชชันประมาณการสุทธิ ≥ ฿30 ต่อชิ้น";
  } else if (preset === "budget_500") {
    presetWhere = "p.min_price_satang IS NOT NULL AND p.min_price_satang <= 50000 AND p.attach_status = 'yes'";
    presetRuleTh = "เงื่อนไข: ราคาสินค้ารวมต้นทุนถ่ายไม่เกิน ฿500 และปักตะกร้าได้";
  } else if (preset === "has_sample") {
    presetWhere = "EXISTS (SELECT 1 FROM collection_items ci WHERE ci.product_pk = p.id AND ci.workspace_id = p.workspace_id AND ci.has_sample = 1)";
    presetRuleTh = "เงื่อนไข: รายการที่คุณทำเครื่องหมายว่ามีสินค้าตัวอย่างอยู่แล้วในคลังเก็บไอเดีย";
  }

  const topProducts = await db.all<Record<string, unknown>>(
    `SELECT p.id, p.external_product_id, p.shop_id, p.title, p.shop_name, p.category_l1, p.source,
            p.min_price_satang, p.max_price_satang, p.max_commission_bps, p.max_est_commission_satang,
            p.total_stock, p.attach_status, p.demo_shot_idea,
            p.image_media_id, p.source_url, p.product_url, p.affiliate_url
     FROM products p
     WHERE p.workspace_id = ? AND p.platform = ? AND ${presetWhere}
     ORDER BY COALESCE(p.max_est_commission_satang, -1) DESC LIMIT 5`,
    auth.session.workspaceId,
    platform
  );

  const topShops = await db.all<Record<string, unknown>>(
    `SELECT shop_id, shop_name, source, COUNT(*) AS product_count,
            MAX(max_est_commission_satang) AS top_comm_satang
     FROM products
     WHERE workspace_id = ? AND platform = ?
     GROUP BY shop_id, shop_name, source
     ORDER BY top_comm_satang DESC LIMIT 5`,
    auth.session.workspaceId,
    platform
  );

  const topVideos = await db.all<Record<string, unknown>>(
    `SELECT id, external_post_id, product_title, hook_version, views, orders,
            commission_confirmed_satang, report_status, source, report_date
     FROM performance_reports
     WHERE workspace_id = ? AND platform = ?
     ORDER BY COALESCE(views, -1) DESC LIMIT 5`,
    auth.session.workspaceId,
    platform
  );

  await recordUsage(auth.session.workspaceId, {
    rowsRead: ongoingProjects.length + urgentAlerts.length + topProducts.length + topShops.length + topVideos.length,
  });

  return NextResponse.json({
    platform,
    windowLabelTh: "ช่วง 7 วันล่าสุด (จากรายการที่คุณบันทึกและชุดข้อมูลจำลอง Demo — ไม่ใช่อันดับทั้งประเทศ)",
    presetRuleTh,
    ongoingProjects,
    urgentAlerts: urgentAlerts.map((a) => {
      const imageMediaId = a.image_media_id ? String(a.image_media_id) : null;
      const source = a.source ? String(a.source) : "DEMO";
      const externalProductId = String(a.external_product_id);
      const shopId = a.shop_id ? String(a.shop_id) : null;
      return {
        ...a,
        imageMediaId,
        imageUrl: imageMediaId ? `/api/products/images/${imageMediaId}` : null,
        sourceUrl: a.source_url ? String(a.source_url) : a.product_url ? String(a.product_url) : null,
        affiliateUrl: a.affiliate_url ? String(a.affiliate_url) : null,
        canonicalUrl:
          source !== "DEMO" ? buildCanonicalProductUrl(platform, externalProductId, shopId) : null,
        lastChangeAlert: a.last_change_alert_json ? JSON.parse(String(a.last_change_alert_json)) : null,
      };
    }),
    topProducts: topProducts.map((p) => {
      const imageMediaId = p.image_media_id ? String(p.image_media_id) : null;
      const source = String(p.source);
      const externalProductId = String(p.external_product_id);
      const shopId = p.shop_id ? String(p.shop_id) : null;
      return {
        ...p,
        imageMediaId,
        imageUrl: imageMediaId ? `/api/products/images/${imageMediaId}` : null,
        sourceUrl: p.source_url ? String(p.source_url) : p.product_url ? String(p.product_url) : null,
        affiliateUrl: p.affiliate_url ? String(p.affiliate_url) : null,
        canonicalUrl:
          source !== "DEMO" ? buildCanonicalProductUrl(platform, externalProductId, shopId) : null,
      };
    }),
    topShops,
    topVideos,
    topCreatorsNoticeTh:
      "ข้อมูลครีเอเตอร์และ LIVE ทั้งตลาดยังไม่พร้อมใช้งาน (ต้องเชื่อมต่อ API ที่ได้รับอนุมัติสิทธิ์ก่อน — ระบบไม่สร้างอันดับจำลองแอบอ้างเป็นตลาดจริง)",
  });
}
