"use client";

import React from "react";
import { X, Sparkles } from "lucide-react";
import type { CatalogProductSummary } from "@/server/providers/types";
import {
  formatBpsPercent,
  formatPriceRange,
  formatThbPreciseFromSatang,
} from "@/lib/domain/commission";
import { AttachStatusBadge, SourceBadge } from "@/components/source-badge";
import { PLATFORM_META, type PlatformId } from "@/lib/config";

export interface CompareModalProps {
  platform: PlatformId;
  items: CatalogProductSummary[];
  open: boolean;
  onClose: () => void;
  onCreateBrief: (product: CatalogProductSummary) => void;
}

export function CompareModal({
  platform,
  items,
  open,
  onClose,
  onCreateBrief,
}: CompareModalProps) {
  if (!open || items.length < 2) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="เปรียบเทียบสินค้าภายในแพลตฟอร์มเดียวกัน"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--pk-border)] pb-3">
          <div>
            <h2 className="text-base font-bold text-[var(--pk-text)]">
              เปรียบเทียบสินค้า ({items.length} รายการ) — เฉพาะ {PLATFORM_META[platform].label}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">
              เปรียบเทียบภายในแหล่งและแพลตฟอร์มเดียวกันเท่านั้น (ไม่อนุญาตเปรียบเทียบข้าม TikTok Shop กับ Shopee)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างเปรียบเทียบ"
            className="rounded-lg p-1.5 text-[var(--pk-text-muted)] hover:bg-[var(--pk-surface-subtle)] cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--pk-border)]">
                <th className="py-2 pr-3 font-semibold text-[var(--pk-text-muted)] w-36">
                  หัวข้อเปรียบเทียบ
                </th>
                {items.map((item) => (
                  <th key={item.id} className="px-3 py-2 align-top min-w-[180px]">
                    <div className="flex items-center gap-1.5 mb-1">
                      <SourceBadge source={item.source} />
                    </div>
                    <div className="font-bold text-sm text-[var(--pk-text)]">{item.title}</div>
                    <div className="text-[11px] font-normal text-[var(--pk-text-muted)]">
                      {item.shopName}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pk-border)]">
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  ช่วงราคา
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5 font-semibold tabular-nums">
                    {formatPriceRange(i.minPriceSatang, i.maxPriceSatang)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  อัตราคอมมิชชันสูงสุด
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5 font-semibold tabular-nums">
                    {formatBpsPercent(i.maxCommissionBps)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  คอมฯ ประมาณต่อชิ้น
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5 font-bold text-[var(--pk-accent)] tabular-nums">
                    {formatThbPreciseFromSatang(i.maxEstCommissionSatang)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  จำนวนตัวเลือก (SKU)
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5 tabular-nums">
                    {i.variants.length} รุ่น ({i.variants.map((v) => v.skuId).join(", ")})
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  สต๊อกรวม
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5 tabular-nums">
                    {i.totalStock !== null
                      ? `${i.totalStock.toLocaleString("th-TH")} ชิ้น`
                      : "— (ไม่ทราบ)"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  สถานะปักตะกร้า
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5">
                    <AttachStatusBadge status={i.attachStatus} />
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  แนวทางสาธิต 3 วิแรก
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5 text-[var(--pk-text-secondary)]">
                    {i.demoShotIdea || "— ยังไม่มีข้อมูล"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  เริ่มทำคลิป
                </td>
                {items.map((i) => (
                  <td key={i.id} className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => onCreateBrief(i)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                    >
                      <Sparkles className="size-3.5" />
                      สร้างบรีฟคลิป
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export { CompareModal as CompareDrawer };
