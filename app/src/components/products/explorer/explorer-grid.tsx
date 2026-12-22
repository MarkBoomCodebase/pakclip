"use client";

import React from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { PlatformId } from "@/lib/config";
import type { CatalogProductSummary } from "@/server/providers/types";
import {
  formatPriceRange,
  formatThbPreciseFromSatang,
} from "@/lib/domain/commission";
import {
  AttachStatusBadge,
  ProductThumbnail,
  SourceBadge,
} from "@/components/source-badge";

export interface ExplorerGridProps {
  platform: PlatformId;
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  loadingMore: boolean;
  showOnDesktop: boolean;
  creatingBriefFor: string | null;
  onQuickCreateBrief: (product: CatalogProductSummary) => void;
  onLoadMore: () => void;
}

export function ExplorerGrid({
  platform,
  items,
  totalCount,
  nextCursor,
  loadingMore,
  showOnDesktop,
  creatingBriefFor,
  onQuickCreateBrief,
  onLoadMore,
}: ExplorerGridProps) {
  return (
    <div
      className={`${showOnDesktop ? "grid" : "grid md:hidden"} grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3`}
    >
      {items.map((p) => (
        <article
          key={p.id}
          data-testid={`product-card-${p.externalProductId}`}
          className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 shadow-xs flex flex-col justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <ProductThumbnail category={p.categoryL1} title={p.title} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <SourceBadge source={p.source} />
                <AttachStatusBadge status={p.attachStatus} />
              </div>
              <Link
                href={`/${platform}/products/${p.externalProductId}`}
                className="block font-bold text-sm text-[var(--pk-text)] hover:text-[var(--pk-accent)] line-clamp-2"
              >
                {p.title}
              </Link>
              <p className="text-xs text-[var(--pk-text-muted)] mt-0.5">
                {p.shopName} • {p.categoryL1}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--pk-surface-subtle)]/70 p-2.5 text-xs">
            <div>
              <span className="block text-[11px] text-[var(--pk-text-muted)]">ราคา</span>
              <span className="font-bold tabular-nums text-[var(--pk-text)]">
                {formatPriceRange(p.minPriceSatang, p.maxPriceSatang)}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[var(--pk-text-muted)]">คอมฯ/ชิ้น</span>
              <span className="font-bold tabular-nums text-[var(--pk-accent)]">
                {p.maxEstCommissionSatang !== null
                  ? formatThbPreciseFromSatang(p.maxEstCommissionSatang)
                  : "—"}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[var(--pk-text-muted)]">สต๊อก</span>
              <span className="font-semibold tabular-nums">
                {p.totalStock !== null ? (p.totalStock === 0 ? "หมด" : p.totalStock) : "—"}
              </span>
            </div>
          </div>

          {p.demoShotIdea && (
            <p className="text-xs text-[var(--pk-text-secondary)] line-clamp-2">
              <strong className="text-[var(--pk-text)]">ไอเดีย 3 วิ:</strong> {p.demoShotIdea}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <Link
              href={`/${platform}/products/${p.externalProductId}`}
              className="flex-1 inline-flex items-center justify-center rounded-lg border border-[var(--pk-border)] px-3 min-h-[44px] text-xs font-semibold text-[var(--pk-text)]"
            >
              ดูรายละเอียด &amp; SKU
            </Link>
            <button
              type="button"
              onClick={() => onQuickCreateBrief(p)}
              disabled={creatingBriefFor === p.id}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3 min-h-[44px] text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer"
            >
              <Sparkles className="size-4" />
              สร้างบรีฟ
            </button>
          </div>
        </article>
      ))}
      {nextCursor && (
        <button
          type="button"
          disabled={loadingMore}
          onClick={onLoadMore}
          className="col-span-full rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] py-3 text-xs font-semibold text-[var(--pk-accent)] min-h-[44px] cursor-pointer"
        >
          {loadingMore
            ? "กำลังโหลดเพิ่ม..."
            : `โหลดเพิ่มอีก (เหลือ ${(totalCount - items.length).toLocaleString("th-TH")} รายการ)`}
        </button>
      )}
    </div>
  );
}
