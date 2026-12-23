"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { X, Sparkles, ArrowUpDown, AlertTriangle, ExternalLink, Copy, Check } from "lucide-react";
import type { CatalogProductSummary, CatalogVariantDTO } from "@/server/providers/types";
import {
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
  parseBahtInputStrict,
  simulateProfitability,
} from "@/lib/domain/commission";
import { AttachStatusBadge, ProductThumbnail, SourceBadge } from "@/components/source-badge";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { resolveProductExternalLinks, resolveUnambiguousVariant } from "./types";

type CompareSortKey = "selected_order" | "margin_desc" | "breakeven_asc";

export interface CompareModalProps {
  platform: PlatformId;
  items: CatalogProductSummary[];
  open: boolean;
  onClose: () => void;
  onCreateBrief: (
    product: CatalogProductSummary,
    variant?: CatalogVariantDTO | null,
    options?: { fixedCostSatang?: number; variableCostSatang?: number; targetOrders?: number }
  ) => void;
}

export function CompareModal({
  platform,
  items,
  open,
  onClose,
  onCreateBrief,
}: CompareModalProps) {
  const [fixedCostInputs, setFixedCostInputs] = useState<Record<string, string>>({});
  const [varCostInputs, setVarCostInputs] = useState<Record<string, string>>({});
  const [selectedVariantIds, setSelectedVariantIds] = useState<Record<string, string>>({});
  const [sortKey, setSortKey] = useState<CompareSortKey>("selected_order");
  const [copiedAffiliateId, setCopiedAffiliateId] = useState<string | null>(null);

  // Strict same-platform & same-account enforcement (Spec §09)
  const scopedAccountId = items[0]?.accountId ?? "";
  const sameScopeItems = useMemo(
    () =>
      items
        .filter((i) => i.platform === platform && (!scopedAccountId || i.accountId === scopedAccountId))
        .slice(0, 4),
    [items, platform, scopedAccountId]
  );
  const droppedCrossAccountCount = items.length - sameScopeItems.length;

  const evaluated = useMemo(() => {
    const list = sameScopeItems.map((item) => {
      const explicitVarId = selectedVariantIds[item.id];
      const variant =
        (explicitVarId ? item.variants.find((v) => v.id === explicitVarId) : null) ??
        resolveUnambiguousVariant(item) ??
        item.variants[0] ??
        null;

      const rawFixed = fixedCostInputs[item.id] ?? "500";
      const rawVar = varCostInputs[item.id] ?? "0";
      const parsedFixed = parseBahtInputStrict(rawFixed, { labelTh: "ต้นทุนคงที่ (F)" });
      const parsedVar = parseBahtInputStrict(rawVar, { labelTh: "ต้นทุนผันแปร (V)" });

      const sim =
        parsedFixed.ok && parsedVar.ok && parsedFixed.satang !== null && parsedVar.satang !== null
          ? simulateProfitability({
              listPriceSatang: variant?.listPriceSatang ?? null,
              eligibleBaseSatang: variant?.eligibleBaseSatang ?? null,
              commissionBps: variant?.commissionBps ?? null,
              capPolicy: variant?.capPolicy ?? "unknown",
              capSatang: variant?.capSatang ?? null,
              fixedCostSatang: parsedFixed.satang,
              variableCostPerOrderSatang: parsedVar.satang,
              targetOrders: 30,
            })
          : null;

      return {
        item,
        variant,
        rawFixed,
        rawVar,
        fixedError: parsedFixed.ok ? null : parsedFixed.errorTh,
        varError: parsedVar.ok ? null : parsedVar.errorTh,
        fixedCostSatang: parsedFixed.ok ? parsedFixed.satang : null,
        varCostSatang: parsedVar.ok ? parsedVar.satang : null,
        sim,
      };
    });

    if (sortKey === "margin_desc") {
      return [...list].sort((a, b) => {
        const ma = a.sim?.contributionPerOrderSatang;
        const mb = b.sim?.contributionPerOrderSatang;
        if (ma === null || ma === undefined) return 1;
        if (mb === null || mb === undefined) return -1;
        return mb - ma;
      });
    }

    if (sortKey === "breakeven_asc") {
      return [...list].sort((a, b) => {
        const ba = a.sim?.breakEvenOrders;
        const bb = b.sim?.breakEvenOrders;
        if (ba === null || ba === undefined) return 1;
        if (bb === null || bb === undefined) return -1;
        return ba - bb;
      });
    }

    return list;
  }, [sameScopeItems, selectedVariantIds, fixedCostInputs, varCostInputs, sortKey]);

  if (!open || sameScopeItems.length < 2) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="เปรียบเทียบสินค้าภายในแพลตฟอร์มและบัญชีเดียวกัน"
      data-testid="compare-drawer-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 sm:p-5 shadow-lg space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--pk-border)] pb-3">
          <div>
            <h2 className="text-base font-bold text-[var(--pk-text)]">
              เปรียบเทียบสินค้า ({sameScopeItems.length} รายการ) — เฉพาะ{" "}
              {PLATFORM_META[platform].label}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">
              เปรียบเทียบภายในแพลตฟอร์มและบัญชีเดียวกัน ({scopedAccountId || "บัญชีปัจจุบัน"}) • ระบุต้นทุนคงที่ (F) ต่อรายการเพื่อดูเงินเหลือต่อออเดอร์ (M) และจำนวนคืนทุนจริง (ค่าที่ขาดแสดง — ไม่ใช้ 0)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs">
              <ArrowUpDown className="size-3.5 text-[var(--pk-text-muted)]" />
              <select
                aria-label="เรียงลำดับรายการเปรียบเทียบ"
                data-testid="compare-sort-select"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as CompareSortKey)}
                className="rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold min-h-[38px]"
              >
                <option value="selected_order">เรียงตามลำดับที่เลือก</option>
                <option value="margin_desc">เรียง: เงินเหลือต่อออเดอร์สูงสุด (M)</option>
                <option value="breakeven_asc">เรียง: คืนทุนเร็วสุด (ออเดอร์น้อยสุด)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่างเปรียบเทียบ"
              className="rounded-lg p-2 text-[var(--pk-text-muted)] hover:bg-[var(--pk-surface-subtle)] cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        {droppedCrossAccountCount > 0 && (
          <div className="rounded-lg border border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] px-3 py-2 text-xs text-[var(--pk-warning)] flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            ข้าม {droppedCrossAccountCount} รายการที่อยู่คนละบัญชีหรือแพลตฟอร์ม (อนุญาตเปรียบเทียบเฉพาะสิทธิ์เดียวกันเท่านั้น)
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--pk-border)]">
                <th className="py-2 pr-3 font-semibold text-[var(--pk-text-muted)] w-44">
                  หัวข้อเปรียบเทียบ
                </th>
                {evaluated.map(({ item, variant }) => {
                  const links = resolveProductExternalLinks(platform, item);
                  const isCopied = copiedAffiliateId === item.id;
                  return (
                    <th key={item.id} className="px-3 py-2 align-top min-w-[220px]">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <SourceBadge source={item.source} importMethod={item.importMethod} />
                        <AttachStatusBadge status={variant?.canAttach ?? item.attachStatus} compact />
                      </div>
                      <div className="flex items-start gap-2">
                        <ProductThumbnail
                          category={item.categoryL1}
                          title={item.title}
                          imageUrl={item.imageUrl}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/${platform}/products/${encodeURIComponent(item.id)}${variant ? `?variantId=${encodeURIComponent(variant.id)}` : ""}`}
                            onClick={onClose}
                            className="font-bold text-sm text-[var(--pk-text)] hover:text-[var(--pk-accent)] line-clamp-2"
                          >
                            {item.title}
                          </Link>
                          <div className="text-[11px] font-normal text-[var(--pk-text-muted)] mt-0.5">
                            {item.shopName} • {item.observedAt?.slice(0, 10) || item.dataAsOf}
                          </div>
                        </div>
                      </div>
                      {(links.primaryUrl || links.affiliateUrl) && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 font-normal">
                          {links.primaryUrl && (
                            <a
                              href={links.primaryUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`open-product-link-${item.id}`}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)]"
                            >
                              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                              เปิดสินค้า
                            </a>
                          )}
                          {links.affiliateUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(links.affiliateUrl!).then(() => {
                                  setCopiedAffiliateId(item.id);
                                  window.setTimeout(() => {
                                    setCopiedAffiliateId((prev) =>
                                      prev === item.id ? null : prev
                                    );
                                  }, 1800);
                                });
                              }}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
                            >
                              {isCopied ? (
                                <Check className="size-3 text-[var(--pk-success)]" aria-hidden="true" />
                              ) : (
                                <Copy className="size-3" aria-hidden="true" />
                              )}
                              {isCopied ? "คัดลอกแล้ว" : "คัดลอก Affiliate"}
                            </button>
                          )}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pk-border)]">
              {/* SKU Picker per item */}
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  รุ่นที่เปรียบเทียบ (SKU)
                </td>
                {evaluated.map(({ item, variant }) => (
                  <td key={item.id} className="px-3 py-2.5">
                    {item.variants.length > 1 ? (
                      <select
                        aria-label={`เลือกรุ่นของ ${item.title}`}
                        value={variant?.id || ""}
                        onChange={(e) =>
                          setSelectedVariantIds((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-xs"
                      >
                        {item.variants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.variantName} ({v.skuId})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-mono text-[var(--pk-text-secondary)]">
                        {variant ? `${variant.variantName} (${variant.skuId})` : "ระดับสินค้า"}
                      </span>
                    )}
                  </td>
                ))}
              </tr>

              {/* Per-item Fixed Cost (F) & Variable Cost (V) */}
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  ต้นทุนคงที่ (F, บาท) / ผันแปร (V)
                </td>
                {evaluated.map(({ item, rawFixed, rawVar, fixedError, varError }) => (
                  <td key={item.id} className="px-3 py-2.5 space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="block text-[10px] text-[var(--pk-text-muted)]">
                          คงที่ F (บาท)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          data-testid={`compare-fixed-${item.externalProductId}`}
                          value={rawFixed}
                          onChange={(e) =>
                            setFixedCostInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1 text-right tabular-nums text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[var(--pk-text-muted)]">
                          ผันแปร V/ออเดอร์
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={rawVar}
                          onChange={(e) =>
                            setVarCostInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1 text-right tabular-nums text-xs"
                        />
                      </div>
                    </div>
                    {(fixedError || varError) && (
                      <p className="text-[11px] text-[var(--pk-danger)] font-medium">
                        {fixedError || varError}
                      </p>
                    )}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  ราคาตั้ง / ฐานคิดคอมฯ
                </td>
                {evaluated.map(({ item, variant }) => (
                  <td key={item.id} className="px-3 py-2.5 font-semibold tabular-nums text-right">
                    {variant ? formatThbFromSatang(variant.listPriceSatang) : "—"} /{" "}
                    <span className="text-[var(--pk-text-secondary)]">
                      {variant ? formatThbFromSatang(variant.eligibleBaseSatang) : "—"}
                    </span>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  เรต / เพดาน / คอมฯ (C)
                </td>
                {evaluated.map(({ item, variant, sim }) => (
                  <td key={item.id} className="px-3 py-2.5 tabular-nums text-right">
                    <div className="font-bold text-[var(--pk-accent)]">
                      {sim?.effectiveCommissionSatang !== null &&
                      sim?.effectiveCommissionSatang !== undefined
                        ? `${formatThbPreciseFromSatang(sim.effectiveCommissionSatang)}/ออเดอร์`
                        : "—"}
                    </div>
                    <div className="text-[11px] text-[var(--pk-text-muted)]">
                      {variant ? formatBpsPercent(variant.commissionBps) : "—"} •{" "}
                      {variant?.capPolicy === "capped" && variant.capSatang !== null
                        ? `เพดาน ${formatThbFromSatang(variant.capSatang)}`
                        : variant?.capPolicy === "none"
                          ? "ไม่มีเพดาน"
                          : "ไม่ทราบเพดาน"}
                    </div>
                  </td>
                ))}
              </tr>

              <tr className="bg-[var(--pk-accent-soft)]/30">
                <td className="py-2.5 pr-3 font-bold text-[var(--pk-text)]">
                  เงินเหลือต่อออเดอร์ (M = C − V)
                </td>
                {evaluated.map(({ item, sim }) => (
                  <td
                    key={item.id}
                    data-testid={`compare-margin-${item.externalProductId}`}
                    className="px-3 py-2.5 text-right tabular-nums font-bold"
                  >
                    {sim?.contributionPerOrderSatang !== null &&
                    sim?.contributionPerOrderSatang !== undefined ? (
                      <span
                        className={
                          sim.contributionPerOrderSatang > 0
                            ? "text-[var(--pk-success)]"
                            : "text-[var(--pk-danger)]"
                        }
                      >
                        {formatThbPreciseFromSatang(sim.contributionPerOrderSatang)}/ออเดอร์
                      </span>
                    ) : (
                      <span className="text-[var(--pk-text-muted)] font-normal">— (ข้อมูลไม่ครบ)</span>
                    )}
                  </td>
                ))}
              </tr>

              <tr className="bg-[var(--pk-accent-soft)]/30">
                <td className="py-2.5 pr-3 font-bold text-[var(--pk-text)]">
                  ขายกี่ออเดอร์ถึงคืนทุน
                </td>
                {evaluated.map(({ item, sim }) => (
                  <td
                    key={item.id}
                    data-testid={`compare-breakeven-${item.externalProductId}`}
                    className="px-3 py-2.5 text-right tabular-nums"
                  >
                    {sim?.breakEvenOrders !== null && sim?.breakEvenOrders !== undefined ? (
                      <strong className="text-sm text-[var(--pk-text)]">
                        {sim.breakEvenOrders === 0
                          ? "0 (ไม่มีต้นทุนคงที่)"
                          : `${sim.breakEvenOrders.toLocaleString("th-TH")} ออเดอร์`}
                      </strong>
                    ) : (
                      <span className="text-[11px] text-[var(--pk-warning)]">
                        — {sim?.breakEvenMessageTh || "ข้อมูลไม่ครบ"}
                      </span>
                    )}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  กำไรจำลองที่ 30 ออเดอร์
                </td>
                {evaluated.map(({ item, sim }) => (
                  <td key={item.id} className="px-3 py-2.5 text-right tabular-nums font-semibold">
                    {sim?.estimatedProfitSatang !== null && sim?.estimatedProfitSatang !== undefined ? (
                      <span
                        className={
                          sim.estimatedProfitSatang >= 0
                            ? "text-[var(--pk-success)]"
                            : "text-[var(--pk-danger)]"
                        }
                      >
                        {formatThbPreciseFromSatang(sim.estimatedProfitSatang)}
                      </span>
                    ) : (
                      <span className="text-[var(--pk-text-muted)] font-normal">—</span>
                    )}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  สต๊อกคงเหลือ
                </td>
                {evaluated.map(({ item, variant }) => {
                  const st = variant ? variant.stock : item.totalStock;
                  return (
                    <td key={item.id} className="px-3 py-2.5 text-right tabular-nums">
                      {st !== null ? `${st.toLocaleString("th-TH")} ชิ้น` : "—"}
                    </td>
                  );
                })}
              </tr>

              <tr>
                <td className="py-2.5 pr-3 font-semibold text-[var(--pk-text-secondary)]">
                  เริ่มทำคลิป
                </td>
                {evaluated.map(({ item, variant, fixedCostSatang, varCostSatang }) => (
                  <td key={item.id} className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onCreateBrief(item, variant, {
                          fixedCostSatang: fixedCostSatang ?? undefined,
                          variableCostSatang: varCostSatang ?? undefined,
                          targetOrders: 30,
                        })
                      }
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer min-h-[40px]"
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
