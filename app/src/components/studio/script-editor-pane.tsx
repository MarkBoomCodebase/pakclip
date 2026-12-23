"use client";

import React, { useState } from "react";
import { AlertTriangle, FileText, History, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import type {
  ScriptDurationSec,
  ScriptTone,
  ShotItem,
} from "@/lib/domain/script-generator";
import {
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
} from "@/lib/domain/commission";
import type {
  ProductSnapshotDto,
  ProjectPayload,
  ScriptVersionDto,
  StudioDraftState,
  StudioProjectDto,
} from "./types";

export const INITIAL_STUDIO_DRAFT: StudioDraftState = {
  tone: "demo",
  durationSec: 30,
  handsOnNotes: "",
  anchorTitle: "",
  captionShort: "",
  captionLong: "",
  shots: [],
  evidence: [],
  activeVersionId: "",
};

export function draftFromProjectPayload(payload: ProjectPayload): StudioDraftState {
  const proj = payload.project;
  const activeVer =
    payload.versions.find((v) => v.id === proj.activeScriptVersionId) || payload.versions[0];
  return {
    tone: proj.tone,
    durationSec: proj.durationSec,
    handsOnNotes: proj.handsOnNotes || "",
    evidence: proj.evidence || [],
    activeVersionId: activeVer?.id || "",
    anchorTitle: proj.productAnchorTitle || activeVer?.productAnchorTitle || "",
    captionShort: activeVer?.captionShort || "",
    captionLong: activeVer?.captionLong || "",
    shots: activeVer?.shots || [],
  };
}

export function postStudioBriefAction(projectId: string, body: Record<string, unknown>) {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/briefs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function patchStudioProject(projectId: string, body: Record<string, unknown>) {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface BriefContextSidebarProps {
  visibleOnMobile: boolean;
  project?: StudioProjectDto;
  productSnapshot: ProductSnapshotDto;
  draft: StudioDraftState;
  busyAction: string | null;
  onPatchDraft: (patch: Partial<StudioDraftState>, autosave?: boolean) => void;
  onRegenerateTemplate: () => void;
  onTryExternalAi?: () => void;
}

export function BriefContextSidebar({
  visibleOnMobile,
  project,
  productSnapshot,
  draft,
  busyAction,
  onPatchDraft,
  onRegenerateTemplate,
}: BriefContextSidebarProps) {
  const { tone, durationSec, handsOnNotes, evidence } = draft;

  // Preserve exact 0 satang and fractional satang (e.g. 50049 -> 500.49 บาท) per T05!
  const resolvedFixedCostSatang =
    project?.fixedCostSatang !== undefined && project?.fixedCostSatang !== null
      ? project.fixedCostSatang
      : project?.budgetThb !== undefined && project?.budgetThb !== null
        ? project.budgetThb * 100
        : null;

  const resolvedVarCostSatang =
    project?.variableCostSatang !== undefined && project?.variableCostSatang !== null
      ? project.variableCostSatang
      : null;

  const resolvedTargetOrders =
    project?.targetOrders !== undefined && project?.targetOrders !== null
      ? project.targetOrders
      : null;

  const displaySku = project?.selectedSkuId || project?.skuId || productSnapshot.skuId || "—";

  return (
    <aside className={`${visibleOnMobile ? "block" : "hidden lg:block"} lg:col-span-3 space-y-4`}>
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
        <h2 className="font-bold text-sm text-[var(--pk-text)]">ข้อมูลสินค้าที่ส่งต่ออัตโนมัติ</h2>
        <dl className="space-y-1.5 text-[var(--pk-text-secondary)]">
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--pk-text-muted)]">สินค้า / รุ่น</dt>
            <dd className="font-semibold text-right text-[var(--pk-text)]">
              {productSnapshot.title} ({productSnapshot.variantName})
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--pk-text-muted)]">รหัส SKU</dt>
            <dd className="font-mono font-semibold text-right" data-testid="studio-sku-id">
              {displaySku}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--pk-text-muted)]">ร้านค้า</dt>
            <dd className="text-right">{productSnapshot.shopName}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--pk-text-muted)]">ราคา / ฐานคอมฯ</dt>
            <dd className="tabular-nums font-semibold text-right">
              {formatThbFromSatang(productSnapshot.listPriceSatang)} /{" "}
              {formatThbFromSatang(productSnapshot.eligibleBaseSatang)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--pk-text-muted)]">เรตค่าคอมฯ</dt>
            <dd className="tabular-nums font-semibold text-right">
              {formatBpsPercent(productSnapshot.commissionBps)}
            </dd>
          </div>
          <div className="flex justify-between gap-2 border-t border-[var(--pk-border)] pt-1.5">
            <dt className="text-[var(--pk-text-muted)]">ต้นทุนคลิปคงที่ (F)</dt>
            <dd
              data-testid="studio-fixed-cost-value"
              className="tabular-nums font-bold text-right text-[var(--pk-text)]"
            >
              {resolvedFixedCostSatang !== null
                ? formatThbPreciseFromSatang(resolvedFixedCostSatang)
                : "—"}
            </dd>
          </div>
          {resolvedVarCostSatang !== null && (
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--pk-text-muted)]">ต้นทุนผันแปร/ออเดอร์ (V)</dt>
              <dd
                data-testid="studio-var-cost-value"
                className="tabular-nums font-semibold text-right"
              >
                {formatThbPreciseFromSatang(resolvedVarCostSatang)}
              </dd>
            </div>
          )}
          {resolvedTargetOrders !== null && (
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--pk-text-muted)]">เป้ายอดขายที่จำลอง (N)</dt>
              <dd
                data-testid="studio-target-orders-value"
                className="tabular-nums font-semibold text-right"
              >
                {resolvedTargetOrders.toLocaleString("th-TH")} ออเดอร์
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--pk-text-muted)]">วันที่ข้อมูลอ้างอิง</dt>
            <dd className="font-mono text-right">{productSnapshot.verifiedAt?.slice(0, 10) || "—"}</dd>
          </div>
        </dl>
      </div>

      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
        <h2 className="font-bold text-sm text-[var(--pk-text)]">ตั้งค่าบรีฟ &amp; โทนภาษาไทย</h2>
        <div>
          <label htmlFor="studio-tone" className="block font-semibold mb-1">
            โทนการเล่าเรื่อง
          </label>
          <select
            id="studio-tone"
            value={tone}
            onChange={(e) => onPatchDraft({ tone: e.target.value as ScriptTone })}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2"
          >
            <option value="demo">สาธิตให้เห็นด้วยตา (Demo)</option>
            <option value="honest">จริงใจตรงไปตรงมา (Honest)</option>
            <option value="review">รีวิวทดลองใช้ (Review)</option>
            <option value="faceless">ถ่ายไม่เห็นหน้า (Faceless)</option>
          </select>
        </div>
        <div>
          <label className="block font-semibold mb-1">ความยาวเป้าหมาย (วินาที)</label>
          <div className="grid grid-cols-4 gap-1.5">
            {([15, 30, 45, 60] as ScriptDurationSec[]).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onPatchDraft({ durationSec: sec })}
                className={`rounded-md py-1.5 font-bold cursor-pointer min-h-[38px] ${
                  durationSec === sec
                    ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                    : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)]"
                }`}
              >
                {sec} วิ
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="hands-on-notes" className="block font-semibold mb-1">
            สิ่งที่ได้ลองใช้จริง (ห้ามแต่งรีวิว)
          </label>
          <textarea
            id="hands-on-notes"
            rows={3}
            value={handsOnNotes}
            onChange={(e) => onPatchDraft({ handsOnNotes: e.target.value }, true)}
            placeholder="เช่น ลองเปิดเบอร์ 1–3 เป่ากระดาษห่าง 20 ซม. บนโต๊ะทำงานจริง..."
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2 text-xs"
          />
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={busyAction === "regen"}
            onClick={onRegenerateTemplate}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3 py-2.5 font-semibold text-[var(--pk-on-accent)] cursor-pointer min-h-[44px]"
          >
            <RefreshCw className={`size-3.5 ${busyAction === "regen" ? "animate-spin" : ""}`} />
            สร้างใหม่ด้วย Template ภาษาไทยในเครื่อง (รักษาช็อตล็อก)
          </button>
          <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/60 px-2.5 py-2 text-[11px] text-[var(--pk-text-muted)] flex items-start gap-1.5">
            <ShieldCheck className="size-3.5 text-[var(--pk-success)] shrink-0 mt-0.5" />
            <span>
              โหมดฟรีบนเครื่อง (฿0.00): ใช้ Template ภาษาไทยในเครื่องเท่านั้น ปิดการส่งข้อมูลไปยัง AI ภายนอก
            </span>
          </div>
        </div>
      </div>

      {/* Evidence Selection */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-2.5 text-xs">
        <h2 className="font-bold text-sm text-[var(--pk-text)]">ข้อเท็จจริงและข้อห้าม (Evidence ID)</h2>
        {evidence.map((ev) => (
          <label
            key={ev.id}
            className={`flex items-start gap-2 rounded-lg border p-2.5 cursor-pointer ${
              ev.kind === "prohibited_claim"
                ? "border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)]/60"
                : "border-[var(--pk-border)]"
            }`}
          >
            <input
              type="checkbox"
              disabled={ev.kind === "prohibited_claim"}
              checked={Boolean(ev.selected)}
              onChange={(e) => {
                const next = evidence.map((item) =>
                  item.id === ev.id ? { ...item, selected: e.target.checked } : item
                );
                onPatchDraft({ evidence: next }, true);
              }}
              className="mt-0.5 accent-[var(--pk-accent)]"
            />
            <div className="min-w-0">
              <span className="block font-bold text-[var(--pk-text)]">{ev.label}</span>
              <span className="block text-[var(--pk-text-secondary)]">{ev.detail}</span>
              <span className="block font-mono text-[10px] text-[var(--pk-text-muted)] mt-0.5">
                {ev.id}
              </span>
            </div>
          </label>
        ))}
      </div>
    </aside>
  );
}

export interface ScriptEditorPaneProps {
  versions: ScriptVersionDto[];
  activeVersionId: string;
  activeVersion: ScriptVersionDto | null;
  shots: ShotItem[];
  onSelectVersion: (ver: ScriptVersionDto) => void;
}

export function ScriptEditorPane({
  versions,
  activeVersionId,
  activeVersion,
  shots,
  onSelectVersion,
}: ScriptEditorPaneProps) {
  const [diffVersionId, setDiffVersionId] = useState<string>("");
  const diffTarget = versions.find((v) => v.id === diffVersionId && v.id !== activeVersionId);

  return (
    <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
          <FileText className="size-4 text-[var(--pk-accent)]" />
          มุมเล่าเรื่อง &amp; เวอร์ชัน ({versions.length} ชุด)
        </h2>
        <div className="flex items-center gap-2 text-xs">
          <History className="size-3.5 text-[var(--pk-text-muted)]" />
          <select
            aria-label="เทียบความต่างกับเวอร์ชันอื่น"
            value={diffTarget ? diffTarget.id : ""}
            onChange={(e) => setDiffVersionId(e.target.value)}
            className="rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-xs"
          >
            <option value="">ดูต่างเวอร์ชัน...</option>
            {versions
              .filter((v) => v.id !== activeVersionId)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  เทียบกับ v{v.versionNumber}: {v.angleLabel}
                </option>
              ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {versions.map((v) => (
          <button
            key={v.id}
            type="button"
            data-testid={`version-btn-${v.versionNumber}`}
            onClick={() => onSelectVersion(v)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer min-h-[36px] ${
              v.id === activeVersionId
                ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)]"
            }`}
          >
            v{v.versionNumber}: {v.angleLabel}
          </button>
        ))}
      </div>

      {diffTarget && (
        <div className="rounded-lg border border-[var(--pk-info)]/30 bg-[var(--pk-info-soft)]/50 p-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <strong className="text-[var(--pk-info)]">
              เปรียบเทียบคำพูดกับ v{diffTarget.versionNumber} ({diffTarget.angleLabel})
            </strong>
            <button
              type="button"
              onClick={() => onSelectVersion(diffTarget)}
              className="inline-flex items-center gap-1 font-semibold text-[var(--pk-accent)] hover:underline cursor-pointer"
            >
              <RotateCcw className="size-3" /> ย้อนกลับไป v{diffTarget.versionNumber}
            </button>
          </div>
          {shots.map((s) => {
            const prevShot = diffTarget.shots.find((p) => p.shotOrder === s.shotOrder);
            const changed = prevShot && prevShot.spokenLine !== s.spokenLine;
            if (!changed) return null;
            return (
              <div key={s.id} className="rounded bg-[var(--pk-surface)] p-2">
                <span className="font-bold">ช็อต {s.shotOrder}:</span>
                <p className="text-[var(--pk-danger)] line-through">{prevShot.spokenLine}</p>
                <p className="text-[var(--pk-success)]">{s.spokenLine}</p>
              </div>
            );
          })}
        </div>
      )}

      {/* Compliance Warnings */}
      {activeVersion && activeVersion.complianceWarnings.length > 0 && (
        <div className="space-y-1.5">
          {activeVersion.complianceWarnings.map((w, idx) => (
            <div
              key={idx}
              className={`rounded-lg px-3 py-2 text-xs flex items-start gap-2 ${
                w.severity === "error"
                  ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                  : "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
              }`}
            >
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>{w.messageTh}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface ScriptCaptionsCardProps {
  platform: PlatformId;
  activeVersion: ScriptVersionDto | null;
  draft: StudioDraftState;
  onPatchDraft: (patch: Partial<StudioDraftState>, autosave?: boolean) => void;
}

export function ScriptCaptionsCard({
  platform,
  activeVersion,
  draft,
  onPatchDraft,
}: ScriptCaptionsCardProps) {
  const { anchorTitle, captionShort, captionLong } = draft;
  return (
    <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
      <h2 className="text-sm font-bold text-[var(--pk-text)]">ป้ายตะกร้า ปก และแคปชัน</h2>

      {activeVersion && activeVersion.coverTitles.length > 0 && (
        <div>
          <span className="block font-semibold text-[var(--pk-text-muted)] mb-1">
            ตัวเลือกชื่อปก 3 แบบ
          </span>
          <div className="flex flex-wrap gap-1.5">
            {activeVersion.coverTitles.map((c, idx) => (
              <span
                key={idx}
                className="rounded-md bg-[var(--pk-surface-subtle)] px-2.5 py-1 font-semibold text-[var(--pk-text)]"
              >
                {idx + 1}. {c}
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="flex justify-between mb-1">
          <label htmlFor="anchor-title" className="font-semibold">
            ชื่อป้ายสินค้า (แยกจากแคปชัน)
          </label>
          <span
            className={`tabular-nums font-mono ${
              platform === "tiktok_shop" && anchorTitle.length > 30
                ? "text-[var(--pk-danger)] font-bold"
                : "text-[var(--pk-text-muted)]"
            }`}
          >
            {anchorTitle.length}
            {platform === "tiktok_shop" ? " / 30 ตัวอักษร" : " ตัวอักษร"}
          </span>
        </div>
        <input
          id="anchor-title"
          type="text"
          value={anchorTitle}
          onChange={(e) => onPatchDraft({ anchorTitle: e.target.value }, true)}
          className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2"
        />
        <p className="mt-0.5 text-[11px] text-[var(--pk-text-muted)]">
          {PLATFORM_META[platform].ctaConstraintTh}
        </p>
      </div>

      <div>
        <label htmlFor="caption-short" className="block font-semibold mb-1">
          แคปชันสั้น
        </label>
        <textarea
          id="caption-short"
          rows={2}
          value={captionShort}
          onChange={(e) => onPatchDraft({ captionShort: e.target.value }, true)}
          className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2"
        />
      </div>

      <div>
        <label htmlFor="caption-long" className="block font-semibold mb-1">
          แคปชันยาวพร้อมเปิดเผยลิงก์ Affiliate
        </label>
        <textarea
          id="caption-long"
          rows={3}
          value={captionLong}
          onChange={(e) => onPatchDraft({ captionLong: e.target.value }, true)}
          className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2"
        />
      </div>
    </div>
  );
}
