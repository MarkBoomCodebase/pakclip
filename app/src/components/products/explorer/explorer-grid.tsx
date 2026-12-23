"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bookmark, Check, Copy, ExternalLink, Loader2, Sparkles } from "lucide-react";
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
  resolveProductExternalLinks,
  resolveUnambiguousVariant,
} from "./types";

export interface ExplorerGridProps {
  platform: PlatformId;
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  loadingMore: boolean;
  showOnDesktop: boolean;
  selectedIds: Set<string>;
  creatingBriefFor: string | null;
  onToggleSelect: (id: string) => void;
  onSaveProduct: (product: CatalogProductSummary) => void;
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
  selectedIds,
  creatingBriefFor,
  onToggleSelect,
  onSaveProduct,
  onQuickCreateBrief,
  onLoadMore,
}: ExplorerGridProps) {
  const [copiedAffiliateId, setCopiedAffiliateId] = useState<string | null>(null);

  return (
    <div
      className={`${showOnDesktop ? "grid" : "grid md:hidden"} grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3`}
    >
      {items.map((p) => {
        const detailHref = buildProductDetailUrl(platform, p);
        const matchedVar = resolveUnambiguousVariant(p);
        const displayStatus = matchedVar ? matchedVar.canAttach : p.attachStatus;
        const displayPrice = matchedVar
          ? formatPriceRange(matchedVar.listPriceSatang, matchedVar.listPriceSatang)
          : formatPriceRange(p.minPriceSatang, p.maxPriceSatang);
        const displayStock = matchedVar ? matchedVar.stock : p.totalStock;

        let commLabel = "—";
        if (matchedVar) {
          const single = calculateSkuCommissionRange([
            {
              skuId: matchedVar.skuId,
              eligibleBaseSatang: matchedVar.eligibleBaseSatang,
              commissionBps: matchedVar.commissionBps,
              capPolicy: matchedVar.capPolicy,
              capSatang: matchedVar.capSatang,
            },
          ]);
          commLabel =
            single.maxCommissionSatang !== null
              ? `${formatThbPreciseFromSatang(single.maxCommissionSatang)}/ออเดอร์`
              : "—";
        } else if (p.variants.length > 0) {
          const range = calculateSkuCommissionRange(
            p.variants.map((v) => ({
              skuId: v.skuId,
              eligibleBaseSatang: v.eligibleBaseSatang,
              commissionBps: v.commissionBps,
              capPolicy: v.capPolicy,
              capSatang: v.capSatang,
            }))
          );
          commLabel =
            range.maxCommissionSatang !== null
              ? range.minCommissionSatang === range.maxCommissionSatang
                ? `${formatThbPreciseFromSatang(range.maxCommissionSatang)}/ออเดอร์`
                : `${range.formattedRangeTh}/ออเดอร์`
              : "—";
        } else if (p.maxEstCommissionSatang !== null) {
          commLabel = `${formatThbPreciseFromSatang(p.maxEstCommissionSatang)}/ออเดอร์`;
        }

        const busy = creatingBriefFor === p.id;
        const links = resolveProductExternalLinks(platform, p);
        const isCopied = copiedAffiliateId === p.id;

        return (
          <article
            key={p.id}
            data-testid={`product-card-${p.externalProductId}`}
            className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 shadow-xs flex flex-col justify-between gap-3 min-w-0"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <input
                type="checkbox"
                aria-label={`เลือกเปรียบเทียบ ${p.title}`}
                checked={selectedIds.has(p.id)}
                onChange={() => onToggleSelect(p.id)}
                className="mt-1 size-4 shrink-0 accent-[var(--pk-accent)] cursor-pointer"
              />
              <ProductThumbnail
                category={p.categoryL1}
                title={p.title}
                imageUrl={p.imageUrl}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1 mb-1">
                  <SourceBadge source={p.source} importMethod={p.importMethod} />
                  <AttachStatusBadge status={displayStatus} compact />
                </div>
                <Link
                  href={detailHref}
                  className="block font-bold text-sm text-[var(--pk-text)] hover:text-[var(--pk-accent)] line-clamp-2 break-words"
                >
                  {p.title}
                </Link>
                <p className="text-xs text-[var(--pk-text-muted)] mt-0.5 truncate">
                  {p.shopName} • {p.categoryL1}
                </p>
                {matchedVar && p.variants.length > 1 && (
                  <p className="text-[11px] font-mono text-[var(--pk-accent)] mt-0.5">
                    รุ่นตรงเงื่อนไข: {matchedVar.skuId} ({matchedVar.variantName})
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--pk-surface-subtle)]/70 p-2.5 text-xs">
              <div className="min-w-0">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">ราคา</span>
                <span className="block font-bold tabular-nums text-[var(--pk-text)] text-right">
                  {displayPrice}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">คอมฯ โดยประมาณ</span>
                <span className="block font-bold tabular-nums text-[var(--pk-accent)] text-right">
                  {commLabel}
                </span>
                <span className="block text-[10px] text-[var(--pk-text-muted)] text-right">
                  {formatBpsPercent(matchedVar ? matchedVar.commissionBps : p.maxCommissionBps)}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">สต๊อก</span>
                <span className="block font-semibold tabular-nums text-right">
                  {displayStock !== null ? (displayStock === 0 ? "หมด" : displayStock) : "—"}
                </span>
              </div>
            </div>

            {p.demoShotIdea && (
              <p className="text-xs text-[var(--pk-text-secondary)] line-clamp-2">
                <strong className="text-[var(--pk-text)]">ไอเดีย 3 วิ:</strong> {p.demoShotIdea}
              </p>
            )}

            {(links.primaryUrl || links.affiliateUrl) && (
              <div className="flex flex-wrap items-center gap-2">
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
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)]"
                  >
                    <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                    เปิดสินค้า
                  </a>
                )}
                {links.affiliateUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(links.affiliateUrl!).then(() => {
                        setCopiedAffiliateId(p.id);
                        window.setTimeout(() => {
                          setCopiedAffiliateId((prev) => (prev === p.id ? null : prev));
                        }, 1800);
                      });
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
                  >
                    {isCopied ? (
                      <Check className="size-3.5 text-[var(--pk-success)]" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    {isCopied ? "คัดลอกแล้ว" : "คัดลอก Affiliate"}
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onSaveProduct(p)}
                aria-label={`บันทึก ${p.title}`}
                className="inline-flex items-center justify-center rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] min-h-[44px] min-w-[44px] text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] hover:text-[var(--pk-accent)] cursor-pointer shrink-0"
              >
                <Bookmark className="size-4" />
              </button>
              <Link
                href={detailHref}
                className="flex-1 inline-flex items-center justify-center rounded-lg border border-[var(--pk-border)] px-2.5 min-h-[44px] text-xs font-semibold text-[var(--pk-text)] text-center"
              >
                ดูรายละเอียด
              </Link>
              <button
                type="button"
                onClick={() => onQuickCreateBrief(p)}
                disabled={busy}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-2.5 min-h-[44px] text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                สร้างบรีฟ
              </button>
            </div>
          </article>
        );
      })}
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
