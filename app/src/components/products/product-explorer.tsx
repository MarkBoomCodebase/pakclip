"use client";

import React, { useCallback, useState } from "react";
import type { VisibilityState } from "@tanstack/react-table";
import { AlertCircle } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { CsvImportModal } from "@/components/products/csv-import-modal";
import { CompareModal } from "./explorer/compare-drawer";
import { ExplorerFilterSidebar, ExplorerMobileFilterDrawer } from "./explorer/explorer-filters";
import { ExplorerGrid } from "./explorer/explorer-grid";
import { ExplorerTable } from "./explorer/explorer-table";
import { ExplorerToolbar } from "./explorer/explorer-toolbar";
import { useExplorerCatalog } from "./explorer/use-explorer-catalog";
import {
  DEFAULT_COLUMN_VISIBILITY,
  type ExplorerViewMode,
  type TableDensity,
  type ToggleableColumnId,
} from "./explorer/types";

export function ProductExplorer({ platform }: { platform: PlatformId }) {
  const {
    filters,
    items,
    totalCount,
    nextCursor,
    scopeLabelTh,
    queryPlanSummary,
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
  } = useExplorerCatalog(platform);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ExplorerViewMode>("table");
  const [density, setDensity] = useState<TableDensity>("comfortable");
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(
    DEFAULT_COLUMN_VISIBILITY
  );
  const [compareOpen, setCompareOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const toggleColumn = useCallback((colId: ToggleableColumnId) => {
    setColumnVisibility((prev) => ({ ...prev, [colId]: prev[colId] === false }));
  }, []);

  const filterProps = {
    filters,
    savedSearches,
    onPatchFilters: patchFilters,
    onClearAll: clearAllFilters,
    onSaveCurrentFilter: handleSaveCurrentFilter,
    onApplySavedSearch: handleApplySavedSearch,
  };

  return (
    <div className="mx-auto max-w-[1680px] px-3 sm:px-5 py-4">
      {toast && (
        <div
          role="status"
          className="fixed top-[72px] right-4 z-50 rounded-lg bg-[var(--pk-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--pk-on-accent)] shadow-md"
        >
          {toast}
        </div>
      )}

      <ExplorerToolbar
        key={platform}
        platform={platform}
        scopeLabelTh={scopeLabelTh}
        totalCount={totalCount}
        loadedCount={items.length}
        selectedProducts={selectedProducts}
        queryInput={filters.queryInput}
        sortBy={filters.sortBy}
        viewMode={viewMode}
        density={density}
        sidebarOpen={sidebarOpen}
        columnVisibility={columnVisibility}
        activeChips={activeChips}
        onQueryChange={(value) => patchFilters({ queryInput: value })}
        onQuerySubmit={setDebouncedQuery}
        onClearQuery={clearQuery}
        onSortChange={(sort) => patchFilters({ sortBy: sort })}
        onViewModeChange={setViewMode}
        onToggleDensity={() => setDensity((d) => (d === "compact" ? "comfortable" : "compact"))}
        onToggleColumn={toggleColumn}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onOpenMobileFilter={() => setMobileFilterOpen(true)}
        onClearAllFilters={clearAllFilters}
        onOpenImport={() => setImportOpen(true)}
        onOpenCompare={() => setCompareOpen(true)}
        onBatchSave={handleBatchSave}
        onProductIdResolved={(productId) => patchFilters({ queryInput: productId })}
      />

      {/* Main Split: Collapsible Left Filter Panel (256px) + Table/Cards */}
      <div className="mt-4 flex items-start gap-4">
        {sidebarOpen && <ExplorerFilterSidebar {...filterProps} />}

        <section className="flex-1 min-w-0">
          {errorTh ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)] p-6 text-center"
            >
              <AlertCircle className="mx-auto size-7 text-[var(--pk-danger)]" />
              <p className="mt-2 text-sm font-semibold text-[var(--pk-danger)]">{errorTh}</p>
              <button
                type="button"
                onClick={refresh}
                className="mt-3 rounded-lg bg-[var(--pk-accent)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer"
              >
                ลองโหลดใหม่อีกครั้ง
              </button>
            </div>
          ) : loading ? (
            <div className="space-y-2 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4">
              {Array.from({ length: 7 }).map((_, i) => (
                <div
                  key={i}
                  className="h-14 w-full animate-pulse rounded-lg bg-[var(--pk-surface-subtle)]"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--pk-border)] bg-[var(--pk-surface)] p-10 text-center">
              <p className="text-base font-bold text-[var(--pk-text)]">ไม่พบสินค้าที่ตรงกับเงื่อนไข</p>
              <p className="mt-1 text-xs text-[var(--pk-text-muted)]">
                ลองล้างตัวกรองบางส่วน หรือนำเข้าไฟล์ CSV ที่มีสิทธิ์เข้าสู่บัญชี {PLATFORM_META[platform].label}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="rounded-lg border border-[var(--pk-border)] px-3.5 py-2 text-xs font-semibold cursor-pointer"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="rounded-lg bg-[var(--pk-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                >
                  นำเข้า CSV
                </button>
              </div>
            </div>
          ) : (
            <>
              <ExplorerTable
                platform={platform}
                items={items}
                totalCount={totalCount}
                nextCursor={nextCursor}
                loadingMore={loadingMore}
                visible={viewMode === "table"}
                density={density}
                sortBy={filters.sortBy}
                columnVisibility={columnVisibility}
                selectedIds={selectedIds}
                creatingBriefFor={creatingBriefFor}
                onSortChange={(sort) => patchFilters({ sortBy: sort })}
                onColumnVisibilityChange={setColumnVisibility}
                onToggleSelect={toggleSelect}
                onSaveProduct={handleSaveSingle}
                onQuickCreateBrief={handleQuickCreateBrief}
                onLoadMore={loadMore}
              />

              <ExplorerGrid
                platform={platform}
                items={items}
                totalCount={totalCount}
                nextCursor={nextCursor}
                loadingMore={loadingMore}
                showOnDesktop={viewMode === "cards"}
                creatingBriefFor={creatingBriefFor}
                onQuickCreateBrief={handleQuickCreateBrief}
                onLoadMore={loadMore}
              />

              {queryPlanSummary && (
                <p className="mt-2 text-[11px] font-mono text-[var(--pk-text-muted)] truncate">
                  SQLite EXPLAIN: {queryPlanSummary}
                </p>
              )}
            </>
          )}
        </section>
      </div>

      <ExplorerMobileFilterDrawer
        {...filterProps}
        open={mobileFilterOpen}
        totalCount={totalCount}
        onClose={() => setMobileFilterOpen(false)}
      />

      <CsvImportModal
        platform={platform}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onCommitted={() => {
          setImportOpen(false);
          refresh();
          showToast("นำเข้าสินค้าจาก CSV เรียบร้อยแล้ว");
        }}
      />

      <CompareModal
        platform={platform}
        items={selectedProducts}
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        onCreateBrief={(p) => {
          setCompareOpen(false);
          handleQuickCreateBrief(p);
        }}
      />
    </div>
  );
}
