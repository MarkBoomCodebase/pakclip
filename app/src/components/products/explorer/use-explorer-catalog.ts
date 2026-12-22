"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { PlatformId } from "@/lib/config";
import type { CatalogProductSummary } from "@/server/providers/types";
import {
  DEFAULT_EXPLORER_FILTERS,
  buildActiveFilterChips,
  buildCatalogSearchPayload,
  buildExplorerSearchParams,
  filtersFromSavedSearch,
  readFiltersFromSearchParams,
  type CatalogSearchResponse,
  type ExplorerFilterState,
  type SavedSearchItem,
} from "./types";

interface CatalogFetchState {
  settledKey: string | null;
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  scopeLabelTh: string;
  queryPlanSummary?: string;
  errorTh: string | null;
}

const INITIAL_CATALOG_STATE: CatalogFetchState = {
  settledKey: null,
  items: [],
  totalCount: 0,
  nextCursor: null,
  scopeLabelTh: "ข้อมูลจำลอง (Demo)",
  queryPlanSummary: undefined,
  errorTh: null,
};

export function useExplorerCatalog(platform: PlatformId) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [filters, setFilters] = useState<ExplorerFilterState>(() =>
    readFiltersFromSearchParams(searchParams)
  );
  const [debouncedQuery, setDebouncedQuery] = useState(() => searchParams.get("q") || "");
  const [refreshTick, setRefreshTick] = useState(0);
  const [catalog, setCatalog] = useState<CatalogFetchState>(INITIAL_CATALOG_STATE);
  const [loadingMore, setLoadingMore] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [savedSearches, setSavedSearches] = useState<SavedSearchItem[]>([]);
  const [creatingBriefFor, setCreatingBriefFor] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    queryInput,
    category,
    minPrice,
    maxPrice,
    minCommPct,
    minCommBaht,
    inStockOnly,
    attachableOnly,
    freeSampleOnly,
    sourceFilter,
    preset,
    sortBy,
  } = filters;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Debounce search input ~300ms
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(queryInput), 300);
    return () => clearTimeout(timer);
  }, [queryInput]);

  // Sync filters to URL (never puts tokens or secrets in URL)
  useEffect(() => {
    const params = buildExplorerSearchParams(
      {
        queryInput: debouncedQuery,
        category,
        minPrice,
        maxPrice,
        minCommPct,
        minCommBaht,
        inStockOnly,
        attachableOnly,
        freeSampleOnly,
        sourceFilter,
        preset,
        sortBy,
      },
      debouncedQuery
    );
    const qs = params.toString();
    router.replace(qs ? `/${platform}/products?${qs}` : `/${platform}/products`, { scroll: false });
  }, [
    platform,
    debouncedQuery,
    category,
    minPrice,
    maxPrice,
    minCommPct,
    minCommBaht,
    inStockOnly,
    attachableOnly,
    freeSampleOnly,
    sourceFilter,
    preset,
    sortBy,
    router,
  ]);

  const loadSavedSearches = useCallback(() => {
    fetch(`/api/saved-searches?platform=${platform}`)
      .then((r) => r.json() as Promise<{ savedSearches?: SavedSearchItem[] }>)
      .then((d) => setSavedSearches(d.savedSearches || []))
      .catch(() => {});
  }, [platform]);

  useEffect(() => {
    loadSavedSearches();
  }, [loadSavedSearches]);

  const searchPayload = useMemo(
    () =>
      buildCatalogSearchPayload(
        platform,
        {
          category,
          minPrice,
          maxPrice,
          minCommPct,
          minCommBaht,
          inStockOnly,
          attachableOnly,
          freeSampleOnly,
          sourceFilter,
          preset,
          sortBy,
        },
        debouncedQuery
      ),
    [
      platform,
      debouncedQuery,
      category,
      minPrice,
      maxPrice,
      minCommPct,
      minCommBaht,
      inStockOnly,
      attachableOnly,
      freeSampleOnly,
      sourceFilter,
      preset,
      sortBy,
    ]
  );

  const requestKey = useMemo(
    () => JSON.stringify({ searchPayload, refreshTick }),
    [searchPayload, refreshTick]
  );

  // Execute search with strict AbortController cancellation (Test Case #03)
  useEffect(() => {
    const ctrl = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ctrl;

    (async () => {
      try {
        const res = await fetch("/api/catalog/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify(searchPayload),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { messageTh?: string };
          if (ctrl.signal.aborted) return;
          setSelectedIds(new Set());
          setCatalog((prev) => ({
            ...prev,
            settledKey: requestKey,
            errorTh: err.messageTh || "โหลดรายการสินค้าไม่สำเร็จ",
          }));
          return;
        }
        const data = (await res.json()) as CatalogSearchResponse;
        if (ctrl.signal.aborted) return;
        setSelectedIds(new Set());
        setCatalog({
          settledKey: requestKey,
          items: data.items,
          totalCount: data.totalCount,
          nextCursor: data.nextCursor,
          scopeLabelTh: data.scopeLabelTh,
          queryPlanSummary: data.queryPlanSummary,
          errorTh: null,
        });
      } catch (e) {
        if (ctrl.signal.aborted || (e as Error).name === "AbortError") return;
        setSelectedIds(new Set());
        setCatalog((prev) => ({
          ...prev,
          settledKey: requestKey,
          errorTh: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อค้นหาสินค้าได้",
        }));
      }
    })();

    return () => {
      ctrl.abort();
    };
  }, [requestKey, searchPayload]);

  const loading = catalog.settledKey !== requestKey;
  const errorTh = loading ? null : catalog.errorTh;

  const refresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  const loadMore = useCallback(async () => {
    if (!catalog.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch("/api/catalog/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortRef.current?.signal,
        body: JSON.stringify({ ...searchPayload, cursor: catalog.nextCursor }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { messageTh?: string };
        setCatalog((prev) => ({
          ...prev,
          errorTh: err.messageTh || "โหลดรายการสินค้าไม่สำเร็จ",
        }));
        return;
      }
      const data = (await res.json()) as CatalogSearchResponse;
      setCatalog((prev) => ({
        ...prev,
        items: [...prev.items, ...data.items],
        totalCount: data.totalCount,
        nextCursor: data.nextCursor,
        scopeLabelTh: data.scopeLabelTh,
        queryPlanSummary: data.queryPlanSummary,
        errorTh: null,
      }));
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setCatalog((prev) => ({
        ...prev,
        errorTh: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อค้นหาสินค้าได้",
      }));
    } finally {
      setLoadingMore(false);
    }
  }, [catalog.nextCursor, loadingMore, searchPayload]);

  const patchFilters = useCallback((patch: Partial<ExplorerFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const clearQuery = useCallback(() => {
    setFilters((prev) => ({ ...prev, queryInput: "" }));
    setDebouncedQuery("");
  }, []);

  const clearAllFilters = useCallback(() => {
    setFilters(DEFAULT_EXPLORER_FILTERS);
    setDebouncedQuery("");
  }, []);

  const handleQuickCreateBrief = useCallback(
    async (product: CatalogProductSummary) => {
      setCreatingBriefFor(product.id);
      try {
        const defaultVariant = product.variants[0];
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            platform,
            productPk: product.id,
            variantId: defaultVariant?.id,
            skuId: defaultVariant?.skuId,
            durationSec: 30,
            tone: "demo",
          }),
        });
        const data = (await res.json()) as { messageTh?: string; studioUrl?: string };
        if (!res.ok) {
          showToast(data.messageTh || "สร้างบรีฟไม่สำเร็จ");
          return;
        }
        if (data.studioUrl) router.push(data.studioUrl);
      } catch {
        showToast("เกิดข้อผิดพลาดในการสร้างบรีฟ");
      } finally {
        setCreatingBriefFor(null);
      }
    },
    [platform, router, showToast]
  );

  const handleBatchSave = useCallback(
    async (productPks: string[]) => {
      const res = await fetch("/api/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add_item", platform, productPks }),
      });
      if (res.ok) {
        showToast(`บันทึก ${productPks.length} รายการลงคลังเก็บไอเดียแล้ว`);
      }
    },
    [platform, showToast]
  );

  const handleSaveSingle = useCallback(
    (productId: string) => {
      void handleBatchSave([productId]);
    },
    [handleBatchSave]
  );

  const handleSaveCurrentFilter = useCallback(async () => {
    const name = window.prompt(
      "ตั้งชื่อชุดตัวกรองที่ต้องการบันทึก:",
      `ตัวกรอง ${category === "all" ? "ทั้งหมด" : category}`
    );
    if (!name?.trim()) return;
    const res = await fetch("/api/saved-searches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, name: name.trim(), filters }),
    });
    if (res.ok) {
      loadSavedSearches();
      showToast(`บันทึกตัวกรอง "${name.trim()}" แล้ว`);
    }
  }, [platform, category, filters, loadSavedSearches, showToast]);

  const handleApplySavedSearch = useCallback((saved: SavedSearchItem) => {
    setFilters((prev) => filtersFromSavedSearch(prev, saved.filters));
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectedProducts = useMemo(
    () => catalog.items.filter((i) => selectedIds.has(i.id)),
    [catalog.items, selectedIds]
  );

  const activeChips = useMemo(
    () => buildActiveFilterChips(filters, debouncedQuery, patchFilters, clearQuery),
    [filters, debouncedQuery, patchFilters, clearQuery]
  );

  return {
    filters,
    items: catalog.items,
    totalCount: catalog.totalCount,
    nextCursor: catalog.nextCursor,
    scopeLabelTh: catalog.scopeLabelTh,
    queryPlanSummary: catalog.queryPlanSummary,
    errorTh,
    loading,
    loadingMore,
    selectedIds,
    selectedProducts,
    savedSearches,
    creatingBriefFor,
    toast,
    activeChips,
    showToast,
    setDebouncedQuery,
    patchFilters,
    clearQuery,
    clearAllFilters,
    refresh,
    loadMore,
    toggleSelect,
    handleQuickCreateBrief,
    handleBatchSave,
    handleSaveSingle,
    handleSaveCurrentFilter,
    handleApplySavedSearch,
  };
}
