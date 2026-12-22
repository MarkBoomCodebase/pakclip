"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, RefreshCw } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { PlatformBadge, SourceBadge } from "@/components/source-badge";
import { formatThbFromSatang } from "@/lib/domain/commission";
import type {
  ConnectionItem,
  FreshnessSnapshot,
  PublishFeedback,
  PublishProductSnapshot,
} from "./types";

export function PublishPageHeader({
  platform,
  projectId,
  source,
  feedback,
  onRefreshFreshness,
}: {
  platform: PlatformId;
  projectId: string;
  source: string;
  feedback: PublishFeedback | null;
  onRefreshFreshness: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/${platform}/studio/${projectId}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:text-[var(--pk-accent)]"
        >
          <ArrowLeft className="size-4" /> กลับไปแก้ไขในโต๊ะทำคลิป (Studio)
        </Link>
        <button
          type="button"
          onClick={onRefreshFreshness}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-1.5 text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className="size-3.5 text-[var(--pk-accent)]" />
          ตรวจข้อมูลสดจากต้นทางอีกครั้ง
        </button>
      </div>

      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 mb-1.5">
          <PlatformBadge platform={platform} />
          <SourceBadge source={source} />
        </div>
        <h1 className="text-lg font-bold text-[var(--pk-text)]">
          ตรวจความพร้อมและส่งออก / ลงคลิปปักตะกร้า
        </h1>
        <p className="mt-1 text-xs text-[var(--pk-text-muted)]">
          แยกสถานะ &quot;อัปโหลดไฟล์&quot; / &quot;โพสต์คลิป&quot; / &quot;ยืนยันการปักตะกร้า&quot; ออกจากกันเสมอ • ห้ามโพสต์จริงสู่ภายนอกในรอบทดสอบเครื่องนี้
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          data-testid="publish-feedback-banner"
          className={`rounded-xl px-4 py-3 text-xs font-semibold ${
            feedback.type === "err"
              ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
              : feedback.type === "warn"
                ? "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
                : "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
          }`}
        >
          {feedback.text}
        </div>
      )}
    </>
  );
}

export interface FreshnessVerifyCardProps {
  platform: PlatformId;
  connections: ConnectionItem[];
  selectedConnId: string;
  selectedConn: ConnectionItem | undefined;
  externalProductId: string;
  snapshot: PublishProductSnapshot;
  freshness: FreshnessSnapshot | undefined;
  anchorTitle: string;
  activeCaption: string;
  onSelectConn: (connId: string) => void;
  onAnchorTitleChange: (value: string) => void;
  onCaptionChange: (value: string) => void;
}

export function FreshnessVerifyCard({
  platform,
  connections,
  selectedConnId,
  selectedConn,
  externalProductId,
  snapshot,
  freshness,
  anchorTitle,
  activeCaption,
  onSelectConn,
  onAnchorTitleChange,
  onCaptionChange,
}: FreshnessVerifyCardProps) {
  return (
    <>
      {/* Destination Account */}
      <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
        <h2 className="text-sm font-bold text-[var(--pk-text)]">
          1. เลือกบัญชีปลายทาง ({PLATFORM_META[platform].label})
        </h2>
        <select
          aria-label="เลือกบัญชีปลายทาง"
          data-testid="publish-account-select"
          value={selectedConnId}
          onChange={(e) => onSelectConn(e.target.value)}
          className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2.5 text-xs font-semibold"
        >
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.accountDisplayName} — [{c.mode}] • {c.accountRole} ({c.status})
            </option>
          ))}
        </select>
        {selectedConn?.statusReasonTh && (
          <p className="text-[11px] text-[var(--pk-text-muted)]">{selectedConn.statusReasonTh}</p>
        )}
      </section>

      {/* Product, SKU, Freshness, Anchor & Caption Verification */}
      <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
        <h2 className="text-sm font-bold text-[var(--pk-text)]">
          2. สินค้า ป้ายตะกร้า และแคปชันที่จะส่ง
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg bg-[var(--pk-surface-subtle)]/70 p-3">
          <div>
            <dt className="text-[var(--pk-text-muted)]">สินค้า &amp; ร้านค้า</dt>
            <dd className="font-bold text-[var(--pk-text)]">
              {snapshot.title} ({snapshot.shopName})
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">รหัสสินค้า / SKU ที่เลือก</dt>
            <dd className="font-mono font-semibold">
              {externalProductId} / {snapshot.skuId}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">ราคาปัจจุบันที่ตรวจล่าสุด</dt>
            <dd className="font-bold tabular-nums">
              {formatThbFromSatang(freshness?.currentPriceSatang ?? snapshot.listPriceSatang)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">ระดับการแนบสินค้า</dt>
            <dd className="text-[var(--pk-warning)] font-semibold">
              ระดับสินค้าหลัก (product_id) — ไม่แอบอ้างว่าปัก SKU ย่อยอัตโนมัติ
            </dd>
          </div>
        </dl>

        {freshness?.priceChangedSinceDraft && freshness.diffSummaryTh && (
          <div className="flex items-start gap-2 rounded-lg bg-[var(--pk-warning-soft)] p-2.5 text-[11px] font-medium text-[var(--pk-warning)]">
            <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
            <span>{freshness.diffSummaryTh}</span>
          </div>
        )}

        <div>
          <label htmlFor="pub-anchor" className="block font-semibold mb-1">
            ชื่อป้ายตะกร้า
          </label>
          <input
            id="pub-anchor"
            type="text"
            value={anchorTitle}
            onChange={(e) => onAnchorTitleChange(e.target.value)}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2"
          />
        </div>

        <div>
          <label htmlFor="pub-caption" className="block font-semibold mb-1">
            แคปชันสุดท้าย
          </label>
          <textarea
            id="pub-caption"
            rows={3}
            value={activeCaption}
            onChange={(e) => onCaptionChange(e.target.value)}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2"
          />
        </div>
      </section>
    </>
  );
}
