"use client";

import React from "react";
import { Calculator } from "lucide-react";
import {
  formatThbPreciseFromSatang,
  type CapPolicy,
  type CommissionResult,
} from "@/lib/domain/commission";
import type { CalculatorDraft } from "./types";

export interface CommissionCalculatorProps {
  draft: CalculatorDraft;
  result: CommissionResult;
  onChange: (patch: Partial<CalculatorDraft>) => void;
}

export function CommissionCalculator({
  draft,
  result,
  onChange,
}: CommissionCalculatorProps) {
  return (
    <section
      aria-label="เครื่องคำนวณค่าคอมมิชชันและจุดคุ้มทุน"
      className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 sm:p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-2">
          <Calculator className="size-4 text-[var(--pk-accent)]" />
          เครื่องคำนวณค่าคอมมิชชันสุทธิและจุดคุ้มทุน (ต่อชิ้น)
        </h2>
        <span className="text-[11px] font-medium text-[var(--pk-text-muted)]">
          สูตรเรตเดียว • แยกเงินคาดการณ์จากเงินรับจริง
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <label
            htmlFor="calc-base"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            ฐานคำนวณหลังคูปอง (บาท)
          </label>
          <input
            id="calc-base"
            type="number"
            step="0.01"
            value={draft.baseBaht}
            onChange={(e) => onChange({ baseBaht: e.target.value })}
            placeholder="เว้นว่าง = ไม่ทราบ"
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 tabular-nums"
          />
        </div>
        <div>
          <label
            htmlFor="calc-rate"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            อัตราค่าคอมฯ (%)
          </label>
          <input
            id="calc-rate"
            type="number"
            step="0.1"
            value={draft.ratePct}
            onChange={(e) => onChange({ ratePct: e.target.value })}
            placeholder="เว้นว่าง = ไม่ทราบ"
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 tabular-nums"
          />
        </div>
        <div>
          <label
            htmlFor="calc-cap-policy"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            เงื่อนไขเพดาน
          </label>
          <select
            id="calc-cap-policy"
            value={draft.capPolicy}
            onChange={(e) => onChange({ capPolicy: e.target.value as CapPolicy })}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2"
          >
            <option value="none">ไม่มีเพดาน (none)</option>
            <option value="capped">มีเพดาน (capped)</option>
            <option value="unknown">ไม่ทราบ (unknown)</option>
          </select>
        </div>
        <div>
          <label
            htmlFor="calc-cap-baht"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            เพดานสูงสุด (บาท/ออเดอร์)
          </label>
          <input
            id="calc-cap-baht"
            type="number"
            step="0.01"
            disabled={draft.capPolicy !== "capped"}
            value={draft.capBaht}
            onChange={(e) => onChange({ capBaht: e.target.value })}
            placeholder={draft.capPolicy === "capped" ? "เช่น 30" : "ไม่ได้เปิดใช้"}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 tabular-nums disabled:opacity-50"
          />
        </div>
        <div>
          <label
            htmlFor="calc-fixed"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            ต้นทุนทำคลิปคงที่ (บาท)
          </label>
          <input
            id="calc-fixed"
            type="number"
            min={0}
            value={draft.fixedCostBaht}
            onChange={(e) => onChange({ fixedCostBaht: e.target.value })}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 tabular-nums"
          />
        </div>
        <div>
          <label
            htmlFor="calc-var"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            ต้นทุนผันแปร/ออเดอร์ (บาท)
          </label>
          <input
            id="calc-var"
            type="number"
            min={0}
            step="0.01"
            value={draft.varCostBaht}
            onChange={(e) => onChange({ varCostBaht: e.target.value })}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 tabular-nums"
          />
        </div>
      </div>

      {/* Calculator Output Box */}
      <div
        data-testid="calculator-result-box"
        className={`mt-4 rounded-xl border p-4 ${
          result.status === "calculable"
            ? "border-[var(--pk-accent)]/30 bg-[var(--pk-accent-soft)]/50"
            : result.status === "not_viable"
              ? "border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)]"
              : "border-[var(--pk-warning)]/30 bg-[var(--pk-warning-soft)]"
        }`}
      >
        {result.status === "calculable" ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <span className="block text-xs text-[var(--pk-text-muted)]">
                คอมมิชชันสุทธิ/ออเดอร์
              </span>
              <strong
                data-testid="calc-commission-output"
                className="text-xl font-bold tabular-nums text-[var(--pk-accent)]"
              >
                {formatThbPreciseFromSatang(result.effectiveCommissionSatang)}
              </strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--pk-text-muted)]">
                ส่วนเหลือหลังหักต้นทุนผันแปร
              </span>
              <strong className="text-xl font-bold tabular-nums text-[var(--pk-text)]">
                {formatThbPreciseFromSatang(result.contributionPerOrderSatang)}
              </strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--pk-text-muted)]">
                ยอดขายคุ้มทุน (ปัดขึ้น)
              </span>
              <strong
                data-testid="calc-breakeven-output"
                className="text-xl font-bold tabular-nums text-[var(--pk-text)]"
              >
                {result.breakEvenOrders?.toLocaleString("th-TH")} ออเดอร์
              </strong>
            </div>
          </div>
        ) : (
          <div className="text-xs font-semibold">
            <p
              className={
                result.status === "not_viable"
                  ? "text-[var(--pk-danger)]"
                  : "text-[var(--pk-warning)]"
              }
            >
              {result.reasonTh}
            </p>
          </div>
        )}
        <p className="mt-2 text-[11px] text-[var(--pk-text-muted)]">
          {result.reasonTh} • {result.assumptionsLabelTh}
        </p>
      </div>
    </section>
  );
}
