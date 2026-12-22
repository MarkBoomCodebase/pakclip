import type { VisibilityState } from "@tanstack/react-table";
import type { PlatformId } from "@/lib/config";
import type { CatalogProductSummary } from "@/server/providers/types";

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
  | "videoSignal"
  | "stock"
  | "attach";

export const TOGGLEABLE_COLUMNS: ReadonlyArray<{
  id: ToggleableColumnId;
  labelTh: string;
}> = [
  { id: "category", labelTh: "หมวดหมู่" },
  { id: "price", labelTh: "ราคา" },
  { id: "commission", labelTh: "คอมฯ สุทธิ/ชิ้น" },
  { id: "videoSignal", labelTh: "ไอเดีย 3 วิแรก" },
  { id: "stock", labelTh: "สต๊อก" },
  { id: "attach", labelTh: "สถานะปัก" },
];

export const DEFAULT_COLUMN_VISIBILITY: VisibilityState = {
  shop: true,
  category: true,
  price: true,
  commission: true,
  stock: true,
  videoSignal: true,
  attach: true,
};

export interface ExplorerFilterState {
  queryInput: string;
  category: string;
  minPrice: string;
  maxPrice: string;
  minCommPct: string;
  minCommBaht: string;
  inStockOnly: boolean;
  attachableOnly: boolean;
  freeSampleOnly: boolean;
  sourceFilter: string;
  preset: string;
  sortBy: ExplorerSortBy;
}

export const DEFAULT_EXPLORER_FILTERS: ExplorerFilterState = {
  queryInput: "",
  category: "all",
  minPrice: "",
  maxPrice: "",
  minCommPct: "",
  minCommBaht: "",
  inStockOnly: false,
  attachableOnly: false,
  freeSampleOnly: false,
  sourceFilter: "",
  preset: "",
  sortBy: "est_commission_desc",
};

export interface SavedSearchItem {
  id: string;
  name: string;
  filters: Record<string, unknown>;
}

export interface UrlResolveResult {
  ok: boolean;
  messageTh: string;
  remediationTh?: string;
  productPk?: string;
  productId?: string;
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
  queryPlanSummary?: string;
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
    category: params.get("category") || "all",
    minPrice: params.get("minPrice") || "",
    maxPrice: params.get("maxPrice") || "",
    minCommPct: params.get("minCommPct") || "",
    minCommBaht: params.get("minCommBaht") || "",
    inStockOnly: params.get("inStock") === "1",
    attachableOnly: params.get("attach") === "1",
    freeSampleOnly: params.get("sample") === "1",
    sourceFilter: params.get("source") || "",
    preset: params.get("preset") || "",
    sortBy: parseExplorerSortBy(params.get("sort")),
  };
}

export function buildExplorerSearchParams(
  filters: ExplorerFilterState,
  debouncedQuery: string
): URLSearchParams {
  const params = new URLSearchParams();
  if (debouncedQuery) params.set("q", debouncedQuery);
  if (filters.category && filters.category !== "all") params.set("category", filters.category);
  if (filters.minPrice) params.set("minPrice", filters.minPrice);
  if (filters.maxPrice) params.set("maxPrice", filters.maxPrice);
  if (filters.minCommPct) params.set("minCommPct", filters.minCommPct);
  if (filters.minCommBaht) params.set("minCommBaht", filters.minCommBaht);
  if (filters.inStockOnly) params.set("inStock", "1");
  if (filters.attachableOnly) params.set("attach", "1");
  if (filters.freeSampleOnly) params.set("sample", "1");
  if (filters.sourceFilter) params.set("source", filters.sourceFilter);
  if (filters.preset) params.set("preset", filters.preset);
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
    category: String(raw.category || "all"),
    minPrice: String(raw.minPrice || ""),
    maxPrice: String(raw.maxPrice || ""),
    minCommPct: String(raw.minCommPct || ""),
    minCommBaht: String(raw.minCommBaht || ""),
    inStockOnly: Boolean(raw.inStockOnly),
    attachableOnly: Boolean(raw.attachableOnly),
    freeSampleOnly:
      raw.freeSampleOnly !== undefined ? Boolean(raw.freeSampleOnly) : prev.freeSampleOnly,
    sortBy: raw.sortBy ? parseExplorerSortBy(String(raw.sortBy)) : prev.sortBy,
  };
}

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
      label: `คอมฯ ≥ ฿${filters.minCommBaht}/ชิ้น`,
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
      label: "ปักตะกร้าได้",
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
      label: `แหล่ง: ${filters.sourceFilter}`,
      clear: () => onPatchFilters({ sourceFilter: "" }),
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
  query?: string;
  category?: string;
  minPriceBaht?: number;
  maxPriceBaht?: number;
  minCommissionPct?: number;
  minCommissionBaht?: number;
  inStockOnly?: boolean;
  attachableOnly?: boolean;
  freeSampleOnly?: boolean;
  source?: string;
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
  return {
    platform,
    query: debouncedQuery || undefined,
    category: filters.category === "all" ? undefined : filters.category,
    minPriceBaht: filters.minPrice ? Number(filters.minPrice) : undefined,
    maxPriceBaht: filters.maxPrice ? Number(filters.maxPrice) : undefined,
    minCommissionPct: filters.minCommPct ? Number(filters.minCommPct) : undefined,
    minCommissionBaht: filters.minCommBaht ? Number(filters.minCommBaht) : undefined,
    inStockOnly: filters.inStockOnly || undefined,
    attachableOnly: filters.attachableOnly || undefined,
    freeSampleOnly: filters.freeSampleOnly || undefined,
    source: filters.sourceFilter || undefined,
    preset: filters.preset || undefined,
    sortBy: filters.sortBy,
    cursor,
    limit: 100,
  };
}
