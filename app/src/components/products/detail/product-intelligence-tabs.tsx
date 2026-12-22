"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  ShieldBan,
} from "lucide-react";
import type { PlatformId } from "@/lib/config";
import {
  formatBpsPercent,
  formatThbFromSatang,
  type ReadinessAssessment,
} from "@/lib/domain/commission";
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
  snapshots: ProductSnapshotRow[];
  evidence: ProductEvidenceRow[];
  projects: ProductProjectRow[];
  readiness: ReadinessAssessment | null;
}

export function ProductIntelligenceTabs({
  platform,
  product,
  variants,
  snapshots,
  evidence,
  projects,
  readiness,
}: ProductIntelligenceTabsProps) {
  const [activeTab, setActiveTab] = useState<DetailTabKey>("overview");
  const [chartMetric, setChartMetric] = useState<ChartMetricKey>("price");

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

  const tabs: ReadonlyArray<{ key: DetailTabKey; label: string }> = [
    { key: "overview", label: "ภาพรวม & กราฟ" },
    { key: "why_film", label: "เหตุผลที่น่าถ่าย & หลักฐาน" },
    { key: "specs", label: "ข้อมูลสินค้า & SKU" },
    { key: "videos", label: "ตัวอย่างคลิปอ้างอิง" },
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
            aria-selected={activeTab === t.key}
            onClick={() => setActiveTab(t.key)}
            className={`whitespace-nowrap px-4 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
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
        {activeTab === "overview" && (
          <div className="space-y-4">
            {/* Channel breakdown — explicit NULL handling ("—" never coerced to 0) */}
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-[var(--pk-border)] p-3">
                <span className="text-[var(--pk-text-muted)]">ยอดจากคลิปสั้น (7 วัน)</span>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {product.videoSales7d !== null
                    ? product.videoSales7d.toLocaleString("th-TH")
                    : "—"}
                </p>
                <span className="text-[10px] text-[var(--pk-text-muted)]">
                  {product.videoSales7d === null ? "รอข้อมูลจาก API ที่มีสิทธิ์" : "ออเดอร์"}
                </span>
              </div>
              <div className="rounded-lg border border-[var(--pk-border)] p-3">
                <span className="text-[var(--pk-text-muted)]">ยอดจาก LIVE (7 วัน)</span>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {product.liveSales7d !== null
                    ? product.liveSales7d.toLocaleString("th-TH")
                    : "—"}
                </p>
                <span className="text-[10px] text-[var(--pk-text-muted)]">
                  {product.liveSales7d === null ? "รอข้อมูลจาก API ที่มีสิทธิ์" : "ออเดอร์"}
                </span>
              </div>
              <div className="rounded-lg border border-[var(--pk-border)] p-3">
                <span className="text-[var(--pk-text-muted)]">คะแนนรีวิว / จำนวนรีวิว</span>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {product.rating !== null ? `${product.rating} / 5` : "—"}
                </p>
                <span className="text-[10px] text-[var(--pk-text-muted)]">
                  {product.reviewCount !== null ? `${product.reviewCount} รีวิว (จำลอง)` : "ไม่ทราบ"}
                </span>
              </div>
            </div>

            {/* Lazy ECharts Trend Switcher */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { k: "price", label: "แนวโน้มราคา (บาท)" },
                  { k: "commission", label: "แนวโน้มคอมฯ (%)" },
                  { k: "sales", label: "แนวโน้มยอดคลิป" },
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
                  ? "ประวัติราคาอ้างอิง 7 วัน"
                  : chartMetric === "commission"
                    ? "ประวัติอัตราค่าคอมมิชชัน 7 วัน"
                    : "ประวัติยอดขายจากคลิปสั้น"
              }
              unitLabel={
                chartMetric === "price" ? "บาท" : chartMetric === "commission" ? "%" : "ออเดอร์"
              }
              points={chartPoints}
              emptyMessageTh="ยังไม่มีประวัติย้อนหลังที่ได้รับอนุญาตสำหรับตัวชี้วัดนี้ (ระบบไม่สร้างกราฟยอดขายปลอมขึ้นมาแสดง)"
            />
          </div>
        )}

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

        {activeTab === "specs" && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--pk-border)] text-[var(--pk-text-muted)]">
                  <th className="py-2 pr-3">SKU</th>
                  <th className="px-2 py-2">ตัวเลือก</th>
                  <th className="px-2 py-2">ราคาตั้ง</th>
                  <th className="px-2 py-2">ฐานคอมฯ</th>
                  <th className="px-2 py-2">เรต / เพดาน</th>
                  <th className="px-2 py-2">สต๊อก</th>
                  <th className="px-2 py-2">ปักตะกร้า</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pk-border)]">
                {variants.map((v) => (
                  <tr key={v.id}>
                    <td className="py-2 pr-3 font-mono font-semibold">{v.skuId}</td>
                    <td className="px-2 py-2">{v.variantName}</td>
                    <td className="px-2 py-2 tabular-nums">
                      {formatThbFromSatang(v.listPriceSatang)}
                    </td>
                    <td className="px-2 py-2 tabular-nums">
                      {formatThbFromSatang(v.eligibleBaseSatang)}
                    </td>
                    <td className="px-2 py-2 tabular-nums">
                      {formatBpsPercent(v.commissionBps)} ({v.capPolicy}
                      {v.capSatang ? ` ${formatThbFromSatang(v.capSatang)}` : ""})
                    </td>
                    <td className="px-2 py-2 tabular-nums">
                      {v.stock !== null ? v.stock : "—"}
                    </td>
                    <td className="px-2 py-2">
                      <AttachStatusBadge status={v.canAttach} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === "videos" && (
          <div className="rounded-lg border border-dashed border-[var(--pk-border)] p-5 text-xs space-y-2">
            <p className="font-bold text-[var(--pk-text)]">
              ลิงก์อ้างอิงโครงเรื่องคลิป (ไม่ดาวน์โหลดหรือดึงคลิปผู้อื่นมาตัดต่อโดยไม่มีสิทธิ์)
            </p>
            <p className="text-[var(--pk-text-muted)]">
              เมื่อเชื่อมต่อ API ที่ได้รับอนุมัติ
              ระบบจะแสดงเฉพาะลิงก์คลิปอ้างอิงที่เปิดเผยได้ตามนโยบายแพลตฟอร์ม
              คุณสามารถเปิดดูคู่มือโครงสร้างคลิปสั้นสาธารณะเพื่อวางจังหวะ Hook → Demo → Benefit → CTA:
            </p>
            <a
              href="https://www.kalodata.com/academy/th/docs/tutorials/video-references"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-[var(--pk-accent)] hover:underline"
            >
              เปิดคู่มือโครงสร้างคลิปสั้นสาธารณะ <ExternalLink className="size-3.5" />
            </a>
          </div>
        )}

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
                      className="rounded-md bg-[var(--pk-accent)] px-3 py-1.5 font-semibold text-[var(--pk-on-accent)]"
                    >
                      เปิด Studio
                    </Link>
                    <Link
                      href={`/${platform}/publish/${p.id}`}
                      className="rounded-md border border-[var(--pk-border)] px-3 py-1.5 font-semibold text-[var(--pk-text)]"
                    >
                      ตรวจและโพสต์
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
