"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { VisibilityState } from "@tanstack/react-table";
import {
  Search,
  SlidersHorizontal,
  X,
  Upload,
  Plus,
  Bookmark,
  Columns3,
  LayoutGrid,
  Table2,
  GitCompare,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  UserCircle2,
  FileSpreadsheet,
  Image as ImageIcon,
  Link2,
  PenLine,
  FlaskConical,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { resolveProductInput } from "@/lib/domain/url-resolver";
import type { CatalogProductSummary } from "@/server/providers/types";
import type { AddProductTab } from "../import";
import {
  EXPLORER_CATEGORIES,
  TOGGLEABLE_COLUMNS,
  type ActiveFilterChip,
  type ExplorerAccountOption,
  type ExplorerFilterState,
  type ExplorerSortBy,
  type ExplorerViewMode,
  type TableDensity,
  type ToggleableColumnId,
  type UrlResolveResult,
} from "./types";

export interface ExplorerToolbarProps {
  platform: PlatformId;
  activeAccountId: string;
  activeAccountName: string;
  accounts: ExplorerAccountOption[];
  scopeLabelTh: string;
  latestObservedAt: string | null;
  presentSourceMethods: {
    file: number;
    screenshot: number;
    link: number;
    manual: number;
    demo: number;
  };
  totalCount: number;
  loadedCount: number;
  selectedProducts: CatalogProductSummary[];
  filters: ExplorerFilterState;
  viewMode: ExplorerViewMode;
  density: TableDensity;
  sidebarOpen: boolean;
  columnVisibility: VisibilityState;
  activeChips: ActiveFilterChip[];
  onPatchFilters: (patch: Partial<ExplorerFilterState>) => void;
  onQuerySubmit: (value: string) => void;
  onClearQuery: () => void;
  onViewModeChange: (mode: ExplorerViewMode) => void;
  onToggleDensity: () => void;
  onToggleColumn: (columnId: ToggleableColumnId) => void;
  onToggleSidebar: () => void;
  onOpenMobileFilter: () => void;
  onClearAllFilters: () => void;
  onOpenAddProduct: (tab?: AddProductTab) => void;
  onOpenCompare: () => void;
  onBatchSave: (productPks: string[]) => void;
}

function looksLikeUrlOrProductId(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^(?:https?|ftp|javascript):/i.test(trimmed)) return true;
  if (/https?:\/\//i.test(trimmed)) return true;
  if (/^\d{6,}$/.test(trimmed)) return true;
  if (/^\d+(?:\.\d+)?[eE]\+\d+$/.test(trimmed)) return true;
  if (/(?:shopee\.co\.th|shp\.ee|tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com)/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function ExplorerToolbar({
  platform,
  activeAccountId,
  activeAccountName,
  accounts,
  scopeLabelTh,
  latestObservedAt,
  presentSourceMethods,
  totalCount,
  loadedCount,
  selectedProducts,
  filters,
  viewMode,
  density,
  sidebarOpen,
  columnVisibility,
  activeChips,
  onPatchFilters,
  onQuerySubmit,
  onClearQuery,
  onViewModeChange,
  onToggleDensity,
  onToggleColumn,
  onToggleSidebar,
  onOpenMobileFilter,
  onClearAllFilters,
  onOpenAddProduct,
  onOpenCompare,
  onBatchSave,
}: ExplorerToolbarProps) {
  const router = useRouter();
  const currentScopeKey = `${platform}:${filters.accountId || activeAccountId}`;
  const [resolveState, setResolveState] = useState<{
    scopeKey: string;
    result: UrlResolveResult;
  } | null>(null);
  const resolveResult =
    resolveState && resolveState.scopeKey === currentScopeKey ? resolveState.result : null;
  const setResolveResult = (next: UrlResolveResult | null, scopeKey = currentScopeKey) => {
    setResolveState(next ? { scopeKey, result: next } : null);
  };
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);

  const resolveAbortRef = useRef<AbortController | null>(null);

  // Abort any in-flight resolve immediately when platform or active account changes (T15 isolation)
  useEffect(() => {
    return () => {
      resolveAbortRef.current?.abort();
    };
  }, [currentScopeKey]);

  const runResolveInput = async (raw: string) => {
    const trimmed = raw.trim();
    const requestScopeKey = currentScopeKey;
    if (!trimmed) {
      setResolveResult(null);
      return;
    }

    // Strict client-side URL/ID parser first (ZERO external fetch, NEVER sends wrong-platform links!)
    const localResolved = resolveProductInput(trimmed, platform);
    if (!localResolved.ok || !localResolved.productId) {
      setResolveResult(
        {
          ok: false,
          kind: localResolved.kind,
          detectedPlatform: localResolved.detectedPlatform,
          cleanProductUrl: localResolved.cleanProductUrl,
          isSafeExternalUrl: localResolved.isSafeExternalUrl,
          messageTh: localResolved.messageTh,
          remediationTh: localResolved.remediationTh,
        },
        requestScopeKey
      );
      return;
    }

    resolveAbortRef.current?.abort();
    const ctrl = new AbortController();
    resolveAbortRef.current = ctrl;
    setResolvingUrl(true);
    try {
      const res = await fetch("/api/catalog/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          platform,
          input: trimmed,
          accountId:
            filters.accountId ||
            (activeAccountId && activeAccountId !== "default" ? activeAccountId : undefined),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as UrlResolveResult;
      if (ctrl.signal.aborted) return;
      setResolveResult(data, requestScopeKey);
      if (data.ok && data.foundInCatalog !== false && data.kind !== "not_found_in_scope" && data.productId) {
        onQuerySubmit(data.productId);
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setResolveResult({ ok: false, messageTh: "ไม่สามารถตรวจสอบลิงก์ได้ในขณะนี้" }, requestScopeKey);
    } finally {
      if (!ctrl.signal.aborted) setResolvingUrl(false);
    }
  };

  const handleUnifiedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = filters.queryInput.trim();
    if (!trimmed) {
      setResolveResult(null);
      onQuerySubmit("");
      return;
    }
    if (looksLikeUrlOrProductId(trimmed)) {
      void runResolveInput(trimmed);
    } else {
      setResolveResult(null);
      onQuerySubmit(trimmed);
    }
  };

  const handleSearchPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData?.getData("text/plain")?.trim();
    if (text && looksLikeUrlOrProductId(text)) {
      window.setTimeout(() => {
        void runResolveInput(text);
      }, 0);
    }
  };

  const handleSearchChange = (value: string) => {
    onPatchFilters({ queryInput: value });
    if (!value.trim()) {
      setResolveResult(null);
      onClearQuery();
    }
  };

  const extraFilterCount =
    (filters.sourceFilter ? 1 : 0) +
    (filters.importMethod ? 1 : 0) +
    (filters.skuQuery.trim() ? 1 : 0) +
    (filters.inStockOnly ? 1 : 0) +
    (filters.freeSampleOnly ? 1 : 0);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 sm:p-4 shadow-xs min-w-0 max-w-full">
      {/* Top Context Strip: Platform + Account + Source Scope Badges + Latest Observed Time + CTAs */}
      <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
        <div className="min-w-0 max-w-full flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[var(--pk-text)]">
              ค้นหาสินค้าปักตะกร้า — {PLATFORM_META[platform].label}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--pk-text-secondary)] max-w-full min-w-0">
              <UserCircle2 className="size-3.5 text-[var(--pk-accent)] shrink-0" />
              {accounts.length > 1 ? (
                <select
                  aria-label="เลือกพื้นที่บัญชี"
                  value={filters.accountId || activeAccountId}
                  onChange={(e) => {
                    resolveAbortRef.current?.abort();
                    setResolveResult(null);
                    onPatchFilters({ accountId: e.target.value });
                  }}
                  className="min-w-0 max-w-[calc(100vw-6rem)] sm:max-w-[280px] truncate bg-transparent text-[11px] font-semibold text-[var(--pk-text)] focus:outline-none cursor-pointer"
                >
                  {accounts.map((acc) => (
                    <option key={acc.accountId} value={acc.accountId}>
                      {acc.displayName} ({acc.accountId})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="truncate max-w-[200px]">{activeAccountName}</span>
              )}
            </span>
          </div>

          {/* Source scope badges (ไฟล์ / รูปแคป / ลิงก์ / กรอกเอง / จำลอง) + observed time */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--pk-text-muted)]">
            <span className="font-semibold text-[var(--pk-text-secondary)]">{scopeLabelTh}</span>
            <span>•</span>
            <span>
              พบ{" "}
              <strong className="tabular-nums text-[var(--pk-text)]">
                {totalCount.toLocaleString("th-TH")}
              </strong>{" "}
              สินค้า (โหลดแล้ว {loadedCount.toLocaleString("th-TH")})
            </span>
            {latestObservedAt && (
              <>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" /> ข้อมูลล่าสุด:{" "}
                  <strong className="font-mono text-[var(--pk-text-secondary)]">
                    {latestObservedAt.slice(0, 10)}
                  </strong>
                </span>
              </>
            )}
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            aria-label="ป้ายแหล่งข้อมูลในหน้านี้"
          >
            {[
              {
                key: "file",
                label: "ไฟล์",
                count: presentSourceMethods.file,
                icon: FileSpreadsheet,
                active: filters.importMethod === "file",
                onClick: () =>
                  onPatchFilters({
                    importMethod: filters.importMethod === "file" ? "" : "file",
                    sourceFilter: filters.importMethod === "file" ? "" : "MANUAL_IMPORT",
                  }),
              },
              {
                key: "screenshot",
                label: "รูปแคป",
                count: presentSourceMethods.screenshot,
                icon: ImageIcon,
                active: filters.importMethod === "screenshot",
                onClick: () =>
                  onPatchFilters({
                    importMethod: filters.importMethod === "screenshot" ? "" : "screenshot",
                    sourceFilter: filters.importMethod === "screenshot" ? "" : "MANUAL_IMPORT",
                  }),
              },
              {
                key: "link",
                label: "ลิงก์",
                count: presentSourceMethods.link,
                icon: Link2,
                active: filters.importMethod === "link",
                onClick: () =>
                  onPatchFilters({
                    importMethod: filters.importMethod === "link" ? "" : "link",
                    sourceFilter: filters.importMethod === "link" ? "" : "MANUAL_IMPORT",
                  }),
              },
              {
                key: "manual",
                label: "กรอกเอง",
                count: presentSourceMethods.manual,
                icon: PenLine,
                active: filters.importMethod === "manual",
                onClick: () =>
                  onPatchFilters({
                    importMethod: filters.importMethod === "manual" ? "" : "manual",
                    sourceFilter: filters.importMethod === "manual" ? "" : "MANUAL_IMPORT",
                  }),
              },
              {
                key: "demo",
                label: "จำลอง",
                count: presentSourceMethods.demo,
                icon: FlaskConical,
                active: filters.sourceFilter === "DEMO",
                onClick: () =>
                  onPatchFilters({
                    sourceFilter: filters.sourceFilter === "DEMO" ? "" : "DEMO",
                    importMethod: "",
                  }),
              },
            ].map((badge) => {
              const Icon = badge.icon;
              return (
                <button
                  key={badge.key}
                  type="button"
                  onClick={badge.onClick}
                  aria-pressed={badge.active}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors cursor-pointer ${
                    badge.active
                      ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
                      : "border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/70 text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)]/50"
                  }`}
                >
                  <Icon className="size-3 shrink-0" aria-hidden="true" />
                  {badge.label}
                  {badge.count > 0 && (
                    <span className="tabular-nums opacity-75">({badge.count})</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Primary CTA: "เพิ่มสินค้า" + shortcut "นำเข้า CSV" + selection actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenAddProduct("file")}
            data-testid="open-add-product-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3.5 py-2 text-xs font-bold text-[var(--pk-on-accent)] shadow-xs cursor-pointer min-h-[44px]"
          >
            <Plus className="size-4" />
            เพิ่มสินค้า
          </button>
          <button
            type="button"
            onClick={() => onOpenAddProduct("file")}
            data-testid="open-csv-import-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer min-h-[44px]"
          >
            <Upload className="size-3.5 text-[var(--pk-accent)]" />
            นำเข้า CSV
          </button>
          {selectedProducts.length >= 2 && selectedProducts.length <= 4 && (
            <button
              type="button"
              data-testid="open-compare-btn"
              onClick={onOpenCompare}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--pk-accent)] cursor-pointer min-h-[44px]"
            >
              <GitCompare className="size-3.5" />
              เปรียบเทียบ ({selectedProducts.length})
            </button>
          )}
          {selectedProducts.length > 0 && (
            <button
              type="button"
              data-testid="batch-save-btn"
              onClick={() => onBatchSave(selectedProducts.map((p) => p.id))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] cursor-pointer min-h-[44px]"
            >
              <Bookmark className="size-3.5" />
              บันทึกชุด ({selectedProducts.length})
            </button>
          )}
        </div>
      </div>

      {/* Big Unified Search Bar: "ค้นหาสินค้า หรือวางลิงก์" */}
      <form onSubmit={handleUnifiedSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-[var(--pk-text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="product-search-input"
            value={filters.queryInput}
            onChange={(e) => handleSearchChange(e.target.value)}
            onPaste={handleSearchPaste}
            placeholder={`ค้นหาสินค้า หรือวางลิงก์ ${PLATFORM_META[platform].label} / รหัสสินค้า 19 หลัก / ชื่อร้าน`}
            aria-label="ค้นหาสินค้า หรือวางลิงก์"
            className="w-full rounded-xl border border-[var(--pk-border-input)] bg-[var(--pk-surface)] pl-10 pr-10 py-2.5 text-sm text-[var(--pk-text)] placeholder:text-[var(--pk-text-muted)] min-h-[44px]"
          />
          {filters.queryInput && (
            <button
              type="button"
              aria-label="ล้างคำค้น"
              onClick={() => {
                setResolveResult(null);
                onClearQuery();
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--pk-text-muted)] hover:text-[var(--pk-text)] cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={resolvingUrl}
          data-testid="product-search-submit-btn"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-5 py-2.5 text-xs font-bold text-[var(--pk-on-accent)] shrink-0 cursor-pointer min-h-[44px] disabled:opacity-50"
        >
          <Search className="size-4" />
          {resolvingUrl ? "กำลังตรวจ..." : "ค้นหา"}
        </button>
      </form>

      {/* URL / Product ID Resolver Feedback Banner */}
      {resolveResult && (() => {
        const isMatchedInCatalog =
          resolveResult.ok &&
          resolveResult.foundInCatalog !== false &&
          resolveResult.kind !== "not_found_in_scope";
        return (
        <div
          role="status"
          data-testid="url-resolve-feedback"
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            isMatchedInCatalog
              ? "border-[var(--pk-success)]/30 bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
              : "border-[var(--pk-warning)]/30 bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {isMatchedInCatalog ? (
              <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <strong className="block">{resolveResult.messageTh}</strong>
              {resolveResult.remediationTh && (
                <span className="block mt-0.5 opacity-90">{resolveResult.remediationTh}</span>
              )}
              {resolveResult.localMatches && resolveResult.localMatches.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {resolveResult.localMatches.map((m) => (
                    <Link
                      key={m.productPk}
                      href={`/${platform}/products/${encodeURIComponent(m.productPk)}`}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--pk-surface)] border border-[var(--pk-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)]"
                    >
                      เปิด: {m.title} ({m.shopName})
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {resolveResult.kind === "wrong_platform" && resolveResult.detectedPlatform && (
              <button
                type="button"
                onClick={() => router.push(`/${resolveResult.detectedPlatform}/products`)}
                className="rounded-lg bg-[var(--pk-surface)] border border-[var(--pk-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-text)] cursor-pointer min-h-[36px]"
              >
                สลับไป {PLATFORM_META[resolveResult.detectedPlatform].label}
              </button>
            )}
            {resolveResult.kind === "short_link_needs_full" &&
              resolveResult.isSafeExternalUrl &&
              resolveResult.cleanProductUrl && (
                <a
                  href={resolveResult.cleanProductUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--pk-surface)] border border-[var(--pk-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-text)] min-h-[36px]"
                >
                  เปิดลิงก์ในแท็บใหม่ <ExternalLink className="size-3.5" />
                </a>
              )}
            {resolveResult.kind === "not_found_in_scope" && (
              <button
                type="button"
                onClick={() => onOpenAddProduct("quick")}
                className="rounded-lg bg-[var(--pk-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer min-h-[36px]"
              >
                เพิ่มสินค้ารหัสนี้
              </button>
            )}
            {resolveResult.ok && resolveResult.productPk && (
              <Link
                href={`/${platform}/products/${encodeURIComponent(resolveResult.productPk)}`}
                className="rounded-lg bg-[var(--pk-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)] min-h-[36px] inline-flex items-center"
              >
                เปิดหน้ารายละเอียด
              </Link>
            )}
            <button
              type="button"
              onClick={() => setResolveResult(null)}
              aria-label="ปิดผลตรวจลิงก์"
              className="rounded p-1 hover:opacity-75 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        );
      })()}

      {/* Primary Quick Filters Strip (Category, Price, Min Commission, Attach Status + "เพิ่มเติม") */}
      <div className="hidden md:flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--pk-border)]/60 text-xs">
        <select
          aria-label="กรองหมวดหมู่ด่วน"
          value={filters.category}
          onChange={(e) => onPatchFilters({ category: e.target.value })}
          className="rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs min-h-[36px]"
        >
          {EXPLORER_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat === "all" ? "หมวดหมู่: ทั้งหมด" : `หมวด: ${cat}`}
            </option>
          ))}
        </select>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1 min-h-[36px]">
          <span className="text-[11px] text-[var(--pk-text-muted)]">ราคา ฿</span>
          <input
            type="number"
            min={0}
            placeholder="ต่ำสุด"
            aria-label="ราคาต่ำสุดด่วน"
            value={filters.minPrice}
            onChange={(e) => onPatchFilters({ minPrice: e.target.value })}
            className="w-16 bg-transparent text-xs tabular-nums focus:outline-none"
          />
          <span className="text-[var(--pk-text-muted)]">–</span>
          <input
            type="number"
            min={0}
            placeholder="สูงสุด"
            aria-label="ราคาสูงสุดด่วน"
            value={filters.maxPrice}
            onChange={(e) => onPatchFilters({ maxPrice: e.target.value })}
            className="w-16 bg-transparent text-xs tabular-nums focus:outline-none"
          />
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1 min-h-[36px]">
          <span className="text-[11px] text-[var(--pk-text-muted)]">คอมฯ ≥</span>
          <input
            type="number"
            min={0}
            max={100}
            placeholder="%"
            aria-label="คอมมิชชันขั้นต่ำ %"
            value={filters.minCommPct}
            onChange={(e) => onPatchFilters({ minCommPct: e.target.value })}
            className="w-12 bg-transparent text-xs tabular-nums focus:outline-none"
          />
          <span className="text-[var(--pk-text-muted)]">%</span>
        </div>

        <button
          type="button"
          onClick={() => onPatchFilters({ attachableOnly: !filters.attachableOnly })}
          aria-pressed={filters.attachableOnly}
          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer min-h-[36px] ${
            filters.attachableOnly
              ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
              : "border-[var(--pk-border-input)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)]"
          }`}
        >
          เฉพาะผู้ใช้ระบุว่าปักได้
        </button>

        {/* "เพิ่มเติม" Collapsible Popover for Extra Filters */}
        <div className="relative">
          <button
            type="button"
            data-testid="more-filters-toggle"
            onClick={() => setMoreFiltersOpen((v) => !v)}
            aria-expanded={moreFiltersOpen}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer min-h-[36px] ${
              moreFiltersOpen || extraFilterCount > 0
                ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
                : "border-[var(--pk-border-input)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)]"
            }`}
          >
            เพิ่มเติม {extraFilterCount > 0 ? `(${extraFilterCount})` : ""}
            <ChevronDown className="size-3.5" />
          </button>

          {moreFiltersOpen && (
            <div className="absolute left-0 mt-1.5 z-30 w-72 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 shadow-lg space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--pk-text)] mb-1">
                  ค้นหารหัส SKU / ชื่อรุ่น
                </label>
                <input
                  type="text"
                  placeholder="เช่น FAN-W, ดำ"
                  value={filters.skuQuery}
                  onChange={(e) => onPatchFilters({ skuQuery: e.target.value })}
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--pk-text)] mb-1">
                  แหล่งข้อมูล / วิธีนำเข้า
                </label>
                <select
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
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs"
                >
                  <option value="">ทุกแหล่งในบัญชีนี้</option>
                  <option value="file">ไฟล์ / วางตาราง</option>
                  <option value="screenshot">รูปแคปหน้าจอ</option>
                  <option value="link">ลิงก์สินค้า</option>
                  <option value="manual">กรอกเอง</option>
                  <option value="demo">จำลอง (DEMO)</option>
                </select>
              </div>
              <div className="space-y-2 pt-1 border-t border-[var(--pk-border)]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filters.inStockOnly}
                    onChange={(e) => onPatchFilters({ inStockOnly: e.target.checked })}
                    className="size-4 accent-[var(--pk-accent)]"
                  />
                  <span>มีสต๊อกพร้อมขาย (&gt; 0)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filters.freeSampleOnly}
                    onChange={(e) => onPatchFilters({ freeSampleOnly: e.target.checked })}
                    className="size-4 accent-[var(--pk-accent)]"
                  />
                  <span>มีตัวอย่างฟรี (ตามข้อมูลที่รองรับ)</span>
                </label>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setMoreFiltersOpen(false)}
                  className="rounded-md bg-[var(--pk-accent)] px-3 py-1 font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                >
                  เสร็จสิ้น
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Active Filter Chips + Toolbar Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="open-mobile-filter-btn"
            onClick={onOpenMobileFilter}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] min-h-[44px] cursor-pointer"
          >
            <SlidersHorizontal className="size-4 text-[var(--pk-accent)]" />
            ตัวกรอง {activeChips.length > 0 ? `(${activeChips.length})` : ""}
          </button>
          <button
            type="button"
            onClick={onToggleSidebar}
            className="hidden lg:inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)] cursor-pointer min-h-[36px]"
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
              className="text-xs font-semibold text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] underline cursor-pointer ml-1 min-h-[32px]"
            >
              ล้างทั้งหมด
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 max-w-full min-w-0">
          <select
            aria-label="เรียงลำดับผลลัพธ์"
            value={filters.sortBy}
            onChange={(e) => onPatchFilters({ sortBy: e.target.value as ExplorerSortBy })}
            className="max-w-full min-w-0 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-medium min-h-[40px]"
          >
            <option value="est_commission_desc">เรียงทั้งชุด: คอมฯ บาทสูงสุด</option>
            <option value="commission_pct_desc">เรียงทั้งชุด: คอมฯ % สูงสุด</option>
            <option value="price_asc">เรียงทั้งชุด: ราคาต่ำ → สูง</option>
            <option value="price_desc">เรียงทั้งชุด: ราคาสูง → ต่ำ</option>
            <option value="updated_desc">เรียงทั้งชุด: อัปเดตล่าสุด</option>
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
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--pk-text-secondary)] cursor-pointer min-h-[38px]"
            >
              <Columns3 className="size-3.5" />
              คอลัมน์
            </button>
            {columnMenuOpen && (
              <div className="absolute right-0 mt-1 z-30 w-56 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2.5 shadow-md text-xs space-y-1.5">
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
