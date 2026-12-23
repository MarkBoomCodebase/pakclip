"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
  type OnChangeFn,
  type VisibilityState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowUpDown, Bookmark, Check, Copy, ExternalLink, Eye, Loader2, Sparkles } from "lucide-react";
import type { PlatformId } from "@/lib/config";
import type { CatalogProductSummary } from "@/server/providers/types";
import {
  calculateSkuCommissionRange,
  formatBpsPercent,
  formatPriceRange,
  formatThbPreciseFromSatang,
} from "@/lib/domain/commission";
import {
  AttachStatusBadge,
  ProductThumbnail,
  SourceBadge,
} from "@/components/source-badge";
import {
  buildProductDetailUrl,
  getExplorerSessionKey,
  resolveProductExternalLinks,
  resolveUnambiguousVariant,
  type ExplorerSortBy,
  type TableDensity,
} from "./types";

const columnHelper = createColumnHelper<CatalogProductSummary>();

export interface ExplorerTableProps {
  platform: PlatformId;
  activeAccountId: string;
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  isPartialPageFilter?: boolean;
  loadingMore: boolean;
  visible: boolean;
  density: TableDensity;
  sortBy: ExplorerSortBy;
  columnVisibility: VisibilityState;
  selectedIds: Set<string>;
  creatingBriefFor: string | null;
  onSortChange: (sort: ExplorerSortBy) => void;
  onColumnVisibilityChange: OnChangeFn<VisibilityState>;
  onToggleSelect: (id: string) => void;
  onSaveProduct: (product: CatalogProductSummary) => void;
  onQuickCreateBrief: (product: CatalogProductSummary) => void;
  onLoadMore: () => void;
}

export function ExplorerTable({
  platform,
  activeAccountId,
  items,
  totalCount,
  nextCursor,
  isPartialPageFilter,
  loadingMore,
  visible,
  density,
  sortBy,
  columnVisibility,
  selectedIds,
  creatingBriefFor,
  onSortChange,
  onColumnVisibilityChange,
  onToggleSelect,
  onSaveProduct,
  onQuickCreateBrief,
  onLoadMore,
}: ExplorerTableProps) {
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [copiedAffiliateId, setCopiedAffiliateId] = useState<string | null>(null);
  const sessionKey = getExplorerSessionKey(platform, activeAccountId);

  // Restore scroll position per platform + accountId cleanly
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(sessionKey);
      if (!raw || !tableScrollRef.current || items.length === 0) return;
      const parsed = JSON.parse(raw) as { scrollTop?: number };
      if (typeof parsed.scrollTop === "number" && parsed.scrollTop > 0) {
        tableScrollRef.current.scrollTop = parsed.scrollTop;
      }
    } catch {
      // Ignore
    }
  }, [sessionKey, items.length]);

  const saveScrollPos = () => {
    if (!tableScrollRef.current) return;
    try {
      const raw = window.sessionStorage.getItem(sessionKey);
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      parsed.scrollTop = tableScrollRef.current.scrollTop;
      window.sessionStorage.setItem(sessionKey, JSON.stringify(parsed));
    } catch {
      // Ignore
    }
  };

  // Only show optional sales/rating column automatically if real data exists AND user didn't explicitly toggle it off
  const hasRealSalesOrRating = useMemo(
    () =>
      items.some(
        (p) =>
          p.rating !== null ||
          p.reviewCount !== null ||
          Boolean(p.salesCountText) ||
          p.videoSales7d !== null
      ),
    [items]
  );

  const effectiveVisibility = useMemo<VisibilityState>(
    () => ({
      ...columnVisibility,
      salesRating:
        columnVisibility.salesRating === true
          ? true
          : columnVisibility.salesRating === false
            ? false
            : hasRealSalesOrRating,
    }),
    [columnVisibility, hasRealSalesOrRating]
  );

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: "select",
        header: () => <span className="sr-only">เลือก</span>,
        size: 36,
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={`เลือก ${row.original.title}`}
            checked={selectedIds.has(row.original.id)}
            onChange={() => onToggleSelect(row.original.id)}
            className="size-4 accent-[var(--pk-accent)] cursor-pointer"
          />
        ),
      }),
      columnHelper.accessor("title", {
        id: "product",
        header: "สินค้า / ร้านค้า",
        size: 268,
        cell: ({ row }) => {
          const p = row.original;
          const detailHref = buildProductDetailUrl(platform, p);
          const matchedVar = resolveUnambiguousVariant(p);
          return (
            <div className="flex items-center gap-2.5 min-w-0">
              <ProductThumbnail
                category={p.categoryL1}
                title={p.title}
                imageUrl={p.imageUrl}
                size="sm"
              />
              <div className="min-w-0">
                <Link
                  href={detailHref}
                  onClick={saveScrollPos}
                  className="block truncate font-semibold text-sm text-[var(--pk-text)] hover:text-[var(--pk-accent)]"
                >
                  {p.title}
                </Link>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--pk-text-muted)]">
                  <span className="truncate max-w-[120px]">{p.shopName}</span>
                  <span>•</span>
                  <span className="font-mono">{p.externalProductId}</span>
                  <SourceBadge source={p.source} importMethod={p.importMethod} />
                  {matchedVar && p.variants.length > 1 && (
                    <span className="rounded bg-[var(--pk-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--pk-accent)]">
                      รุ่นตรงเงื่อนไข: {matchedVar.skuId}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("categoryL1", {
        id: "category",
        header: "หมวดหมู่ / SKU",
        size: 105,
        cell: ({ getValue, row }) => (
          <div className="text-xs">
            <span className="font-medium text-[var(--pk-text-secondary)]">{getValue()}</span>
            <span className="block text-[11px] text-[var(--pk-text-muted)]">
              {row.original.variants.length > 0
                ? `${row.original.variants.length} รุ่น (SKU)`
                : "ระดับสินค้า"}
            </span>
          </div>
        ),
      }),
      columnHelper.accessor("minPriceSatang", {
        id: "price",
        header: () => (
          <div className="text-right">
            <button
              type="button"
              onClick={() => onSortChange(sortBy === "price_asc" ? "price_desc" : "price_asc")}
              className="inline-flex items-center gap-1 font-semibold hover:text-[var(--pk-accent)] cursor-pointer"
            >
              ราคา (บาท) <ArrowUpDown className="size-3" />
            </button>
          </div>
        ),
        size: 104,
        cell: ({ row }) => {
          const p = row.original;
          const matchedVar = resolveUnambiguousVariant(p);
          const priceDisplay = matchedVar
            ? formatPriceRange(matchedVar.listPriceSatang, matchedVar.listPriceSatang)
            : formatPriceRange(p.minPriceSatang, p.maxPriceSatang);
          return (
            <div className="text-right tabular-nums text-xs font-semibold text-[var(--pk-text)]">
              {priceDisplay}
              {p.variants.length > 1 && !matchedVar && (
                <span className="block text-[10px] font-normal text-[var(--pk-text-muted)]">
                  {p.variants.length} รุ่น
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor("maxEstCommissionSatang", {
        id: "commission",
        header: () => (
          <div className="text-right">
            <button
              type="button"
              onClick={() =>
                onSortChange(
                  sortBy === "est_commission_desc" ? "commission_pct_desc" : "est_commission_desc"
                )
              }
              className="inline-flex items-center gap-1 font-semibold hover:text-[var(--pk-accent)] cursor-pointer"
            >
              คอมฯ โดยประมาณ <ArrowUpDown className="size-3" />
            </button>
          </div>
        ),
        size: 148,
        cell: ({ row }) => {
          const p = row.original;
          const matchedVar = resolveUnambiguousVariant(p);
          const hasCap = p.variants.some((v) => v.capPolicy === "capped");
          const hasUnknownCap = p.variants.some((v) => v.capPolicy === "unknown");

          // Paired per-SKU calculation (T06): NEVER multiply max price of one SKU by max rate of another!
          let commDisplay = "—";
          let rateDisplay = formatBpsPercent(p.maxCommissionBps);

          if (matchedVar) {
            const singleRange = calculateSkuCommissionRange([
              {
                skuId: matchedVar.skuId,
                variantName: matchedVar.variantName,
                listPriceSatang: matchedVar.listPriceSatang,
                eligibleBaseSatang: matchedVar.eligibleBaseSatang,
                commissionBps: matchedVar.commissionBps,
                capPolicy: matchedVar.capPolicy,
                capSatang: matchedVar.capSatang,
              },
            ]);
            commDisplay =
              singleRange.maxCommissionSatang !== null
                ? `${formatThbPreciseFromSatang(singleRange.maxCommissionSatang)}/ออเดอร์`
                : "— (ขาดข้อมูล)";
            rateDisplay = formatBpsPercent(matchedVar.commissionBps);
          } else if (p.variants.length > 0) {
            const range = calculateSkuCommissionRange(
              p.variants.map((v) => ({
                skuId: v.skuId,
                variantName: v.variantName,
                listPriceSatang: v.listPriceSatang,
                eligibleBaseSatang: v.eligibleBaseSatang,
                commissionBps: v.commissionBps,
                capPolicy: v.capPolicy,
                capSatang: v.capSatang,
              }))
            );
            if (range.minCommissionSatang !== null && range.maxCommissionSatang !== null) {
              commDisplay =
                range.minCommissionSatang === range.maxCommissionSatang
                  ? `${formatThbPreciseFromSatang(range.maxCommissionSatang)}/ออเดอร์`
                  : `${range.formattedRangeTh}/ออเดอร์`;
            } else {
              commDisplay = "— (ขาดข้อมูล)";
            }
          } else if (p.maxEstCommissionSatang !== null) {
            commDisplay = `${formatThbPreciseFromSatang(p.maxEstCommissionSatang)}/ออเดอร์`;
          } else {
            commDisplay = "— (ขาดข้อมูล)";
          }

          return (
            <div className="text-right tabular-nums">
              <div className="text-xs font-bold text-[var(--pk-accent)]">{commDisplay}</div>
              <div className="text-[11px] text-[var(--pk-text-muted)]">
                เรต {rateDisplay}
                {hasCap ? " • มีเพดาน" : hasUnknownCap ? " • ไม่ทราบเพดาน" : ""}
              </div>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "salesRating",
        header: "ยอดขาย / คะแนน",
        size: 112,
        cell: ({ row }) => {
          const p = row.original;
          const hasSales = p.salesCountText || p.videoSales7d !== null;
          const hasRating = p.rating !== null;
          if (!hasSales && !hasRating) {
            return (
              <span
                className="text-xs text-[var(--pk-text-muted)]"
                title="ไม่มีข้อมูลยอดขายหรือคะแนนรีวิวจากแหล่งที่ผู้ใช้ป้อน"
              >
                —
              </span>
            );
          }
          return (
            <div className="text-xs tabular-nums">
              <div className="font-semibold text-[var(--pk-text)]">
                {p.salesCountText
                  ? `ขาย ${p.salesCountText}`
                  : p.videoSales7d !== null
                    ? `${p.videoSales7d.toLocaleString("th-TH")} ออเดอร์`
                    : "—"}
              </div>
              <div className="text-[11px] text-[var(--pk-text-muted)]">
                {p.rating !== null
                  ? `คะแนน ${p.rating.toFixed(1)}${p.reviewCount !== null ? ` (${p.reviewCount})` : ""}`
                  : "—"}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("demoShotIdea", {
        id: "videoSignal",
        header: "ไอเดีย 3 วิแรก",
        size: 165,
        cell: ({ row }) => (
          <div className="text-xs text-[var(--pk-text-secondary)]">
            {row.original.demoShotIdea ? (
              <p className="line-clamp-2">{row.original.demoShotIdea}</p>
            ) : (
              <span className="text-[var(--pk-text-muted)]">—</span>
            )}
          </div>
        ),
      }),
      columnHelper.accessor("totalStock", {
        id: "stock",
        header: () => <div className="text-right">สต๊อก</div>,
        size: 66,
        cell: ({ row }) => {
          const matchedVar = resolveUnambiguousVariant(row.original);
          const v = matchedVar ? matchedVar.stock : row.original.totalStock;
          if (v === null) {
            return (
              <div className="text-right">
                <span className="text-xs text-[var(--pk-text-muted)]" title="ไม่ทราบสต๊อก">
                  —
                </span>
              </div>
            );
          }
          return (
            <div className="text-right">
              <span
                className={`tabular-nums text-xs font-semibold ${
                  v === 0 ? "text-[var(--pk-danger)]" : "text-[var(--pk-text)]"
                }`}
              >
                {v === 0 ? "หมด (0)" : `${v.toLocaleString("th-TH")}`}
              </span>
            </div>
          );
        },
      }),
      columnHelper.accessor("attachStatus", {
        id: "attach",
        header: "สถานะปัก",
        size: 120,
        cell: ({ row }) => {
          const matchedVar = resolveUnambiguousVariant(row.original);
          const status = matchedVar ? matchedVar.canAttach : row.original.attachStatus;
          return (
            <div className="space-y-0.5">
              <AttachStatusBadge status={status} compact />
              <span className="block text-[10px] text-[var(--pk-text-muted)]">สร้างบรีฟได้</span>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: "การทำงาน",
        size: 310,
        cell: ({ row }) => {
          const p = row.original;
          const busy = creatingBriefFor === p.id;
          const detailHref = buildProductDetailUrl(platform, p);
          const links = resolveProductExternalLinks(platform, p);
          const isCopied = copiedAffiliateId === p.id;
          return (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSaveProduct(p)}
                aria-label={`บันทึก ${p.title}`}
                title="บันทึกเก็บไอเดีย"
                className="inline-flex items-center justify-center rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] p-1.5 text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] hover:text-[var(--pk-accent)] cursor-pointer min-h-[34px] min-w-[32px] shrink-0"
              >
                <Bookmark className="size-3.5" />
              </button>
              {links.primaryUrl && (
                <a
                  href={links.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`open-product-link-${p.id}`}
                  title={
                    links.isCanonicalFallback
                      ? "เปิดสินค้า (ลิงก์มาตรฐานจากรหัส)"
                      : "เปิดหน้าสินค้าต้นทาง"
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1.5 text-[11px] font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)] min-h-[34px] whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                  เปิดสินค้า
                </a>
              )}
              {links.affiliateUrl && (
                <button
                  type="button"
                  data-testid={`copy-affiliate-link-${p.id}`}
                  aria-label={`คัดลอกลิงก์ Affiliate ${p.title}`}
                  title={isCopied ? "คัดลอกลิงก์ Affiliate แล้ว" : "คัดลอกลิงก์ Affiliate"}
                  onClick={() => {
                    void navigator.clipboard?.writeText(links.affiliateUrl!).then(() => {
                      setCopiedAffiliateId(p.id);
                      window.setTimeout(() => {
                        setCopiedAffiliateId((prev) => (prev === p.id ? null : prev));
                      }, 1800);
                    });
                  }}
                  className="inline-flex items-center justify-center rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] p-1.5 text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] hover:text-[var(--pk-accent)] cursor-pointer min-h-[34px] min-w-[32px] shrink-0"
                >
                  {isCopied ? (
                    <Check className="size-3.5 text-[var(--pk-success)]" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
              <Link
                href={detailHref}
                onClick={saveScrollPos}
                title="ดูรายละเอียดและเครื่องคำนวณ"
                className="inline-flex items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1.5 text-[11px] font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] hover:text-[var(--pk-accent)] min-h-[34px] whitespace-nowrap shrink-0"
              >
                <Eye className="size-3.5" />
                ดู
              </Link>
              <button
                type="button"
                data-testid={`quick-brief-${p.externalProductId}`}
                disabled={busy}
                onClick={() => onQuickCreateBrief(p)}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50 min-h-[34px] whitespace-nowrap shrink-0"
              >
                {busy ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                สร้างบรีฟ
              </button>
            </div>
          );
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      platform,
      selectedIds,
      onToggleSelect,
      sortBy,
      onSortChange,
      creatingBriefFor,
      onQuickCreateBrief,
      onSaveProduct,
      sessionKey,
      copiedAffiliateId,
    ]
  );

  const table = useReactTable({
    data: items,
    columns,
    state: { columnVisibility: effectiveVisibility },
    onColumnVisibilityChange,
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => (density === "compact" ? 58 : 74),
    overscan: 8,
  });

  return (
    <div
      className={`${visible ? "hidden md:block" : "hidden"} rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] shadow-xs overflow-hidden`}
    >
      <div
        ref={tableScrollRef}
        data-testid="virtualized-table-container"
        onScroll={saveScrollPos}
        className="max-h-[68vh] overflow-auto relative"
      >
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-20 bg-[var(--pk-surface-subtle)] border-b border-[var(--pk-border)] text-xs text-[var(--pk-text-secondary)]">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header) => (
                  <th
                    key={header.id}
                    style={{ width: header.getSize() }}
                    className={`px-3 py-2.5 font-semibold whitespace-nowrap ${
                      header.id === "product"
                        ? "sticky left-0 z-30 bg-[var(--pk-surface-subtle)] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]"
                        : ""
                    }`}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              return (
                <tr
                  key={row.id}
                  data-testid="product-table-row"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    display: "table",
                    tableLayout: "fixed",
                  }}
                  className="border-b border-[var(--pk-border)] hover:bg-[var(--pk-surface-subtle)]/50 transition-colors"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      style={{ width: cell.column.getSize() }}
                      className={`px-3 py-2 align-middle ${
                        cell.column.id === "product"
                          ? "sticky left-0 z-10 bg-[var(--pk-surface)] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]"
                          : ""
                      }`}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination + Sort Scope Transparency Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 px-3.5 py-2.5 text-xs text-[var(--pk-text-muted)]">
        <div className="space-y-0.5">
          <span className="block">
            โหลดแล้ว {items.length.toLocaleString("th-TH")} จาก{" "}
            {totalCount.toLocaleString("th-TH")} รายการ (DOM Virtualized:{" "}
            {rowVirtualizer.getVirtualItems().length} แถว)
          </span>
          <span className="block text-[11px]">
            {isPartialPageFilter
              ? "หมายเหตุ: การเรียงลำดับบางเงื่อนไขทำงานบนชุดที่โหลดในหน้าปัจจุบัน"
              : "การเรียงลำดับคำนวณจากข้อมูลทั้งชุดในฐานข้อมูล (เรียงก่อนแบ่งหน้า) • ค่าที่ไม่มีแสดง —"}
          </span>
        </div>
        {nextCursor && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
            className="rounded-md bg-[var(--pk-accent)] px-3.5 py-2 font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50 min-h-[38px]"
          >
            {loadingMore ? "กำลังโหลดเพิ่ม..." : "โหลดเพิ่มอีก 100 รายการ"}
          </button>
        )}
      </div>
    </div>
  );
}
