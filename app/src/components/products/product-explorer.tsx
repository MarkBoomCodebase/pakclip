"use client";

import React, { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { VisibilityState } from "@tanstack/react-table";
import { AlertCircle, Plus, RefreshCw, Sparkles, WifiOff, X } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  calculateSkuCommissionRange,
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
} from "@/lib/domain/commission";
import { AttachStatusBadge } from "@/components/source-badge";
import { AddProductModal, type AddProductTab } from "./import";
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
  const router = useRouter();
  const {
    filters,
    items,
    totalCount,
    nextCursor,
    scopeLabelTh,
    isPartialPageFilter,
    activeAccountId,
    activeAccountName,
    accounts,
    latestObservedAt,
    presentSourceMethods,
    queryPlanSummary,
    errorTh,
    errorKind,
    actionError,
    retryLastAction,
    clearActionError,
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
  } = useExplorerCatalog(platform);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ExplorerViewMode>("table");
  const [density, setDensity] = useState<TableDensity>("comfortable");
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(
    DEFAULT_COLUMN_VISIBILITY
  );
  const [compareOpen, setCompareOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState<AddProductTab>("file");

  const openAddModal = useCallback((tab: AddProductTab = "file") => {
    setAddModalTab(tab);
    setAddModalOpen(true);
  }, []);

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

  const hasAnyActiveFilter = activeChips.length > 0;

  return (
    <div className="mx-auto max-w-[1680px] px-3 sm:px-5 py-4">
      {toast && (
        <div
          role="status"
          data-testid="explorer-toast"
          className="fixed top-[72px] right-4 z-50 rounded-lg bg-[var(--pk-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--pk-on-accent)] shadow-md"
        >
          {toast}
        </div>
      )}

      <ExplorerToolbar
        key={platform}
        platform={platform}
        activeAccountId={activeAccountId}
        activeAccountName={activeAccountName}
        accounts={accounts}
        scopeLabelTh={scopeLabelTh}
        latestObservedAt={latestObservedAt}
        presentSourceMethods={presentSourceMethods}
        totalCount={totalCount}
        loadedCount={items.length}
        selectedProducts={selectedProducts}
        filters={filters}
        viewMode={viewMode}
        density={density}
        sidebarOpen={sidebarOpen}
        columnVisibility={columnVisibility}
        activeChips={activeChips}
        onPatchFilters={patchFilters}
        onQuerySubmit={setDebouncedQuery}
        onClearQuery={clearQuery}
        onViewModeChange={setViewMode}
        onToggleDensity={() => setDensity((d) => (d === "compact" ? "comfortable" : "compact"))}
        onToggleColumn={toggleColumn}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onOpenMobileFilter={() => setMobileFilterOpen(true)}
        onClearAllFilters={clearAllFilters}
        onOpenAddProduct={openAddModal}
        onOpenCompare={() => setCompareOpen(true)}
        onBatchSave={(pks) => void handleBatchSave(pks)}
      />

      {/* Action Error Alert (T16: HTTP 500/422 on save or create brief — Retry without losing state!) */}
      {actionError && (
        <div
          role="alert"
          data-testid="explorer-action-error"
          className="mt-3 rounded-xl border border-[var(--pk-danger)]/40 bg-[var(--pk-danger-soft)] px-4 py-3 text-xs text-[var(--pk-danger)] flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="size-4 shrink-0" />
            <span>{actionError.messageTh}</span>
          </div>
          <div className="flex items-center gap-2">
            {actionError.retryAction && (
              <button
                type="button"
                data-testid="explorer-action-retry-btn"
                onClick={retryLastAction}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--pk-surface)] border border-[var(--pk-danger)]/40 px-3 py-1.5 font-semibold text-[var(--pk-danger)] cursor-pointer min-h-[36px]"
              >
                <RefreshCw className="size-3.5" /> ลองใหม่
              </button>
            )}
            <button
              type="button"
              onClick={clearActionError}
              aria-label="ปิดแจ้งเตือนข้อผิดพลาด"
              className="rounded p-1 hover:opacity-75 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Collapsible Left Filter Panel + Table/Cards */}
      <div className="mt-4 flex items-start gap-4">
        {sidebarOpen && <ExplorerFilterSidebar {...filterProps} />}

        <section className="flex-1 min-w-0">
          {errorTh ? (
            <div
              role="alert"
              data-testid="explorer-load-error"
              className="rounded-xl border border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)] p-6 text-center"
            >
              {errorKind === "offline" ? (
                <WifiOff className="mx-auto size-7 text-[var(--pk-danger)]" />
              ) : (
                <AlertCircle className="mx-auto size-7 text-[var(--pk-danger)]" />
              )}
              <p className="mt-2 text-sm font-semibold text-[var(--pk-danger)]">{errorTh}</p>
              <button
                type="button"
                onClick={refresh}
                className="mt-3 rounded-lg bg-[var(--pk-accent)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer min-h-[40px]"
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
            <div className="rounded-xl border border-dashed border-[var(--pk-border)] bg-[var(--pk-surface)] p-8 sm:p-10 text-center">
              <p className="text-base font-bold text-[var(--pk-text)]">
                {hasAnyActiveFilter
                  ? "ไม่พบสินค้าที่ตรงกับเงื่อนไขที่กรอง"
                  : `ยังไม่ได้เพิ่มสินค้าในพื้นที่ ${PLATFORM_META[platform].label}`}
              </p>
              <p className="mt-1 text-xs text-[var(--pk-text-muted)]">
                {hasAnyActiveFilter
                  ? "ลองล้างตัวกรองบางส่วน หรือเพิ่มสินค้าใหม่จากไฟล์ รูปแคป หรือลิงก์"
                  : "เริ่มต้นได้ทันทีโดยกด “เพิ่มสินค้า” เพื่อนำเข้าจากไฟล์ตาราง รูปแคปหน้าจอ หรือวางลิงก์สินค้า"}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {hasAnyActiveFilter && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="rounded-lg border border-[var(--pk-border)] px-3.5 py-2 text-xs font-semibold cursor-pointer min-h-[44px]"
                  >
                    ล้างตัวกรองทั้งหมด
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openAddModal("file")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] px-4 py-2 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer min-h-[44px]"
                >
                  <Plus className="size-4" />
                  เพิ่มสินค้า (ไฟล์ / รูปแคป / ลิงก์)
                </button>
              </div>
            </div>
          ) : (
            <>
              <ExplorerTable
                platform={platform}
                activeAccountId={activeAccountId}
                items={items}
                totalCount={totalCount}
                nextCursor={nextCursor}
                isPartialPageFilter={isPartialPageFilter}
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
                onQuickCreateBrief={(p) => void handleQuickCreateBrief(p)}
                onLoadMore={() => void loadMore()}
              />

              <ExplorerGrid
                platform={platform}
                items={items}
                totalCount={totalCount}
                nextCursor={nextCursor}
                loadingMore={loadingMore}
                showOnDesktop={viewMode === "cards"}
                selectedIds={selectedIds}
                creatingBriefFor={creatingBriefFor}
                onToggleSelect={toggleSelect}
                onSaveProduct={handleSaveSingle}
                onQuickCreateBrief={(p) => void handleQuickCreateBrief(p)}
                onLoadMore={() => void loadMore()}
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

      {/* SKU Confirmation Dialog when multiple SKUs exist and none was unambiguously matched (Spec §07 & §09) */}
      {skuConfirmProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันรุ่นสินค้าก่อนสร้างบรีฟ"
          data-testid="sku-picker-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-5 shadow-lg space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-[var(--pk-border)] pb-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--pk-text)]">
                  เลือกรุ่นสินค้า (SKU) ก่อนสร้างบรีฟ
                </h2>
                <p className="text-xs text-[var(--pk-text-muted)] mt-0.5">
                  {skuConfirmProduct.title} มี {skuConfirmProduct.variants.length} รุ่น กรุณาเลือกรุ่นที่ต้องการใช้สร้างบรีฟเพื่อไม่ให้ตัวเลขราคาและเรตคอมฯ สลับรุ่น
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSkuConfirmProduct(null)}
                aria-label="ปิดหน้าต่างเลือกรุ่น"
                className="rounded-lg p-1.5 text-[var(--pk-text-muted)] hover:bg-[var(--pk-surface-subtle)] cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-[55vh] overflow-y-auto">
              {skuConfirmProduct.variants.map((v) => {
                const comm = calculateSkuCommissionRange([
                  {
                    skuId: v.skuId,
                    eligibleBaseSatang: v.eligibleBaseSatang,
                    commissionBps: v.commissionBps,
                    capPolicy: v.capPolicy,
                    capSatang: v.capSatang,
                  },
                ]);
                const busy = creatingBriefFor === skuConfirmProduct.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    data-testid={`confirm-sku-${v.skuId}`}
                    disabled={busy}
                    onClick={() => void submitCreateBrief(skuConfirmProduct, v)}
                    className="w-full text-left rounded-lg border border-[var(--pk-border)] hover:border-[var(--pk-accent)] bg-[var(--pk-surface-subtle)]/40 p-3 flex items-center justify-between gap-3 cursor-pointer transition-colors disabled:opacity-50 min-h-[52px]"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-[var(--pk-text)]">
                        {v.variantName}{" "}
                        <span className="font-mono text-[11px] font-normal text-[var(--pk-text-muted)]">
                          ({v.skuId})
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--pk-text-muted)]">
                        <span>ราคา {formatThbFromSatang(v.listPriceSatang)}</span>
                        <span>•</span>
                        <span>
                          สต๊อก: {v.stock !== null ? (v.stock === 0 ? "หมด (0)" : v.stock) : "—"}
                        </span>
                        <AttachStatusBadge status={v.canAttach} compact />
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-bold tabular-nums text-[var(--pk-accent)]">
                        {comm.maxCommissionSatang !== null
                          ? `${formatThbPreciseFromSatang(comm.maxCommissionSatang)}/ออเดอร์`
                          : "—"}
                      </div>
                      <div className="text-[11px] text-[var(--pk-text-muted)]">
                        {formatBpsPercent(v.commissionBps)}
                      </div>
                      <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--pk-accent)]">
                        <Sparkles className="size-3" /> เลือกสร้างบรีฟ
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <ExplorerMobileFilterDrawer
        {...filterProps}
        open={mobileFilterOpen}
        totalCount={totalCount}
        onClose={() => setMobileFilterOpen(false)}
      />

      {/* Unified Add Product Modal (3 Systems: File/Table, Screenshot OCR, Link/Manual) */}
      <AddProductModal
        open={addModalOpen}
        initialTab={addModalTab}
        platform={platform}
        accountId={activeAccountId === "default" ? "" : activeAccountId}
        accountName={activeAccountName}
        onClose={() => setAddModalOpen(false)}
        onCommitted={(result) => {
          refresh();
          const parts: string[] = [];
          if (result.addedProducts > 0) parts.push(`เพิ่ม ${result.addedProducts} สินค้า`);
          if (result.updatedProducts > 0) parts.push(`อัปเดต ${result.updatedProducts} สินค้า`);
          if (result.skippedIdentical > 0) parts.push(`ข้ามเหมือนเดิม ${result.skippedIdentical}`);
          showToast(parts.length > 0 ? `บันทึกสำเร็จ: ${parts.join(" • ")}` : "นำเข้าข้อมูลเรียบร้อยแล้ว");
        }}
        onOpenProduct={(productPk, variantId) => {
          setAddModalOpen(false);
          const url = variantId
            ? `/${platform}/products/${encodeURIComponent(productPk)}?variantId=${encodeURIComponent(variantId)}`
            : `/${platform}/products/${encodeURIComponent(productPk)}`;
          router.push(url);
        }}
      />

      <CompareModal
        platform={platform}
        items={selectedProducts}
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        onCreateBrief={(p, variant, opts) => {
          setCompareOpen(false);
          void handleQuickCreateBrief(p, variant, opts);
        }}
      />
    </div>
  );
}
