"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { PlatformId } from "@/lib/config";
import type { CatalogProductSummary, CatalogVariantDTO } from "@/server/providers/types";
import {
  DEFAULT_EXPLORER_FILTERS,
  buildActiveFilterChips,
  buildCatalogSearchPayload,
  buildExplorerSearchParams,
  filtersFromSavedSearch,
  getExplorerSessionKey,
  readFiltersFromSearchParams,
  resolveUnambiguousVariant,
  type CatalogSearchResponse,
  type ExplorerAccountOption,
  type ExplorerActionError,
  type ExplorerFilterState,
  type SavedSearchItem,
} from "./types";

interface CatalogFetchState {
  settledKey: string | null;
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  scopeLabelTh: string;
  isPartialPageFilter: boolean;
  activeAccountId: string | null;
  queryPlanSummary?: string;
  errorTh: string | null;
  errorKind?: "offline" | "quota" | "server" | null;
}

const INITIAL_CATALOG_STATE: CatalogFetchState = {
  settledKey: null,
  items: [],
  totalCount: 0,
  nextCursor: null,
  scopeLabelTh: "กำลังตรวจสอบพื้นที่ข้อมูล...",
  isPartialPageFilter: false,
  activeAccountId: null,
  queryPlanSummary: undefined,
  errorTh: null,
  errorKind: null,
};

interface StoredExplorerSession {
  filters: ExplorerFilterState;
  debouncedQuery: string;
  scrollTop: number;
  pageLoads: number;
}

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
  const [pageLoads, setPageLoads] = useState(1);

  const [accounts, setAccounts] = useState<ExplorerAccountOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [savedSearches, setSavedSearches] = useState<SavedSearchItem[]>([]);
  const [creatingBriefFor, setCreatingBriefFor] = useState<string | null>(null);
  const [skuConfirmProduct, setSkuConfirmProduct] = useState<CatalogProductSummary | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ExplorerActionError | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoredForKeyRef = useRef<string | null>(null);
  const initialSearchParamsStringRef = useRef(searchParams.toString());

  const {
    queryInput,
    skuQuery,
    category,
    minPrice,
    maxPrice,
    minCommPct,
    minCommBaht,
    inStockOnly,
    attachableOnly,
    freeSampleOnly,
    sourceFilter,
    importMethod,
    preset,
    sortBy,
    accountId,
  } = filters;

  const activeAccountId = accountId || catalog.activeAccountId || accounts[0]?.accountId || "default";
  const activeAccountName = useMemo(() => {
    const match = accounts.find((a) => a.accountId === activeAccountId);
    if (match) return match.displayName;
    return activeAccountId === "default" ? "บัญชีในเครื่อง (ค่าเริ่มต้น)" : activeAccountId;
  }, [accounts, activeAccountId]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Load accounts for current platform (strict platform isolation)
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/connections?platform=${platform}`, { signal: ctrl.signal })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              connections?: Array<{
                externalAccountId: string;
                accountDisplayName: string;
                mode: string;
                status: string;
              }>;
            }>)
          : { connections: [] }
      )
      .then((json) => {
        if (ctrl.signal.aborted) return;
        const unique = new Map<string, ExplorerAccountOption>();
        for (const c of json.connections || []) {
          if (!unique.has(c.externalAccountId)) {
            unique.set(c.externalAccountId, {
              accountId: c.externalAccountId,
              displayName: c.accountDisplayName,
              mode: c.mode,
              status: c.status,
            });
          }
        }
        setAccounts(Array.from(unique.values()));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [platform]);

  // Restore saved filters per platform + accountId when returning from detail without URL query params
  useEffect(() => {
    const sessionKey = getExplorerSessionKey(platform, accountId || "default");
    if (restoredForKeyRef.current === sessionKey) return;
    restoredForKeyRef.current = sessionKey;

    if (initialSearchParamsStringRef.current !== "") return;
    const timer = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(sessionKey);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<StoredExplorerSession>;
        if (parsed.filters) {
          setFilters((prev) => ({ ...DEFAULT_EXPLORER_FILTERS, ...prev, ...parsed.filters }));
          setDebouncedQuery(parsed.debouncedQuery ?? parsed.filters.queryInput ?? "");
        }
        if (typeof parsed.pageLoads === "number" && parsed.pageLoads > 1) {
          setPageLoads(parsed.pageLoads);
        }
      } catch {
        // Ignore corrupt sessionStorage
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [platform, accountId]);

  // Persist filters per platform + accountId into sessionStorage
  useEffect(() => {
    const sessionKey = getExplorerSessionKey(platform, activeAccountId);
    try {
      const existingRaw = window.sessionStorage.getItem(sessionKey);
      const existing = existingRaw ? (JSON.parse(existingRaw) as Partial<StoredExplorerSession>) : {};
      const payload: StoredExplorerSession = {
        filters,
        debouncedQuery,
        scrollTop: existing.scrollTop ?? 0,
        pageLoads,
      };
      window.sessionStorage.setItem(sessionKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [platform, activeAccountId, filters, debouncedQuery, pageLoads]);

  // Debounce search input ~300ms (skip auto-query for raw URL strings — handled by URL resolver!)
  useEffect(() => {
    const trimmed = queryInput.trim();
    const looksLikeRawUrl = /^(?:https?|ftp|javascript):/i.test(trimmed);
    if (looksLikeRawUrl) return;
    const timer = setTimeout(() => setDebouncedQuery(queryInput), 300);
    return () => clearTimeout(timer);
  }, [queryInput]);

  // Sync filters to URL (never puts tokens or secrets in URL)
  useEffect(() => {
    const params = buildExplorerSearchParams(
      {
        queryInput: debouncedQuery,
        skuQuery,
        category,
        minPrice,
        maxPrice,
        minCommPct,
        minCommBaht,
        inStockOnly,
        attachableOnly,
        freeSampleOnly,
        sourceFilter,
        importMethod,
        preset,
        sortBy,
        accountId,
      },
      debouncedQuery
    );
    const qs = params.toString();
    router.replace(qs ? `/${platform}/products?${qs}` : `/${platform}/products`, {
      scroll: false,
    });
  }, [
    platform,
    debouncedQuery,
    skuQuery,
    category,
    minPrice,
    maxPrice,
    minCommPct,
    minCommBaht,
    inStockOnly,
    attachableOnly,
    freeSampleOnly,
    sourceFilter,
    importMethod,
    preset,
    sortBy,
    accountId,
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
          skuQuery,
          category,
          minPrice,
          maxPrice,
          minCommPct,
          minCommBaht,
          inStockOnly,
          attachableOnly,
          freeSampleOnly,
          sourceFilter,
          importMethod,
          preset,
          sortBy,
          accountId,
        },
        debouncedQuery
      ),
    [
      platform,
      debouncedQuery,
      skuQuery,
      category,
      minPrice,
      maxPrice,
      minCommPct,
      minCommBaht,
      inStockOnly,
      attachableOnly,
      freeSampleOnly,
      sourceFilter,
      importMethod,
      preset,
      sortBy,
      accountId,
    ]
  );

  const requestKey = useMemo(
    () => JSON.stringify({ searchPayload, refreshTick }),
    [searchPayload, refreshTick]
  );

  // Execute search with strict AbortController cancellation (prevents stale platform/filter overwrite — T15)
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
          const err = (await res.json().catch(() => ({}))) as {
            messageTh?: string;
            error?: string;
          };
          if (ctrl.signal.aborted) return;
          const isQuota = res.status === 429 || err.error === "QUOTA_EXCEEDED";
          setCatalog((prev) => ({
            ...prev,
            settledKey: requestKey,
            errorTh:
              err.messageTh ||
              (isQuota
                ? "ใช้งานเกินโควตาที่ตั้งไว้ชั่วคราว กรุณาตรวจสอบหน้าโควตาหรือลองใหม่อีกครั้ง"
                : `โหลดรายการสินค้าไม่สำเร็จ (HTTP ${res.status})`),
            errorKind: isQuota ? "quota" : "server",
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
          isPartialPageFilter: Boolean(data.isPartialPageFilter),
          activeAccountId: data.activeAccountId ?? null,
          queryPlanSummary: data.queryPlanSummary,
          errorTh: null,
          errorKind: null,
        });
      } catch (e) {
        if (ctrl.signal.aborted || (e as Error).name === "AbortError") return;
        const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
        setCatalog((prev) => ({
          ...prev,
          settledKey: requestKey,
          errorTh: isOffline
            ? "ขณะนี้ไม่ได้เชื่อมต่อเครือข่าย (ออฟไลน์) — ตรวจสอบเซิร์ฟเวอร์ในเครื่องแล้วลองใหม่"
            : "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อค้นหาสินค้าได้",
          errorKind: isOffline ? "offline" : "server",
        }));
      }
    })();

    return () => {
      ctrl.abort();
    };
  }, [requestKey, searchPayload]);

  const loading = catalog.settledKey !== requestKey;
  const errorTh = loading ? null : catalog.errorTh;
  const errorKind = loading ? null : catalog.errorKind ?? null;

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
        setActionError({
          messageTh: err.messageTh || `โหลดรายการเพิ่มเติมไม่สำเร็จ (HTTP ${res.status})`,
          retryAction: { kind: "load_more" },
        });
        return;
      }
      const data = (await res.json()) as CatalogSearchResponse;
      setPageLoads((p) => p + 1);
      setCatalog((prev) => ({
        ...prev,
        items: [...prev.items, ...data.items],
        totalCount: data.totalCount,
        nextCursor: data.nextCursor,
        scopeLabelTh: data.scopeLabelTh,
        isPartialPageFilter: Boolean(data.isPartialPageFilter),
        activeAccountId: data.activeAccountId ?? prev.activeAccountId,
        queryPlanSummary: data.queryPlanSummary,
        errorTh: null,
        errorKind: null,
      }));
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setActionError({
        messageTh: "ไม่สามารถโหลดรายการเพิ่มเติมได้ในขณะนี้",
        retryAction: { kind: "load_more" },
      });
    } finally {
      setLoadingMore(false);
    }
  }, [catalog.nextCursor, loadingMore, searchPayload]);

  const patchFilters = useCallback((patch: Partial<ExplorerFilterState>) => {
    setPageLoads(1);
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const clearQuery = useCallback(() => {
    setFilters((prev) => ({ ...prev, queryInput: "" }));
    setDebouncedQuery("");
  }, []);

  const clearAllFilters = useCallback(() => {
    setFilters((prev) => ({ ...DEFAULT_EXPLORER_FILTERS, accountId: prev.accountId }));
    setDebouncedQuery("");
    setPageLoads(1);
  }, []);

  const submitCreateBrief = useCallback(
    async (
      product: CatalogProductSummary,
      variant: CatalogVariantDTO | null,
      options?: { fixedCostSatang?: number; variableCostSatang?: number; targetOrders?: number }
    ) => {
      setCreatingBriefFor(product.id);
      setActionError(null);
      try {
        const bodyPayload: Record<string, unknown> = {
          platform,
          productPk: product.id,
          accountId:
            product.accountId ||
            (activeAccountId && activeAccountId !== "default" ? activeAccountId : undefined),
          durationSec: 30,
          tone: "demo",
        };
        if (variant) {
          bodyPayload.variantId = variant.id;
          bodyPayload.skuId = variant.skuId;
        }
        if (options?.fixedCostSatang !== undefined) {
          bodyPayload.fixedCostSatang = options.fixedCostSatang;
          bodyPayload.budgetThb = Math.round(options.fixedCostSatang / 100);
        }
        if (options?.variableCostSatang !== undefined) {
          bodyPayload.variableCostSatang = options.variableCostSatang;
        }
        if (options?.targetOrders !== undefined) {
          bodyPayload.targetOrders = options.targetOrders;
        }

        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
        });
        const data = (await res.json().catch(() => ({}))) as {
          messageTh?: string;
          studioUrl?: string;
        };
        if (!res.ok || !data.studioUrl) {
          // T16: Display clear Thai error with Retry, NEVER navigate away or lose user state!
          setActionError({
            messageTh:
              data.messageTh || `สร้างบรีฟคลิปไม่สำเร็จ (HTTP ${res.status}) ข้อมูลที่เลือกยังอยู่ครบ`,
            retryAction: { kind: "create_brief", product, variant, options },
          });
          return;
        }
        setSkuConfirmProduct(null);
        router.push(data.studioUrl);
      } catch {
        setActionError({
          messageTh: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อสร้างบรีฟได้ ข้อมูลที่เลือกยังอยู่ครบ",
          retryAction: { kind: "create_brief", product, variant, options },
        });
      } finally {
        setCreatingBriefFor(null);
      }
    },
    [platform, activeAccountId, router]
  );

  // T07 & §09: 2-click Create Brief when SKU is unambiguous; prompt SKU confirmation if multiple ambiguous SKUs!
  const handleQuickCreateBrief = useCallback(
    async (
      product: CatalogProductSummary,
      explicitVariant?: CatalogVariantDTO | null,
      options?: { fixedCostSatang?: number; variableCostSatang?: number; targetOrders?: number }
    ) => {
      if (explicitVariant) {
        await submitCreateBrief(product, explicitVariant, options);
        return;
      }
      const unambiguous = resolveUnambiguousVariant(product);
      if (unambiguous || product.variants.length === 0) {
        await submitCreateBrief(product, unambiguous, options);
        return;
      }
      // Multiple SKUs and no unambiguous matchedVariantId -> prompt SKU confirmation!
      setSkuConfirmProduct(product);
    },
    [submitCreateBrief]
  );

  const handleBatchSave = useCallback(
    async (productPks: string[], singleVariant?: CatalogVariantDTO | null) => {
      setActionError(null);
      try {
        const body: Record<string, unknown> =
          productPks.length === 1
            ? {
                action: "add_item",
                platform,
                productPk: productPks[0],
                variantId: singleVariant?.id,
                skuId: singleVariant?.skuId,
              }
            : {
                action: "add_item",
                platform,
                items: productPks.map((pk) => {
                  const found = catalog.items.find((i) => i.id === pk);
                  const matched = found ? resolveUnambiguousVariant(found) : null;
                  return {
                    productPk: pk,
                    variantId: matched?.id ?? null,
                    skuId: matched?.skuId ?? null,
                  };
                }),
              };
        const res = await fetch("/api/saved", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = (await res.json().catch(() => ({}))) as {
          messageTh?: string;
          added?: number;
        };
        if (!res.ok) {
          // T16: Strict HTTP check — show clear Thai error + Retry, preserve selections!
          setActionError({
            messageTh:
              json.messageTh ||
              `บันทึกสินค้าลงคลังไม่สำเร็จ (HTTP ${res.status}) รายการที่เลือกยังคงอยู่`,
            retryAction: { kind: "batch_save", productPks, singleVariant },
          });
          return;
        }
        showToast(
          singleVariant
            ? `บันทึกสินค้าและรุ่น ${singleVariant.skuId} ลงคลังเก็บไอเดียแล้ว`
            : `บันทึก ${productPks.length} รายการลงคลังเก็บไอเดียแล้ว`
        );
      } catch {
        setActionError({
          messageTh: "ไม่สามารถเชื่อมต่อเพื่อบันทึกลงคลังได้ รายการที่เลือกยังคงอยู่",
          retryAction: { kind: "batch_save", productPks, singleVariant },
        });
      }
    },
    [platform, catalog.items, showToast]
  );

  const handleSaveSingle = useCallback(
    (product: CatalogProductSummary) => {
      const preferred = resolveUnambiguousVariant(product);
      void handleBatchSave([product.id], preferred);
    },
    [handleBatchSave]
  );

  const handleSaveCurrentFilter = useCallback(async () => {
    const name = window.prompt(
      "ตั้งชื่อชุดตัวกรองที่ต้องการบันทึก:",
      `ตัวกรอง ${category === "all" ? "ทั้งหมด" : category}`
    );
    if (!name?.trim()) return;
    try {
      const res = await fetch("/api/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, name: name.trim(), filters }),
      });
      if (!res.ok) {
        setActionError({
          messageTh: `บันทึกชุดตัวกรองไม่สำเร็จ (HTTP ${res.status})`,
        });
        return;
      }
      loadSavedSearches();
      showToast(`บันทึกตัวกรอง "${name.trim()}" แล้ว`);
    } catch {
      setActionError({ messageTh: "ไม่สามารถบันทึกชุดตัวกรองได้ในขณะนี้" });
    }
  }, [platform, category, filters, loadSavedSearches, showToast]);

  const handleApplySavedSearch = useCallback((saved: SavedSearchItem) => {
    setFilters((prev) => filtersFromSavedSearch(prev, saved.filters));
    setDebouncedQuery(String(saved.filters.queryInput || ""));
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

  const latestObservedAt = useMemo(() => {
    let latest: string | null = null;
    for (const item of catalog.items) {
      const candidate = item.observedAt || item.dataAsOf;
      if (candidate && (!latest || candidate > latest)) {
        latest = candidate;
      }
    }
    return latest;
  }, [catalog.items]);

  const presentSourceMethods = useMemo(() => {
    const counts = { file: 0, screenshot: 0, link: 0, manual: 0, demo: 0 };
    for (const item of catalog.items) {
      if (item.source.toUpperCase() === "DEMO") {
        counts.demo++;
      } else {
        const m = (item.importMethod || "file").toLowerCase();
        if (m === "screenshot" || m === "ocr") counts.screenshot++;
        else if (m === "link" || m === "url") counts.link++;
        else if (m === "manual") counts.manual++;
        else counts.file++;
      }
    }
    return counts;
  }, [catalog.items]);

  const retryLastAction = useCallback(() => {
    const act = actionError?.retryAction;
    if (!act) return;
    if (act.kind === "load_more") {
      void loadMore();
    } else if (act.kind === "create_brief") {
      void submitCreateBrief(act.product, act.variant, act.options);
    } else if (act.kind === "batch_save") {
      void handleBatchSave(act.productPks, act.singleVariant);
    }
  }, [actionError, loadMore, submitCreateBrief, handleBatchSave]);

  return {
    filters,
    items: catalog.items,
    totalCount: catalog.totalCount,
    nextCursor: catalog.nextCursor,
    scopeLabelTh: catalog.scopeLabelTh,
    isPartialPageFilter: catalog.isPartialPageFilter,
    activeAccountId,
    activeAccountName,
    accounts,
    latestObservedAt,
    presentSourceMethods,
    queryPlanSummary: catalog.queryPlanSummary,
    errorTh,
    errorKind,
    actionError,
    retryLastAction,
    clearActionError: () => setActionError(null),
    loading,
    loadingMore,
    selectedIds,
    selectedProducts,
    savedSearches,
    creatingBriefFor,
    skuConfirmProduct,
    setSkuConfirmProduct,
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
    submitCreateBrief,
    handleBatchSave,
    handleSaveSingle,
    handleSaveCurrentFilter,
    handleApplySavedSearch,
  };
}
