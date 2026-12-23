import type { PlatformId } from "@/lib/config";
import type { CapPolicy } from "@/lib/domain/commission";
import { buildCanonicalProductUrl, resolveProductInput } from "@/lib/domain/url-resolver";
import { explainQueryPlan, getDb, nowIso, recordUsage, type DbHandle } from "@/server/db/client";
import type {
  CatalogProductDTO,
  CatalogProductSummary,
  CatalogSearchParams,
  CatalogSearchResult,
  CatalogVariantDTO,
  ProvenanceMapDTO,
} from "@/server/providers/types";

/**
 * Cloudflare D1 caps bound parameters at 100 per SQL statement.
 * Keep IN (...) chunks at <= 80 parameters for safe headroom.
 */
export const D1_MAX_IN_PARAMS = 80;

/**
 * Exact per-SKU commission expression in SQLite/D1 matching computeVariantEstimatedCommissionSatang.
 * Never multiplies max(price) * max(rate) across different SKUs (T06).
 * Returns NULL when eligible_base_satang or commission_bps is missing or cap_policy is 'unknown'.
 */
const VARIANT_EST_COMM_SQL = `CASE
  WHEN v.eligible_base_satang IS NULL
    OR v.commission_bps IS NULL
    OR v.cap_policy = 'unknown'
    OR (v.cap_policy = 'capped' AND v.cap_satang IS NULL)
  THEN NULL
  WHEN v.cap_policy = 'capped'
  THEN MIN(
    CAST(ROUND((MAX(0, v.eligible_base_satang) * MAX(0, v.commission_bps)) / 10000.0) AS INTEGER),
    MAX(0, v.cap_satang)
  )
  ELSE CAST(ROUND((MAX(0, v.eligible_base_satang) * MAX(0, v.commission_bps)) / 10000.0) AS INTEGER)
END`;

const VARIANT_EFFECTIVE_PRICE_SQL = "COALESCE(v.list_price_satang, v.eligible_base_satang)";

export interface ProductFreshnessResult {
  found: boolean;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  stock: number | null;
  canAttach: "yes" | "no" | "unknown";
  observedAt: string;
}

export interface AmbiguousProductCandidate {
  productPk: string;
  externalProductId: string;
  platform: PlatformId;
  accountId: string;
  source: string;
  importMethod: string | null;
  title: string;
  shopName: string;
  observedAt: string;
}

export interface WorkspaceCatalogResolution {
  ok: boolean;
  kind:
    | "product_id"
    | "not_found_in_scope"
    | "ambiguous_in_scope"
    | "short_link_needs_full"
    | "wrong_platform"
    | "disallowed_domain"
    | "invalid_input";
  productId?: string;
  productPk?: string;
  accountId?: string;
  title?: string;
  shopName?: string;
  source?: string;
  platform?: PlatformId;
  detectedPlatform?: PlatformId;
  ambiguous?: boolean;
  candidates?: AmbiguousProductCandidate[];
  messageTh: string;
  remediationTh?: string;
}

export interface RecomputedProductSummary {
  productPk: string;
  variantCount: number;
  minPriceSatang: number | null;
  maxPriceSatang: number | null;
  minCommissionSatang: number | null;
  maxCommissionSatang: number | null;
  maxEstCommissionSatang: number | null;
  maxCommissionBps: number | null;
  totalStock: number | null;
  stockComplete: boolean;
  attachStatus: "yes" | "no" | "unknown";
  canAttach: "yes" | "no" | "unknown";
}

export interface LocalProductLookupParams {
  workspaceId: string;
  id: string;
  platform?: PlatformId;
  accountId?: string;
  source?: string;
  variantId?: string | null;
  skuId?: string | null;
}

export interface LocalProductLookupResult {
  ok: boolean;
  found: boolean;
  ambiguous: boolean;
  matchedBy?: "product_pk" | "external_product_id";
  product?: CatalogProductDTO;
  variants?: CatalogVariantDTO[];
  selectedVariant?: CatalogVariantDTO | null;
  matchedVariantId?: string | null;
  candidates?: AmbiguousProductCandidate[];
  messageTh?: string;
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

function parseJsonSafe<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Computes exact per-SKU commission in satang using ONLY that SKU's own eligible base,
 * commission rate (bps), and cap policy (T06). Preserves 0 as a real value; returns null
 * when required fields are missing or cap_policy is 'unknown'.
 */
export function computeVariantEstimatedCommissionSatang(variant: {
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  capPolicy: CapPolicy;
  capSatang: number | null;
}): number | null {
  if (
    variant.eligibleBaseSatang === null ||
    variant.eligibleBaseSatang === undefined ||
    !Number.isFinite(variant.eligibleBaseSatang) ||
    variant.commissionBps === null ||
    variant.commissionBps === undefined ||
    !Number.isFinite(variant.commissionBps)
  ) {
    return null;
  }
  if (variant.capPolicy === "unknown") {
    return null;
  }
  if (
    variant.capPolicy === "capped" &&
    (variant.capSatang === null || variant.capSatang === undefined || !Number.isFinite(variant.capSatang))
  ) {
    return null;
  }
  const base = Math.max(0, Math.round(variant.eligibleBaseSatang));
  const bps = Math.max(0, Math.round(variant.commissionBps));
  const raw = Math.round((base * bps) / 10_000);
  if (variant.capPolicy === "capped" && variant.capSatang !== null) {
    return Math.min(raw, Math.max(0, Math.round(variant.capSatang)));
  }
  return raw;
}

/**
 * Pure aggregator across ALL variants of a product:
 * - min/max price from each variant's listPriceSatang ?? eligibleBaseSatang
 * - min/max commission strictly from each SKU's own per-SKU commission (NEVER max(price)*max(rate) — T06!)
 * - totalStock is null whenever any variant has unknown (null) stock (incomplete stock)
 * - attachStatus = 'yes' if any SKU can attach, 'no' if all SKUs are 'no', else 'unknown'
 */
export function computeProductSummaryFromVariants(
  variants: ReadonlyArray<{
    listPriceSatang: number | null;
    eligibleBaseSatang: number | null;
    commissionBps: number | null;
    capPolicy: CapPolicy;
    capSatang: number | null;
    stock: number | null;
    canAttach: "yes" | "no" | "unknown";
  }>,
  productPk = ""
): RecomputedProductSummary {
  const prices: number[] = [];
  const commBpsList: number[] = [];
  const perSkuComms: number[] = [];

  for (const v of variants) {
    const effectivePrice = v.listPriceSatang ?? v.eligibleBaseSatang;
    if (effectivePrice !== null && Number.isFinite(effectivePrice)) {
      prices.push(Math.round(effectivePrice));
    }
    if (v.commissionBps !== null && Number.isFinite(v.commissionBps)) {
      commBpsList.push(Math.round(v.commissionBps));
    }
    const est = computeVariantEstimatedCommissionSatang(v);
    if (est !== null) {
      perSkuComms.push(est);
    }
  }

  const minPriceSatang = prices.length > 0 ? Math.min(...prices) : null;
  const maxPriceSatang = prices.length > 0 ? Math.max(...prices) : null;
  const maxCommissionBps = commBpsList.length > 0 ? Math.max(...commBpsList) : null;
  const minCommissionSatang = perSkuComms.length > 0 ? Math.min(...perSkuComms) : null;
  const maxCommissionSatang = perSkuComms.length > 0 ? Math.max(...perSkuComms) : null;

  const stockComplete = variants.length > 0 && variants.every((v) => v.stock !== null && Number.isFinite(v.stock));
  const totalStock = stockComplete
    ? variants.reduce((sum, v) => sum + Math.max(0, Math.round(v.stock!)), 0)
    : null;

  const attachStatus: "yes" | "no" | "unknown" =
    variants.length === 0
      ? "unknown"
      : variants.some((v) => v.canAttach === "yes")
        ? "yes"
        : variants.every((v) => v.canAttach === "no")
          ? "no"
          : "unknown";

  return {
    productPk,
    variantCount: variants.length,
    minPriceSatang,
    maxPriceSatang,
    minCommissionSatang,
    maxCommissionSatang,
    maxEstCommissionSatang: maxCommissionSatang,
    maxCommissionBps,
    totalStock,
    stockComplete,
    attachStatus,
    canAttach: attachStatus,
  };
}

/**
 * Recomputes and persists product summary columns from ALL variants belonging to `productPk`.
 * Call after importing/upserting any subset of SKUs so product-level min/max price,
 * per-SKU min/max commission (T06), total stock (null if incomplete), and attach status stay exact (T08).
 */
export async function recomputeProductSummaryFromVariants(
  db: DbHandle,
  productPk: string
): Promise<RecomputedProductSummary> {
  const rows = await db.all<Record<string, unknown>>(
    `SELECT list_price_satang, eligible_base_satang, commission_bps,
            cap_policy, cap_satang, stock, can_attach
     FROM variants
     WHERE product_pk = ?
     ORDER BY sku_id ASC`,
    productPk
  );

  const normalized = rows.map((r) => ({
    listPriceSatang: toNullableNumber(r.list_price_satang),
    eligibleBaseSatang: toNullableNumber(r.eligible_base_satang),
    commissionBps: toNullableNumber(r.commission_bps),
    capPolicy: ((r.cap_policy as CapPolicy) || "unknown") as CapPolicy,
    capSatang: toNullableNumber(r.cap_satang),
    stock: toNullableNumber(r.stock),
    canAttach: ((r.can_attach as "yes" | "no" | "unknown") || "unknown") as "yes" | "no" | "unknown",
  }));

  const summary = computeProductSummaryFromVariants(normalized, productPk);
  const ts = nowIso();

  await db.run(
    `UPDATE products
     SET min_price_satang = ?,
         max_price_satang = ?,
         min_commission_satang = ?,
         max_commission_satang = ?,
         max_est_commission_satang = ?,
         max_commission_bps = ?,
         total_stock = ?,
         attach_status = ?,
         updated_at = ?
     WHERE id = ?`,
    summary.minPriceSatang,
    summary.maxPriceSatang,
    summary.minCommissionSatang,
    summary.maxCommissionSatang,
    summary.maxEstCommissionSatang,
    summary.maxCommissionBps,
    summary.totalStock,
    summary.attachStatus,
    ts,
    productPk
  );

  return summary;
}

/**
 * Resolves the workspace's active account for a given platform.
 * Falls back to deterministic Free Local Mode account ID when no platform connection is active.
 */
export async function resolveActiveAccountId(
  workspaceId: string,
  platform: PlatformId
): Promise<string> {
  const db = await getDb();
  const activeConn = await db.get<{ external_account_id: string }>(
    `SELECT external_account_id
     FROM connections
     WHERE workspace_id = ? AND platform = ? AND status = 'active'
     ORDER BY CASE mode
       WHEN 'MANUAL_IMPORT' THEN 0
       WHEN 'DEMO' THEN 1
       WHEN 'SANDBOX' THEN 2
       ELSE 3
     END, created_at ASC
     LIMIT 1`,
    workspaceId,
    platform
  );
  if (activeConn?.external_account_id) {
    return String(activeConn.external_account_id);
  }
  return platform === "tiktok_shop" ? "manual_tt_account" : "manual_sp_account";
}

function mapVariantRow(vr: Record<string, unknown>): CatalogVariantDTO {
  const eligibleBaseSatang = toNullableNumber(vr.eligible_base_satang);
  const commissionBps = toNullableNumber(vr.commission_bps);
  const capPolicy = ((vr.cap_policy as CapPolicy) || "unknown") as CapPolicy;
  const capSatang = toNullableNumber(vr.cap_satang);

  return {
    id: String(vr.id),
    skuId: String(vr.sku_id),
    variantName: String(vr.variant_name),
    listPriceSatang: toNullableNumber(vr.list_price_satang),
    eligibleBaseSatang,
    commissionBps,
    capPolicy,
    capSatang,
    stock: toNullableNumber(vr.stock),
    canAttach: ((vr.can_attach as "yes" | "no" | "unknown") || "unknown") as "yes" | "no" | "unknown",
    isAuctionOnly: Boolean(vr.is_auction_only),
    provenance: parseJsonSafe<ProvenanceMapDTO>(vr.provenance_json),
    observedAt: vr.observed_at ? String(vr.observed_at) : null,
    isProductLevel: Boolean(vr.is_product_level),
    estimatedCommissionSatang: computeVariantEstimatedCommissionSatang({
      eligibleBaseSatang,
      commissionBps,
      capPolicy,
      capSatang,
    }),
  };
}

function mapProductRow(
  r: Record<string, unknown>,
  variants: CatalogVariantDTO[],
  matchedVariantId: string | null
): CatalogProductSummary {
  const skuSummary = variants.length > 0 ? computeProductSummaryFromVariants(variants, String(r.id)) : null;

  const dbMinComm = toNullableNumber(r.min_commission_satang);
  const dbMaxComm = toNullableNumber(r.max_commission_satang) ?? toNullableNumber(r.max_est_commission_satang);
  const minCommissionSatang = skuSummary ? skuSummary.minCommissionSatang : dbMinComm;
  const maxCommissionSatang = skuSummary ? skuSummary.maxCommissionSatang : dbMaxComm;

  const platform = r.platform as PlatformId;
  const source = String(r.source);
  const externalProductId = String(r.external_product_id);
  const shopId = String(r.shop_id);
  const imageMediaId = r.image_media_id ? String(r.image_media_id) : null;
  const imageUrl = imageMediaId ? `/api/products/images/${imageMediaId}` : null;
  const imageRightsNote = r.image_rights_note ? String(r.image_rights_note) : null;
  const canonicalUrl =
    source !== "DEMO" ? buildCanonicalProductUrl(platform, externalProductId, shopId) : null;

  return {
    id: String(r.id),
    externalProductId,
    platform,
    accountId: String(r.account_id),
    source,
    importMethod: r.import_method ? String(r.import_method) : null,
    shopId,
    shopName: String(r.shop_name),
    title: String(r.title),
    categoryL1: String(r.category_l1),
    categoryL2: r.category_l2 ? String(r.category_l2) : null,
    imageRights: String(r.image_rights),
    imageMediaId,
    imageUrl,
    imageRightsNote,
    sourceUrl: r.source_url ? String(r.source_url) : r.product_url ? String(r.product_url) : null,
    affiliateUrl: r.affiliate_url ? String(r.affiliate_url) : null,
    canonicalUrl,
    provenance: parseJsonSafe<ProvenanceMapDTO>(r.provenance_json),
    rating: toNullableNumber(r.rating),
    reviewCount: toNullableNumber(r.review_count),
    salesCountText: r.sales_count_text ? String(r.sales_count_text) : null,
    freeSampleAvailable:
      r.free_sample_available === null || r.free_sample_available === undefined
        ? null
        : Boolean(r.free_sample_available),
    listedAt: r.listed_at ? String(r.listed_at) : null,
    videoSales7d: toNullableNumber(r.video_sales_7d),
    liveSales7d: toNullableNumber(r.live_sales_7d),
    otherSales7d: toNullableNumber(r.other_sales_7d),
    growth7dBps: toNullableNumber(r.growth_7d_bps),
    promotingCreatorsCount: toNullableNumber(r.promoting_creators_count),
    minPriceSatang: toNullableNumber(r.min_price_satang),
    maxPriceSatang: toNullableNumber(r.max_price_satang),
    maxCommissionBps: toNullableNumber(r.max_commission_bps),
    minCommissionSatang,
    maxCommissionSatang,
    maxEstCommissionSatang: maxCommissionSatang,
    totalStock: toNullableNumber(r.total_stock),
    attachStatus: ((r.attach_status as "yes" | "no" | "unknown") || "unknown") as "yes" | "no" | "unknown",
    demoShotIdea: r.demo_shot_idea ? String(r.demo_shot_idea) : null,
    observedAt: String(r.observed_at),
    dataAsOf: String(r.data_as_of),
    matchedVariantId,
    hasMultipleSkus: variants.length > 1,
    variants,
  };
}

export async function loadVariantsByProductIds(
  productIds: string[],
  scope?: { workspaceId?: string; platform?: PlatformId; accountId?: string }
): Promise<Map<string, CatalogVariantDTO[]>> {
  const db = await getDb();
  const variantMap = new Map<string, CatalogVariantDTO[]>();
  if (productIds.length === 0) return variantMap;

  const extraClauses: string[] = [];
  const extraParams: unknown[] = [];
  if (scope?.workspaceId) {
    extraClauses.push("workspace_id = ?");
    extraParams.push(scope.workspaceId);
  }
  if (scope?.platform) {
    extraClauses.push("platform = ?");
    extraParams.push(scope.platform);
  }
  if (scope?.accountId) {
    extraClauses.push("account_id = ?");
    extraParams.push(scope.accountId);
  }
  const extraSql = extraClauses.length > 0 ? ` AND ${extraClauses.join(" AND ")}` : "";

  // Chunk IN (...) clauses to <= 80 params (+ <= 3 scope params = <= 83 <= 95 D1 cap)
  for (let i = 0; i < productIds.length; i += D1_MAX_IN_PARAMS) {
    const chunk = productIds.slice(i, i + D1_MAX_IN_PARAMS);
    const placeholders = chunk.map(() => "?").join(",");
    const variantRows = await db.all<Record<string, unknown>>(
      `SELECT id, product_pk, sku_id, variant_name, list_price_satang, eligible_base_satang,
              commission_bps, cap_policy, cap_satang, stock, can_attach, is_auction_only,
              provenance_json, observed_at, is_product_level
       FROM variants
       WHERE product_pk IN (${placeholders})${extraSql}
       ORDER BY sku_id ASC`,
      ...chunk,
      ...extraParams
    );

    for (const vr of variantRows) {
      const pk = String(vr.product_pk);
      const list = variantMap.get(pk) ?? [];
      list.push(mapVariantRow(vr));
      variantMap.set(pk, list);
    }
  }

  return variantMap;
}

function hasActiveVariantFilters(params: CatalogSearchParams): boolean {
  return (
    params.minPriceSatang !== undefined ||
    params.maxPriceSatang !== undefined ||
    params.minCommissionBps !== undefined ||
    params.maxCommissionBps !== undefined ||
    params.minCommissionSatang !== undefined ||
    Boolean(params.inStockOnly) ||
    Boolean(params.attachableOnly) ||
    Boolean(params.skuQuery && params.skuQuery.trim()) ||
    params.preset === "demo_3s" ||
    params.preset === "high_commission" ||
    params.preset === "budget_500"
  );
}

/**
 * Pure mirror of the SQL single-SKU EXISTS predicate used to compute `matchedVariantId` (T07).
 */
export function doesVariantMatchSearchFilters(
  variant: CatalogVariantDTO,
  params: CatalogSearchParams,
  productMatchesTextQuery = true
): boolean {
  const effectivePrice = variant.listPriceSatang ?? variant.eligibleBaseSatang;

  if (params.minPriceSatang !== undefined) {
    if (effectivePrice === null || effectivePrice < params.minPriceSatang) return false;
  }
  if (params.maxPriceSatang !== undefined) {
    if (effectivePrice === null || effectivePrice > params.maxPriceSatang) return false;
  }
  if (params.minCommissionBps !== undefined) {
    if (variant.commissionBps === null || variant.commissionBps < params.minCommissionBps) {
      return false;
    }
  }
  if (params.maxCommissionBps !== undefined) {
    if (variant.commissionBps === null || variant.commissionBps > params.maxCommissionBps) {
      return false;
    }
  }
  if (params.minCommissionSatang !== undefined) {
    const est =
      variant.estimatedCommissionSatang !== undefined
        ? variant.estimatedCommissionSatang
        : computeVariantEstimatedCommissionSatang(variant);
    if (est === null || est < params.minCommissionSatang) return false;
  }
  if (params.inStockOnly) {
    if (variant.stock === null || variant.stock <= 0) return false;
  }
  if (params.attachableOnly) {
    if (variant.canAttach !== "yes") return false;
  }
  if (params.skuQuery && params.skuQuery.trim()) {
    const sq = params.skuQuery.trim().toLowerCase();
    if (
      !variant.skuId.toLowerCase().includes(sq) &&
      !variant.variantName.toLowerCase().includes(sq)
    ) {
      return false;
    }
  }

  if (params.preset === "demo_3s" && variant.canAttach !== "yes") {
    return false;
  }
  if (params.preset === "high_commission") {
    const est =
      variant.estimatedCommissionSatang !== undefined
        ? variant.estimatedCommissionSatang
        : computeVariantEstimatedCommissionSatang(variant);
    if (est === null || est < 3000) return false;
  }
  if (params.preset === "budget_500") {
    if (effectivePrice === null || effectivePrice > 50000 || variant.canAttach !== "yes") {
      return false;
    }
  }

  if (params.query && params.query.trim() && !productMatchesTextQuery) {
    const q = params.query.trim().toLowerCase();
    if (
      !variant.skuId.toLowerCase().includes(q) &&
      !variant.variantName.toLowerCase().includes(q)
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Returns the exact variant ID that uniquely matched the active search filters,
 * or `null` when 0 or multiple variants match (NEVER blindly returns `variants[0]`
 * when another variant matched or when selection is ambiguous across multiple SKUs).
 */
export function resolveMatchedVariantId(
  product: { title: string; externalProductId: string; shopName: string },
  variants: CatalogVariantDTO[],
  params: CatalogSearchParams
): string | null {
  if (variants.length === 0) return null;

  const trimmedQuery = params.query?.trim() ?? "";
  const lowerQ = trimmedQuery.toLowerCase();
  const productMatchesTextQuery =
    !trimmedQuery ||
    product.title.toLowerCase().includes(lowerQ) ||
    product.externalProductId === trimmedQuery ||
    product.shopName.toLowerCase().includes(lowerQ);

  const matching = variants.filter((v) =>
    doesVariantMatchSearchFilters(v, params, productMatchesTextQuery)
  );

  if (matching.length === 1) {
    return matching[0].id;
  }
  return null;
}

export async function searchLocalCatalog(
  params: CatalogSearchParams
): Promise<CatalogSearchResult> {
  const db = await getDb();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
  const offset = params.cursor ? Math.max(0, parseInt(params.cursor, 10) || 0) : 0;

  let scopedAccountId: string | undefined;
  if (params.accountId === "active") {
    scopedAccountId = await resolveActiveAccountId(params.workspaceId, params.platform);
  } else if (params.accountId && params.accountId !== "all") {
    scopedAccountId = params.accountId;
  } else if (!params.accountId && params.defaultToActiveAccount) {
    scopedAccountId = await resolveActiveAccountId(params.workspaceId, params.platform);
  }

  const where: string[] = ["p.workspace_id = ?", "p.platform = ?"];
  const args: unknown[] = [params.workspaceId, params.platform];

  if (scopedAccountId) {
    where.push("p.account_id = ?");
    args.push(scopedAccountId);
  }
  if (params.source) {
    where.push("p.source = ?");
    args.push(params.source);
  }
  if (params.importMethod) {
    where.push("p.import_method = ?");
    args.push(params.importMethod);
  }
  if (params.category && params.category !== "all") {
    where.push("(p.category_l1 = ? OR p.category_l2 = ? OR p.category_l3 = ?)");
    args.push(params.category, params.category, params.category);
  }
  if (params.freeSampleOnly) {
    where.push("p.free_sample_available = 1");
  }

  // Product-level preset constraints
  if (params.preset === "demo_3s") {
    where.push("p.demo_shot_idea IS NOT NULL");
  } else if (params.preset === "faceless") {
    where.push(
      "p.category_l1 IN ('โต๊ะทำงาน', 'อุปกรณ์ถ่ายคลิป', 'ครัว', 'จัดบ้าน') AND p.demo_shot_idea IS NOT NULL"
    );
  } else if (params.preset === "has_sample") {
    where.push(
      "EXISTS (SELECT 1 FROM collection_items ci WHERE ci.product_pk = p.id AND ci.workspace_id = p.workspace_id AND ci.has_sample = 1)"
    );
  }

  // Build ONE unified single-SKU EXISTS clause for ALL variant-level filters (FIX T07!)
  // Keep `v.product_pk = p.id` as the sole join key inside EXISTS so SQLite/D1 ALWAYS uses
  // `idx_variants_product` / `idx_variants_product_filter` (O(N) instead of O(N^2) scope scan).
  // Outer `p` is strictly scoped by workspace_id + platform (+ account_id).
  const variantWhere: string[] = ["v.product_pk = p.id"];
  const variantArgs: unknown[] = [];
  if (params.minPriceSatang !== undefined) {
    variantWhere.push(`${VARIANT_EFFECTIVE_PRICE_SQL} IS NOT NULL AND ${VARIANT_EFFECTIVE_PRICE_SQL} >= ?`);
    variantArgs.push(params.minPriceSatang);
  }
  if (params.maxPriceSatang !== undefined) {
    variantWhere.push(`${VARIANT_EFFECTIVE_PRICE_SQL} IS NOT NULL AND ${VARIANT_EFFECTIVE_PRICE_SQL} <= ?`);
    variantArgs.push(params.maxPriceSatang);
  }
  if (params.minCommissionBps !== undefined) {
    variantWhere.push("v.commission_bps IS NOT NULL AND v.commission_bps >= ?");
    variantArgs.push(params.minCommissionBps);
  }
  if (params.maxCommissionBps !== undefined) {
    variantWhere.push("v.commission_bps IS NOT NULL AND v.commission_bps <= ?");
    variantArgs.push(params.maxCommissionBps);
  }
  if (params.minCommissionSatang !== undefined) {
    variantWhere.push(`(${VARIANT_EST_COMM_SQL}) IS NOT NULL AND (${VARIANT_EST_COMM_SQL}) >= ?`);
    variantArgs.push(params.minCommissionSatang);
  }
  if (params.inStockOnly) {
    variantWhere.push("v.stock IS NOT NULL AND v.stock > 0");
  }
  if (params.attachableOnly) {
    variantWhere.push("v.can_attach = 'yes'");
  }
  if (params.skuQuery && params.skuQuery.trim()) {
    const skuLike = `%${params.skuQuery.trim()}%`;
    variantWhere.push("(v.sku_id LIKE ? OR v.variant_name LIKE ?)");
    variantArgs.push(skuLike, skuLike);
  }
  if (params.preset === "demo_3s") {
    variantWhere.push("v.can_attach = 'yes'");
  } else if (params.preset === "high_commission") {
    variantWhere.push(`(${VARIANT_EST_COMM_SQL}) IS NOT NULL AND (${VARIANT_EST_COMM_SQL}) >= 3000`);
  } else if (params.preset === "budget_500") {
    variantWhere.push(
      `${VARIANT_EFFECTIVE_PRICE_SQL} IS NOT NULL AND ${VARIANT_EFFECTIVE_PRICE_SQL} <= 50000 AND v.can_attach = 'yes'`
    );
  }

  const variantFiltersActive = hasActiveVariantFilters(params);
  const trimmedQuery = params.query?.trim() ?? "";

  if (variantFiltersActive) {
    if (trimmedQuery) {
      const like = `%${trimmedQuery}%`;
      variantWhere.push(
        "(p.title LIKE ? OR p.external_product_id = ? OR p.shop_name LIKE ? OR v.sku_id LIKE ? OR v.variant_name LIKE ?)"
      );
      variantArgs.push(like, trimmedQuery, like, like, like);
    }
    where.push(`EXISTS (SELECT 1 FROM variants v WHERE ${variantWhere.join(" AND ")})`);
    args.push(...variantArgs);
  } else if (trimmedQuery) {
    const like = `%${trimmedQuery}%`;
    where.push(
      "(p.title LIKE ? OR p.external_product_id = ? OR p.shop_name LIKE ? OR EXISTS (SELECT 1 FROM variants v WHERE v.product_pk = p.id AND (v.sku_id LIKE ? OR v.variant_name LIKE ?)))"
    );
    args.push(like, trimmedQuery, like, like, like);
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
  const variantMap = await loadVariantsByProductIds(productIds, {
    workspaceId: params.workspaceId,
    platform: params.platform,
    accountId: scopedAccountId,
  });

  await recordUsage(params.workspaceId, { rowsRead: Math.max(rows.length, 1) + productIds.length });

  const items: CatalogProductSummary[] = rows.map((r) => {
    const variants = variantMap.get(String(r.id)) ?? [];
    const matchedVariantId = resolveMatchedVariantId(
      {
        title: String(r.title),
        externalProductId: String(r.external_product_id),
        shopName: String(r.shop_name),
      },
      variants,
      params
    );
    return mapProductRow(r, variants, matchedVariantId);
  });

  const uniqueSources = new Set(items.map((i) => i.source));
  const scopeLabelTh =
    params.source === "MANUAL_IMPORT" ||
    (uniqueSources.size === 1 && uniqueSources.has("MANUAL_IMPORT"))
      ? "สินค้าของฉัน (นำเข้าบนเครื่อง — Manual Import)"
      : params.source === "LIVE"
        ? "สินค้าที่เปิด Affiliate ในบัญชีนี้ (Live)"
        : uniqueSources.has("MANUAL_IMPORT") && uniqueSources.has("DEMO")
          ? "ข้อมูลจำลอง (Demo) + สินค้าของฉัน (แยกตามแหล่งในแต่ละแถว)"
          : "ข้อมูลจำลอง (Demo — ไม่ใช่ข้อมูลตลาดจริง)";

  const nextOffset = offset + items.length;
  return {
    items,
    totalCount,
    nextCursor: nextOffset < totalCount ? String(nextOffset) : null,
    scopeLabelTh,
    isPartialPageFilter: false,
    activeAccountId: scopedAccountId ?? null,
    queryPlanSummary: planSummary,
  };
}

/**
 * Strict scoped single-product lookup (T15):
 * 1. Matches internal `productPk` (products.id) FIRST within `workspaceId (+ platform + accountId)`.
 * 2. Only falls back to `external_product_id` when unambiguous within that exact scope.
 *    If multiple accounts or sources share the same external_product_id, returns `ambiguous: true`
 *    with candidate list instead of silently guessing with LIMIT 1!
 */
export async function getLocalProductById(
  params: LocalProductLookupParams
): Promise<LocalProductLookupResult> {
  const db = await getDb();
  const id = params.id.trim();
  if (!id) {
    return {
      ok: false,
      found: false,
      ambiguous: false,
      messageTh: "กรุณาระบุรหัสสินค้า",
    };
  }

  const pkWhere: string[] = ["workspace_id = ?", "id = ?"];
  const pkArgs: unknown[] = [params.workspaceId, id];
  if (params.platform) {
    pkWhere.push("platform = ?");
    pkArgs.push(params.platform);
  }
  if (params.accountId && params.accountId !== "all") {
    pkWhere.push("account_id = ?");
    pkArgs.push(params.accountId);
  }

  const byPk = await db.get<Record<string, unknown>>(
    `SELECT * FROM products WHERE ${pkWhere.join(" AND ")}`,
    ...pkArgs
  );

  let row: Record<string, unknown> | undefined = byPk;
  let matchedBy: "product_pk" | "external_product_id" = "product_pk";

  if (!row) {
    const extWhere: string[] = ["workspace_id = ?", "external_product_id = ?"];
    const extArgs: unknown[] = [params.workspaceId, id];
    if (params.platform) {
      extWhere.push("platform = ?");
      extArgs.push(params.platform);
    }
    if (params.accountId && params.accountId !== "all") {
      extWhere.push("account_id = ?");
      extArgs.push(params.accountId);
    }
    if (params.source) {
      extWhere.push("source = ?");
      extArgs.push(params.source);
    }

    // Never LIMIT 1 across accounts or sources! Fetch up to 10 to detect ambiguity cleanly.
    const matches = await db.all<Record<string, unknown>>(
      `SELECT * FROM products WHERE ${extWhere.join(" AND ")} ORDER BY updated_at DESC LIMIT 10`,
      ...extArgs
    );

    if (matches.length === 0) {
      return {
        ok: false,
        found: false,
        ambiguous: false,
        messageTh: "ไม่พบสินค้านี้ในพื้นที่แพลตฟอร์มและบัญชีปัจจุบัน",
      };
    }

    if (matches.length > 1) {
      const candidates: AmbiguousProductCandidate[] = matches.map((m) => ({
        productPk: String(m.id),
        externalProductId: String(m.external_product_id),
        platform: m.platform as PlatformId,
        accountId: String(m.account_id),
        source: String(m.source),
        importMethod: m.import_method ? String(m.import_method) : null,
        title: String(m.title),
        shopName: String(m.shop_name),
        observedAt: String(m.observed_at),
      }));
      return {
        ok: false,
        found: false,
        ambiguous: true,
        candidates,
        messageTh: `พบรหัสสินค้า ${id} มากกว่า 1 รายการในขอบเขตนี้ (${matches.length} รายการข้ามบัญชีหรือแหล่งข้อมูล) กรุณาเลือกรายการด้วยรหัสภายใน (productPk) หรือระบุบัญชีให้ชัดเจน`,
      };
    }

    row = matches[0];
    matchedBy = "external_product_id";
  }

  const pk = String(row.id);
  const variantMap = await loadVariantsByProductIds([pk], {
    workspaceId: params.workspaceId,
    platform: row.platform as PlatformId,
    accountId: String(row.account_id),
  });
  const variants = variantMap.get(pk) ?? [];

  let selectedVariant: CatalogVariantDTO | null = null;
  if (params.variantId) {
    selectedVariant = variants.find((v) => v.id === params.variantId) ?? null;
  } else if (params.skuId) {
    selectedVariant = variants.find((v) => v.skuId === params.skuId) ?? null;
  } else if (variants.length === 1) {
    selectedVariant = variants[0];
  }

  const matchedVariantId = selectedVariant ? selectedVariant.id : null;
  const product = mapProductRow(row, variants, matchedVariantId);

  return {
    ok: true,
    found: true,
    ambiguous: false,
    matchedBy,
    product,
    variants,
    selectedVariant,
    matchedVariantId,
  };
}

export async function verifyLocalProductFreshness(
  workspaceId: string,
  platform: PlatformId,
  externalProductId: string,
  skuId?: string | null,
  accountId?: string,
  productPk?: string
): Promise<ProductFreshnessResult> {
  const db = await getDb();
  const normalizedSku = skuId ?? null;

  const where: string[] = ["p.workspace_id = ?", "p.platform = ?"];
  const args: unknown[] = [workspaceId, platform];

  if (productPk) {
    where.push("p.id = ?");
    args.push(productPk);
  } else {
    where.push("p.external_product_id = ?");
    args.push(externalProductId);
  }
  if (accountId && accountId !== "all") {
    where.push("p.account_id = ?");
    args.push(accountId);
  }

  where.push("v.workspace_id = p.workspace_id");
  where.push("(? IS NULL OR v.sku_id = ?)");
  args.push(normalizedSku, normalizedSku);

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
     WHERE ${where.join(" AND ")}
     ORDER BY p.updated_at DESC, v.sku_id ASC
     LIMIT 1`,
    ...args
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
  rawInput: string,
  options?: { accountId?: string; source?: string }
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
  const where: string[] = [
    "workspace_id = ?",
    "platform = ?",
    "external_product_id = ?",
  ];
  const args: unknown[] = [workspaceId, platform, resolved.productId];

  if (options?.accountId && options.accountId !== "all") {
    where.push("account_id = ?");
    args.push(options.accountId);
  }
  if (options?.source) {
    where.push("source = ?");
    args.push(options.source);
  }

  const matches = await db.all<{
    id: string;
    external_product_id: string;
    account_id: string;
    title: string;
    shop_name: string;
    source: string;
    import_method: string | null;
    platform: PlatformId;
    observed_at: string;
  }>(
    `SELECT id, external_product_id, account_id, title, shop_name, source, import_method, platform, observed_at
     FROM products
     WHERE ${where.join(" AND ")}
     ORDER BY updated_at DESC
     LIMIT 10`,
    ...args
  );

  await recordUsage(workspaceId, { rowsRead: Math.max(matches.length, 1) });

  if (matches.length === 0) {
    return {
      ok: false,
      kind: "not_found_in_scope",
      productId: resolved.productId,
      messageTh: `แยกรหัสสินค้า ${resolved.productId} ได้สำเร็จ แต่ยังไม่พบในคลังของบัญชีปัจจุบัน (ระบบจะไม่สร้างสินค้าปลอมขึ้นเอง)`,
      remediationTh:
        "กด \"เพิ่มสินค้า\" แล้วนำเข้าผ่านแท็บ ลิงก์ / กรอกเอง, รูปแคป หรือ ไฟล์ / วางตาราง เพื่อเก็บเข้าคลังในเครื่อง",
    };
  }

  if (matches.length > 1) {
    const candidates: AmbiguousProductCandidate[] = matches.map((m) => ({
      productPk: m.id,
      externalProductId: m.external_product_id,
      platform: m.platform,
      accountId: m.account_id,
      source: m.source,
      importMethod: m.import_method,
      title: m.title,
      shopName: m.shop_name,
      observedAt: m.observed_at,
    }));
    return {
      ok: false,
      kind: "ambiguous_in_scope",
      productId: resolved.productId,
      ambiguous: true,
      candidates,
      messageTh: `พบรหัสสินค้า ${resolved.productId} หลายรายการในขอบเขตนี้ (${matches.length} รายการข้ามบัญชีหรือแหล่งข้อมูล) กรุณาเลือกรายการที่ต้องการ`,
      remediationTh: "เลือกบัญชีหรือรายการจากรายชื่อที่ตรงกับรหัสนี้",
    };
  }

  const product = matches[0];
  return {
    ok: true,
    kind: "product_id",
    productId: product.external_product_id,
    productPk: product.id,
    accountId: product.account_id,
    title: product.title,
    shopName: product.shop_name,
    source: product.source,
    platform: product.platform,
    messageTh: `พบสินค้า "${product.title}" (${product.external_product_id})`,
  };
}
