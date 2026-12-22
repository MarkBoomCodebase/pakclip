"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Plus, Info } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { SourceBadge } from "@/components/source-badge";
import { formatThbPreciseFromSatang } from "@/lib/domain/commission";
import { LazyTrendChart } from "@/components/lazy-trend-chart";

interface PerfReport {
  id: string;
  accountId: string;
  externalPostId: string | null;
  externalProductId: string;
  productTitle: string;
  hookVersion: string;
  reportDate: string;
  postAgeDays: number;
  attributionWindow: string;
  views: number | null;
  productClicks: number | null;
  orders: number | null;
  cancelledOrders: number | null;
  commissionEstimatedSatang: number | null;
  commissionPendingSatang: number | null;
  commissionConfirmedSatang: number | null;
  commissionClawbackSatang: number | null;
  productionCostSatang: number | null;
  reportStatus: string;
  source: string;
  dataAsOf: string;
}

const STATUS_LABELS: Record<string, string> = {
  waiting_report: "รอรายงาน",
  estimated: "ประมาณการ",
  pending_approval: "รออนุมัติ",
  confirmed: "ยืนยันแล้ว",
  returned: "มีรายการตีกลับ/หักคืน",
};

export function ResultsView({ platform }: { platform: PlatformId }) {
  const [reports, setReports] = useState<PerfReport[]>([]);
  const [note, setNote] = useState("");
  const [sameWindowOnly, setSameWindowOnly] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  // Manual entry fields
  const [extProdId, setExtProdId] = useState(platform === "tiktok_shop" ? "9010000000000000001" : "9020000000000000001");
  const [prodTitle, setProdTitle] = useState("พัดลมพกพา (FAN-W)");
  const [hookVer, setHookVer] = useState("Hook ทดสอบใหม่");
  const [views, setViews] = useState("");
  const [orders, setOrders] = useState("");
  const [estBaht, setEstBaht] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/results?platform=${platform}`);
    const json = (await res.json()) as { reports?: PerfReport[]; methodologyNoteTh?: string };
    setReports(json.reports || []);
    setNote(json.methodologyNoteTh || "");
  }, [platform]);

  useEffect(() => {
    let active = true;
    fetch(`/api/results?platform=${platform}`)
      .then((r) => r.json() as Promise<{ reports?: PerfReport[]; methodologyNoteTh?: string }>)
      .then((json) => {
        if (!active) return;
        setReports(json.reports || []);
        setNote(json.methodologyNoteTh || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [platform]);

  const displayed = sameWindowOnly ? reports.filter((r) => r.postAgeDays === 7) : reports;

  const totals = displayed.reduce(
    (acc, r) => ({
      estimated: acc.estimated + (r.commissionEstimatedSatang ?? 0),
      pending: acc.pending + (r.commissionPendingSatang ?? 0),
      confirmed: acc.confirmed + (r.commissionConfirmedSatang ?? 0),
      clawback: acc.clawback + (r.commissionClawbackSatang ?? 0),
    }),
    { estimated: 0, pending: 0, confirmed: 0, clawback: 0 }
  );

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetch("/api/results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        platform,
        externalProductId: extProdId,
        productTitle: prodTitle,
        hookVersion: hookVer,
        reportDate: "2026-12-23",
        postAgeDays: 7,
        views: views ? Number(views) : null,
        orders: orders ? Number(orders) : null,
        commissionEstimatedBaht: estBaht ? Number(estBaht) : null,
        reportStatus: views || orders ? "estimated" : "waiting_report",
      }),
    });
    setShowAdd(false);
    setViews("");
    setOrders("");
    setEstBaht("");
    load();
  };

  return (
    <div className="mx-auto max-w-[1480px] px-3 sm:px-5 py-4 space-y-4">
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[var(--pk-text)] flex items-center gap-2">
            <BarChart3 className="size-5 text-[var(--pk-accent)]" />
            ติดตามผลงานคลิปและค่าคอมมิชชัน — {PLATFORM_META[platform].label}
          </h1>
          <p className="mt-1 text-xs text-[var(--pk-text-muted)] flex items-start gap-1.5 max-w-4xl">
            <Info className="size-4 text-[var(--pk-accent)] shrink-0 mt-0.5" />
            <span>{note}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={sameWindowOnly}
              onChange={(e) => setSameWindowOnly(e.target.checked)}
              className="accent-[var(--pk-accent)]"
            />
            เทียบเฉพาะช่วงอายุหลังโพสต์เท่ากัน (7 วัน)
          </label>
          <button
            type="button"
            onClick={() => setShowAdd((s) => !s)}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer"
          >
            <Plus className="size-3.5" /> บันทึกตัวเลขเอง (ระบุที่มา)
          </button>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAddManual}
          className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs"
        >
          <input
            type="text"
            required
            value={extProdId}
            onChange={(e) => setExtProdId(e.target.value)}
            placeholder="รหัสสินค้า"
            className="rounded-lg border border-[var(--pk-border-input)] px-2.5 py-2 font-mono"
          />
          <input
            type="text"
            required
            value={prodTitle}
            onChange={(e) => setProdTitle(e.target.value)}
            placeholder="ชื่อสินค้า"
            className="rounded-lg border border-[var(--pk-border-input)] px-2.5 py-2"
          />
          <input
            type="text"
            required
            value={hookVer}
            onChange={(e) => setHookVer(e.target.value)}
            placeholder="เวอร์ชัน Hook"
            className="rounded-lg border border-[var(--pk-border-input)] px-2.5 py-2"
          />
          <input
            type="number"
            min={0}
            value={views}
            onChange={(e) => setViews(e.target.value)}
            placeholder="วิว (ว่าง = รอรายงาน)"
            className="rounded-lg border border-[var(--pk-border-input)] px-2.5 py-2"
          />
          <input
            type="number"
            min={0}
            value={estBaht}
            onChange={(e) => setEstBaht(e.target.value)}
            placeholder="คอมฯ ประมาณ (บาท)"
            className="rounded-lg border border-[var(--pk-border-input)] px-2.5 py-2"
          />
          <button
            type="submit"
            className="rounded-lg bg-[var(--pk-accent)] px-3 py-2 font-bold text-[var(--pk-on-accent)] cursor-pointer"
          >
            บันทึก (MANUAL_ENTRY)
          </button>
        </form>
      )}

      {/* 4 Commission State Summary Cards (Strictly separated!) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4">
          <span className="text-[var(--pk-text-muted)]">คอมฯ ประมาณการรวม</span>
          <p className="mt-1 text-lg font-bold tabular-nums text-[var(--pk-text)]">
            {formatThbPreciseFromSatang(totals.estimated)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4">
          <span className="text-[var(--pk-text-muted)]">คอมฯ รออนุมัติ (Pending)</span>
          <p className="mt-1 text-lg font-bold tabular-nums text-[var(--pk-warning)]">
            {formatThbPreciseFromSatang(totals.pending)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4">
          <span className="text-[var(--pk-text-muted)]">คอมฯ ยืนยันรับจริง (Confirmed)</span>
          <p className="mt-1 text-lg font-bold tabular-nums text-[var(--pk-success)]">
            {formatThbPreciseFromSatang(totals.confirmed)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4">
          <span className="text-[var(--pk-text-muted)]">หักคืนจากสินค้าตีกลับ/ยกเลิก</span>
          <p className="mt-1 text-lg font-bold tabular-nums text-[var(--pk-danger)]">
            {formatThbPreciseFromSatang(totals.clawback)}
          </p>
        </div>
      </div>

      {/* Lazy ECharts Chart */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4">
        <LazyTrendChart
          title="เปรียบเทียบคอมมิชชันยืนยันแล้วรายคลิป (ไม่รวมแถวที่ยังรอรายงาน)"
          unitLabel="บาท"
          points={displayed.map((r) => ({
            date: `${r.reportDate} (${r.hookVersion.slice(0, 14)})`,
            value:
              r.commissionConfirmedSatang !== null ? r.commissionConfirmedSatang / 100 : null,
          }))}
          emptyMessageTh="ยังไม่มีรายงานที่ยืนยันยอดรับจริงสำหรับช่วงนี้"
        />
      </div>

      {/* Detailed Video/Product/Hook Table */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)] border-b border-[var(--pk-border)]">
            <tr>
              <th className="px-3 py-2.5">วันที่ / อายุคลิป</th>
              <th className="px-3 py-2.5">สินค้า &amp; เวอร์ชัน Hook</th>
              <th className="px-3 py-2.5">สถานะรายงาน</th>
              <th className="px-3 py-2.5">วิว / คลิก</th>
              <th className="px-3 py-2.5">ออเดอร์ / ยกเลิก</th>
              <th className="px-3 py-2.5">ประมาณ / รออนุมัติ</th>
              <th className="px-3 py-2.5">ยืนยันแล้ว / หักคืน</th>
              <th className="px-3 py-2.5">แหล่งข้อมูล</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--pk-border)]">
            {displayed.map((r) => {
              const waiting = r.reportStatus === "waiting_report";
              return (
                <tr key={r.id}>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div className="font-mono font-semibold">{r.reportDate}</div>
                    <div className="text-[11px] text-[var(--pk-text-muted)]">
                      อายุ {r.postAgeDays} วัน • {r.attributionWindow}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-[var(--pk-text)]">{r.productTitle}</div>
                    <div className="text-[11px] text-[var(--pk-text-muted)]">{r.hookVersion}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        waiting
                          ? "bg-[var(--pk-info-soft)] text-[var(--pk-info)]"
                          : r.reportStatus === "confirmed"
                            ? "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                            : r.reportStatus === "returned"
                              ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                              : "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
                      }`}
                    >
                      {STATUS_LABELS[r.reportStatus] || r.reportStatus}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {waiting || r.views === null ? (
                      <span className="text-[var(--pk-text-muted)]">รอรายงาน</span>
                    ) : (
                      <>
                        {r.views.toLocaleString("th-TH")} /{" "}
                        {r.productClicks !== null ? r.productClicks.toLocaleString("th-TH") : "—"}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {waiting || r.orders === null ? (
                      <span className="text-[var(--pk-text-muted)]">รอรายงาน</span>
                    ) : (
                      <>
                        {r.orders} /{" "}
                        <span className="text-[var(--pk-danger)]">{r.cancelledOrders ?? 0}</span>
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    <div>{r.commissionEstimatedSatang !== null ? formatThbPreciseFromSatang(r.commissionEstimatedSatang) : "รอรายงาน"}</div>
                    <div className="text-[11px] text-[var(--pk-warning)]">
                      รอ: {r.commissionPendingSatang !== null ? formatThbPreciseFromSatang(r.commissionPendingSatang) : "—"}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    <div className="font-bold text-[var(--pk-success)]">
                      {r.commissionConfirmedSatang !== null ? formatThbPreciseFromSatang(r.commissionConfirmedSatang) : "รอรายงาน"}
                    </div>
                    {r.commissionClawbackSatang ? (
                      <div className="text-[11px] text-[var(--pk-danger)]">
                        หักคืน -{formatThbPreciseFromSatang(r.commissionClawbackSatang)}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5">
                    <SourceBadge source={r.source} />
                    <div className="text-[10px] text-[var(--pk-text-muted)] mt-0.5">as of {r.dataAsOf}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
