"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Save, SlidersHorizontal, X } from "lucide-react";
import {
  EXPLORER_CATEGORIES,
  type ExplorerFilterState,
  type SavedSearchItem,
} from "./types";

export interface ExplorerFiltersProps {
  filters: ExplorerFilterState;
  savedSearches: SavedSearchItem[];
  onPatchFilters: (patch: Partial<ExplorerFilterState>) => void;
  onClearAll: () => void;
  onSaveCurrentFilter: () => void;
  onApplySavedSearch: (savedSearch: SavedSearchItem) => void;
}

export function ExplorerFilterForm({
  filters,
  savedSearches,
  onPatchFilters,
  onClearAll,
  onSaveCurrentFilter,
  onApplySavedSearch,
}: ExplorerFiltersProps) {
  const [extraOpen, setExtraOpen] = useState(
    Boolean(
      filters.sourceFilter ||
        filters.importMethod ||
        filters.skuQuery ||
        filters.inStockOnly ||
        filters.freeSampleOnly
    )
  );

  return (
    <div className="space-y-4 text-xs">
      {/* Primary Filter 1: Category */}
      <div>
        <label className="block font-semibold text-[var(--pk-text)] mb-1.5">หมวดหมู่สินค้า</label>
        <div className="flex flex-wrap gap-1.5">
          {EXPLORER_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onPatchFilters({ category: cat })}
              className={`rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors min-h-[36px] ${
                filters.category === cat
                  ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                  : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)]"
              }`}
            >
              {cat === "all" ? "ทุกหมวด" : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Primary Filter 2: Price Range */}
      <div>
        <label className="block font-semibold text-[var(--pk-text)] mb-1.5">ช่วงราคา (บาท)</label>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            placeholder="ต่ำสุด"
            aria-label="ราคาต่ำสุด (บาท)"
            value={filters.minPrice}
            onChange={(e) => onPatchFilters({ minPrice: e.target.value })}
            className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-xs tabular-nums min-h-[40px]"
          />
          <input
            type="number"
            min={0}
            placeholder="สูงสุด"
            aria-label="ราคาสูงสุด (บาท)"
            value={filters.maxPrice}
            onChange={(e) => onPatchFilters({ maxPrice: e.target.value })}
            className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-xs tabular-nums min-h-[40px]"
          />
        </div>
      </div>

      {/* Primary Filter 3: Min Commission */}
      <div>
        <label className="block font-semibold text-[var(--pk-text)] mb-1.5">
          ค่าคอมมิชชันขั้นต่ำ
        </label>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            max={100}
            placeholder="% ขั้นต่ำ"
            aria-label="ค่าคอมมิชชันขั้นต่ำ (%)"
            value={filters.minCommPct}
            onChange={(e) => onPatchFilters({ minCommPct: e.target.value })}
            className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-xs tabular-nums min-h-[40px]"
          />
          <input
            type="number"
            min={0}
            placeholder="บาท/ออเดอร์"
            aria-label="ค่าคอมมิชชันขั้นต่ำ (บาทต่อออเดอร์)"
            value={filters.minCommBaht}
            onChange={(e) => onPatchFilters({ minCommBaht: e.target.value })}
            className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-xs tabular-nums min-h-[40px]"
          />
        </div>
      </div>

      {/* Primary Filter 4: Attach Status */}
      <div className="border-t border-[var(--pk-border)] pt-3">
        <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
          <input
            type="checkbox"
            checked={filters.attachableOnly}
            onChange={(e) => onPatchFilters({ attachableOnly: e.target.checked })}
            className="size-4 accent-[var(--pk-accent)]"
          />
          <span>เฉพาะผู้ใช้ระบุว่าปักตะกร้าได้</span>
        </label>
      </div>

      {/* Collapsible "เพิ่มเติม" Extra Filters */}
      <div className="border-t border-[var(--pk-border)] pt-3">
        <button
          type="button"
          onClick={() => setExtraOpen((v) => !v)}
          aria-expanded={extraOpen}
          className="w-full flex items-center justify-between font-semibold text-[var(--pk-text)] cursor-pointer min-h-[36px]"
        >
          <span>ตัวกรองเพิ่มเติม (แหล่ง / SKU / สต๊อก)</span>
          {extraOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>

        {extraOpen && (
          <div className="mt-2.5 space-y-3">
            <div>
              <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                ค้นหารหัส SKU / ชื่อรุ่น
              </label>
              <input
                type="text"
                placeholder="เช่น FAN-W, ดำ"
                aria-label="ค้นหารหัส SKU"
                value={filters.skuQuery}
                onChange={(e) => onPatchFilters({ skuQuery: e.target.value })}
                className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-xs min-h-[40px]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                แหล่งข้อมูล / วิธีนำเข้า
              </label>
              <select
                aria-label="กรองตามแหล่งข้อมูล"
                value={filters.importMethod || (filters.sourceFilter === "DEMO" ? "demo" : "")}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "demo") {
                    onPatchFilters({ sourceFilter: "DEMO", importMethod: "" });
                  } else if (val === "") {
                    onPatchFilters({ sourceFilter: "", importMethod: "" });
                  } else {
                    onPatchFilters({ sourceFilter: "MANUAL_IMPORT", importMethod: val });
                  }
                }}
                className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-xs min-h-[40px]"
              >
                <option value="">ทุกแหล่งในบัญชีนี้</option>
                <option value="file">ไฟล์ / วางตาราง</option>
                <option value="screenshot">รูปแคปหน้าจอ</option>
                <option value="link">ลิงก์สินค้า</option>
                <option value="manual">กรอกเอง</option>
                <option value="demo">จำลอง (DEMO)</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={filters.inStockOnly}
                  onChange={(e) => onPatchFilters({ inStockOnly: e.target.checked })}
                  className="size-4 accent-[var(--pk-accent)]"
                />
                <span>มีสต๊อกพร้อมขาย (&gt; 0)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={filters.freeSampleOnly}
                  onChange={(e) => onPatchFilters({ freeSampleOnly: e.target.checked })}
                  className="size-4 accent-[var(--pk-accent)]"
                />
                <span>มีตัวอย่างฟรี (ตามข้อมูลที่รองรับ)</span>
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="flex gap-2 pt-2 border-t border-[var(--pk-border)]">
        <button
          type="button"
          onClick={onClearAll}
          className="flex-1 rounded-md border border-[var(--pk-border)] px-2.5 py-2 font-semibold text-[var(--pk-text-secondary)] hover:bg-[var(--pk-surface-subtle)] cursor-pointer min-h-[40px]"
        >
          ล้างทั้งหมด
        </button>
        <button
          type="button"
          onClick={onSaveCurrentFilter}
          className="inline-flex items-center justify-center gap-1 rounded-md bg-[var(--pk-surface-subtle)] px-3 py-2 font-semibold text-[var(--pk-accent)] hover:bg-[var(--pk-accent-soft)] cursor-pointer min-h-[40px]"
        >
          <Save className="size-3.5" />
          บันทึก
        </button>
      </div>

      {savedSearches.length > 0 && (
        <div className="border-t border-[var(--pk-border)] pt-3">
          <p className="font-semibold text-[var(--pk-text-muted)] mb-1.5">ตัวกรองที่บันทึกไว้</p>
          <div className="space-y-1">
            {savedSearches.map((ss) => (
              <button
                key={ss.id}
                type="button"
                onClick={() => onApplySavedSearch(ss)}
                className="w-full rounded-md px-2 py-1.5 text-left text-xs text-[var(--pk-text-secondary)] hover:bg-[var(--pk-surface-subtle)] truncate cursor-pointer min-h-[36px]"
              >
                {ss.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ExplorerFilterSidebar(props: ExplorerFiltersProps) {
  return (
    <aside
      aria-label="แผงตัวกรองสินค้า"
      className="hidden lg:block w-[264px] shrink-0 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs sticky top-[76px]"
    >
      <h2 className="text-sm font-bold text-[var(--pk-text)] mb-3 flex items-center gap-1.5">
        <SlidersHorizontal className="size-4 text-[var(--pk-accent)]" />
        ตัวกรองสินค้า
      </h2>
      <ExplorerFilterForm {...props} />
    </aside>
  );
}

export function ExplorerMobileFilterDrawer({
  open,
  totalCount,
  onClose,
  ...filterProps
}: ExplorerFiltersProps & {
  open: boolean;
  totalCount: number;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ตัวกรองสินค้ามือถือ"
      className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-h-[85vh] overflow-y-auto rounded-t-2xl border-t border-[var(--pk-border)] bg-[var(--pk-surface)] p-5 pb-8">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--pk-border)] mb-4">
          <h2 className="text-base font-bold">ตัวกรองสินค้า</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-[var(--pk-text-muted)] min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
            aria-label="ปิดตัวกรอง"
          >
            <X className="size-5" />
          </button>
        </div>
        <ExplorerFilterForm {...filterProps} />
        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-lg bg-[var(--pk-accent)] py-3 text-sm font-semibold text-[var(--pk-on-accent)] min-h-[44px] cursor-pointer"
        >
          ดูผลลัพธ์ ({totalCount.toLocaleString("th-TH")} รายการ)
        </button>
      </div>
    </div>
  );
}
