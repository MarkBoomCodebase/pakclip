import type { PlatformId } from "@/lib/config";
import type { CapPolicy } from "@/lib/domain/commission";
import { resolveProductInput } from "@/lib/domain/url-resolver";
import { explainQueryPlan, getDb, nowIso, recordUsage } from "@/server/db/client";
import type {
  CatalogProductSummary,
  CatalogSearchParams,
  CatalogSearchResult,
} from "@/server/providers/types";

/**
 * Cloudflare D1 caps bound parameters at 100 per SQL statement.
 * Keep IN (...) chunks at <= 80 parameters for safe headroom.
 */
export const D1_MAX_IN_PARAMS = 80;

export interface ProductFreshnessResult {
  found: boolean;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  stock: number | null;
  canAttach: "yes" | "no" | "unknown";
  observedAt: string;
}

export interface WorkspaceCatalogResolution {
  ok: boolean;
  kind:
    | "product_id"
    | "not_found_in_scope"
    | "short_link_needs_full"
    | "wrong_platform"
    | "disallowed_domain"
    | "invalid_input";
  productId?: string;
  productPk?: string;
  title?: string;
  shopName?: string;
  source?: string;
  platform?: PlatformId;
  detectedPlatform?: PlatformId;
  messageTh: string;
  remediationTh?: string;
}

const SORT_ORDER_SQL: Record<NonNullable<CatalogSearchParams["sortBy"]>, string> = {
  est_commission_desc: "COALESCE(p.max_est_commission_satang, -1) DESC, p.external_product_id ASC",
  commission_pct_desc: "COALESCE(p.max_commission_bps, -1) DESC, p.external_product_id ASC",
  price_asc: "COALESCE(p.min_price_satang, 999999999) ASC, p.external_product_id ASC",
  price_desc: "COALESCE(p.min_price_satang, -1) DESC, p.external_product_id ASC",
  video_sales_desc: "COALESCE(p.video_sales_7d, -1) DESC, p.external_product_id ASC",
  growth_desc: "COALESCE(p.growth_7d_bps, -999999) DESC, p.external_product_id ASC",
  updated_desc: "p.updated_at DESC, p.external_product_id ASC",
};

export async function loadVariantsByProductIds(
  productIds: string[]
): Promise<Map<string, CatalogProductSummary["variants"]>> {
  const db = await getDb();
  const variantMap = new Map<string, CatalogProductSummary["variants"]>();

  // Chunk IN (...) clauses to <= 80 params (D1 safe!)
  for (let i = 0; i < productIds.length; i += D1_MAX_IN_PARAMS) {
    const chunk = productIds.slice(i, i + D1_MAX_IN_PARAMS);
    const placeholders = chunk.map(() => "?").join(",");
    const variantRows = await db.all<Record<string, unknown>>(
      `SELECT id, product_pk, sku_id, variant_name, list_price_satang, eligible_base_satang,
              commission_bps, cap_policy, cap_satang, stock, can_attach, is_auction_only
       FROM variants WHERE product_pk IN (${placeholders}) ORDER BY sku_id ASC`,
      ...chunk
    );

    for (const vr of variantRows) {
      const pk = String(vr.product_pk);
      const list = variantMap.get(pk) ?? [];
      list.push({
        id: String(vr.id),
        skuId: String(vr.sku_id),
        variantName: String(vr.variant_name),
        listPriceSatang: vr.list_price_satang === null ? null : Number(vr.list_price_satang),
        eligibleBaseSatang:
          vr.eligible_base_satang === null ? null : Number(vr.eligible_base_satang),
        commissionBps: vr.commission_bps === null ? null : Number(vr.commission_bps),
        capPolicy: (vr.cap_policy as CapPolicy) || "unknown",
        capSatang: vr.cap_satang === null ? null : Number(vr.cap_satang),
        stock: vr.stock === null ? null : Number(vr.stock),
        canAttach: (vr.can_attach as "yes" | "no" | "unknown") || "unknown",
        isAuctionOnly: Boolean(vr.is_auction_only),
      });
      variantMap.set(pk, list);
    }
  }

  return variantMap;
}

export async function searchLocalCatalog(
  params: CatalogSearchParams
): Promise<CatalogSearchResult> {
  const db = await getDb();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
  const offset = params.cursor ? Math.max(0, parseInt(params.cursor, 10) || 0) : 0;

  const where: string[] = ["p.workspace_id = ?", "p.platform = ?"];
  const args: unknown[] = [params.workspaceId, params.platform];

  if (params.accountId) {
    where.push("p.account_id = ?");
    args.push(params.accountId);
  }
  if (params.source) {
    where.push("p.source = ?");
    args.push(params.source);
  }
  if (params.query && params.query.trim()) {
    const q = params.query.trim();
    const like = `%${q}%`;
    where.push(
      "(p.title LIKE ? OR p.external_product_id = ? OR p.shop_name LIKE ? OR EXISTS (SELECT 1 FROM variants v WHERE v.product_pk = p.id AND v.sku_id LIKE ?))"
    );
    args.push(like, q, like, like);
  }
  if (params.category && params.category !== "all") {
    where.push("(p.category_l1 = ? OR p.category_l2 = ? OR p.category_l3 = ?)");
    args.push(params.category, params.category, params.category);
  }
  if (params.minPriceSatang !== undefined) {
    where.push("p.min_price_satang IS NOT NULL AND p.min_price_satang >= ?");
    args.push(params.minPriceSatang);
  }
  if (params.maxPriceSatang !== undefined) {
    where.push("p.min_price_satang IS NOT NULL AND p.min_price_satang <= ?");
    args.push(params.maxPriceSatang);
  }
  if (params.minCommissionBps !== undefined) {
    where.push("p.max_commission_bps IS NOT NULL AND p.max_commission_bps >= ?");
    args.push(params.minCommissionBps);
  }
  if (params.maxCommissionBps !== undefined) {
    where.push("p.max_commission_bps IS NOT NULL AND p.max_commission_bps <= ?");
    args.push(params.maxCommissionBps);
  }
  if (params.minCommissionSatang !== undefined) {
    where.push("p.max_est_commission_satang IS NOT NULL AND p.max_est_commission_satang >= ?");
    args.push(params.minCommissionSatang);
  }
  if (params.inStockOnly) {
    where.push("p.total_stock IS NOT NULL AND p.total_stock > 0");
  }
  if (params.attachableOnly) {
    where.push("p.attach_status = 'yes'");
  }
  if (params.freeSampleOnly) {
    where.push("p.free_sample_available = 1");
  }

  if (params.preset === "demo_3s") {
    where.push("p.demo_shot_idea IS NOT NULL AND p.attach_status = 'yes'");
  } else if (params.preset === "faceless") {
    where.push(
      "p.category_l1 IN ('โต๊ะทำงาน', 'อุปกรณ์ถ่ายคลิป', 'ครัว', 'จัดบ้าน') AND p.demo_shot_idea IS NOT NULL"
    );
  } else if (params.preset === "high_commission") {
    where.push("p.max_est_commission_satang IS NOT NULL AND p.max_est_commission_satang >= 3000");
  } else if (params.preset === "budget_500") {
    where.push(
      "p.min_price_satang IS NOT NULL AND p.min_price_satang <= 50000 AND p.attach_status = 'yes'"
    );
  } else if (params.preset === "has_sample") {
    where.push(
      "EXISTS (SELECT 1 FROM collection_items ci WHERE ci.product_pk = p.id AND ci.workspace_id = p.workspace_id AND ci.has_sample = 1)"
    );
  }

  const orderSql = SORT_ORDER_SQL[params.sortBy ?? "est_commission_desc"];
  const whereSql = where.join(" AND ");

  const countRow = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM products p WHERE ${whereSql}`,
    ...args
  );
  const totalCount = countRow?.cnt ?? 0;

  const listSql = `SELECT p.* FROM products p WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`;
  const rows = await db.all<Record<string, unknown>>(listSql, ...args, limit, offset);

  const plan = await explainQueryPlan(listSql, [...args, limit, offset]);
  const planSummary = plan.map((r) => r.detail).join(" | ");

  const productIds = rows.map((r) => String(r.id));
  const variantMap = await loadVariantsByProductIds(productIds);

  await recordUsage(params.workspaceId, { rowsRead: Math.max(rows.length, 1) + productIds.length });

  const items: CatalogProductSummary[] = rows.map((r) => ({
    id: String(r.id),
    externalProductId: String(r.external_product_id),
    platform: r.platform as PlatformId,
    accountId: String(r.account_id),
    source: String(r.source),
    shopId: String(r.shop_id),
    shopName: String(r.shop_name),
    title: String(r.title),
    categoryL1: String(r.category_l1),
    categoryL2: r.category_l2 ? String(r.category_l2) : null,
    imageRights: String(r.image_rights),
    rating: r.rating === null ? null : Number(r.rating),
    reviewCount: r.review_count === null ? null : Number(r.review_count),
    freeSampleAvailable:
      r.free_sample_available === null ? null : Boolean(r.free_sample_available),
    listedAt: r.listed_at ? String(r.listed_at) : null,
    videoSales7d: r.video_sales_7d === null ? null : Number(r.video_sales_7d),
    liveSales7d: r.live_sales_7d === null ? null : Number(r.live_sales_7d),
    otherSales7d: r.other_sales_7d === null ? null : Number(r.other_sales_7d),
    growth7dBps: r.growth_7d_bps === null ? null : Number(r.growth_7d_bps),
    promotingCreatorsCount:
      r.promoting_creators_count === null ? null : Number(r.promoting_creators_count),
    minPriceSatang: r.min_price_satang === null ? null : Number(r.min_price_satang),
    maxPriceSatang: r.max_price_satang === null ? null : Number(r.max_price_satang),
    maxCommissionBps: r.max_commission_bps === null ? null : Number(r.max_commission_bps),
    maxEstCommissionSatang:
      r.max_est_commission_satang === null ? null : Number(r.max_est_commission_satang),
    totalStock: r.total_stock === null ? null : Number(r.total_stock),
    attachStatus: (r.attach_status as "yes" | "no" | "unknown") || "unknown",
    demoShotIdea: r.demo_shot_idea ? String(r.demo_shot_idea) : null,
    observedAt: String(r.observed_at),
    dataAsOf: String(r.data_as_of),
    variants: variantMap.get(String(r.id)) ?? [],
  }));

  const uniqueSources = new Set(items.map((i) => i.source));
  const scopeLabelTh =
    params.source === "MANUAL_IMPORT" ||
    (uniqueSources.size === 1 && uniqueSources.has("MANUAL_IMPORT"))
      ? "สินค้าจากไฟล์ของฉัน (Manual Import)"
      : params.source === "LIVE"
        ? "สินค้าที่เปิด Affiliate ในบัญชีนี้ (Live)"
        : uniqueSources.has("MANUAL_IMPORT") && uniqueSources.has("DEMO")
          ? "ข้อมูลจำลอง (Demo) + ไฟล์ของฉัน (แยกตามแหล่งในแต่ละแถว)"
          : "ข้อมูลจำลอง (Demo — ไม่ใช่ข้อมูลตลาดจริง)";

  const nextOffset = offset + items.length;
  return {
    items,
    totalCount,
    nextCursor: nextOffset < totalCount ? String(nextOffset) : null,
    scopeLabelTh,
    isPartialPageFilter: false,
    queryPlanSummary: planSummary,
  };
}

export async function verifyLocalProductFreshness(
  workspaceId: string,
  platform: PlatformId,
  externalProductId: string,
  skuId?: string | null
): Promise<ProductFreshnessResult> {
  const db = await getDb();
  const normalizedSku = skuId ?? null;
  const row = await db.get<{
    list_price_satang: number | null;
    eligible_base_satang: number | null;
    commission_bps: number | null;
    stock: number | null;
    can_attach: "yes" | "no" | "unknown";
    observed_at: string;
  }>(
    `SELECT v.list_price_satang, v.eligible_base_satang, v.commission_bps, v.stock, v.can_attach, v.observed_at
     FROM products p
     JOIN variants v ON v.product_pk = p.id
     WHERE p.workspace_id = ? AND p.platform = ? AND p.external_product_id = ?
       AND (? IS NULL OR v.sku_id = ?)
     LIMIT 1`,
    workspaceId,
    platform,
    externalProductId,
    normalizedSku,
    normalizedSku
  );

  if (!row) {
    return {
      found: false,
      listPriceSatang: null,
      eligibleBaseSatang: null,
      commissionBps: null,
      stock: null,
      canAttach: "unknown",
      observedAt: nowIso(),
    };
  }

  return {
    found: true,
    listPriceSatang: row.list_price_satang,
    eligibleBaseSatang: row.eligible_base_satang,
    commissionBps: row.commission_bps,
    stock: row.stock,
    canAttach: row.can_attach,
    observedAt: row.observed_at,
  };
}

export async function resolveCatalogProductInput(
  workspaceId: string,
  platform: PlatformId,
  rawInput: string
): Promise<WorkspaceCatalogResolution> {
  const resolved = resolveProductInput(rawInput, platform);
  if (!resolved.ok || !resolved.productId) {
    return {
      ok: false,
      kind: resolved.kind,
      detectedPlatform: resolved.detectedPlatform,
      messageTh: resolved.messageTh,
      remediationTh: resolved.remediationTh,
    };
  }

  const db = await getDb();
  const product = await db.get<{
    id: string;
    external_product_id: string;
    title: string;
    shop_name: string;
    source: string;
    platform: PlatformId;
  }>(
    `SELECT id, external_product_id, title, shop_name, source, platform
     FROM products
     WHERE workspace_id = ? AND platform = ? AND external_product_id = ?
     LIMIT 1`,
    workspaceId,
    platform,
    resolved.productId
  );

  await recordUsage(workspaceId, { rowsRead: 1 });

  if (!product) {
    return {
      ok: false,
      kind: "not_found_in_scope",
      productId: resolved.productId,
      messageTh: `แยกรหัสสินค้า ${resolved.productId} ได้สำเร็จ แต่ไม่พบในบัญชีหรือรายการที่มีสิทธิ์ปัจจุบัน (ระบบจะไม่สร้างสินค้าปลอมขึ้นเอง)`,
      remediationTh:
        "เชื่อมต่อ API บัญชีที่มีสิทธิ์ค้นหารหัสนี้ หรือนำเข้าไฟล์ CSV ที่มีสิทธิ์เพื่อเพิ่มรายการสินค้า",
    };
  }

  return {
    ok: true,
    kind: "product_id",
    productId: product.external_product_id,
    productPk: product.id,
    title: product.title,
    shopName: product.shop_name,
    source: product.source,
    platform: product.platform,
    messageTh: `พบสินค้า "${product.title}" (${product.external_product_id})`,
  };
}
