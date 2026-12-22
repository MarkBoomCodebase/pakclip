"use client";

import React from "react";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import type { PlatformId } from "@/lib/config";
import type {
  PublishAttestationState,
  PublishProductSnapshot,
  ValidationCheckItem,
} from "./types";

export interface ComplianceChecklistProps {
  platform: PlatformId;
  snapshot: PublishProductSnapshot;
  attestation: PublishAttestationState;
  checks: ValidationCheckItem[] | undefined;
  onPatchAttestation: (patch: Partial<PublishAttestationState>) => void;
}

export function ComplianceChecklist({
  platform,
  snapshot,
  attestation,
  checks,
  onPatchAttestation,
}: ComplianceChecklistProps) {
  const {
    productMatchConfirmed,
    mediaRightsConfirmed,
    aiAssisted,
    aiDisclosureConfirmed,
    aigcLabel,
  } = attestation;

  return (
    <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs">
      <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
        <ShieldCheck className="size-4 text-[var(--pk-accent)]" />
        3. รายการตรวจสอบอัตโนมัติก่อนยืนยัน
      </h2>

      {/* Creator Attestation & AI Disclosure */}
      <div className="space-y-2 border-b border-[var(--pk-border)] pb-3">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={productMatchConfirmed}
            onChange={(e) => onPatchAttestation({ productMatchConfirmed: e.target.checked })}
            className="mt-0.5 size-4 accent-[var(--pk-accent)]"
          />
          <span>
            ยืนยันว่าสินค้าและรุ่นที่ปรากฏในคลิปตรงกับสินค้าที่แนบ ({snapshot.variantName} /{" "}
            {snapshot.skuId})
          </span>
        </label>
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={mediaRightsConfirmed}
            onChange={(e) => onPatchAttestation({ mediaRightsConfirmed: e.target.checked })}
            className="mt-0.5 size-4 accent-[var(--pk-accent)]"
          />
          <span>ยืนยันว่ามีสิทธิ์ใช้ไฟล์วิดีโอ ภาพ และเสียง/เพลงเชิงพาณิชย์อย่างถูกต้อง</span>
        </label>
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={aiAssisted}
            onChange={(e) => onPatchAttestation({ aiAssisted: e.target.checked })}
            className="mt-0.5 size-4 accent-[var(--pk-accent)]"
          />
          <span>คลิปนี้มีการใช้ AI ช่วยสร้างบท ภาพ เสียง หรืออวตาร</span>
        </label>
        {aiAssisted && (
          <div className="ml-6 space-y-2 rounded-lg bg-[var(--pk-warning-soft)] p-2.5">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={aiDisclosureConfirmed}
                onChange={(e) => onPatchAttestation({ aiDisclosureConfirmed: e.target.checked })}
                className="mt-0.5 size-4 accent-[var(--pk-accent)]"
              />
              <span>ยืนยันการติดป้ายเปิดเผย AI ตามข้อกำหนดแพลตฟอร์ม</span>
            </label>
            {platform === "shopee" && (
              <select
                aria-label="เลือกป้าย aigc_label ของ Shopee"
                value={aigcLabel}
                onChange={(e) => onPatchAttestation({ aigcLabel: e.target.value })}
                className="w-full rounded border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-xs"
              >
                <option value="ai_script_assisted">ประกาศ 1554: ใช้ AI ช่วยเขียนบท/วางโครง</option>
                <option value="ai_media_generated">ประกาศ 1554: ใช้ AI สร้างภาพ/เสียง/วิดีโอ</option>
              </select>
            )}
          </div>
        )}
      </div>

      {/* Automated Pre-Publish Checks */}
      {checks && (
        <div className="space-y-2.5">
          {checks.map((c) => (
            <div
              key={c.key}
              className={`flex items-start gap-2 rounded-lg border p-2.5 ${
                c.passed
                  ? "border-[var(--pk-border)] bg-[var(--pk-surface)]"
                  : "border-[var(--pk-danger)]/35 bg-[var(--pk-danger-soft)]/50"
              }`}
            >
              {c.passed ? (
                <CheckCircle2 className="size-4 text-[var(--pk-success)] shrink-0 mt-0.5" />
              ) : (
                <XCircle className="size-4 text-[var(--pk-danger)] shrink-0 mt-0.5" />
              )}
              <div>
                <span className="font-bold text-[var(--pk-text)]">{c.labelTh}</span>
                <p className="text-[var(--pk-text-secondary)] mt-0.5">{c.detailTh}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
