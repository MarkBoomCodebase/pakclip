"use client";

import React, { useState } from "react";
import { AlertTriangle, ExternalLink, RefreshCw } from "lucide-react";
import type { PublicationJobRow } from "./types";

export interface StatusTrackerCardProps {
  latestJob: PublicationJobRow;
  busy: boolean;
  onReconcile: (jobId: string) => void;
  onRecordManualUrl: (jobId: string, url: string) => Promise<boolean>;
}

export function StatusTrackerCard({
  latestJob,
  busy,
  onReconcile,
  onRecordManualUrl,
}: StatusTrackerCardProps) {
  const [manualPostUrl, setManualPostUrl] = useState("");

  const needsReconcile =
    latestJob.publication_status === "UNKNOWN" ||
    (latestJob.publication_status === "PUBLISHED" && latestJob.cart_status === "UNVERIFIED");

  const handleSubmitUrl = async () => {
    const trimmed = manualPostUrl.trim();
    if (!trimmed) return;
    const ok = await onRecordManualUrl(latestJob.id, trimmed);
    if (ok) {
      setManualPostUrl("");
    }
  };

  return (
    <section
      data-testid="dual-status-tracker"
      className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs"
    >
      <h2 className="text-sm font-bold text-[var(--pk-text)]">สถานะการโพสต์และสถานะตะกร้า (แยกขาด)</h2>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-lg bg-[var(--pk-surface-subtle)] p-2.5">
          <span className="block text-[10px] text-[var(--pk-text-muted)]">สถานะการโพสต์คลิป</span>
          <strong data-testid="pub-status-value" className="text-sm font-bold text-[var(--pk-text)]">
            {latestJob.publication_status}
          </strong>
        </div>
        <div className="rounded-lg bg-[var(--pk-surface-subtle)] p-2.5">
          <span className="block text-[10px] text-[var(--pk-text-muted)]">สถานะการยืนยันตะกร้า</span>
          <strong
            data-testid="cart-status-value"
            className={`text-sm font-bold ${
              latestJob.cart_status === "VERIFIED"
                ? "text-[var(--pk-success)]"
                : latestJob.cart_status === "MISMATCH" || latestJob.cart_status === "REJECTED"
                  ? "text-[var(--pk-danger)]"
                  : "text-[var(--pk-warning)]"
            }`}
          >
            {latestJob.cart_status}
          </strong>
        </div>
      </div>

      <div className="text-[11px] font-mono text-[var(--pk-text-muted)] space-y-0.5">
        <div>Idempotency Key: {latestJob.idempotency_key}</div>
        {latestJob.external_post_id && <div>External Post ID: {latestJob.external_post_id}</div>}
        {latestJob.user_reported_post_url && (
          <div className="text-[var(--pk-info)]">
            ผู้ใช้แจ้งว่าโพสต์แล้ว:{" "}
            <a
              href={latestJob.user_reported_post_url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline inline-flex items-center gap-0.5"
            >
              เปิดลิงก์ <ExternalLink className="size-3" />
            </a>
          </div>
        )}
      </div>

      {latestJob.error_message_th && (
        <p className="rounded-lg bg-[var(--pk-warning-soft)] p-2 text-[var(--pk-warning)] font-medium">
          <AlertTriangle className="inline size-3.5 mr-1" />
          {latestJob.error_message_th}
        </p>
      )}

      {needsReconcile && (
        <button
          type="button"
          data-testid="reconcile-job-btn"
          disabled={busy}
          onClick={() => onReconcile(latestJob.id)}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--pk-accent)] py-2 font-semibold text-[var(--pk-on-accent)] cursor-pointer"
        >
          <RefreshCw className="size-3.5" />
          ตรวจสอบสถานะเดิมจากต้นทาง (Reconcile — ไม่ส่งซ้ำ)
        </button>
      )}

      {/* Record Manual Posted URL (kept separate from cart verification!) */}
      <div className="border-t border-[var(--pk-border)] pt-3 space-y-2">
        <label htmlFor="manual-url" className="block font-semibold">
          วาง URL คลิปหลังลงเองในแอป (บันทึกเป็น &quot;ผู้ใช้แจ้งว่าโพสต์แล้ว&quot;)
        </label>
        <div className="flex gap-2">
          <input
            id="manual-url"
            type="url"
            value={manualPostUrl}
            onChange={(e) => setManualPostUrl(e.target.value)}
            placeholder="https://www.tiktok.com/@.../video/..."
            className="flex-1 rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={busy || !manualPostUrl.trim()}
            onClick={() => void handleSubmitUrl()}
            className="rounded-lg border border-[var(--pk-border)] px-3 py-1.5 font-semibold hover:border-[var(--pk-accent)] cursor-pointer"
          >
            บันทึก URL
          </button>
        </div>
      </div>
    </section>
  );
}
