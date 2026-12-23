"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  HelpCircle,
  Layers,
  ShieldBan,
} from "lucide-react";
import type { PlatformId } from "@/lib/config";
import {
  calculateConversionMetrics,
  calculateSkuCommissionRange,
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
  parseBahtInputStrict,
  type ReadinessAssessment,
} from "@/lib/domain/commission";
import type { ProductPriceHistoryDTO } from "@/server/providers/types";
import { AttachStatusBadge } from "@/components/source-badge";
import { LazyTrendChart } from "@/components/lazy-trend-chart";
import type {
  ChartMetricKey,
  DetailTabKey,
  ProductDetailRecord,
  ProductEvidenceRow,
  ProductProjectRow,
  ProductSnapshotRow,
  VariantRow,
} from "./types";

export interface ProductIntelligenceTabsProps {
  platform: PlatformId;
  product: ProductDetailRecord;
  variants: VariantRow[];
  activeVariantId: string;
  snapshots: ProductSnapshotRow[];
  priceHistory: ProductPriceHistoryDTO[];
  evidence: ProductEvidenceRow[];
  projects: ProductProjectRow[];
  readiness: ReadinessAssessment | null;
  onSelectVariant: (variant: VariantRow) => void;
}

const HISTORY_FIELD_LABELS_TH: Record<string, string> = {
  list_price_satang: "ราคาหน้าร้าน",
  eligible_base_satang: "ฐานคิดคอมฯ",
  commission_bps: "อัตราค่าคอมฯ",
  cap_satang: "เพดานค่าคอมฯ",
  cap_policy: "เงื่อนไขเพดาน",
  stock: "สต๊อก",
  can_attach: "สถานะปักตะกร้า",
};

function formatHistoryFieldValue(fieldName: string, raw: string | null): string {
  if (raw === null || raw === "") return "—";
  if (
    fieldName === "list_price_satang" ||
    fieldName === "eligible_base_satang" ||
    fieldName === "cap_satang"
  ) {
    const n = Number(raw);
    return Number.isFinite(n) ? formatThbPreciseFromSatang(n) : raw;
  }
  if (fieldName === "commission_bps") {
    const n = Number(raw);
    return Number.isFinite(n) ? formatBpsPercent(n) : raw;
  }
  return raw;
}

export function ProductIntelligenceTabs({
  platform,
  variants,
  activeVariantId,
  snapshots,
  priceHistory,
  evidence,
  projects,
  readiness,
  onSelectVariant,
}: ProductIntelligenceTabsProps) {
  const [activeTab, setActiveTab] = useState<DetailTabKey>("specs");
  const [chartMetric, setChartMetric] = useState<ChartMetricKey>("price");

  // Real-data-only Conversion Funnel state (Spec §08)
  const [convDraft, setConvDraft] = useState({
    views: "",
    clicks: "",
    orders: "",
    commissionBaht: "",
    commissionStatus: "confirmed" as "estimated" | "pending" | "confirmed" | "cancelled",
    periodLabel: "",
    sourceLabel: "",
  });

  // T06: Per-SKU paired commission range (NEVER max price of SKU A * max rate of SKU B!)
  const skuRange = useMemo(
    () =>
      calculateSkuCommissionRange(
        variants.map((v) => ({
          skuId: v.skuId,
          variantName: v.variantName,
          listPriceSatang: v.listPriceSatang,
          eligibleBaseSatang: v.eligibleBaseSatang,
          commissionBps: v.commissionBps,
          capPolicy: v.capPolicy,
          capSatang: v.capSatang,
        }))
      ),
    [variants]
  );

  const conversionResult = useMemo(() => {
    const parseNonNegInt = (s: string): number | null => {
      const t = s.trim();
      if (t === "" || !/^\d+$/.test(t)) return null;
      return Number(t);
    };
    const parsedComm = parseBahtInputStrict(convDraft.commissionBaht, { allowEmpty: true });
    return calculateConversionMetrics({
      views: parseNonNegInt(convDraft.views),
      productClicks: parseNonNegInt(convDraft.clicks),
      attributedOrders: parseNonNegInt(convDraft.orders),
      confirmedCommissionSatang: parsedComm.ok ? parsedComm.satang : null,
      commissionStatusLabel: convDraft.commissionStatus,
      periodLabel: convDraft.periodLabel.trim() || null,
      sourceLabel: convDraft.sourceLabel.trim() || null,
    });
  }, [convDraft]);

  const chartPoints = useMemo(
    () =>
      snapshots.map((s) => ({
        date: s.date,
        value:
          chartMetric === "price"
            ? s.listPriceSatang !== null
              ? s.listPriceSatang / 100
              : null
            : chartMetric === "commission"
              ? s.commissionBps !== null
                ? s.commissionBps / 100
                : null
              : s.videoSalesCount,
      })),
    [snapshots, chartMetric]
  );

  const hasAnyRealSnapshotSeries = useMemo(
    () =>
      snapshots.some(
        (s) => s.listPriceSatang !== null || s.commissionBps !== null || s.videoSalesCount !== null
      ),
    [snapshots]
  );

  const tabs: ReadonlyArray<{ key: DetailTabKey; label: string }> = [
    { key: "specs", label: `เปรียบเทียบรุ่น (${variants.length} SKU)` },
    { key: "history", label: `ประวัติราคาและคอมฯ (${priceHistory.length})` },
    { key: "conversion", label: "วิเคราะห์ Conversion (ข้อมูลจริง)" },
    { key: "why_film", label: "เหตุผลที่น่าถ่าย & หลักฐาน" },
    { key: "my_work", label: `งานของฉัน (${projects.length})` },
  ];

  return (
    <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] shadow-xs overflow-hidden">
      <div
        role="tablist"
        aria-label="แท็บข้อมูลสินค้า"
        className="flex overflow-x-auto border-b border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 px-2"
      >
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            data-testid={`detail-tab-${t.key}`}
            aria-selected={activeTab === t.key}
            onClick={() => setActiveTab(t.key)}
            className={`whitespace-nowrap px-4 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer min-h-[44px] ${
              activeTab === t.key
                ? "border-[var(--pk-accent)] text-[var(--pk-accent)]"
                : "border-transparent text-[var(--pk-text-muted)] hover:text-[var(--pk-text)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-5">
        {/* Tab 1: SKU Comparison with T06 Paired Math */}
        {activeTab === "specs" && (
          <div className="space-y-3">
            <div
              data-testid="sku-commission-range-summary"
              className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <Layers className="size-4 text-[var(--pk-accent)] shrink-0" />
                <span>
                  ช่วงค่าคอมฯ ต่อออเดอร์ (คำนวณจากฐานและเรตของแต่ละรุ่นคู่กันจริง):{" "}
                  <strong className="tabular-nums text-[var(--pk-accent)]">
                    {skuRange.formattedRangeTh !== "—"
                      ? `${skuRange.formattedRangeTh}/ออเดอร์`
                      : "— (ข้อมูลไม่ครบ)"}
                  </strong>
                </span>
              </div>
              <span className="text-[11px] text-[var(--pk-text-muted)]">
                คำนวณได้ {skuRange.calculableCount} / {skuRange.totalCount} รุ่น
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--pk-border)] text-[var(--pk-text-muted)]">
                    <th className="py-2 pr-3">SKU</th>
                    <th className="px-2 py-2">ตัวเลือก</th>
                    <th className="px-2 py-2 text-right">ราคาหน้าร้าน</th>
                    <th className="px-2 py-2 text-right">ฐานคิดคอมฯ</th>
                    <th className="px-2 py-2 text-right">เรต / เพดาน</th>
                    <th className="px-2 py-2 text-right">คอมฯ/ออเดอร์ (คู่รุ่น)</th>
                    <th className="px-2 py-2 text-right">สต๊อก</th>
                    <th className="px-2 py-2">ปักตะกร้า</th>
                    <th className="px-2 py-2">เลือก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pk-border)]">
                  {variants.map((v, idx) => {
                    const paired = skuRange.perVariant[idx];
                    const isSelected = v.id === activeVariantId;
                    return (
                      <tr
                        key={v.id}
                        className={isSelected ? "bg-[var(--pk-accent-soft)]/35" : ""}
                      >
                        <td className="py-2.5 pr-3 font-mono font-semibold">{v.skuId}</td>
                        <td className="px-2 py-2.5">{v.variantName}</td>
                        <td className="px-2 py-2.5 tabular-nums text-right">
                          {formatThbFromSatang(v.listPriceSatang)}
                        </td>
                        <td className="px-2 py-2.5 tabular-nums text-right">
                          {formatThbFromSatang(v.eligibleBaseSatang)}
                        </td>
                        <td className="px-2 py-2.5 tabular-nums text-right">
                          {formatBpsPercent(v.commissionBps)} (
                          {v.capPolicy === "capped" && v.capSatang !== null
                            ? `เพดาน ${formatThbFromSatang(v.capSatang)}`
                            : v.capPolicy === "none"
                              ? "ไม่มีเพดาน"
                              : "ไม่ทราบเพดาน"}
                          )
                        </td>
                        <td className="px-2 py-2.5 tabular-nums text-right font-bold text-[var(--pk-accent)]">
                          {paired?.effectiveCommissionSatang !== null &&
                          paired?.effectiveCommissionSatang !== undefined
                            ? formatThbPreciseFromSatang(paired.effectiveCommissionSatang)
                            : paired?.preCapCommissionSatang !== null &&
                                paired?.preCapCommissionSatang !== undefined
                              ? `${formatThbPreciseFromSatang(paired.preCapCommissionSatang)} (ก่อนเพดาน)`
                              : "—"}
                        </td>
                        <td className="px-2 py-2.5 tabular-nums text-right">
                          {v.stock !== null ? (v.stock === 0 ? "หมด (0)" : v.stock) : "—"}
                        </td>
                        <td className="px-2 py-2.5">
                          <AttachStatusBadge status={v.canAttach} compact />
                        </td>
                        <td className="px-2 py-2.5">
                          <button
                            type="button"
                            onClick={() => onSelectVariant(v)}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                              isSelected
                                ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                                : "border border-[var(--pk-border)] text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)]"
                            }`}
                          >
                            {isSelected ? "กำลังเลือก" : "เลือกรุ่นนี้"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Price & Commission History + Strictly Guarded Trend Chart */}
        {activeTab === "history" && (
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-bold text-[var(--pk-text)] flex items-center gap-1.5 mb-2">
                <Clock className="size-4 text-[var(--pk-accent)]" />
                ประวัติการเปลี่ยนแปลงราคา ค่าคอมฯ และสต๊อกจากการนำเข้า ({priceHistory.length} รายการ)
              </h3>
              {priceHistory.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--pk-border)] p-5 text-center text-xs text-[var(--pk-text-muted)]">
                  ยังไม่มีประวัติการเปลี่ยนแปลงสำหรับสินค้านี้ (จะบันทึกอัตโนมัติเมื่อคุณนำเข้าข้อมูลอัปเดตรอบใหม่ที่มีราคาหรือเรตเปลี่ยนไป)
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--pk-border)] text-[var(--pk-text-muted)]">
                        <th className="py-2 pr-3">วันที่บันทึก</th>
                        <th className="px-2 py-2">ช่องที่เปลี่ยน</th>
                        <th className="px-2 py-2 text-right">ค่าเดิม</th>
                        <th className="px-2 py-2 text-right">ค่าใหม่</th>
                        <th className="px-2 py-2">วิธีนำเข้า</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pk-border)]">
                      {priceHistory.map((h) => (
                        <tr key={h.id}>
                          <td className="py-2 pr-3 font-mono text-[11px] text-[var(--pk-text-muted)] whitespace-nowrap">
                            {(h.observedAt || h.createdAt).slice(0, 16).replace("T", " ")}
                          </td>
                          <td className="px-2 py-2 font-semibold text-[var(--pk-text)]">
                            {HISTORY_FIELD_LABELS_TH[h.fieldName] || h.fieldName}
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums text-[var(--pk-text-muted)]">
                            {formatHistoryFieldValue(h.fieldName, h.oldValue)}
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums font-bold text-[var(--pk-accent)]">
                            {formatHistoryFieldValue(h.fieldName, h.newValue)}
                          </td>
                          <td className="px-2 py-2 text-[11px] text-[var(--pk-text-secondary)]">
                            {h.importMethod}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Strictly guarded LazyTrendChart — ONLY renders when real snapshot points exist! */}
            {hasAnyRealSnapshotSeries ? (
              <div className="border-t border-[var(--pk-border)] pt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { k: "price", label: "แนวโน้มราคา (บาท)" },
                      { k: "commission", label: "แนวโน้มคอมฯ (%)" },
                      { k: "sales", label: "แนวโน้มยอดคลิป (เฉพาะที่มีข้อมูล)" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.k}
                      type="button"
                      onClick={() => setChartMetric(m.k)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        chartMetric === m.k
                          ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                          : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)]"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <LazyTrendChart
                  title={
                    chartMetric === "price"
                      ? "ประวัติราคาอ้างอิงที่บันทึกไว้"
                      : chartMetric === "commission"
                        ? "ประวัติอัตราค่าคอมมิชชันที่บันทึกไว้"
                        : "ประวัติยอดขายจากคลิปสั้น"
                  }
                  unitLabel={
                    chartMetric === "price" ? "บาท" : chartMetric === "commission" ? "%" : "ออเดอร์"
                  }
                  points={chartPoints}
                  emptyMessageTh="ไม่มีชุดข้อมูลย้อนหลังสำหรับตัวชี้วัดนี้ (ระบบไม่สร้างกราฟสุ่มหรือตัวเลขปลอมขึ้นมาเติม)"
                />
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[var(--pk-border)] p-4 text-center text-xs text-[var(--pk-text-muted)]">
                ไม่มีข้อมูลกราฟย้อนหลังในฐานข้อมูล (ระบบไม่แสดงกราฟจำลองเมื่อไม่มีชุดข้อมูลจริง)
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Conversion Analysis (Real creator data ONLY — never uses market-wide sales!) */}
        {activeTab === "conversion" && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-[var(--pk-info)]/30 bg-[var(--pk-info-soft)]/50 p-3 text-[var(--pk-info)]">
              <strong className="flex items-center gap-1.5">
                <BarChart3 className="size-4 shrink-0" />
                วิเคราะห์ Conversion จากตัวเลขจริงของครีเอเตอร์เท่านั้น
              </strong>
              <p className="mt-0.5 text-[11px] opacity-90">
                กรอกเฉพาะยอดดู ยอดคลิกสินค้า ออเดอร์ที่สัมพันธ์กับคลิป และค่าคอมฯ จากรายงานครีเอเตอร์ในช่วงเวลาเดียวกัน ระบบจะไม่นำยอดขายรวมของร้านทั้งตลาดมาแทนออเดอร์ของครีเอเตอร์
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                  ยอดดูคลิป (Views)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  data-testid="conv-views-input"
                  value={convDraft.views}
                  onChange={(e) => setConvDraft((p) => ({ ...p, views: e.target.value }))}
                  placeholder="เช่น 10000"
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                  ยอดคลิกสินค้า (Clicks)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  data-testid="conv-clicks-input"
                  value={convDraft.clicks}
                  onChange={(e) => setConvDraft((p) => ({ ...p, clicks: e.target.value }))}
                  placeholder="เช่น 350"
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                  ออเดอร์ที่สัมพันธ์กับคลิป (Orders)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  data-testid="conv-orders-input"
                  value={convDraft.orders}
                  onChange={(e) => setConvDraft((p) => ({ ...p, orders: e.target.value }))}
                  placeholder="เช่น 21"
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                  ยอดค่าคอมฯ ในช่วงเวลาเดียวกัน (บาท)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="conv-comm-input"
                  value={convDraft.commissionBaht}
                  onChange={(e) => setConvDraft((p) => ({ ...p, commissionBaht: e.target.value }))}
                  placeholder="เช่น 879.48"
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                  สถานะค่าคอมฯ ที่นำมาคิด
                </label>
                <select
                  value={convDraft.commissionStatus}
                  onChange={(e) =>
                    setConvDraft((p) => ({
                      ...p,
                      commissionStatus: e.target.value as
                        | "estimated"
                        | "pending"
                        | "confirmed"
                        | "cancelled",
                    }))
                  }
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 min-h-[40px]"
                >
                  <option value="confirmed">ยืนยันแล้ว (Confirmed)</option>
                  <option value="pending">รอดำเนินการ (Pending)</option>
                  <option value="estimated">ประมาณการ (Estimated)</option>
                  <option value="cancelled">ยกเลิก / คืนสินค้า (Cancelled)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                  ช่วงเวลาและแหล่งรายงาน
                </label>
                <input
                  type="text"
                  value={convDraft.periodLabel}
                  onChange={(e) => setConvDraft((p) => ({ ...p, periodLabel: e.target.value }))}
                  placeholder="เช่น รายงาน Creator Center 1–7 ธ.ค."
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 min-h-[40px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3">
                <span className="text-[11px] text-[var(--pk-text-muted)]">CTR (คลิก ÷ วิว)</span>
                <p
                  data-testid="conv-ctr-output"
                  className="mt-1 text-lg font-bold tabular-nums text-right text-[var(--pk-text)]"
                >
                  {conversionResult.ctrPct !== null ? `${conversionResult.ctrPct.toFixed(2)}%` : "—"}
                </p>
                <span className="block text-[10px] text-[var(--pk-text-muted)] mt-0.5">
                  {conversionResult.ctrNoteTh}
                </span>
              </div>

              <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3">
                <span className="text-[11px] text-[var(--pk-text-muted)]">
                  อัตราสั่งซื้อจากคลิก (ออเดอร์ ÷ คลิก)
                </span>
                <p
                  data-testid="conv-order-rate-output"
                  className="mt-1 text-lg font-bold tabular-nums text-right text-[var(--pk-text)]"
                >
                  {conversionResult.orderFromClickPct !== null
                    ? `${conversionResult.orderFromClickPct.toFixed(2)}%`
                    : "—"}
                </p>
                <span className="block text-[10px] text-[var(--pk-text-muted)] mt-0.5">
                  {conversionResult.orderFromClickNoteTh}
                </span>
              </div>

              <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3">
                <span className="text-[11px] text-[var(--pk-text-muted)]">
                  {conversionResult.commissionStatusLabelTh} ต่อ 1,000 วิว
                </span>
                <p
                  data-testid="conv-rpm-output"
                  className="mt-1 text-lg font-bold tabular-nums text-right text-[var(--pk-accent)]"
                >
                  {conversionResult.commissionPer1000ViewsSatang !== null
                    ? formatThbPreciseFromSatang(conversionResult.commissionPer1000ViewsSatang)
                    : "—"}
                </p>
                <span className="block text-[10px] text-[var(--pk-text-muted)] mt-0.5">
                  {conversionResult.commissionPer1000ViewsNoteTh}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-[var(--pk-text-muted)]">
              {conversionResult.periodNoteTh}
            </p>
          </div>
        )}

        {/* Tab 4: Why Film & Evidence */}
        {activeTab === "why_film" && (
          <div className="space-y-4">
            {readiness && (
              <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3.5 text-xs">
                <p className="font-bold text-[var(--pk-text)]">
                  สถานะความพร้อมในการถ่ายทำ: {readiness.labelTh}
                </p>
                <ul className="mt-1.5 list-disc pl-5 space-y-1 text-[var(--pk-text-secondary)]">
                  {readiness.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-2.5">
              {evidence.map((ev) => {
                const icon =
                  ev.kind === "verified_fact" ? (
                    <CheckCircle2 className="size-4 text-[var(--pk-success)] shrink-0" />
                  ) : ev.kind === "prohibited_claim" ? (
                    <ShieldBan className="size-4 text-[var(--pk-danger)] shrink-0" />
                  ) : ev.kind === "needs_test" ? (
                    <HelpCircle className="size-4 text-[var(--pk-warning)] shrink-0" />
                  ) : (
                    <AlertTriangle className="size-4 text-[var(--pk-accent)] shrink-0" />
                  );
                return (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-[var(--pk-border)] p-3 text-xs flex items-start gap-2.5"
                  >
                    {icon}
                    <div>
                      <div className="font-bold text-[var(--pk-text)]">{ev.label}</div>
                      <p className="mt-0.5 text-[var(--pk-text-secondary)]">{ev.detail}</p>
                      <span className="mt-1 inline-block font-mono text-[10px] text-[var(--pk-text-muted)]">
                        ID: {ev.id} • ที่มา: {ev.sourceRef}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 5: My Work */}
        {activeTab === "my_work" && (
          <div className="space-y-2.5">
            {projects.length === 0 ? (
              <div className="text-center py-6 text-xs text-[var(--pk-text-muted)]">
                ยังไม่มีงานบรีฟสำหรับสินค้านี้ กด &quot;สร้างบรีฟคลิป&quot; ด้านซ้ายเพื่อเริ่มได้ทันที
              </div>
            ) : (
              projects.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--pk-border)] p-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-[var(--pk-text)]">{p.title}</p>
                    <p className="text-[var(--pk-text-muted)]">
                      SKU: {p.skuId || "—"} • ขั้นตอน: {p.stage} • {p.durationSec} วิ
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/${platform}/studio/${p.id}`}
                      className="rounded-md bg-[var(--pk-accent)] px-3 py-1.5 font-semibold text-[var(--pk-on-accent)] min-h-[36px] inline-flex items-center"
                    >
                      เปิด Studio
                    </Link>
                    <Link
                      href={`/${platform}/publish/${p.id}`}
                      className="rounded-md border border-[var(--pk-border)] px-3 py-1.5 font-semibold text-[var(--pk-text)] min-h-[36px] inline-flex items-center"
                    >
                      ตรวจและส่งออก
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
