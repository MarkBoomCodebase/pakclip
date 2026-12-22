"use client";

import React, { useEffect, useMemo, useRef } from "react";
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
import { ArrowUpDown, Bookmark, Loader2, Sparkles } from "lucide-react";
import type { PlatformId } from "@/lib/config";
import type { CatalogProductSummary } from "@/server/providers/types";
import {
  formatBpsPercent,
  formatPriceRange,
  formatThbPreciseFromSatang,
} from "@/lib/domain/commission";
import {
  AttachStatusBadge,
  ProductThumbnail,
  SourceBadge,
} from "@/components/source-badge";
import type { ExplorerSortBy, TableDensity } from "./types";

const columnHelper = createColumnHelper<CatalogProductSummary>();

export interface ExplorerTableProps {
  platform: PlatformId;
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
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
  onSaveProduct: (productId: string) => void;
  onQuickCreateBrief: (product: CatalogProductSummary) => void;
  onLoadMore: () => void;
}

export function ExplorerTable({
  platform,
  items,
  totalCount,
  nextCursor,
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

  // Restore scroll position on return
  useEffect(() => {
    const key = `pakclip_scroll_${platform}`;
    const savedScroll = window.sessionStorage.getItem(key);
    if (savedScroll && tableScrollRef.current && items.length > 0) {
      tableScrollRef.current.scrollTop = Number(savedScroll);
    }
  }, [platform, items.length]);

  // TanStack Table Columns (1440px unclipped widths: sum = 1,078px)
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
        header: "สินค้า / ร้านค้า (ล็อก)",
        size: 255,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center gap-2.5 min-w-0">
              <ProductThumbnail category={p.categoryL1} title={p.title} size="sm" />
              <div className="min-w-0">
                <Link
                  href={`/${platform}/products/${p.externalProductId}`}
                  onClick={() => {
                    if (tableScrollRef.current) {
                      window.sessionStorage.setItem(
                        `pakclip_scroll_${platform}`,
                        String(tableScrollRef.current.scrollTop)
                      );
                    }
                  }}
                  className="block truncate font-semibold text-sm text-[var(--pk-text)] hover:text-[var(--pk-accent)]"
                >
                  {p.title}
                </Link>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--pk-text-muted)]">
                  <span>{p.shopName}</span>
                  <span>•</span>
                  <span className="font-mono">{p.externalProductId}</span>
                  <SourceBadge source={p.source} />
                </div>
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("categoryL1", {
        id: "category",
        header: "หมวดหมู่",
        size: 94,
        cell: ({ getValue, row }) => (
          <div className="text-xs">
            <span className="font-medium text-[var(--pk-text-secondary)]">{getValue()}</span>
            <span className="block text-[11px] text-[var(--pk-text-muted)]">
              {row.original.variants.length} รุ่น (SKU)
            </span>
          </div>
        ),
      }),
      columnHelper.accessor("minPriceSatang", {
        id: "price",
        header: () => (
          <button
            type="button"
            onClick={() => onSortChange(sortBy === "price_asc" ? "price_desc" : "price_asc")}
            className="inline-flex items-center gap-1 font-semibold hover:text-[var(--pk-accent)] cursor-pointer"
          >
            ราคา <ArrowUpDown className="size-3" />
          </button>
        ),
        size: 102,
        cell: ({ row }) => (
          <div className="tabular-nums text-xs font-semibold text-[var(--pk-text)]">
            {formatPriceRange(row.original.minPriceSatang, row.original.maxPriceSatang)}
          </div>
        ),
      }),
      columnHelper.accessor("maxEstCommissionSatang", {
        id: "commission",
        header: () => (
          <button
            type="button"
            onClick={() =>
              onSortChange(
                sortBy === "est_commission_desc" ? "commission_pct_desc" : "est_commission_desc"
              )
            }
            className="inline-flex items-center gap-1 font-semibold hover:text-[var(--pk-accent)] cursor-pointer"
          >
            คอมฯ สุทธิ/ชิ้น <ArrowUpDown className="size-3" />
          </button>
        ),
        size: 122,
        cell: ({ row }) => {
          const p = row.original;
          const hasCap = p.variants.some((v) => v.capPolicy === "capped");
          return (
            <div className="tabular-nums">
              <div className="text-xs font-bold text-[var(--pk-accent)]">
                {p.maxEstCommissionSatang !== null
                  ? formatThbPreciseFromSatang(p.maxEstCommissionSatang)
                  : "— (ขาดข้อมูล)"}
              </div>
              <div className="text-[11px] text-[var(--pk-text-muted)]">
                อัตรา: {formatBpsPercent(p.maxCommissionBps)}
                {hasCap ? " • มีเพดาน" : ""}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("demoShotIdea", {
        id: "videoSignal",
        header: "ไอเดีย 3 วิแรก",
        size: 170,
        cell: ({ row }) => (
          <div className="text-xs text-[var(--pk-text-secondary)]">
            {row.original.demoShotIdea ? (
              <p className="line-clamp-2">{row.original.demoShotIdea}</p>
            ) : (
              <span
                className="text-[var(--pk-text-muted)]"
                title="ไม่มีข้อมูลสัญญาณวิดีโอจากแหล่งข้อมูล"
              >
                — ไม่มีข้อมูล
              </span>
            )}
          </div>
        ),
      }),
      columnHelper.accessor("totalStock", {
        id: "stock",
        header: "สต๊อก",
        size: 62,
        cell: ({ getValue }) => {
          const v = getValue();
          if (v === null) {
            return (
              <span className="text-xs text-[var(--pk-text-muted)]" title="ไม่ทราบสต๊อก">
                —
              </span>
            );
          }
          return (
            <span
              className={`tabular-nums text-xs font-semibold ${
                v === 0 ? "text-[var(--pk-danger)]" : "text-[var(--pk-text)]"
              }`}
            >
              {v === 0 ? "หมด (0)" : `${v}`}
            </span>
          );
        },
      }),
      columnHelper.accessor("attachStatus", {
        id: "attach",
        header: "สถานะปัก",
        size: 92,
        cell: ({ getValue }) => <AttachStatusBadge status={getValue()} />,
      }),
      columnHelper.display({
        id: "actions",
        header: "การทำงาน",
        size: 145,
        cell: ({ row }) => {
          const p = row.original;
          const busy = creatingBriefFor === p.id;
          return (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSaveProduct(p.id)}
                aria-label={`บันทึก ${p.title}`}
                title="บันทึกเก็บไอเดีย"
                className="inline-flex items-center justify-center rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] p-1.5 text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] hover:text-[var(--pk-accent)] cursor-pointer"
              >
                <Bookmark className="size-3.5" />
              </button>
              <button
                type="button"
                data-testid={`quick-brief-${p.externalProductId}`}
                disabled={busy}
                onClick={() => onQuickCreateBrief(p)}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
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
    [
      platform,
      selectedIds,
      onToggleSelect,
      sortBy,
      onSortChange,
      creatingBriefFor,
      onQuickCreateBrief,
      onSaveProduct,
    ]
  );

  const table = useReactTable({
    data: items,
    columns,
    state: { columnVisibility },
    onColumnVisibilityChange,
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => (density === "compact" ? 56 : 72),
    overscan: 8,
  });

  return (
    <div
      className={`${visible ? "hidden md:block" : "hidden"} rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] shadow-xs overflow-hidden`}
    >
      <div
        ref={tableScrollRef}
        data-testid="virtualized-table-container"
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

      {/* Pagination + Virtualization transparency footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 px-3.5 py-2.5 text-xs text-[var(--pk-text-muted)]">
        <span>
          โหลดแล้ว {items.length.toLocaleString("th-TH")} จาก{" "}
          {totalCount.toLocaleString("th-TH")} รายการ (DOM Virtualized:{" "}
          {rowVirtualizer.getVirtualItems().length} แถว)
        </span>
        {nextCursor && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
            className="rounded-md bg-[var(--pk-accent)] px-3 py-1.5 font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
          >
            {loadingMore ? "กำลังโหลดเพิ่ม..." : "โหลดเพิ่มอีก 100 รายการ"}
          </button>
        )}
      </div>
    </div>
  );
}
