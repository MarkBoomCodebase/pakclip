"use client";

import React from "react";
import Link from "next/link";
import { ClipboardCheck, Copy, Download, Send, Share2 } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import type {
  ConnectionItem,
  PublishFeedback,
  PublishProductSnapshot,
  RecommendedPublishAction,
  SimulateBehavior,
} from "./types";

export interface ManualHandoffPanelProps {
  platform: PlatformId;
  projectId: string;
  externalProductId: string;
  snapshot: PublishProductSnapshot;
  selectedConn: ConnectionItem | undefined;
  recAction: RecommendedPublishAction | undefined;
  primaryButtonLabelTh: string | undefined;
  anchorTitle: string;
  activeCaption: string;
  simulateBehavior: SimulateBehavior;
  busy: boolean;
  onSimulateBehaviorChange: (behavior: SimulateBehavior) => void;
  onConfirm: (mode: "api_publish" | "manual_handoff") => void;
  onFeedback: (feedback: PublishFeedback) => void;
}

export function ManualHandoffPanel({
  platform,
  projectId,
  externalProductId,
  snapshot,
  selectedConn,
  recAction,
  primaryButtonLabelTh,
  anchorTitle,
  activeCaption,
  simulateBehavior,
  busy,
  onSimulateBehaviorChange,
  onConfirm,
  onFeedback,
}: ManualHandoffPanelProps) {
  const canWebShare = typeof navigator !== "undefined" && "share" in navigator;

  const handleDownloadPack = async () => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: "zip", includeVideo: true }),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pakclip-${platform}-${externalProductId || "handoff"}-pack.zip`;
    a.click();
    URL.revokeObjectURL(url);
    onFeedback({ type: "ok", text: "ดาวน์โหลดชุดพร้อมโพสต์ (.ZIP) เรียบร้อยแล้ว" });
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onFeedback({
        type: "ok",
        text: `คัดลอก${label}แล้ว (การคัดลอกไม่ใช่หลักฐานว่าโพสต์หรือปักสำเร็จ)`,
      });
    } catch {
      onFeedback({ type: "warn", text: "ไม่สามารถคัดลอกลงคลิปบอร์ดได้" });
    }
  };

  return (
    <>
      {/* Primary Action Card */}
      <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs shadow-xs">
        <h2 className="text-sm font-bold text-[var(--pk-text)]">
          4. การดำเนินการหลักตามสถานะสิทธิ์
        </h2>

        {selectedConn?.mode === "DEMO" && recAction === "confirm_publish_with_product" && (
          <div className="rounded-lg bg-[var(--pk-surface-subtle)] p-2.5 space-y-1.5">
            <label
              htmlFor="sim-behavior"
              className="block font-semibold text-[var(--pk-text-secondary)]"
            >
              ตัวเลือกทดสอบ Sandbox (ไม่มีการโพสต์จริงภายนอก):
            </label>
            <select
              id="sim-behavior"
              value={simulateBehavior}
              onChange={(e) => onSimulateBehaviorChange(e.target.value as SimulateBehavior)}
              className="w-full rounded border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5"
            >
              <option value="normal_verified">
                ปกติ: โพสต์สำเร็จ + ยืนยันรหัสตะกร้าตรงกัน (VERIFIED)
              </option>
              <option value="timeout_unknown">
                จำลอง Timeout หลังส่ง → UNKNOWN (ต้อง Reconcile)
              </option>
              <option value="posted_cart_unverified">
                โพสต์สำเร็จแต่ยังไม่ยืนยันตะกร้า (UNVERIFIED)
              </option>
              <option value="posted_cart_mismatch">
                โพสต์สำเร็จแต่รหัสสินค้าไม่ตรง (MISMATCH)
              </option>
            </select>
          </div>
        )}

        <p className="text-[11px] text-[var(--pk-text-muted)]">
          บัญชีปลายทาง: <strong>{selectedConn?.accountDisplayName || "—"}</strong> • แพลตฟอร์ม:{" "}
          <strong>{PLATFORM_META[platform].label}</strong>
        </p>

        {/* Single Contextual Primary Button */}
        {recAction === "connect_account" ? (
          <Link
            href="/settings/connections"
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] py-3 text-sm font-bold text-[var(--pk-on-accent)] min-h-[44px]"
          >
            เชื่อมบัญชี
          </Link>
        ) : recAction === "fix_before_publish" ? (
          <Link
            href={`/${platform}/studio/${projectId}`}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-warning)] py-3 text-sm font-bold text-white min-h-[44px]"
          >
            แก้ไขก่อนโพสต์ (ตรวจรายการที่ไม่ผ่านด้านซ้าย)
          </Link>
        ) : recAction === "manual_handoff" ? (
          <button
            type="button"
            data-testid="confirm-manual-handoff-btn"
            disabled={busy}
            onClick={() => onConfirm("manual_handoff")}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] py-3 text-sm font-bold text-[var(--pk-on-accent)] cursor-pointer min-h-[44px]"
          >
            <Download className="size-4" />
            ส่งไปลงเอง (MANUAL_HANDOFF)
          </button>
        ) : (
          <button
            type="button"
            data-testid="confirm-publish-btn"
            disabled={busy}
            onClick={() => onConfirm("api_publish")}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] py-3 text-sm font-bold text-[var(--pk-on-accent)] cursor-pointer min-h-[44px]"
          >
            <Send className="size-4" />
            {primaryButtonLabelTh || "ยืนยันโพสต์พร้อมสินค้า"}
          </button>
        )}

        <button
          type="button"
          data-testid="always-manual-handoff-btn"
          disabled={busy}
          onClick={() => onConfirm("manual_handoff")}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--pk-border)] py-2.5 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer"
        >
          เตรียมชุดส่งออกโพสต์ด้วยตนเอง (Manual Handoff)
        </button>
      </section>

      {/* Manual Handoff Package & Copy Helpers */}
      <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
        <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
          <ClipboardCheck className="size-4 text-[var(--pk-accent)]" />
          ชุดพร้อมโพสต์ลงมือถือ (Manual Handoff)
        </h2>
        <p className="text-[11px] text-[var(--pk-text-muted)]">
          ใช้งานบน localhost จึงให้ดาวน์โหลดชุด ZIP และปุ่มคัดลอกโดยตรง (ไม่สร้าง deep link ที่ไม่เป็นทางการ)
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="download-handoff-zip-btn"
            onClick={() => void handleDownloadPack()}
            className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--pk-accent-soft)] py-2.5 font-bold text-[var(--pk-accent)] cursor-pointer min-h-[40px]"
          >
            <Download className="size-4" /> ดาวน์โหลดชุด ZIP (คลิป + บรีฟ + ซับ + คู่มือปัก)
          </button>
          <button
            type="button"
            onClick={() => void copyText("แคปชัน", activeCaption)}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--pk-border)] py-2 font-semibold cursor-pointer"
          >
            <Copy className="size-3.5" /> คัดลอกแคปชัน
          </button>
          <button
            type="button"
            onClick={() =>
              void copyText(
                "รหัสสินค้าและ SKU",
                `รหัสสินค้า: ${externalProductId} | SKU: ${snapshot.skuId} | ร้าน: ${snapshot.shopName}`
              )
            }
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--pk-border)] py-2 font-semibold cursor-pointer"
          >
            <Copy className="size-3.5" /> คัดลอกรหัส/SKU
          </button>
          {canWebShare && (
            <button
              type="button"
              onClick={() => {
                navigator
                  .share({
                    title: anchorTitle,
                    text: `${activeCaption}\nรหัสสินค้า: ${externalProductId} (${snapshot.skuId})`,
                  })
                  .catch(() => {});
              }}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--pk-border)] py-2 font-semibold cursor-pointer"
            >
              <Share2 className="size-3.5" /> แชร์ผ่าน Web Share
            </button>
          )}
        </div>

        <ol className="list-decimal pl-4 space-y-1 text-[11px] text-[var(--pk-text-secondary)] border-t border-[var(--pk-border)] pt-2.5">
          {PLATFORM_META[platform].manualAttachSteps.map((st, idx) => (
            <li key={idx}>{st}</li>
          ))}
        </ol>
      </section>
    </>
  );
}
