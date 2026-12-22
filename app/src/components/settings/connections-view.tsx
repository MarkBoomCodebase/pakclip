"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Plug,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Trash2,
  RefreshCw,
  ExternalLink,
  Unlink,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PlatformBadge, SourceBadge } from "@/components/source-badge";
import type { PlatformId } from "@/lib/config";

const CAPABILITY_LABELS: Record<string, string> = {
  catalog_search: "ค้นหาสินค้า",
  showcase_read: "ดูโชว์เคส",
  media_upload: "อัปโหลดคลิป",
  product_attach: "แนบสินค้า",
  video_publish: "โพสต์คลิป",
  status_read: "อ่านสถานะ",
  performance_read: "อ่านผลงาน",
  ai_assist: "ส่งข้อมูลให้ AI",
  export_pack: "ส่งออกชุดงาน",
};

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  active: { label: "ใช้งานได้", cls: "bg-[var(--pk-success-soft)] text-[var(--pk-success)]" },
  partial: { label: "เชื่อมบางส่วน", cls: "bg-[var(--pk-info-soft)] text-[var(--pk-info)]" },
  pending_approval: { label: "รออนุมัติแอป", cls: "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]" },
  disconnected: { label: "ไม่ได้เชื่อม", cls: "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]" },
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
  const [envReadiness, setEnvReadiness] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/connections");
      const json = (await res.json()) as {
        connections?: ConnectionDto[];
        envReadiness?: Record<string, boolean>;
      };
      setConnections(json.connections || []);
      setEnvReadiness(json.envReadiness || {});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/connections")
      .then(
        (r) =>
          r.json() as Promise<{
            connections?: ConnectionDto[];
            envReadiness?: Record<string, boolean>;
          }>
      )
      .then((json) => {
        if (!active) return;
        setConnections(json.connections || []);
        setEnvReadiness(json.envReadiness || {});
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const startOAuth = async (providerKey: string) => {
    const res = await fetch(`/api/connections/${encodeURIComponent(providerKey)}/start`, {
      method: "POST",
    });
    const json = (await res.json()) as {
      readyForLiveOAuth?: boolean;
      authUrl?: string;
      messageTh?: string;
      missingEnvVars?: string[];
    };
    if (json.readyForLiveOAuth && json.authUrl) {
      window.open(json.authUrl, "_blank", "noopener,noreferrer");
      setFeedback(`สร้าง one-time state แล้ว — เปิดหน้าขออนุญาต ${providerKey}`);
    } else {
      setFeedback(
        `${json.messageTh} (ตัวแปรที่ต้องตั้งใน .env.local: ${(json.missingEnvVars || []).join(", ")})`
      );
    }
  };

  const manageConn = async (connectionId: string, providerKey: string, action: string) => {
    const res = await fetch(`/api/connections/${encodeURIComponent(providerKey)}/manage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ connectionId, action }),
    });
    const json = (await res.json()) as { messageTh?: string };
    setFeedback(json.messageTh || "อัปเดตสถานะการเชื่อมต่อแล้ว");
    load();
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
              แยกสิทธิ์ตาม <strong className="text-[var(--pk-text-secondary)]">platform × market × app × role × account</strong> ไม่สมมติว่า API Key เดียวปลดล็อกทุกความสามารถ • ไม่เก็บหรือส่ง secret ลงฝั่ง Client
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/settings/usage"
              className="rounded-lg border border-[var(--pk-border)] px-3 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)]"
            >
              ดูโควตา &amp; Cost Guard
            </Link>
            <Link
              href="/login"
              className="rounded-lg bg-[var(--pk-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--pk-accent)]"
            >
              สลับ Workspace / ผู้ใช้
            </Link>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            data-testid="connections-feedback"
            className="rounded-xl border border-[var(--pk-info)]/30 bg-[var(--pk-info-soft)] px-4 py-3 text-xs font-semibold text-[var(--pk-info)]"
          >
            {feedback}
          </div>
        )}

        {/* Environment Keys Readiness (Server-side status ONLY — zero secrets shown!) */}
        <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
            <KeyRound className="size-4 text-[var(--pk-accent)]" />
            สถานะตัวแปรสภาพแวดล้อมฝั่งเซิร์ฟเวอร์ (.env.local — ห้ามส่ง Secret ผ่านแชต)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                key: "tiktokShopConfigured",
                name: "TikTok Shop Creator API (TH)",
                provider: "tiktok_shop_creator",
                vars: "TIKTOK_SHOP_APP_KEY, APP_SECRET",
                doc: "https://partner.tiktokshop.com/docv2/page/affiliate-integration",
              },
              {
                key: "shopeeAffiliateConfigured",
                name: "Shopee Affiliate Open API (KOL)",
                provider: "shopee_affiliate",
                vars: "SHOPEE_AFFILIATE_APP_ID, SECRET",
                doc: "https://help.shopee.co.th/portal/4/article/198622",
              },
              {
                key: "shopeeVideoConfigured",
                name: "Shopee Video Management (user_id)",
                provider: "shopee_video",
                vars: "SHOPEE_VIDEO_PARTNER_ID, KEY",
                doc: "https://open.shopee.com/developer-guide/706",
              },
              {
                key: "aiProviderConfigured",
                name: "AI Provider เสริม (ไม่บังคับ)",
                provider: "",
                vars: "PAKCLIP_AI_PROVIDER, API_KEY",
                doc: "",
              },
            ].map((item) => {
              const ready = Boolean(envReadiness[item.key]);
              return (
                <div key={item.key} className="rounded-lg border border-[var(--pk-border)] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--pk-text)]">{item.name}</span>
                    {ready ? (
                      <ShieldCheck className="size-4 text-[var(--pk-success)] shrink-0" />
                    ) : (
                      <ShieldAlert className="size-4 text-[var(--pk-warning)] shrink-0" />
                    )}
                  </div>
                  <p className="font-mono text-[10px] text-[var(--pk-text-muted)]">{item.vars}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {item.provider && (
                      <button
                        type="button"
                        onClick={() => startOAuth(item.provider)}
                        className="rounded-md bg-[var(--pk-accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                      >
                        เริ่ม OAuth / ตรวจสิทธิ์
                      </button>
                    )}
                    {item.doc && (
                      <a
                        href={item.doc}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--pk-accent)] hover:underline"
                      >
                        เอกสาร <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Per-Connection Capability Matrix */}
        {loading ? (
          <div className="h-64 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
        ) : (
          <div className="space-y-4">
            {connections.map((conn) => {
              const st = STATUS_BADGE[conn.status] ?? STATUS_BADGE.disconnected;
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
                        <SourceBadge source={conn.mode} />
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-[var(--pk-text)]">{conn.accountDisplayName}</h3>
                      <p className="text-xs text-[var(--pk-text-muted)]">
                        App: {conn.appType} • Role: <span className="font-mono">{conn.accountRole}</span> • Account ID:{" "}
                        <span className="font-mono">{conn.externalAccountId}</span> • Market: {conn.market}
                      </p>
                      {conn.statusReasonTh && (
                        <p className="mt-1 text-xs text-[var(--pk-text-secondary)]">{conn.statusReasonTh}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      {conn.status === "revoked" || conn.status === "disconnected" ? (
                        conn.mode === "DEMO" ? (
                          <button
                            type="button"
                            onClick={() => manageConn(conn.id, conn.providerKey, "reconnect_demo")}
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3 py-1.5 font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                          >
                            <RefreshCw className="size-3.5" /> เชื่อมต่อบัญชีทดสอบใหม่
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startOAuth(conn.providerKey)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3 py-1.5 font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                          >
                            เริ่ม OAuth ใหม่
                          </button>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => manageConn(conn.id, conn.providerKey, "purge_cached_snapshots")}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] px-3 py-1.5 font-semibold text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)] cursor-pointer"
                          >
                            <Trash2 className="size-3.5" /> ลบสำเนาชั่วคราว
                          </button>
                          <button
                            type="button"
                            data-testid={`revoke-btn-${conn.id}`}
                            onClick={() => manageConn(conn.id, conn.providerKey, "revoke")}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-danger)]/40 bg-[var(--pk-danger-soft)] px-3 py-1.5 font-semibold text-[var(--pk-danger)] cursor-pointer"
                          >
                            <Unlink className="size-3.5" /> ถอนสิทธิ์ &amp; หยุดงานค้าง
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 9-Capability Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-3 gap-2 pt-2 border-t border-[var(--pk-border)] text-xs">
                    {conn.capabilities.map((cap) => {
                      const cst = STATUS_BADGE[cap.status] ?? STATUS_BADGE.disconnected;
                      return (
                        <div
                          key={cap.capability}
                          className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/40 p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[var(--pk-text)]">
                              {CAPABILITY_LABELS[cap.capability] || cap.capability}
                            </span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${cst.cls}`}>
                              {cst.label}
                            </span>
                          </div>
                          {cap.reasonTh && (
                            <p className="mt-1 text-[11px] text-[var(--pk-text-muted)]">{cap.reasonTh}</p>
                          )}
                          {cap.remediationTh && cap.status !== "active" && (
                            <p className="mt-0.5 text-[11px] font-medium text-[var(--pk-accent)]">
                              วิธีแก้: {cap.remediationTh}
                            </p>
                          )}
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
