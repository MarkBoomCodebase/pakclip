import type { VisibilityState } from "@tanstack/react-table";
import type { PlatformId } from "@/lib/config";
import { getSafeExternalProductUrl } from "@/lib/domain/url-resolver";
import type { CatalogProductSummary, CatalogVariantDTO } from "@/server/providers/types";

export interface ExplorerProductDto extends CatalogProductSummary {
  imageMediaId?: string | null;
  imageUrl?: string | null;
  canonicalUrl?: string | null;
}

export const EXPLORER_CATEGORIES = [
  "all",
  "โต๊ะทำงาน",
  "อุปกรณ์ถ่ายคลิป",
  "ครัว",
  "เดินทาง",
  "จัดบ้าน",
] as const;

export type ExplorerSortBy =
  | "est_commission_desc"
  | "commission_pct_desc"
  | "price_asc"
  | "price_desc"
  | "updated_desc";

export type ExplorerViewMode = "table" | "cards";
export type TableDensity = "comfortable" | "compact";

export type ToggleableColumnId =
  | "category"
  | "price"
  | "commission"
  | "salesRating"
  | "videoSignal"
  | "stock"
  | "attach";

export const TOGGLEABLE_COLUMNS: ReadonlyArray<{
  id: ToggleableColumnId;
  labelTh: string;
}> = [
  { id: "price", labelTh: "ราคา" },
  { id: "commission", labelTh: "คอมฯ โดยประมาณ" },
  { id: "attach", labelTh: "สถานะปัก" },
  { id: "category", labelTh: "หมวดหมู่ & SKU" },
  { id: "stock", labelTh: "สต๊อก" },
  { id: "salesRating", labelTh: "ยอดขาย / คะแนน (เมื่อมีข้อมูล)" },
  { id: "videoSignal", labelTh: "ไอเดีย 3 วิแรก" },
];

// Clean scannable default columns per Spec §09:
// รูป+ชื่อ+ร้าน | ราคา | คอมฯ โดยประมาณ | สถานะปัก | การทำงาน (+ optional columns)
export const DEFAULT_COLUMN_VISIBILITY: VisibilityState = {
  price: true,
  commission: true,
  attach: true,
  category: false,
  stock: true,
  salesRating: false,
  videoSignal: false,
};

export interface ExplorerAccountOption {
  accountId: string;
  displayName: string;
  mode: string;
  status: string;
}

export interface ExplorerFilterState {
  queryInput: string;
  skuQuery: string;
  category: string;
  minPrice: string;
  maxPrice: string;
  minCommPct: string;
  minCommBaht: string;
  inStockOnly: boolean;
  attachableOnly: boolean;
  freeSampleOnly: boolean;
  sourceFilter: string;
  importMethod: string;
  preset: string;
  sortBy: ExplorerSortBy;
  accountId: string;
}

export const DEFAULT_EXPLORER_FILTERS: ExplorerFilterState = {
  queryInput: "",
  skuQuery: "",
  category: "all",
  minPrice: "",
  maxPrice: "",
  minCommPct: "",
  minCommBaht: "",
  inStockOnly: false,
  attachableOnly: false,
  freeSampleOnly: false,
  sourceFilter: "",
  importMethod: "",
  preset: "",
  sortBy: "est_commission_desc",
  accountId: "",
};

export interface SavedSearchItem {
  id: string;
  name: string;
  filters: Record<string, unknown>;
}

export interface UrlResolveLocalMatch {
  productPk: string;
  externalProductId: string;
  title: string;
  shopName: string;
  source: string;
  importMethod?: string | null;
  observedAt?: string | null;
  accountId?: string | null;
  imageMediaId?: string | null;
  imageUrl?: string | null;
  canonicalUrl?: string | null;
}

export interface UrlResolveResult {
  ok: boolean;
  foundInCatalog?: boolean;
  kind?: string;
  detectedPlatform?: PlatformId;
  messageTh: string;
  remediationTh?: string;
  productPk?: string;
  productId?: string;
  shopId?: string | null;
  cleanProductUrl?: string | null;
  isSafeExternalUrl?: boolean;
  localMatches?: UrlResolveLocalMatch[];
}

export interface ActiveFilterChip {
  label: string;
  clear: () => void;
}

export interface CatalogSearchResponse {
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  scopeLabelTh: string;
  isPartialPageFilter?: boolean;
  activeAccountId?: string | null;
  queryPlanSummary?: string;
}

export type ExplorerRetryAction =
  | { kind: "load_more" }
  | {
      kind: "create_brief";
      product: CatalogProductSummary;
      variant: CatalogVariantDTO | null;
      options?: { fixedCostSatang?: number; variableCostSatang?: number; targetOrders?: number };
    }
  | {
      kind: "batch_save";
      productPks: string[];
      singleVariant?: CatalogVariantDTO | null;
    };

export interface ExplorerActionError {
  messageTh: string;
  retryAction?: ExplorerRetryAction;
}

const VALID_SORT_VALUES: ReadonlySet<string> = new Set<ExplorerSortBy>([
  "est_commission_desc",
  "commission_pct_desc",
  "price_asc",
  "price_desc",
  "updated_desc",
]);

export function parseExplorerSortBy(value: string | null | undefined): ExplorerSortBy {
  if (value && VALID_SORT_VALUES.has(value)) {
    return value as ExplorerSortBy;
  }
  return "est_commission_desc";
}

export function readFiltersFromSearchParams(params: {
  get: (key: string) => string | null;
}): ExplorerFilterState {
  return {
    queryInput: params.get("q") || "",
    skuQuery: params.get("sku") || "",
    category: params.get("category") || "all",
    minPrice: params.get("minPrice") || "",
    maxPrice: params.get("maxPrice") || "",
    minCommPct: params.get("minCommPct") || "",
    minCommBaht: params.get("minCommBaht") || "",
    inStockOnly: params.get("inStock") === "1",
    attachableOnly: params.get("attach") === "1",
    freeSampleOnly: params.get("sample") === "1",
    sourceFilter: params.get("source") || "",
    importMethod: params.get("method") || "",
    preset: params.get("preset") || "",
    sortBy: parseExplorerSortBy(params.get("sort")),
    accountId: params.get("accountId") || "",
  };
}

export function buildExplorerSearchParams(
  filters: ExplorerFilterState,
  debouncedQuery: string
): URLSearchParams {
  const params = new URLSearchParams();
  if (debouncedQuery) params.set("q", debouncedQuery);
  if (filters.skuQuery) params.set("sku", filters.skuQuery);
  if (filters.category && filters.category !== "all") params.set("category", filters.category);
  if (filters.minPrice) params.set("minPrice", filters.minPrice);
  if (filters.maxPrice) params.set("maxPrice", filters.maxPrice);
  if (filters.minCommPct) params.set("minCommPct", filters.minCommPct);
  if (filters.minCommBaht) params.set("minCommBaht", filters.minCommBaht);
  if (filters.inStockOnly) params.set("inStock", "1");
  if (filters.attachableOnly) params.set("attach", "1");
  if (filters.freeSampleOnly) params.set("sample", "1");
  if (filters.sourceFilter) params.set("source", filters.sourceFilter);
  if (filters.importMethod) params.set("method", filters.importMethod);
  if (filters.preset) params.set("preset", filters.preset);
  if (filters.accountId) params.set("accountId", filters.accountId);
  if (filters.sortBy !== "est_commission_desc") params.set("sort", filters.sortBy);
  return params;
}

export function filtersFromSavedSearch(
  prev: ExplorerFilterState,
  raw: Record<string, unknown>
): ExplorerFilterState {
  return {
    ...prev,
    queryInput: String(raw.queryInput || ""),
    skuQuery: String(raw.skuQuery || ""),
    category: String(raw.category || "all"),
    minPrice: String(raw.minPrice || ""),
    maxPrice: String(raw.maxPrice || ""),
    minCommPct: String(raw.minCommPct || ""),
    minCommBaht: String(raw.minCommBaht || ""),
    inStockOnly: Boolean(raw.inStockOnly),
    attachableOnly: Boolean(raw.attachableOnly),
    freeSampleOnly:
      raw.freeSampleOnly !== undefined ? Boolean(raw.freeSampleOnly) : prev.freeSampleOnly,
    sourceFilter: String(raw.sourceFilter || ""),
    importMethod: String(raw.importMethod || ""),
    sortBy: raw.sortBy ? parseExplorerSortBy(String(raw.sortBy)) : prev.sortBy,
  };
}

const IMPORT_METHOD_LABELS_TH: Record<string, string> = {
  file: "ไฟล์",
  screenshot: "รูปแคป",
  link: "ลิงก์",
  manual: "กรอกเอง",
};

export function buildActiveFilterChips(
  filters: ExplorerFilterState,
  debouncedQuery: string,
  onPatchFilters: (patch: Partial<ExplorerFilterState>) => void,
  onClearQuery: () => void
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  if (debouncedQuery) {
    chips.push({ label: `ค้นหา: "${debouncedQuery}"`, clear: onClearQuery });
  }
  if (filters.skuQuery) {
    chips.push({
      label: `SKU: ${filters.skuQuery}`,
      clear: () => onPatchFilters({ skuQuery: "" }),
    });
  }
  if (filters.category !== "all") {
    chips.push({
      label: `หมวด: ${filters.category}`,
      clear: () => onPatchFilters({ category: "all" }),
    });
  }
  if (filters.minPrice) {
    chips.push({
      label: `ราคา ≥ ฿${filters.minPrice}`,
      clear: () => onPatchFilters({ minPrice: "" }),
    });
  }
  if (filters.maxPrice) {
    chips.push({
      label: `ราคา ≤ ฿${filters.maxPrice}`,
      clear: () => onPatchFilters({ maxPrice: "" }),
    });
  }
  if (filters.minCommPct) {
    chips.push({
      label: `คอมฯ ≥ ${filters.minCommPct}%`,
      clear: () => onPatchFilters({ minCommPct: "" }),
    });
  }
  if (filters.minCommBaht) {
    chips.push({
      label: `คอมฯ ≥ ฿${filters.minCommBaht}/ออเดอร์`,
      clear: () => onPatchFilters({ minCommBaht: "" }),
    });
  }
  if (filters.inStockOnly) {
    chips.push({
      label: "มีสต๊อกพร้อม",
      clear: () => onPatchFilters({ inStockOnly: false }),
    });
  }
  if (filters.attachableOnly) {
    chips.push({
      label: "ผู้ใช้ระบุว่าปักได้",
      clear: () => onPatchFilters({ attachableOnly: false }),
    });
  }
  if (filters.freeSampleOnly) {
    chips.push({
      label: "มีตัวอย่างฟรี",
      clear: () => onPatchFilters({ freeSampleOnly: false }),
    });
  }
  if (filters.sourceFilter) {
    chips.push({
      label: `แหล่ง: ${filters.sourceFilter === "DEMO" ? "จำลอง (DEMO)" : "ข้อมูลที่ผู้ใช้นำเข้า"}`,
      clear: () => onPatchFilters({ sourceFilter: "" }),
    });
  }
  if (filters.importMethod) {
    chips.push({
      label: `วิธีนำเข้า: ${IMPORT_METHOD_LABELS_TH[filters.importMethod] || filters.importMethod}`,
      clear: () => onPatchFilters({ importMethod: "" }),
    });
  }
  if (filters.preset) {
    chips.push({
      label: `ชุดด่วน: ${filters.preset}`,
      clear: () => onPatchFilters({ preset: "" }),
    });
  }
  return chips;
}

export interface CatalogSearchPayload {
  platform: PlatformId;
  accountId?: string;
  query?: string;
  skuQuery?: string;
  category?: string;
  minPriceBaht?: number;
  maxPriceBaht?: number;
  minCommissionPct?: number;
  minCommissionBaht?: number;
  inStockOnly?: boolean;
  attachableOnly?: boolean;
  freeSampleOnly?: boolean;
  source?: string;
  importMethod?: string;
  preset?: string;
  sortBy: ExplorerSortBy;
  cursor?: string;
  limit: number;
}

export function buildCatalogSearchPayload(
  platform: PlatformId,
  filters: Omit<ExplorerFilterState, "queryInput">,
  debouncedQuery: string,
  cursor?: string
): CatalogSearchPayload {
  const minP = filters.minPrice.trim() !== "" ? Number(filters.minPrice) : undefined;
  const maxP = filters.maxPrice.trim() !== "" ? Number(filters.maxPrice) : undefined;
  const minPct = filters.minCommPct.trim() !== "" ? Number(filters.minCommPct) : undefined;
  const minBaht = filters.minCommBaht.trim() !== "" ? Number(filters.minCommBaht) : undefined;

  return {
    platform,
    accountId: filters.accountId || undefined,
    query: debouncedQuery || undefined,
    skuQuery: filters.skuQuery.trim() || undefined,
    category: filters.category === "all" ? undefined : filters.category,
    minPriceBaht: minP !== undefined && Number.isFinite(minP) && minP >= 0 ? minP : undefined,
    maxPriceBaht: maxP !== undefined && Number.isFinite(maxP) && maxP >= 0 ? maxP : undefined,
    minCommissionPct:
      minPct !== undefined && Number.isFinite(minPct) && minPct >= 0 && minPct <= 100
        ? minPct
        : undefined,
    minCommissionBaht:
      minBaht !== undefined && Number.isFinite(minBaht) && minBaht >= 0 ? minBaht : undefined,
    inStockOnly: filters.inStockOnly || undefined,
    attachableOnly: filters.attachableOnly || undefined,
    freeSampleOnly: filters.freeSampleOnly || undefined,
    source: filters.sourceFilter || undefined,
    importMethod: filters.importMethod || undefined,
    preset: filters.preset || undefined,
    sortBy: filters.sortBy,
    cursor,
    limit: 100,
  };
}

/**
 * Resolves the unambiguous variant for a product row (T07):
 * - Uses `matchedVariantId` returned by the single-EXISTS SQL query first.
 * - Uses the sole variant if only 1 SKU exists.
 * - Returns `null` when multiple SKUs exist and none was unambiguously matched (NEVER blindly picks `variants[0]`!).
 */
export function resolveUnambiguousVariant(
  product: CatalogProductSummary
): CatalogVariantDTO | null {
  if (product.matchedVariantId) {
    const matched = product.variants.find((v) => v.id === product.matchedVariantId);
    if (matched) return matched;
  }
  if (product.variants.length === 1) {
    return product.variants[0];
  }
  return null;
}

/**
 * Internal PK detail route builder (Spec §07 & §09):
 * Always links using internal `product.id` (PK) + `?variantId=` when unambiguously matched.
 */
export function buildProductDetailUrl(
  platform: PlatformId,
  product: CatalogProductSummary
): string {
  const base = `/${platform}/products/${encodeURIComponent(product.id)}`;
  const preferred = resolveUnambiguousVariant(product);
  if (preferred) {
    return `${base}?variantId=${encodeURIComponent(preferred.id)}`;
  }
  return base;
}

export function getExplorerSessionKey(platform: PlatformId, accountId: string): string {
  return `pakclip_explorer_v2_${platform}_${accountId || "default"}`;
}

/**
 * Resolves allowlist-validated external links for a product row/card/compare item.
 * Never fabricates links for DEMO items; falls back to `canonicalUrl` only for non-DEMO items.
 */
export function resolveProductExternalLinks(
  platform: PlatformId,
  product: {
    source?: string | null;
    sourceUrl?: string | null;
    canonicalUrl?: string | null;
    affiliateUrl?: string | null;
  }
): {
  primaryUrl: string | null;
  isCanonicalFallback: boolean;
  affiliateUrl: string | null;
} {
  const safeSource = getSafeExternalProductUrl(product.sourceUrl, platform);
  const safeCanonical =
    product.source !== "DEMO"
      ? getSafeExternalProductUrl(product.canonicalUrl, platform)
      : null;
  const safeAffiliate = getSafeExternalProductUrl(product.affiliateUrl, platform);
  return {
    primaryUrl: safeSource ?? safeCanonical,
    isCanonicalFallback: !safeSource && Boolean(safeCanonical),
    affiliateUrl: safeAffiliate,
  };
}
