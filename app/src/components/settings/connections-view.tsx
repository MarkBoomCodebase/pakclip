"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Plug,
  ShieldCheck,
  PauseCircle,
  Trash2,
  RefreshCw,
  Unlink,
  HardDrive,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PlatformBadge, SourceBadge } from "@/components/source-badge";
import { APP_CONFIG, type PlatformId } from "@/lib/config";

const CAPABILITY_LABELS: Record<string, string> = {
  catalog_search: "ค้นหาสินค้าในเครื่อง",
  showcase_read: "ดูโชว์เคส (ภายนอก)",
  media_upload: "จัดเตรียมไฟล์คลิป",
  product_attach: "แนบสินค้า (ตรวจในแอป)",
  video_publish: "โพสต์คลิปอัตโนมัติ",
  status_read: "อ่านสถานะจากภายนอก",
  performance_read: "อ่านผลงานจากภายนอก",
  ai_assist: "ส่งข้อมูลให้ AI ภายนอก",
  export_pack: "ส่งออกชุดงานไปโพสต์เอง",
};

const LOCAL_CAPABILITIES = new Set(["catalog_search", "export_pack", "media_upload"]);

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  active: { label: "พร้อมใช้ในเครื่อง", cls: "bg-[var(--pk-success-soft)] text-[var(--pk-success)]" },
  partial: { label: "ใช้งานบางส่วน", cls: "bg-[var(--pk-info-soft)] text-[var(--pk-info)]" },
  manual_free_mode: {
    label: "พักไว้ (โหมดฟรี)",
    cls: "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)]",
  },
  pending_approval: {
    label: "พักไว้ (โหมดฟรี)",
    cls: "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]",
  },
  disconnected: {
    label: "ไม่ได้เชื่อมภายนอก",
    cls: "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]",
  },
  expired: { label: "หมดอายุ", cls: "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]" },
  revoked: { label: "ถอนสิทธิ์แล้ว", cls: "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]" },
};

interface ConnectionDto {
  id: string;
  platform: PlatformId;
  providerKey: string;
  market: string;
  appType: string;
  accountRole: string;
  externalAccountId: string;
  accountDisplayName: string;
  mode: string;
  status: string;
  statusReasonTh: string | null;
  lastSyncedAt: string | null;
  capabilities: Array<{
    capability: string;
    status: string;
    reasonTh: string;
    remediationTh: string;
  }>;
}

export function ConnectionsView() {
  const [connections, setConnections] = useState<ConnectionDto[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const isFreeMode = APP_CONFIG.freeOfflineMode;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/connections");
      const json = (await res.json()) as {
        connections?: ConnectionDto[];
      };
      setConnections(json.connections || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/connections")
      .then((r) => r.json() as Promise<{ connections?: ConnectionDto[] }>)
      .then((json) => {
        if (!active) return;
        setConnections(json.connections || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const manageConn = async (connectionId: string, providerKey: string, action: string) => {
    const res = await fetch(`/api/connections/${encodeURIComponent(providerKey)}/manage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ connectionId, action }),
    });
    const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
    setFeedback(json.messageTh || "อัปเดตสถานะการเชื่อมต่อแล้ว");
    void load();
  };

  return (
    <AppShell platform="tiktok_shop">
      <div className="mx-auto max-w-[1440px] px-3 sm:px-5 py-4 space-y-5">
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-[var(--pk-text)] flex items-center gap-2">
              <Plug className="size-5 text-[var(--pk-accent)]" />
              การเชื่อมต่อบัญชีและตารางสิทธิ์รายความสามารถ (S08)
            </h1>
            <p className="mt-1 text-xs text-[var(--pk-text-muted)]">
              แยกสิทธิ์ตาม{" "}
              <strong className="text-[var(--pk-text-secondary)]">
                platform × market × account
              </strong>{" "}
              • โหมดปัจจุบันทำงานบนเครื่องโดยไม่ต้องขอ OAuth หรือ API Key ภายนอก
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/settings/usage"
              className="rounded-lg border border-[var(--pk-border)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] min-h-[40px] inline-flex items-center"
            >
              ดูโควตา &amp; โหมดฟรี
            </Link>
            <Link
              href="/login"
              className="rounded-lg bg-[var(--pk-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--pk-accent)] min-h-[40px] inline-flex items-center"
            >
              สลับ Workspace / ผู้ใช้
            </Link>
          </div>
        </div>

        {/* Free Local Mode Banner (Spec §01 & T18) */}
        <section
          data-testid="free-mode-connections-banner"
          className="rounded-xl border border-[var(--pk-accent)]/30 bg-[var(--pk-accent-soft)]/50 p-4 space-y-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--pk-accent)] flex items-center gap-2">
              <HardDrive className="size-4 shrink-0" />
              โหมดฟรีบนเครื่อง (Zero Additional Cost — ฿0.00)
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--pk-accent)] border border-[var(--pk-accent)]/30">
              <ShieldCheck className="size-3.5" /> ปิดการเรียก API / OAuth / AI ภายนอก
            </span>
          </div>
          <p className="text-[var(--pk-text-secondary)] leading-relaxed">
            คุณสามารถนำเข้าสินค้าจาก <strong>ไฟล์ (CSV/TSV/XLSX)</strong>,{" "}
            <strong>รูปแคปหน้าจอ (OCR บนอุปกรณ์)</strong> และ{" "}
            <strong>ลิงก์/กรอกเอง</strong> คำนวณค่าคอมฯ และสร้างบรีฟคลิป 30 วินาทีใน Studio เพื่อส่งออกไฟล์ไปโพสต์เองในแอป
            TikTok / Shopee ได้ครบโดย <strong>ไม่ต้องเชื่อมบัญชีนักพัฒนาหรือใส่ API Key ใด ๆ</strong>
          </p>
          <p className="text-[11px] text-[var(--pk-text-muted)]">
            รายการบัญชีที่เคยบันทึกไว้ด้านล่างยังคงถูกเก็บไว้อย่างปลอดภัย (ไม่ลบข้อมูลหรือโทเคนเดิม) และพักการเชื่อมต่อภายนอกไว้ชั่วคราวสำหรับใช้ต่อในอนาคต
          </p>
        </section>

        {feedback && (
          <div
            role="status"
            data-testid="connections-feedback"
            className="rounded-xl border border-[var(--pk-info)]/30 bg-[var(--pk-info-soft)] px-4 py-3 text-xs font-semibold text-[var(--pk-info)]"
          >
            {feedback}
          </div>
        )}

        {/* Per-Connection Account & Capability Reference (Paused External Sync — Zero Fake LIVE) */}
        {loading ? (
          <div className="h-64 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
        ) : (
          <div className="space-y-4">
            {connections.map((conn) => {
              const isExternalPaused = isFreeMode && conn.mode !== "DEMO";
              const st = isExternalPaused
                ? STATUS_BADGE.manual_free_mode
                : STATUS_BADGE[conn.status] ?? STATUS_BADGE.disconnected;

              return (
                <section
                  key={conn.id}
                  data-testid={`connection-card-${conn.id}`}
                  className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <PlatformBadge platform={conn.platform} />
                        <SourceBadge source={conn.mode === "LIVE" ? "LOCAL_FREE" : conn.mode} />
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}
                        >
                          {isExternalPaused && <PauseCircle className="size-3" />}
                          {st.label}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-[var(--pk-text)]">
                        {conn.accountDisplayName}
                      </h3>
                      <p className="text-xs text-[var(--pk-text-muted)]">
                        พื้นที่บัญชี (Account ID):{" "}
                        <span className="font-mono">{conn.externalAccountId}</span> • Role:{" "}
                        <span className="font-mono">{conn.accountRole}</span> • ตลาด: {conn.market}
                      </p>
                      <p className="mt-1 text-xs text-[var(--pk-text-secondary)]">
                        {isExternalPaused
                          ? "พักการเชื่อมต่อ API ภายนอกไว้ในโหมดฟรีบนเครื่อง (ข้อมูลสินค้า บรีฟ และบันทึกเดิมยังใช้งานได้ครบ)"
                          : conn.statusReasonTh ||
                            "ใช้เป็นพื้นที่แยกบัญชีสำหรับจัดการรายการสินค้าและงานบรีฟในเครื่อง"}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      {conn.status === "revoked" || conn.status === "disconnected" ? (
                        conn.mode === "DEMO" ? (
                          <button
                            type="button"
                            onClick={() => void manageConn(conn.id, conn.providerKey, "reconnect_demo")}
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3 py-2 font-semibold text-[var(--pk-on-accent)] cursor-pointer min-h-[40px]"
                          >
                            <RefreshCw className="size-3.5" /> เปิดพื้นที่บัญชีทดสอบอีกครั้ง
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-2 font-medium text-[var(--pk-text-muted)]">
                            <PauseCircle className="size-3.5" /> พักการเชื่อมต่อ OAuth ในโหมดฟรี
                          </span>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void manageConn(conn.id, conn.providerKey, "purge_cached_snapshots")
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] px-3 py-2 font-semibold text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)] cursor-pointer min-h-[40px]"
                          >
                            <Trash2 className="size-3.5" /> ลบสำเนาชั่วคราว
                          </button>
                          <button
                            type="button"
                            data-testid={`revoke-btn-${conn.id}`}
                            onClick={() => void manageConn(conn.id, conn.providerKey, "revoke")}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-danger)]/40 bg-[var(--pk-danger-soft)] px-3 py-2 font-semibold text-[var(--pk-danger)] cursor-pointer min-h-[40px]"
                          >
                            <Unlink className="size-3.5" /> ถอนสิทธิ์ &amp; หยุดงานค้าง
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Capability Matrix aligned with Free Local Mode */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--pk-border)] text-xs">
                    {conn.capabilities.map((cap) => {
                      const pausedByFreeMode = isFreeMode && !LOCAL_CAPABILITIES.has(cap.capability);
                      const cst = pausedByFreeMode
                        ? STATUS_BADGE.manual_free_mode
                        : STATUS_BADGE[cap.status] ?? STATUS_BADGE.disconnected;
                      return (
                        <div
                          key={cap.capability}
                          className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/40 p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[var(--pk-text)]">
                              {CAPABILITY_LABELS[cap.capability] || cap.capability}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${cst.cls}`}
                            >
                              {cst.label}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[var(--pk-text-muted)]">
                            {pausedByFreeMode
                              ? "ปิดการเชื่อมต่อภายนอกในโหมดฟรีบนเครื่อง (ผู้ใช้ตรวจสอบและโพสต์เองผ่านแอปปลายทาง)"
                              : cap.reasonTh || "พร้อมใช้งานบนเครื่องโดยไม่มีค่าใช้จ่ายเพิ่มเติม"}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
