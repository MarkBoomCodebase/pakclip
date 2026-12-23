"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Gauge,
  AlertTriangle,
  PauseCircle,
  PlayCircle,
  Download,
  Database,
  ShieldCheck,
  Activity,
  Sparkles,
  HardDrive,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { APP_CONFIG } from "@/lib/config";

interface UsagePayload {
  runtimeMode?: "sqlite" | "d1";
  freeOfflineMode?: boolean;
  costGuard: {
    dateTh: string;
    rowsRead: number;
    rowsWritten: number;
    apiRequests: number;
    aiRequests: number;
    aiCostSatang: number;
    storageBytes: number;
    rowsReadPct: number;
    rowsWrittenPct: number;
    apiRequestsPct: number;
    alertLevel: "ok" | "warning_70" | "paused_85";
    backgroundJobsPaused: boolean;
  };
  freePlanLimits: {
    d1RowsReadPerDay: number;
    d1RowsWrittenPerDay: number;
    d1StorageBytes: number;
    workersRequestsPerDay: number;
    r2StorageBytes: number;
    warnThresholdPct: number;
    pauseThresholdPct: number;
  };
  workspaceSettings: {
    aiEnabled: boolean;
    aiDailyBudgetSatang: number;
    backgroundJobsPaused: boolean;
    retentionDays: number;
  };
  counts: {
    tiktokProducts: number;
    shopeeProducts: number;
    projects: number;
    publications: number;
  };
  auditLogs: Array<{
    id: string;
    action: string;
    resource_type: string;
    platform: string | null;
    summary_th: string;
    created_at: string;
  }>;
}

export function UsageView() {
  const [data, setData] = useState<UsagePayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const isFreeMode = data?.freeOfflineMode ?? APP_CONFIG.freeOfflineMode;

  const load = useCallback(async () => {
    const res = await fetch("/api/usage");
    const json = (await res.json()) as UsagePayload;
    if (res.ok) {
      setData(json);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/usage")
      .then(async (res) => ({ ok: res.ok, json: (await res.json()) as UsagePayload }))
      .then(({ ok, json }) => {
        if (!active || !ok) return;
        setData(json);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadBackup = async () => {
    const res = await fetch("/api/usage?download=backup");
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pakclip-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback("ดาวน์โหลดไฟล์สำรองฐานข้อมูล (JSON ปลอดข้อมูลลับ) เรียบร้อยแล้ว");
  };

  const callAction = async (payload: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        durationMs?: number;
        inserted?: number;
        totalNow?: number;
        messageTh?: string;
      };
      if (res.ok) {
        setFeedback(
          json.durationMs !== undefined && json.totalNow !== undefined
            ? `${successMsg} (เพิ่ม ${json.inserted ?? 0} รายการ รวม ${json.totalNow.toLocaleString("th-TH")} รายการ ใน ${json.durationMs} ms)`
            : successMsg
        );
        await load();
      } else {
        setFeedback(json.messageTh || "ไม่สามารถดำเนินการได้ในขณะนี้");
      }
    } finally {
      setBusy(false);
    }
  };

  const cg = data?.costGuard;
  const lim = data?.freePlanLimits;

  return (
    <AppShell platform="tiktok_shop">
      <div className="mx-auto max-w-[1440px] px-3 sm:px-5 py-4 space-y-5">
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-[var(--pk-text)] flex items-center gap-2">
              <Gauge className="size-5 text-[var(--pk-accent)]" />
              โหมดฟรีบนเครื่อง, โควตาฐานข้อมูล และสำรองข้อมูล
            </h1>
            <p className="mt-1 text-xs text-[var(--pk-text-muted)]">
              ทำงานด้วย Node + SQLite ในเครื่องเป็นค่าเริ่มต้น (รองรับโครงสร้าง D1 Free Plan) • แจ้งเตือนที่ 70% • หยุดงานพื้นหลังอัตโนมัติที่ 85% • ค่าบริการเสริม ฿0.00
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadBackup}
              data-testid="download-backup-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer min-h-[40px]"
            >
              <Download className="size-3.5 text-[var(--pk-accent)]" />
              ดาวน์โหลดสำรองฐานข้อมูล (JSON)
            </button>
            <Link
              href="/settings/connections"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--pk-accent)] min-h-[40px]"
            >
              สถานะบัญชี &amp; โหมดฟรี
            </Link>
          </div>
        </div>

        {/* Free Local Mode Zero-Cost Summary Strip */}
        <section
          data-testid="usage-free-mode-summary"
          className="rounded-xl border border-[var(--pk-accent)]/30 bg-[var(--pk-accent-soft)]/50 p-4 text-xs flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <HardDrive className="size-5 text-[var(--pk-accent)] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-[var(--pk-accent)]">
                โหมดฟรีบนเครื่อง (Zero Additional Cost) — Runtime ปัจจุบัน:{" "}
                {data?.runtimeMode === "d1" ? "Cloudflare D1" : "SQLite ในเครื่อง (Local)"}
              </p>
              <p className="mt-0.5 text-[var(--pk-text-secondary)]">
                OCR รูปแคปประมวลผลในเบราว์เซอร์, สคริปต์ใช้ Template ภาษาไทยในเครื่อง, ปิด API ภายนอกและ AI ภายนอกทั้งหมด (ไม่รับรองบริการ Cloud ฟรีแบบไม่จำกัด)
              </p>
            </div>
          </div>
          <div className="rounded-lg bg-[var(--pk-surface)] border border-[var(--pk-border)] px-3 py-2 text-right">
            <span className="block text-[10px] text-[var(--pk-text-muted)]">
              ค่าบริการ API / AI ภายนอกวันนี้
            </span>
            <strong className="text-base font-bold tabular-nums text-[var(--pk-success)]">
              ฿0.00
            </strong>
          </div>
        </section>

        {feedback && (
          <div
            role="status"
            className="rounded-xl bg-[var(--pk-success-soft)] px-4 py-3 text-xs font-semibold text-[var(--pk-success)]"
          >
            {feedback}
          </div>
        )}

        {/* Cost Guard Alert Banner */}
        {cg && cg.alertLevel !== "ok" && (
          <div
            role="alert"
            data-testid="cost-guard-alert-banner"
            className={`rounded-xl border p-4 text-xs flex flex-wrap items-center justify-between gap-3 ${
              cg.alertLevel === "paused_85"
                ? "border-[var(--pk-danger)]/40 bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                : "border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
            }`}
          >
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle className="size-5 shrink-0" />
              <div>
                {cg.alertLevel === "paused_85"
                  ? "Cost Guard 85%: หยุดงานซิงก์พื้นหลังที่ไม่จำเป็นเฉพาะ Workspace นี้อัตโนมัติเพื่อป้องกันเกินเพดาน Cloudflare Free Plan (คุณยังสามารถถอนสิทธิ์บัญชีและลบข้อมูลได้ตามปกติ)"
                  : "Cost Guard 70%: การใช้งานใกล้แตะเพดาน Cloudflare Free Plan รายวัน แนะนำลดปริมาณงานเขียน"}
              </div>
            </div>
            <Link
              href="/settings/connections"
              className="rounded-md bg-[var(--pk-surface)] px-3 py-1.5 font-bold text-[var(--pk-text)] border border-[var(--pk-border)]"
            >
              ไปหน้าถอนสิทธิ์ / ลบข้อมูล
            </Link>
          </div>
        )}

        {/* Quota Meters */}
        {cg && lim && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            {[
              {
                label: "Rows Read (วันนี้)",
                value: cg.rowsRead.toLocaleString("th-TH"),
                limit: lim.d1RowsReadPerDay.toLocaleString("th-TH"),
                pct: cg.rowsReadPct,
              },
              {
                label: "Rows Written (วันนี้)",
                value: cg.rowsWritten.toLocaleString("th-TH"),
                limit: lim.d1RowsWrittenPerDay.toLocaleString("th-TH"),
                pct: cg.rowsWrittenPct,
              },
              {
                label: "Local API Requests (วันนี้)",
                value: cg.apiRequests.toLocaleString("th-TH"),
                limit: lim.workersRequestsPerDay.toLocaleString("th-TH"),
                pct: cg.apiRequestsPct,
              },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-2"
              >
                <div className="flex justify-between font-semibold">
                  <span className="text-[var(--pk-text-secondary)]">{m.label}</span>
                  <span className="tabular-nums font-bold">{m.pct.toFixed(2)}%</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[var(--pk-surface-subtle)] overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      m.pct >= 85
                        ? "bg-[var(--pk-danger)]"
                        : m.pct >= 70
                          ? "bg-[var(--pk-warning)]"
                          : "bg-[var(--pk-accent)]"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, m.pct))}%` }}
                  />
                </div>
                <p className="tabular-nums text-[var(--pk-text-muted)]">
                  ใช้ไป <strong>{m.value}</strong> / เกณฑ์อ้างอิง Free Plan {m.limit}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Controls Grid: Background Jobs Pause, Free-Mode AI Policy, 10,000-Row Benchmark */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          {/* Pause Background Jobs */}
          <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
            <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-[var(--pk-accent)]" />
              ควบคุมงานเบื้องหลัง (Workspace Guard)
            </h2>
            <p className="text-[var(--pk-text-muted)]">
              สถานะปัจจุบัน:{" "}
              <strong
                className={
                  cg?.backgroundJobsPaused ? "text-[var(--pk-danger)]" : "text-[var(--pk-success)]"
                }
              >
                {cg?.backgroundJobsPaused ? "หยุดงานพื้นหลังไว้ชั่วคราว" : "ทำงานปกติ (ไม่มีงานซิงก์ตลาด)"}
              </strong>
            </p>
            <button
              type="button"
              data-testid="toggle-pause-jobs-btn"
              disabled={busy}
              onClick={() =>
                void callAction(
                  { action: "toggle_pause_jobs", paused: !cg?.backgroundJobsPaused },
                  cg?.backgroundJobsPaused
                    ? "เปิดการทำงานพื้นหลังอีกครั้งแล้ว"
                    : "หยุดงานพื้นหลังเฉพาะ Workspace นี้แล้ว"
                )
              }
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] py-2 font-bold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer min-h-[40px]"
            >
              {cg?.backgroundJobsPaused ? (
                <PlayCircle className="size-4" />
              ) : (
                <PauseCircle className="size-4" />
              )}
              {cg?.backgroundJobsPaused ? "เปิดงานพื้นหลังอีกครั้ง" : "หยุดงานเบื้องหลังเฉพาะ Workspace"}
            </button>
            <div className="flex gap-1.5 pt-2 border-t border-[var(--pk-border)]">
              <button
                type="button"
                onClick={() =>
                  void callAction(
                    { action: "simulate_quota_pressure", simulateLevel: "pause_85" },
                    "จำลองโควตาแตะ 85% เพื่อทดสอบ Cost Guard"
                  )
                }
                className="flex-1 rounded border border-[var(--pk-border)] px-2 py-1.5 text-[11px] font-semibold cursor-pointer"
              >
                ทดสอบเตือน 85%
              </button>
              <button
                type="button"
                onClick={() =>
                  void callAction(
                    { action: "simulate_quota_pressure", simulateLevel: "ok" },
                    "รีเซ็ตตัวนับทดสอบแล้ว"
                  )
                }
                className="flex-1 rounded border border-[var(--pk-border)] px-2 py-1.5 text-[11px] font-semibold cursor-pointer"
              >
                รีเซ็ตตัวนับ
              </button>
            </div>
          </section>

          {/* AI Provider Policy — Disabled in Free Mode */}
          <section
            data-testid="usage-ai-policy-card"
            className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
              <Sparkles className="size-4 text-[var(--pk-accent)]" />
              นโยบาย AI ภายนอก (ปิดในโหมดฟรี)
            </h2>
            <p className="text-[var(--pk-text-muted)]">
              โหมด Template ภาษาไทยและ OCR บนอุปกรณ์ทำงานฟรี 100% บนเครื่อง • ค่าใช้จ่าย AI ภายนอกวันนี้:{" "}
              <strong className="tabular-nums text-[var(--pk-success)]">฿0.00</strong>
            </p>
            <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/70 p-3 text-[11px] text-[var(--pk-text-secondary)] space-y-1">
              <p className="font-bold text-[var(--pk-text)]">
                {isFreeMode
                  ? "ปิดการส่งข้อมูลไปยัง AI ภายนอกและ Cloud OCR อัตโนมัติ"
                  : "AI ภายนอกถูกปิดเป็นค่าเริ่มต้น"}
              </p>
              <p>
                แม้มี API Key เดิมในสภาพแวดล้อม เส้นทางนำเข้าสินค้า คำนวณ และสร้างบรีฟจะไม่ส่งข้อมูลออกไปยัง AI ภายนอก
              </p>
            </div>
          </section>

          {/* 10,000-Row Performance Benchmark Seeder */}
          <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
            <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
              <Database className="size-4 text-[var(--pk-accent)]" />
              ทดสอบประสิทธิภาพ 10,000 รายการ (Demo)
            </h2>
            <p className="text-[var(--pk-text-muted)]">
              ข้อมูลในฐานปัจจุบัน: TikTok Shop{" "}
              <strong className="tabular-nums">
                {data?.counts.tiktokProducts.toLocaleString("th-TH") ?? 0}
              </strong>{" "}
              • Shopee{" "}
              <strong className="tabular-nums">
                {data?.counts.shopeeProducts.toLocaleString("th-TH") ?? 0}
              </strong>{" "}
              • งานบรีฟ{" "}
              <strong className="tabular-nums">{data?.counts.projects ?? 0}</strong>
            </p>
            <button
              type="button"
              data-testid="seed-10k-btn"
              disabled={busy}
              onClick={() =>
                void callAction(
                  { action: "seed_10k_benchmark", platform: "tiktok_shop" },
                  "สร้างชุดทดสอบ Demo 10,000 รายการสำหรับ TikTok Shop สำเร็จ"
                )
              }
              className="w-full rounded-lg border border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] py-2 font-bold text-[var(--pk-accent)] cursor-pointer disabled:opacity-50 min-h-[40px]"
            >
              {busy ? "กำลังสร้างชุดทดสอบ..." : "เติมชุด Demo ให้ครบ 10,000 สินค้า (TikTok Shop)"}
            </button>
          </section>
        </div>

        {/* Secret-Free Audit Log */}
        <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
          <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
            <Activity className="size-4 text-[var(--pk-accent)]" />
            บันทึกกิจกรรมในเครื่อง (Audit Log ปลอดข้อมูลลับ)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-[var(--pk-border)] text-[var(--pk-text-muted)]">
                <tr>
                  <th className="py-2 pr-3">เวลา</th>
                  <th className="px-2 py-2">การกระทำ</th>
                  <th className="px-2 py-2">แพลตฟอร์ม</th>
                  <th className="px-2 py-2">รายละเอียด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pk-border)]">
                {(data?.auditLogs ?? []).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 font-mono whitespace-nowrap text-[var(--pk-text-muted)]">
                      {new Date(log.created_at).toLocaleString("th-TH", {
                        timeZone: "Asia/Bangkok",
                      })}
                    </td>
                    <td className="px-2 py-2 font-mono font-semibold">{log.action}</td>
                    <td className="px-2 py-2">{log.platform || "—"}</td>
                    <td className="px-2 py-2 text-[var(--pk-text-secondary)]">{log.summary_th}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
