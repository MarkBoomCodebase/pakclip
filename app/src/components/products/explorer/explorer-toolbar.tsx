"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { VisibilityState } from "@tanstack/react-table";
import {
  Search,
  SlidersHorizontal,
  X,
  Upload,
  Bookmark,
  Columns3,
  LayoutGrid,
  Table2,
  Link2,
  GitCompare,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import type { CatalogProductSummary } from "@/server/providers/types";
import {
  TOGGLEABLE_COLUMNS,
  type ActiveFilterChip,
  type ExplorerSortBy,
  type ExplorerViewMode,
  type TableDensity,
  type ToggleableColumnId,
  type UrlResolveResult,
} from "./types";

export interface ExplorerToolbarProps {
  platform: PlatformId;
  scopeLabelTh: string;
  totalCount: number;
  loadedCount: number;
  selectedProducts: CatalogProductSummary[];
  queryInput: string;
  sortBy: ExplorerSortBy;
  viewMode: ExplorerViewMode;
  density: TableDensity;
  sidebarOpen: boolean;
  columnVisibility: VisibilityState;
  activeChips: ActiveFilterChip[];
  onQueryChange: (value: string) => void;
  onQuerySubmit: (value: string) => void;
  onClearQuery: () => void;
  onSortChange: (sort: ExplorerSortBy) => void;
  onViewModeChange: (mode: ExplorerViewMode) => void;
  onToggleDensity: () => void;
  onToggleColumn: (columnId: ToggleableColumnId) => void;
  onToggleSidebar: () => void;
  onOpenMobileFilter: () => void;
  onClearAllFilters: () => void;
  onOpenImport: () => void;
  onOpenCompare: () => void;
  onBatchSave: (productPks: string[]) => void;
  onProductIdResolved: (productId: string) => void;
}

export function ExplorerToolbar({
  platform,
  scopeLabelTh,
  totalCount,
  loadedCount,
  selectedProducts,
  queryInput,
  sortBy,
  viewMode,
  density,
  sidebarOpen,
  columnVisibility,
  activeChips,
  onQueryChange,
  onQuerySubmit,
  onClearQuery,
  onSortChange,
  onViewModeChange,
  onToggleDensity,
  onToggleColumn,
  onToggleSidebar,
  onOpenMobileFilter,
  onClearAllFilters,
  onOpenImport,
  onOpenCompare,
  onBatchSave,
  onProductIdResolved,
}: ExplorerToolbarProps) {
  const [urlInput, setUrlInput] = useState("");
  const [resolveResult, setResolveResult] = useState<UrlResolveResult | null>(null);
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);

  const handleResolveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setResolvingUrl(true);
    setResolveResult(null);
    try {
      const res = await fetch("/api/catalog/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, input: urlInput }),
      });
      const data = (await res.json()) as UrlResolveResult;
      setResolveResult(data);
      if (data.ok && data.productPk && data.productId) {
        onProductIdResolved(data.productId);
      }
    } catch {
      setResolveResult({ ok: false, messageTh: "ไม่สามารถตรวจสอบลิงก์ได้ในขณะนี้" });
    } finally {
      setResolvingUrl(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-[var(--pk-text)]">
            ค้นหาสินค้าปักตะกร้า — {PLATFORM_META[platform].label}
          </h1>
          <p className="text-xs text-[var(--pk-text-muted)]">
            ขอบเขตผลลัพธ์:{" "}
            <strong className="text-[var(--pk-text-secondary)]">{scopeLabelTh}</strong> • พบ{" "}
            <strong className="tabular-nums text-[var(--pk-text)]">
              {totalCount.toLocaleString("th-TH")}
            </strong>{" "}
            สินค้า (แสดง {loadedCount.toLocaleString("th-TH")} รายการผ่าน Virtualized Table)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenImport}
            data-testid="open-csv-import-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer min-h-[38px]"
          >
            <Upload className="size-3.5 text-[var(--pk-accent)]" />
            นำเข้า CSV
          </button>
          {selectedProducts.length >= 2 && selectedProducts.length <= 4 && (
            <button
              type="button"
              onClick={onOpenCompare}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--pk-accent)] cursor-pointer min-h-[38px]"
            >
              <GitCompare className="size-3.5" />
              เปรียบเทียบ ({selectedProducts.length})
            </button>
          )}
          {selectedProducts.length > 0 && (
            <button
              type="button"
              onClick={() => onBatchSave(selectedProducts.map((p) => p.id))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] cursor-pointer min-h-[38px]"
            >
              <Bookmark className="size-3.5" />
              บันทึกชุด ({selectedProducts.length})
            </button>
          )}
        </div>
      </div>

      {/* Main Search + URL/ID Resolver */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        <div className="relative lg:col-span-7">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-[var(--pk-text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="product-search-input"
            value={queryInput}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onQuerySubmit(queryInput);
            }}
            placeholder="ค้นหาชื่อสินค้าไทย/อังกฤษ, รหัส 19 หลัก, SKU หรือชื่อร้าน เช่น พัดลม, FAN-W"
            aria-label="ค้นหาสินค้า"
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] pl-9 pr-9 py-2.5 text-sm text-[var(--pk-text)] placeholder:text-[var(--pk-text-muted)]"
          />
          {queryInput && (
            <button
              type="button"
              aria-label="ล้างคำค้น"
              onClick={onClearQuery}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--pk-text-muted)] hover:text-[var(--pk-text)] cursor-pointer"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleResolveUrl} className="flex gap-2 lg:col-span-5">
          <div className="relative flex-1">
            <Link2
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-[var(--pk-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="url-resolver-input"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={`วางลิงก์ ${PLATFORM_META[platform].label} หรือรหัสสินค้า`}
              aria-label="ตรวจสอบลิงก์หรือรหัสสินค้า"
              className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] pl-9 pr-3 py-2.5 text-xs text-[var(--pk-text)]"
            />
          </div>
          <button
            type="submit"
            disabled={resolvingUrl}
            className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] hover:border-[var(--pk-accent)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] shrink-0 cursor-pointer"
          >
            {resolvingUrl ? "กำลังตรวจ..." : "ตรวจลิงก์"}
          </button>
        </form>
      </div>

      {resolveResult && (
        <div
          role="status"
          data-testid="url-resolve-feedback"
          className={`rounded-lg px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
            resolveResult.ok
              ? "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
              : "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
          }`}
        >
          <div>
            <strong>{resolveResult.messageTh}</strong>
            {resolveResult.remediationTh && (
              <span className="block mt-0.5">{resolveResult.remediationTh}</span>
            )}
          </div>
          {resolveResult.ok && resolveResult.productPk && (
            <Link
              href={`/${platform}/products/${resolveResult.productPk}`}
              className="rounded-md bg-[var(--pk-accent)] px-2.5 py-1 text-xs font-semibold text-[var(--pk-on-accent)]"
            >
              เปิดหน้ารายละเอียด
            </Link>
          )}
        </div>
      )}

      {/* Active Filter Chips + Toolbar Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenMobileFilter}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] min-h-[40px] cursor-pointer"
          >
            <SlidersHorizontal className="size-4 text-[var(--pk-accent)]" />
            ตัวกรอง {activeChips.length > 0 ? `(${activeChips.length})` : ""}
          </button>
          <button
            type="button"
            onClick={onToggleSidebar}
            className="hidden lg:inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)] cursor-pointer"
          >
            {sidebarOpen ? (
              <ChevronLeft className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
            {sidebarOpen ? "ซ่อนแผงกรอง" : "แสดงแผงกรอง"}
          </button>

          {activeChips.map((chip) => (
            <span
              key={chip.label}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--pk-accent)]"
            >
              {chip.label}
              <button
                type="button"
                onClick={chip.clear}
                aria-label={`ลบเงื่อนไข ${chip.label}`}
                className="hover:opacity-75 cursor-pointer"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {activeChips.length > 0 && (
            <button
              type="button"
              onClick={onClearAllFilters}
              className="text-xs font-semibold text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] underline cursor-pointer ml-1"
            >
              ล้างทั้งหมด
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <select
            aria-label="เรียงลำดับผลลัพธ์"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as ExplorerSortBy)}
            className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="est_commission_desc">เรียง: คอมฯ บาทสูงสุด</option>
            <option value="commission_pct_desc">เรียง: คอมฯ % สูงสุด</option>
            <option value="price_asc">เรียง: ราคาต่ำ → สูง</option>
            <option value="price_desc">เรียง: ราคาสูง → ต่ำ</option>
            <option value="updated_desc">เรียง: อัปเดตล่าสุด</option>
          </select>

          <div className="hidden md:inline-flex rounded-lg border border-[var(--pk-border)] p-0.5 bg-[var(--pk-surface-subtle)]">
            <button
              type="button"
              onClick={() => onViewModeChange("table")}
              aria-label="มุมมองตาราง"
              aria-pressed={viewMode === "table"}
              className={`rounded-md p-1.5 cursor-pointer ${
                viewMode === "table"
                  ? "bg-[var(--pk-surface)] text-[var(--pk-accent)] shadow-xs"
                  : "text-[var(--pk-text-muted)]"
              }`}
            >
              <Table2 className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("cards")}
              aria-label="มุมมองการ์ด"
              aria-pressed={viewMode === "cards"}
              className={`rounded-md p-1.5 cursor-pointer ${
                viewMode === "cards"
                  ? "bg-[var(--pk-surface)] text-[var(--pk-accent)] shadow-xs"
                  : "text-[var(--pk-text-muted)]"
              }`}
            >
              <LayoutGrid className="size-4" />
            </button>
          </div>

          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => setColumnMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--pk-text-secondary)] cursor-pointer"
            >
              <Columns3 className="size-3.5" />
              คอลัมน์
            </button>
            {columnMenuOpen && (
              <div className="absolute right-0 mt-1 z-30 w-48 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2.5 shadow-md text-xs space-y-1.5">
                <div className="flex items-center justify-between border-b border-[var(--pk-border)] pb-1.5 mb-1">
                  <span className="font-semibold">ความแน่นแถว</span>
                  <button
                    type="button"
                    onClick={onToggleDensity}
                    className="text-[var(--pk-accent)] font-semibold cursor-pointer"
                  >
                    {density === "compact" ? "กระชับ" : "ปกติ"}
                  </button>
                </div>
                {TOGGLEABLE_COLUMNS.map((col) => (
                  <label key={col.id} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={columnVisibility[col.id] !== false}
                      onChange={() => onToggleColumn(col.id)}
                      className="accent-[var(--pk-accent)]"
                    />
                    <span>{col.labelTh}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
