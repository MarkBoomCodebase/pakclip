import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";
import { buildEvidenceListForProduct } from "@/lib/domain/script-generator";
import type { CapPolicy } from "@/lib/domain/commission";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform");
  const db = await getDb();

  const product = platform
    ? await db.get<Record<string, unknown>>(
        `SELECT * FROM products
         WHERE workspace_id = ? AND platform = ? AND (id = ? OR external_product_id = ?)
         LIMIT 1`,
        auth.session.workspaceId,
        platform,
        id,
        id
      )
    : await db.get<Record<string, unknown>>(
        `SELECT * FROM products
         WHERE workspace_id = ? AND (id = ? OR external_product_id = ?)
         LIMIT 1`,
        auth.session.workspaceId,
        id,
        id
      );

  if (!product) {
    return NextResponse.json(
      { error: "NOT_FOUND", messageTh: "ไม่พบสินค้านี้ในพื้นที่แพลตฟอร์มและบัญชีปัจจุบัน" },
      { status: 404 }
    );
  }

  const pk = String(product.id);
  const variants = await db.all<Record<string, unknown>>(
    `SELECT * FROM variants WHERE product_pk = ? AND workspace_id = ? ORDER BY sku_id ASC`,
    pk,
    auth.session.workspaceId
  );

  const snapshots = await db.all<Record<string, unknown>>(
    `SELECT snapshot_date, list_price_satang, eligible_base_satang, commission_bps, stock,
            video_sales_count, live_sales_count, other_sales_count, source, observed_at
     FROM permitted_snapshots
     WHERE product_pk = ? AND workspace_id = ?
     ORDER BY snapshot_date ASC`,
    pk,
    auth.session.workspaceId
  );

  const projects = await db.all<Record<string, unknown>>(
    `SELECT id, title, sku_id, stage, duration_sec, price_stale_flag, updated_at
     FROM creative_projects
     WHERE workspace_id = ? AND product_pk = ?
     ORDER BY updated_at DESC`,
    auth.session.workspaceId,
    pk
  );

  const savedEntry = await db.get<Record<string, unknown>>(
    `SELECT ci.id, ci.collection_id, c.name AS collection_name, ci.stage, ci.has_sample, ci.notes, ci.last_change_alert_json
     FROM collection_items ci
     JOIN collections c ON c.id = ci.collection_id
     WHERE ci.workspace_id = ? AND ci.product_pk = ?
     LIMIT 1`,
    auth.session.workspaceId,
    pk
  );

  await recordUsage(auth.session.workspaceId, {
    rowsRead: 1 + variants.length + snapshots.length + projects.length,
  });

  const firstVar = variants[0];
  const evidence = buildEvidenceListForProduct({
    externalProductId: String(product.external_product_id),
    title: String(product.title),
    shopName: String(product.shop_name),
    category: String(product.category_l1),
    variantName: firstVar ? String(firstVar.variant_name) : "มาตรฐาน",
    skuId: firstVar ? String(firstVar.sku_id) : "DEFAULT",
    listPriceSatang:
      firstVar && firstVar.list_price_satang !== null
        ? Number(firstVar.list_price_satang)
        : product.min_price_satang !== null
          ? Number(product.min_price_satang)
          : null,
    eligibleBaseSatang:
      firstVar && firstVar.eligible_base_satang !== null
        ? Number(firstVar.eligible_base_satang)
        : null,
    stock: firstVar && firstVar.stock !== null ? Number(firstVar.stock) : null,
    demoShotIdea: product.demo_shot_idea ? String(product.demo_shot_idea) : null,
    source: String(product.source),
    observedAt: String(product.observed_at),
  });

  return NextResponse.json({
    product: {
      id: pk,
      externalProductId: String(product.external_product_id),
      platform: String(product.platform),
      accountId: String(product.account_id),
      source: String(product.source),
      shopId: String(product.shop_id),
      shopName: String(product.shop_name),
      title: String(product.title),
      categoryL1: String(product.category_l1),
      categoryL2: product.category_l2 ? String(product.category_l2) : null,
      imageRights: String(product.image_rights),
      rating: product.rating === null ? null : Number(product.rating),
      reviewCount: product.review_count === null ? null : Number(product.review_count),
      freeSampleAvailable:
        product.free_sample_available === null ? null : Boolean(product.free_sample_available),
      listedAt: product.listed_at ? String(product.listed_at) : null,
      videoSales7d: product.video_sales_7d === null ? null : Number(product.video_sales_7d),
      liveSales7d: product.live_sales_7d === null ? null : Number(product.live_sales_7d),
      otherSales7d: product.other_sales_7d === null ? null : Number(product.other_sales_7d),
      growth7dBps: product.growth_7d_bps === null ? null : Number(product.growth_7d_bps),
      promotingCreatorsCount:
        product.promoting_creators_count === null ? null : Number(product.promoting_creators_count),
      minPriceSatang: product.min_price_satang === null ? null : Number(product.min_price_satang),
      maxPriceSatang: product.max_price_satang === null ? null : Number(product.max_price_satang),
      maxCommissionBps:
        product.max_commission_bps === null ? null : Number(product.max_commission_bps),
      maxEstCommissionSatang:
        product.max_est_commission_satang === null ? null : Number(product.max_est_commission_satang),
      totalStock: product.total_stock === null ? null : Number(product.total_stock),
      attachStatus: String(product.attach_status),
      demoShotIdea: product.demo_shot_idea ? String(product.demo_shot_idea) : null,
      observedAt: String(product.observed_at),
      dataAsOf: String(product.data_as_of),
    },
    variants: variants.map((v) => ({
      id: String(v.id),
      skuId: String(v.sku_id),
      variantName: String(v.variant_name),
      listPriceSatang: v.list_price_satang === null ? null : Number(v.list_price_satang),
      eligibleBaseSatang: v.eligible_base_satang === null ? null : Number(v.eligible_base_satang),
      commissionBps: v.commission_bps === null ? null : Number(v.commission_bps),
      capPolicy: (v.cap_policy as CapPolicy) || "unknown",
      capSatang: v.cap_satang === null ? null : Number(v.cap_satang),
      stock: v.stock === null ? null : Number(v.stock),
      canAttach: String(v.can_attach) as "yes" | "no" | "unknown",
      isAuctionOnly: Boolean(v.is_auction_only),
      observedAt: String(v.observed_at),
    })),
    snapshots: snapshots.map((s) => ({
      date: String(s.snapshot_date),
      listPriceSatang: s.list_price_satang === null ? null : Number(s.list_price_satang),
      eligibleBaseSatang: s.eligible_base_satang === null ? null : Number(s.eligible_base_satang),
      commissionBps: s.commission_bps === null ? null : Number(s.commission_bps),
      stock: s.stock === null ? null : Number(s.stock),
      videoSalesCount: s.video_sales_count === null ? null : Number(s.video_sales_count),
      liveSalesCount: s.live_sales_count === null ? null : Number(s.live_sales_count),
      otherSalesCount: s.other_sales_count === null ? null : Number(s.other_sales_count),
      source: String(s.source),
    })),
    evidence,
    projects: projects.map((p) => ({
      id: String(p.id),
      title: String(p.title),
      skuId: p.sku_id ? String(p.sku_id) : null,
      stage: String(p.stage),
      durationSec: Number(p.duration_sec),
      priceStaleFlag: Boolean(p.price_stale_flag),
      updatedAt: String(p.updated_at),
    })),
    savedEntry: savedEntry
      ? {
          id: String(savedEntry.id),
          collectionId: String(savedEntry.collection_id),
          collectionName: String(savedEntry.collection_name),
          stage: String(savedEntry.stage),
          hasSample: Boolean(savedEntry.has_sample),
          notes: String(savedEntry.notes),
          lastChangeAlert: savedEntry.last_change_alert_json
            ? JSON.parse(String(savedEntry.last_change_alert_json))
            : null,
        }
      : null,
  });
}
