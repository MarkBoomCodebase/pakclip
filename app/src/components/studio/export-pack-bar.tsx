"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Download, Eye, Save, Subtitles, X } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import type { ScriptDurationSec } from "@/lib/domain/script-generator";
import { PlatformBadge, SourceBadge } from "@/components/source-badge";
import type {
  StudioExportFormat,
  StudioMobileStep,
  StudioProjectDto,
  StudioStatusBanner,
} from "./types";

const MOBILE_STEPS: Array<{ step: StudioMobileStep; label: string }> = [
  { step: 1, label: "1. สินค้า" },
  { step: 2, label: "2. สคริปต์" },
  { step: 3, label: "3. คลิป" },
  { step: 4, label: "4. ส่งออก" },
];

export async function downloadStudioExport(params: {
  projectId: string;
  platform: PlatformId;
  externalProductId: string;
  format: StudioExportFormat;
  coverDataUrl: string | null;
}): Promise<{ ok: true } | { ok: false; messageTh: string }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(params.projectId)}/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      format: params.format,
      includeVideo: params.format === "zip",
      coverImageBase64: params.coverDataUrl || undefined,
    }),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { messageTh?: string };
    return { ok: false, messageTh: j.messageTh || "ส่งออกไฟล์ไม่สำเร็จ" };
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pakclip-${params.platform}-${params.externalProductId || "brief"}.${params.format}`;
  a.click();
  URL.revokeObjectURL(url);
  return { ok: true };
}

export interface StudioHeaderBarProps {
  platform: PlatformId;
  projectId: string;
  project: StudioProjectDto;
  saving: boolean;
  savedLabel: string;
  totalShotDuration: number;
  durationSec: ScriptDurationSec;
  busyAction: string | null;
  statusBanner: StudioStatusBanner | null;
  mobileStep: StudioMobileStep;
  onSaveNow: () => void;
  onOpenTeleprompter: () => void;
  onExport: (format: StudioExportFormat) => void;
  onDismissBanner: () => void;
  onAcknowledgePriceSync: () => void;
  onMobileStepChange: (step: StudioMobileStep) => void;
}

export function StudioHeaderBar({
  platform,
  projectId,
  project,
  saving,
  savedLabel,
  totalShotDuration,
  durationSec,
  busyAction,
  statusBanner,
  mobileStep,
  onSaveNow,
  onOpenTeleprompter,
  onExport,
  onDismissBanner,
  onAcknowledgePriceSync,
  onMobileStepChange,
}: StudioHeaderBarProps) {
  return (
    <>
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <PlatformBadge platform={platform} />
            <SourceBadge source={project.source} />
            <span className="font-mono text-[11px] text-[var(--pk-text-muted)]">
              ID: {project.externalProductId} • SKU: {project.skuId || "—"}
            </span>
          </div>
          <h1 className="text-base sm:text-lg font-bold text-[var(--pk-text)] truncate">
            โต๊ะทำคลิป: {project.title}
          </h1>
          <p className="text-xs text-[var(--pk-text-muted)]">
            {saving ? "กำลังบันทึก..." : savedLabel} • เวลารวมช็อต:{" "}
            <strong
              className={
                totalShotDuration === durationSec
                  ? "text-[var(--pk-success)]"
                  : "text-[var(--pk-warning)]"
              }
            >
              {totalShotDuration} / {durationSec} วินาที
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSaveNow}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-2 text-xs font-semibold cursor-pointer min-h-[38px]"
          >
            <Save className="size-3.5 text-[var(--pk-accent)]" />
            บันทึกตอนนี้
          </button>
          <button
            type="button"
            onClick={onOpenTeleprompter}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-2 text-xs font-semibold cursor-pointer min-h-[38px]"
          >
            <Eye className="size-3.5 text-[var(--pk-accent)]" />
            โหมดอ่านหน้ากล้อง
          </button>
          <button
            type="button"
            data-testid="studio-export-zip-btn"
            disabled={busyAction === "exp_zip"}
            onClick={() => onExport("zip")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--pk-accent)] cursor-pointer min-h-[38px]"
          >
            <Download className="size-3.5" />
            ส่งออก ZIP
          </button>
          <Link
            href={`/${platform}/publish/${projectId}`}
            data-testid="go-to-publish-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-2 text-xs font-bold text-[var(--pk-on-accent)] min-h-[38px]"
          >
            ตรวจและลงคลิป
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>

      {statusBanner && (
        <div
          role="status"
          className={`rounded-lg px-3.5 py-2.5 text-xs font-medium flex items-center justify-between gap-2 ${
            statusBanner.type === "warn"
              ? "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
              : statusBanner.type === "ok"
                ? "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                : "bg-[var(--pk-info-soft)] text-[var(--pk-info)]"
          }`}
        >
          <span>{statusBanner.text}</span>
          <button type="button" onClick={onDismissBanner} className="cursor-pointer" aria-label="ปิดข้อความ">
            <X className="size-4" />
          </button>
        </div>
      )}

      {project.priceChangedSinceDraft && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] p-3 text-xs text-[var(--pk-warning)] flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4 shrink-0" />
            ราคา คอมมิชชัน หรือสต๊อกสินค้ามีการเปลี่ยนแปลงหลังจากสร้างบรีฟนี้ กรุณาตรวจสอบบรรทัดที่พูดถึงราคา/โปรโมชันแล้วอัปเดต
          </div>
          <button
            type="button"
            onClick={onAcknowledgePriceSync}
            className="rounded-md bg-[var(--pk-surface)] px-3 py-1.5 font-semibold text-[var(--pk-text)] border border-[var(--pk-border)] cursor-pointer"
          >
            ซิงก์ราคาปัจจุบันลงบรีฟ
          </button>
        </div>
      )}

      {/* Mobile 4-Step Wizard Tabs */}
      <div className="grid grid-cols-4 gap-1.5 lg:hidden">
        {MOBILE_STEPS.map((s) => (
          <button
            key={s.step}
            type="button"
            onClick={() => onMobileStepChange(s.step)}
            className={`rounded-lg py-2.5 text-xs font-bold min-h-[44px] cursor-pointer ${
              mobileStep === s.step
                ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                : "border border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)]"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
    </>
  );
}

export function StudioFallbackState({
  loading,
  errorTh,
  platform,
}: {
  loading: boolean;
  errorTh: string | null;
  platform: PlatformId;
}) {
  if (loading) {
    return (
      <div className="mx-auto max-w-[1600px] p-5">
        <div className="h-96 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-xl p-8 text-center">
      <p className="text-base font-bold text-[var(--pk-danger)]">{errorTh || "ไม่พบงานบรีฟ"}</p>
      <Link
        href={`/${platform}/products`}
        className="mt-4 inline-flex rounded-lg bg-[var(--pk-accent)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)]"
      >
        กลับไปหน้าค้นหาสินค้า
      </Link>
    </div>
  );
}

export interface ExportPackBarProps {
  platform: PlatformId;
  busyAction: string | null;
  onExport: (format: StudioExportFormat) => void;
}

export function ExportPackBar({ platform, busyAction, onExport }: ExportPackBarProps) {
  return (
    <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
      <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
        <Subtitles className="size-4 text-[var(--pk-accent)]" />
        ส่งออกชุดพร้อมถ่ายและโพสต์
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busyAction === "exp_txt"}
          onClick={() => onExport("txt")}
          className="rounded-lg border border-[var(--pk-border)] px-3 py-2 font-semibold hover:border-[var(--pk-accent)] cursor-pointer"
        >
          บรีฟ (.TXT)
        </button>
        <button
          type="button"
          disabled={busyAction === "exp_csv"}
          onClick={() => onExport("csv")}
          className="rounded-lg border border-[var(--pk-border)] px-3 py-2 font-semibold hover:border-[var(--pk-accent)] cursor-pointer"
        >
          Shot List (.CSV)
        </button>
        <button
          type="button"
          disabled={busyAction === "exp_srt"}
          onClick={() => onExport("srt")}
          className="rounded-lg border border-[var(--pk-border)] px-3 py-2 font-semibold hover:border-[var(--pk-accent)] cursor-pointer"
        >
          ซับไตเติล (.SRT)
        </button>
        <button
          type="button"
          disabled={busyAction === "exp_vtt"}
          onClick={() => onExport("vtt")}
          className="rounded-lg border border-[var(--pk-border)] px-3 py-2 font-semibold hover:border-[var(--pk-accent)] cursor-pointer"
        >
          ซับไตเติล (.VTT)
        </button>
      </div>
      <button
        type="button"
        disabled={busyAction === "exp_zip"}
        onClick={() => onExport("zip")}
        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] py-2.5 font-bold text-[var(--pk-on-accent)] cursor-pointer min-h-[42px]"
      >
        <Download className="size-4" />
        ดาวน์โหลดชุด ZIP พร้อมคู่มือปักสินค้า ({PLATFORM_META[platform].shortLabel})
      </button>
    </div>
  );
}
