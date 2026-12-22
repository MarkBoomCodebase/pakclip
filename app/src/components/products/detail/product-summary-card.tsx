"use client";

import React from "react";
import { Bookmark, Loader2, Sparkles } from "lucide-react";
import type { PlatformId } from "@/lib/config";
import {
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
  type CommissionResult,
  type ReadinessAssessment,
} from "@/lib/domain/commission";
import {
  AttachStatusBadge,
  PlatformBadge,
  ProductThumbnail,
  SourceBadge,
} from "@/components/source-badge";
import type {
  ProductDetailRecord,
  SavedEntryRow,
  VariantRow,
} from "./types";

export interface ProductSummaryCardProps {
  platform: PlatformId;
  product: ProductDetailRecord;
  variants: VariantRow[];
  activeVariant: VariantRow | null;
  savedEntry: SavedEntryRow | null;
  creatingBrief: boolean;
  onSelectVariant: (variant: VariantRow) => void;
  onStartBrief: () => void;
  onSaveProduct: () => void;
}

export function ProductSummaryCard({
  platform,
  product,
  variants,
  activeVariant,
  savedEntry,
  creatingBrief,
  onSelectVariant,
  onStartBrief,
  onSaveProduct,
}: ProductSummaryCardProps) {
  return (
    <aside className="lg:col-span-4 lg:sticky lg:top-[76px] rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs space-y-4">
      <div className="flex flex-col items-center">
        <ProductThumbnail category={product.categoryL1} title={product.title} size="lg" />
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
          <PlatformBadge platform={platform} />
          <SourceBadge source={product.source} />
        </div>
        <h1 className="text-lg font-bold text-[var(--pk-text)]">{product.title}</h1>
        <p className="mt-1 text-xs text-[var(--pk-text-muted)]">
          ร้าน: <strong className="text-[var(--pk-text-secondary)]">{product.shopName}</strong> •
          หมวด {product.categoryL1}
        </p>
        <p className="mt-0.5 text-[11px] font-mono text-[var(--pk-text-muted)]">
          รหัสสินค้า: {product.externalProductId}
        </p>
      </div>

      {/* SKU / Variant Selector */}
      <div className="border-t border-[var(--pk-border)] pt-3">
        <label className="block text-xs font-bold text-[var(--pk-text)] mb-2">
          เลือกตัวเลือก / รุ่น (SKU): {variants.length} ตัวเลือก
        </label>
        <div className="flex flex-wrap gap-2">
          {variants.map((v) => {
            const selected = v.id === activeVariant?.id;
            return (
              <button
                key={v.id}
                type="button"
                data-testid={`sku-btn-${v.skuId}`}
                onClick={() => onSelectVariant(v)}
                aria-pressed={selected}
                className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                  selected
                    ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)] font-bold"
                    : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text)] hover:border-[var(--pk-accent)]"
                }`}
              >
                <span className="block">{v.variantName}</span>
                <span className="block font-mono text-[10px] opacity-80">
                  {v.skuId} • {formatThbFromSatang(v.listPriceSatang)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected SKU Details */}
      {activeVariant && (
        <dl className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--pk-surface-subtle)]/70 p-3 text-xs">
          <div>
            <dt className="text-[var(--pk-text-muted)]">ราคาตั้ง</dt>
            <dd className="font-bold tabular-nums">
              {formatThbFromSatang(activeVariant.listPriceSatang)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">ฐานคิดคอมฯ</dt>
            <dd className="font-bold tabular-nums">
              {formatThbFromSatang(activeVariant.eligibleBaseSatang)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">เรตคอมฯ / เพดาน</dt>
            <dd className="font-bold tabular-nums">
              {formatBpsPercent(activeVariant.commissionBps)}
              {activeVariant.capPolicy === "capped" && activeVariant.capSatang !== null
                ? ` (เพดาน ${formatThbFromSatang(activeVariant.capSatang)})`
                : activeVariant.capPolicy === "unknown"
                  ? " (ไม่ทราบเพดาน)"
                  : ""}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">สต๊อก / แนบตะกร้า</dt>
            <dd className="font-bold tabular-nums">
              {activeVariant.stock !== null ? `${activeVariant.stock} ชิ้น` : "—"} •{" "}
              {activeVariant.canAttach === "yes"
                ? "ปักได้"
                : activeVariant.canAttach === "no"
                  ? "ปักไม่ได้"
                  : "รอตรวจ"}
            </dd>
          </div>
        </dl>
      )}

      <div className="text-[11px] text-[var(--pk-text-muted)] rounded-md bg-[var(--pk-surface-subtle)]/50 px-2.5 py-2">
        สิทธิ์นำภาพไปทำคลิป:{" "}
        <strong className="text-[var(--pk-text-secondary)]">
          {product.imageRights === "placeholder_only"
            ? "ใช้ภาพจำลองเท่านั้น (ถ่ายฟุตเทจของตนเอง)"
            : product.imageRights}
        </strong>
      </div>

      {/* Sticky Primary CTA */}
      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          data-testid="detail-create-brief-btn"
          disabled={creatingBrief}
          onClick={onStartBrief}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-3 text-sm font-bold text-[var(--pk-on-accent)] shadow-xs cursor-pointer disabled:opacity-50 min-h-[44px]"
        >
          {creatingBrief ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Sparkles className="size-4" />
          )}
          สร้างบรีฟคลิป ({activeVariant?.skuId || "มาตรฐาน"})
        </button>
        <button
          type="button"
          onClick={onSaveProduct}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer min-h-[40px]"
        >
          <Bookmark className="size-4" />
          {savedEntry ? `บันทึกแล้ว (${savedEntry.collectionName})` : "เก็บลงคลังไอเดีย"}
        </button>
      </div>
    </aside>
  );
}

export function ProductDecisionBanner({
  product,
  activeVariant,
  calcResult,
  readiness,
}: {
  product: ProductDetailRecord;
  activeVariant: VariantRow | null;
  calcResult: CommissionResult;
  readiness: ReadinessAssessment | null;
}) {
  return (
    <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-3">
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5">
        <span className="text-[11px] font-semibold text-[var(--pk-text-muted)]">
          1. คนดูจะเห็นประโยชน์อะไรใน 3 วินาทีแรก?
        </span>
        <p className="mt-1 text-xs font-semibold text-[var(--pk-text)]">
          {product.demoShotIdea || "ยังไม่มีแนวทางสาธิต — ควรออกแบบช็อตทดลองจริงก่อนถ่าย"}
        </p>
      </div>
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5">
        <span className="text-[11px] font-semibold text-[var(--pk-text-muted)]">
          2. ได้คอมฯ ประมาณกี่บาทต่อออเดอร์? ({activeVariant?.skuId || "—"})
        </span>
        <p
          className="mt-1 text-base font-bold tabular-nums text-[var(--pk-accent)]"
          data-testid="detail-est-commission"
        >
          {calcResult.effectiveCommissionSatang !== null
            ? formatThbPreciseFromSatang(calcResult.effectiveCommissionSatang)
            : "ยังคำนวณไม่ได้ (ข้อมูลไม่ครบ)"}
        </p>
      </div>
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5">
        <span className="text-[11px] font-semibold text-[var(--pk-text-muted)]">
          3. ตอนนี้บัญชีนี้แนบสินค้านี้กับคลิปได้หรือยัง?
        </span>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <AttachStatusBadge status={activeVariant?.canAttach || product.attachStatus} />
          {readiness && (
            <span className="text-xs font-semibold text-[var(--pk-text-secondary)]">
              • กลุ่ม: {readiness.labelTh}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
