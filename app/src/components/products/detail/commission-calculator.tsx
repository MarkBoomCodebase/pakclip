"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  Calculator,
  ChevronDown,
  ChevronUp,
  GitCompare,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  PRESET_TARGET_ORDERS,
  calculateEligibleBaseFromDeductions,
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
  parseBahtInputStrict,
  type CapPolicy,
  type CapScope,
  type ProfitSimulationResult,
} from "@/lib/domain/commission";
import type { CalculatorScenarioDTO } from "@/server/providers/types";
import type { CalculatorDraft, ParsedCalculatorInputs, VariantRow } from "./types";

export interface CommissionCalculatorProps {
  platform: PlatformId;
  productPk: string;
  activeVariant: VariantRow | null;
  draft: CalculatorDraft;
  parsed: ParsedCalculatorInputs;
  result: ProfitSimulationResult;
  scenarios: CalculatorScenarioDTO[];
  onChange: (patch: Partial<CalculatorDraft>) => void;
  onResetToSource: () => void;
  onScenariosChanged: () => void;
}

export function CommissionCalculator({
  platform,
  productPk,
  activeVariant,
  draft,
  parsed,
  result,
  scenarios,
  onChange,
  onResetToSource,
  onScenariosChanged,
}: CommissionCalculatorProps) {
  const [deductionsOpen, setDeductionsOpen] = useState(false);
  const [deductionDraft, setDeductionDraft] = useState({
    grossBaht: "",
    isAlreadyNet: false,
    sellerDiscount: "",
    platformCoupon: "",
    shopCoupon: "",
    productTax: "",
    buyerShipping: "",
    coinsCashback: "",
    sampleShipping: "",
  });

  const [scenarioName, setScenarioName] = useState("");
  const [savingScenario, setSavingScenario] = useState(false);
  const [scenarioError, setScenarioError] = useState<string | null>(null);
  const [scenarioNotice, setScenarioNotice] = useState<string | null>(null);
  const [diffScenarioId, setDiffScenarioId] = useState<string | null>(null);

  const hasListPriceOnly =
    activeVariant !== null &&
    activeVariant.eligibleBaseSatang === null &&
    activeVariant.listPriceSatang !== null &&
    draft.baseBaht.trim() === "";

  const deductionResult = useMemo(() => {
    const grossSrc =
      deductionDraft.grossBaht.trim() !== ""
        ? parseBahtInputStrict(deductionDraft.grossBaht, { allowEmpty: true }).satang
        : activeVariant?.listPriceSatang ?? null;
    const parseOpt = (val: string) => {
      const r = parseBahtInputStrict(val, { allowEmpty: true });
      return r.ok ? r.satang : null;
    };
    return calculateEligibleBaseFromDeductions({
      platform,
      grossPriceSatang: grossSrc,
      isAlreadyNetBase: deductionDraft.isAlreadyNet,
      sellerDiscountSatang: parseOpt(deductionDraft.sellerDiscount),
      platformCouponSatang: parseOpt(deductionDraft.platformCoupon),
      shopCouponSatang: parseOpt(deductionDraft.shopCoupon),
      productTaxSatang: platform === "tiktok_shop" ? parseOpt(deductionDraft.productTax) : null,
      buyerShippingIncludedSatang:
        platform === "shopee" ? parseOpt(deductionDraft.buyerShipping) : null,
      coinsCashbackSatang: platform === "shopee" ? parseOpt(deductionDraft.coinsCashback) : null,
      sampleShippingCostSatang: parseOpt(deductionDraft.sampleShipping),
    });
  }, [platform, deductionDraft, activeVariant]);

  const handleUseListPriceAssumption = () => {
    if (!activeVariant || activeVariant.listPriceSatang === null) return;
    const baht = activeVariant.listPriceSatang / 100;
    onChange({
      baseBaht: Number.isInteger(baht) ? String(baht) : baht.toFixed(2),
      usingListPriceAssumption: true,
    });
  };

  const handleSaveScenario = async (overwriteScenarioId?: string) => {
    if (!parsed.ok) {
      setScenarioError("กรุณาแก้ไขค่าที่กรอกผิดพลาดให้เรียบร้อยก่อนบันทึกฉากจำลอง");
      return;
    }
    const nameToUse =
      overwriteScenarioId
        ? scenarios.find((s) => s.id === overwriteScenarioId)?.name || "ฉากจำลอง"
        : scenarioName.trim() || `ฉากจำลอง ${activeVariant?.skuId || "สินค้า"} (${draft.targetOrders} ออเดอร์)`;

    setSavingScenario(true);
    setScenarioError(null);
    setScenarioNotice(null);
    try {
      const res = await fetch("/api/scenarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenarioId: overwriteScenarioId,
          productPk,
          variantPk: activeVariant?.id ?? null,
          name: nameToUse,
          inputs: {
            eligibleBaseSatang: parsed.simulationInput.eligibleBaseSatang,
            commissionBps: parsed.simulationInput.commissionBps,
            capPolicy: draft.capPolicy,
            capSatang: parsed.simulationInput.capSatang,
            capScope: draft.capScope,
            unitsPerOrder: parsed.simulationInput.unitsPerOrder,
            fixedCostSatang: parsed.fixedCostSatang,
            variableCostPerOrderSatang: parsed.variableCostSatang,
            targetOrders: parsed.targetOrdersInt,
            targetProfitSatang: parsed.simulationInput.targetProfitSatang,
          },
          assumptions: {
            isUserModified: parsed.isUserModified,
            modifiedFields: parsed.modifiedFields,
            usingListPriceAssumption: draft.usingListPriceAssumption,
            sourceBaseSatang: activeVariant?.eligibleBaseSatang ?? null,
            sourceCommissionBps: activeVariant?.commissionBps ?? null,
            sourceCapPolicy: activeVariant?.capPolicy ?? "unknown",
            sourceCapSatang: activeVariant?.capSatang ?? null,
          },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setScenarioError(json.messageTh || `บันทึกฉากจำลองไม่สำเร็จ (HTTP ${res.status})`);
        return;
      }
      setScenarioName("");
      setScenarioNotice(`บันทึกฉากจำลอง "${nameToUse}" เรียบร้อยแล้ว`);
      onScenariosChanged();
    } catch {
      setScenarioError("ไม่สามารถบันทึกฉากจำลองได้ในขณะนี้ ค่าที่กรอกยังอยู่ครบ");
    } finally {
      setSavingScenario(false);
    }
  };

  const handleLoadScenario = (sc: CalculatorScenarioDTO) => {
    const inp = sc.inputs || {};
    const toBaht = (val: unknown) => {
      if (typeof val !== "number" || !Number.isFinite(val)) return "";
      const b = val / 100;
      return Number.isInteger(b) ? String(b) : b.toFixed(2);
    };
    const toPct = (val: unknown) => {
      if (typeof val !== "number" || !Number.isFinite(val)) return "";
      const p = val / 100;
      return Number.isInteger(p) ? String(p) : p.toFixed(2).replace(/0$/, "");
    };
    onChange({
      baseBaht: toBaht(inp.eligibleBaseSatang),
      ratePct: toPct(inp.commissionBps),
      capPolicy:
        inp.capPolicy === "none" || inp.capPolicy === "capped" || inp.capPolicy === "unknown"
          ? inp.capPolicy
          : "unknown",
      capBaht: toBaht(inp.capSatang),
      capScope: inp.capScope === "per_unit" ? "per_unit" : "per_order",
      unitsPerOrder:
        typeof inp.unitsPerOrder === "number" && inp.unitsPerOrder >= 1
          ? String(inp.unitsPerOrder)
          : "1",
      fixedCostBaht:
        typeof inp.fixedCostSatang === "number" ? toBaht(inp.fixedCostSatang) : draft.fixedCostBaht,
      varCostBaht:
        typeof inp.variableCostPerOrderSatang === "number"
          ? toBaht(inp.variableCostPerOrderSatang)
          : draft.varCostBaht,
      targetOrders:
        typeof inp.targetOrders === "number" ? String(inp.targetOrders) : draft.targetOrders,
      targetProfitBaht: toBaht(inp.targetProfitSatang),
      usingListPriceAssumption: Boolean(sc.assumptions?.usingListPriceAssumption),
    });
    setScenarioNotice(`โหลดฉากจำลอง "${sc.name}" เข้าสู่เครื่องคำนวณแล้ว`);
  };

  const handleDeleteScenario = async (id: string) => {
    setScenarioError(null);
    try {
      const res = await fetch(`/api/scenarios?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setScenarioError(`ลบฉากจำลองไม่สำเร็จ (HTTP ${res.status})`);
        return;
      }
      if (diffScenarioId === id) setDiffScenarioId(null);
      onScenariosChanged();
    } catch {
      setScenarioError("ไม่สามารถลบฉากจำลองได้ในขณะนี้");
    }
  };

  const isFieldEdited = (label: string) => parsed.modifiedFields.includes(label);

  return (
    <section
      aria-label="เครื่องคำนวณค่าคอมมิชชันและจำลองกำไร"
      className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 sm:p-5 shadow-xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-2">
            <Calculator className="size-4 text-[var(--pk-accent)]" />
            เครื่องคำนวณค่าคอมมิชชัน กำไร และจุดคุ้มทุน (Smart Calculator)
          </h2>
          <p className="text-[11px] text-[var(--pk-text-muted)] mt-0.5">
            โหมดเริ่มต้น 1 ชิ้น/ออเดอร์ • รักษาค่า 0 และเศษสตางค์ครบถ้วน • {result.roundingMethodTh}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {parsed.isUserModified && (
            <span
              data-testid="calc-assumption-badge"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-warning-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--pk-warning)]"
            >
              สมมติฐาน (แก้ไขจากข้อมูลต้นทาง)
            </span>
          )}
          <button
            type="button"
            data-testid="calc-reset-source-btn"
            onClick={onResetToSource}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)] cursor-pointer min-h-[38px]"
          >
            <RotateCcw className="size-3.5" />
            คืนค่าต้นทาง
          </button>
        </div>
      </div>

      {/* Explicit List-Price-Only Assumption Prompt (Spec §08) */}
      {hasListPriceOnly && (
        <div
          data-testid="calc-list-price-assumption-banner"
          className="rounded-xl border border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] p-3.5 text-xs flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-0.5 text-[var(--pk-warning)]">
            <p className="font-bold">
              ยังคำนวณไม่ได้: สินค้านี้มีเฉพาะราคาหน้าร้าน (
              {formatThbFromSatang(activeVariant.listPriceSatang)}) ยังไม่มีฐานสุทธิหลังส่วนลด
            </p>
            <p className="text-[11px] opacity-90">
              กรอกฐานสุทธิเองด้านล่าง หรือกดเพื่อลองคำนวณโดยใช้ราคาหน้าร้านเป็นสมมติฐานชั่วคราว
            </p>
          </div>
          <button
            type="button"
            data-testid="calc-use-list-price-btn"
            onClick={handleUseListPriceAssumption}
            className="rounded-lg bg-[var(--pk-accent)] px-3 py-2 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer min-h-[40px] shrink-0"
          >
            ลองคำนวณจากราคานี้ (สมมติฐาน)
          </button>
        </div>
      )}

      {/* Primary Inputs Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        {/* Eligible Base */}
        <div>
          <div className="flex items-center justify-between gap-1 mb-1">
            <label htmlFor="calc-base" className="font-semibold text-[var(--pk-text-secondary)]">
              ฐานคำนวณหลังส่วนลด (บาท)
            </label>
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                isFieldEdited("ฐานคำนวณ") || draft.usingListPriceAssumption
                  ? "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
                  : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]"
              }`}
            >
              {isFieldEdited("ฐานคำนวณ") || draft.usingListPriceAssumption ? "สมมติฐาน" : "นำเข้า"}
            </span>
          </div>
          <input
            id="calc-base"
            type="text"
            inputMode="decimal"
            value={draft.baseBaht}
            onChange={(e) =>
              onChange({ baseBaht: e.target.value, usingListPriceAssumption: false })
            }
            placeholder="เว้นว่าง = ไม่ทราบ"
            className={`w-full rounded-lg border bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px] ${
              parsed.fieldErrors.baseBaht
                ? "border-[var(--pk-danger)]"
                : "border-[var(--pk-border-input)]"
            }`}
          />
          {parsed.fieldErrors.baseBaht && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.baseBaht}
            </p>
          )}
        </div>

        {/* Commission Rate */}
        <div>
          <div className="flex items-center justify-between gap-1 mb-1">
            <label htmlFor="calc-rate" className="font-semibold text-[var(--pk-text-secondary)]">
              อัตราค่าคอมฯ (%)
            </label>
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                isFieldEdited("เรตค่าคอมฯ")
                  ? "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
                  : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]"
              }`}
            >
              {isFieldEdited("เรตค่าคอมฯ") ? "สมมติฐาน" : "นำเข้า"}
            </span>
          </div>
          <input
            id="calc-rate"
            type="text"
            inputMode="decimal"
            value={draft.ratePct}
            onChange={(e) => onChange({ ratePct: e.target.value })}
            placeholder="0–100 (เว้นว่าง = ไม่ทราบ)"
            className={`w-full rounded-lg border bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px] ${
              parsed.fieldErrors.ratePct
                ? "border-[var(--pk-danger)]"
                : "border-[var(--pk-border-input)]"
            }`}
          />
          {parsed.fieldErrors.ratePct && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.ratePct}
            </p>
          )}
        </div>

        {/* Cap Policy */}
        <div>
          <div className="flex items-center justify-between gap-1 mb-1">
            <label
              htmlFor="calc-cap-policy"
              className="font-semibold text-[var(--pk-text-secondary)]"
            >
              เงื่อนไขเพดานค่าคอมฯ
            </label>
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                isFieldEdited("เงื่อนไขเพดาน")
                  ? "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
                  : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]"
              }`}
            >
              {isFieldEdited("เงื่อนไขเพดาน") ? "สมมติฐาน" : "นำเข้า"}
            </span>
          </div>
          <select
            id="calc-cap-policy"
            value={draft.capPolicy}
            onChange={(e) => onChange({ capPolicy: e.target.value as CapPolicy })}
            className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 min-h-[40px]"
          >
            <option value="none">ไม่มีเพดาน (none)</option>
            <option value="capped">มีเพดาน (capped)</option>
            <option value="unknown">ไม่ทราบ (unknown — แสดงเฉพาะก่อนเพดาน)</option>
          </select>
        </div>

        {/* Cap Amount (allows 0!) */}
        <div>
          <label
            htmlFor="calc-cap-baht"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            เพดานสูงสุด (บาท, อนุญาต 0)
          </label>
          <input
            id="calc-cap-baht"
            type="text"
            inputMode="decimal"
            disabled={draft.capPolicy !== "capped"}
            value={draft.capBaht}
            onChange={(e) => onChange({ capBaht: e.target.value })}
            placeholder={draft.capPolicy === "capped" ? "เช่น 30 หรือ 0" : "ไม่ได้เปิดใช้"}
            className={`w-full rounded-lg border bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums disabled:opacity-50 min-h-[40px] ${
              parsed.fieldErrors.capBaht
                ? "border-[var(--pk-danger)]"
                : "border-[var(--pk-border-input)]"
            }`}
          />
          {parsed.fieldErrors.capBaht && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.capBaht}
            </p>
          )}
        </div>

        {/* Fixed Cost F (preserves 0 and decimals like 500.49!) */}
        <div>
          <label
            htmlFor="calc-fixed"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            ต้นทุนทำคลิปคงที่ F (บาท)
          </label>
          <input
            id="calc-fixed"
            type="text"
            inputMode="decimal"
            value={draft.fixedCostBaht}
            onChange={(e) => onChange({ fixedCostBaht: e.target.value })}
            placeholder="เช่น 0 หรือ 500.49"
            className={`w-full rounded-lg border bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px] ${
              parsed.fieldErrors.fixedCostBaht
                ? "border-[var(--pk-danger)]"
                : "border-[var(--pk-border-input)]"
            }`}
          />
          {parsed.fieldErrors.fixedCostBaht && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.fixedCostBaht}
            </p>
          )}
        </div>

        {/* Variable Cost V */}
        <div>
          <label
            htmlFor="calc-var"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            ต้นทุนผันแปร/ออเดอร์ V (บาท)
          </label>
          <input
            id="calc-var"
            type="text"
            inputMode="decimal"
            value={draft.varCostBaht}
            onChange={(e) => onChange({ varCostBaht: e.target.value })}
            placeholder="เช่น 0 หรือ 5"
            className={`w-full rounded-lg border bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px] ${
              parsed.fieldErrors.varCostBaht
                ? "border-[var(--pk-danger)]"
                : "border-[var(--pk-border-input)]"
            }`}
          />
          {parsed.fieldErrors.varCostBaht && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.varCostBaht}
            </p>
          )}
        </div>
      </div>

      {/* Target Orders (N with 10/30/100 presets), Target Profit (G), & Multi-unit cap scope */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[var(--pk-border)] pt-3 text-xs">
        <div>
          <label
            htmlFor="calc-target-orders"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            จำนวนออเดอร์เป้าหมาย N
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="calc-target-orders"
              type="text"
              inputMode="numeric"
              value={draft.targetOrders}
              onChange={(e) => onChange({ targetOrders: e.target.value })}
              className={`w-20 rounded-lg border bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px] ${
                parsed.fieldErrors.targetOrders
                  ? "border-[var(--pk-danger)]"
                  : "border-[var(--pk-border-input)]"
              }`}
            />
            <div className="flex items-center gap-1">
              {PRESET_TARGET_ORDERS.map((n) => (
                <button
                  key={n}
                  type="button"
                  data-testid={`preset-orders-${n}`}
                  onClick={() => onChange({ targetOrders: String(n) })}
                  className={`rounded-lg px-2.5 py-2 font-bold tabular-nums cursor-pointer min-h-[40px] ${
                    draft.targetOrders === String(n)
                      ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                      : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)]"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          {parsed.fieldErrors.targetOrders && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.targetOrders}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="calc-target-profit"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            กำไรเป้าหมาย G (บาท, ไม่บังคับ)
          </label>
          <input
            id="calc-target-profit"
            type="text"
            inputMode="decimal"
            value={draft.targetProfitBaht}
            onChange={(e) => onChange({ targetProfitBaht: e.target.value })}
            placeholder="เช่น 1000"
            className={`w-full rounded-lg border bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums min-h-[40px] ${
              parsed.fieldErrors.targetProfitBaht
                ? "border-[var(--pk-danger)]"
                : "border-[var(--pk-border-input)]"
            }`}
          />
          {parsed.fieldErrors.targetProfitBaht && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.targetProfitBaht}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="calc-units"
            className="block font-semibold text-[var(--pk-text-secondary)] mb-1"
          >
            จำนวนชิ้น/ออเดอร์ &amp; ระดับเพดาน
          </label>
          <div className="flex gap-1.5">
            <input
              id="calc-units"
              type="text"
              inputMode="numeric"
              value={draft.unitsPerOrder}
              onChange={(e) => onChange({ unitsPerOrder: e.target.value })}
              className="w-16 rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-2 text-right tabular-nums min-h-[40px]"
            />
            <select
              aria-label="ระดับการจำกัดเพดาน"
              value={draft.capScope}
              onChange={(e) => onChange({ capScope: e.target.value as CapScope })}
              className="flex-1 rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-2 min-h-[40px]"
            >
              <option value="per_order">เพดานต่อออเดอร์</option>
              <option value="per_unit">เพดานต่อชิ้น</option>
            </select>
          </div>
          {parsed.fieldErrors.unitsPerOrder && (
            <p className="mt-1 text-[11px] font-medium text-[var(--pk-danger)]" role="alert">
              {parsed.fieldErrors.unitsPerOrder}
            </p>
          )}
        </div>
      </div>

      {/* Collapsible Platform-Specific Deduction Breakdown (TikTok / Shopee) */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/40 text-xs">
        <button
          type="button"
          data-testid="toggle-deductions-btn"
          onClick={() => setDeductionsOpen((v) => !v)}
          aria-expanded={deductionsOpen}
          className="w-full flex items-center justify-between px-3.5 py-2.5 font-semibold text-[var(--pk-text)] cursor-pointer min-h-[42px]"
        >
          <span>
            คำนวณฐานสุทธิจากการหักคูปอง/ส่วนลด ({PLATFORM_META[platform].label}) — พับเก็บได้
          </span>
          {deductionsOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>

        {deductionsOpen && (
          <div className="border-t border-[var(--pk-border)] p-3.5 space-y-3">
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-[var(--pk-text-secondary)]">
              <input
                type="checkbox"
                checked={deductionDraft.isAlreadyNet}
                onChange={(e) =>
                  setDeductionDraft((p) => ({ ...p, isAlreadyNet: e.target.checked }))
                }
                className="size-4 accent-[var(--pk-accent)]"
              />
              <span>ราคาตั้งต้นเป็นยอดสุทธิหลังหักส่วนลดแล้ว (ไม่หักส่วนลดซ้ำ)</span>
            </label>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                  ราคาตั้งต้น (บาท)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={deductionDraft.grossBaht}
                  onChange={(e) =>
                    setDeductionDraft((p) => ({ ...p, grossBaht: e.target.value }))
                  }
                  placeholder={
                    activeVariant?.listPriceSatang !== null &&
                    activeVariant?.listPriceSatang !== undefined
                      ? String(activeVariant.listPriceSatang / 100)
                      : "เช่น 399"
                  }
                  className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                  ส่วนลดร้านค้า
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={deductionDraft.isAlreadyNet}
                  value={deductionDraft.sellerDiscount}
                  onChange={(e) =>
                    setDeductionDraft((p) => ({ ...p, sellerDiscount: e.target.value }))
                  }
                  placeholder="0"
                  className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                  คูปองแพลตฟอร์ม
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={deductionDraft.isAlreadyNet}
                  value={deductionDraft.platformCoupon}
                  onChange={(e) =>
                    setDeductionDraft((p) => ({ ...p, platformCoupon: e.target.value }))
                  }
                  placeholder="0"
                  className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                  คูปองร้านค้า
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={deductionDraft.isAlreadyNet}
                  value={deductionDraft.shopCoupon}
                  onChange={(e) =>
                    setDeductionDraft((p) => ({ ...p, shopCoupon: e.target.value }))
                  }
                  placeholder="0"
                  className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums disabled:opacity-50"
                />
              </div>

              {platform === "tiktok_shop" ? (
                <div className="col-span-2">
                  <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                    ภาษีสินค้าที่ผู้ใช้ยืนยัน (บาท — ไม่กำหนดอัตราภาษีเดียวทุกสินค้า)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={deductionDraft.isAlreadyNet}
                    value={deductionDraft.productTax}
                    onChange={(e) =>
                      setDeductionDraft((p) => ({ ...p, productTax: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums disabled:opacity-50"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                      ค่าส่งออเดอร์ลูกค้า
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={deductionDraft.isAlreadyNet}
                      value={deductionDraft.buyerShipping}
                      onChange={(e) =>
                        setDeductionDraft((p) => ({ ...p, buyerShipping: e.target.value }))
                      }
                      placeholder="0"
                      className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                      เงินคืน / Shopee Coins
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={deductionDraft.isAlreadyNet}
                      value={deductionDraft.coinsCashback}
                      onChange={(e) =>
                        setDeductionDraft((p) => ({ ...p, coinsCashback: e.target.value }))
                      }
                      placeholder="0"
                      className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums disabled:opacity-50"
                    />
                  </div>
                </>
              )}

              <div className="col-span-2">
                <label className="block text-[11px] text-[var(--pk-text-muted)] mb-0.5">
                  ค่าส่งซื้อตัวอย่างมาถ่าย (แยกเป็น F ไม่หักจากฐานออเดอร์ลูกค้า)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={deductionDraft.sampleShipping}
                  onChange={(e) =>
                    setDeductionDraft((p) => ({ ...p, sampleShipping: e.target.value }))
                  }
                  placeholder="0"
                  className="w-full rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-right tabular-nums"
                />
              </div>
            </div>

            <div className="rounded-lg bg-[var(--pk-surface)] border border-[var(--pk-border)] p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 text-[11px]">
                <p className="font-semibold text-[var(--pk-text)]">
                  {deductionResult.formulaBreakdownTh}
                </p>
                {deductionResult.sampleShippingNoteTh && (
                  <p className="text-[var(--pk-info)]">{deductionResult.sampleShippingNoteTh}</p>
                )}
              </div>
              {deductionResult.eligibleBaseSatang !== null && (
                <button
                  type="button"
                  onClick={() => {
                    const b = deductionResult.eligibleBaseSatang! / 100;
                    onChange({
                      baseBaht: Number.isInteger(b) ? String(b) : b.toFixed(2),
                      usingListPriceAssumption: deductionResult.isAssumption,
                    });
                  }}
                  className="rounded-md bg-[var(--pk-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer min-h-[36px]"
                >
                  ใช้ฐานนี้ ({formatThbPreciseFromSatang(deductionResult.eligibleBaseSatang)})
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Profit Simulator Result Box */}
      <div
        data-testid="calculator-result-box"
        className={`rounded-xl border p-4 space-y-3 ${
          result.status === "calculable"
            ? "border-[var(--pk-accent)]/30 bg-[var(--pk-accent-soft)]/45"
            : result.status === "not_viable" || result.status === "invalid_input"
              ? "border-[var(--pk-danger)]/35 bg-[var(--pk-danger-soft)]"
              : "border-[var(--pk-warning)]/35 bg-[var(--pk-warning-soft)]"
        }`}
      >
        {result.status === "invalid_input" ? (
          <div className="text-xs font-semibold text-[var(--pk-danger)] space-y-1">
            <p className="flex items-center gap-1.5">
              <AlertTriangle className="size-4 shrink-0" />
              ข้อมูลที่กรอกไม่ถูกต้อง กรุณาแก้ไขช่องที่มีคำเตือนสีแดง:
            </p>
            <ul className="list-disc pl-5 font-normal">
              {result.validationErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        ) : result.status === "insufficient_data" ? (
          <div className="text-xs space-y-1.5 text-[var(--pk-warning)]">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="size-4 shrink-0" />
              ยังคำนวณยอดสุทธิไม่ได้ (ขาด: {result.missingFields.join(", ")})
            </p>
            {result.preCapCommissionPerOrderSatang !== null && (
              <p
                data-testid="calc-precap-warning"
                className="font-semibold text-[var(--pk-text)] tabular-nums"
              >
                ค่าคอมฯ ก่อนจำกัดเพดาน:{" "}
                {formatThbPreciseFromSatang(result.preCapCommissionPerOrderSatang)}/ออเดอร์{" "}
                <span className="text-[var(--pk-warning)] font-normal">
                  (ยังไม่ยืนยันยอดสุทธิเพราะยังไม่ทราบเพดานค่าคอมมิชชัน)
                </span>
              </p>
            )}
          </div>
        ) : (
          <>
            {/* Per-order & Break-even Core Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-[var(--pk-surface)]/80 border border-[var(--pk-border)] p-3">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">
                  คอมฯ สุทธิต่อออเดอร์ (C)
                </span>
                <strong
                  data-testid="calc-commission-output"
                  className="mt-0.5 block text-lg font-bold tabular-nums text-[var(--pk-accent)] text-right"
                >
                  {formatThbPreciseFromSatang(result.effectiveCommissionSatang)}/ออเดอร์
                </strong>
              </div>
              <div className="rounded-lg bg-[var(--pk-surface)]/80 border border-[var(--pk-border)] p-3">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">
                  เงินเหลือต่อออเดอร์ (M = C − V)
                </span>
                <strong
                  data-testid="calc-margin-output"
                  className={`mt-0.5 block text-lg font-bold tabular-nums text-right ${
                    (result.contributionPerOrderSatang ?? 0) > 0
                      ? "text-[var(--pk-text)]"
                      : "text-[var(--pk-danger)]"
                  }`}
                >
                  {formatThbPreciseFromSatang(result.contributionPerOrderSatang)}/ออเดอร์
                </strong>
              </div>
              <div className="rounded-lg bg-[var(--pk-surface)]/80 border border-[var(--pk-border)] p-3">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">
                  ขายกี่ออเดอร์ถึงคืนทุน
                </span>
                <strong
                  data-testid="calc-breakeven-output"
                  className="mt-0.5 block text-lg font-bold tabular-nums text-[var(--pk-text)] text-right"
                >
                  {result.breakEvenOrders !== null
                    ? `${result.breakEvenOrders.toLocaleString("th-TH")} ออเดอร์`
                    : "—"}
                </strong>
                <span className="block text-[10px] text-[var(--pk-text-muted)] text-right">
                  {result.breakEvenMessageTh}
                </span>
              </div>
            </div>

            {/* Scenario Projection at N orders (Revenue, Total Cost, Profit, ROI, Target Profit G) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg bg-[var(--pk-surface)]/70 p-2.5 border border-[var(--pk-border)]">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">
                  รายได้คอมฯ ({result.targetOrders.toLocaleString("th-TH")} ออเดอร์)
                </span>
                <strong
                  data-testid="calc-revenue-output"
                  className="block text-sm font-bold tabular-nums text-right mt-0.5"
                >
                  {formatThbPreciseFromSatang(result.estimatedRevenueSatang)}
                </strong>
              </div>
              <div className="rounded-lg bg-[var(--pk-surface)]/70 p-2.5 border border-[var(--pk-border)]">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">
                  ต้นทุนรวม (F + V×N)
                </span>
                <strong
                  data-testid="calc-total-cost-output"
                  className="block text-sm font-bold tabular-nums text-right mt-0.5"
                >
                  {formatThbPreciseFromSatang(result.totalCostSatang)}
                </strong>
              </div>
              <div className="rounded-lg bg-[var(--pk-surface)]/70 p-2.5 border border-[var(--pk-border)]">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">
                  กำไรประมาณจากคลิป
                </span>
                <strong
                  data-testid="calc-profit-output"
                  className={`block text-sm font-bold tabular-nums text-right mt-0.5 ${
                    (result.estimatedProfitSatang ?? 0) >= 0
                      ? "text-[var(--pk-success)]"
                      : "text-[var(--pk-danger)]"
                  }`}
                >
                  {formatThbPreciseFromSatang(result.estimatedProfitSatang)}
                </strong>
              </div>
              <div className="rounded-lg bg-[var(--pk-surface)]/70 p-2.5 border border-[var(--pk-border)]">
                <span className="block text-[11px] text-[var(--pk-text-muted)]">ROI จำลอง</span>
                <strong
                  data-testid="calc-roi-output"
                  className="block text-sm font-bold tabular-nums text-right mt-0.5"
                >
                  {result.roiPct !== null
                    ? `${result.roiPct.toLocaleString("th-TH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}%`
                    : "—"}
                </strong>
                {result.roiPct === null && (
                  <span className="block text-[10px] text-[var(--pk-text-muted)] text-right">
                    {result.roiMessageTh}
                  </span>
                )}
              </div>
            </div>

            {/* Plain-Thai Summary Sentence + Target Profit G Result */}
            <div className="rounded-lg bg-[var(--pk-surface)] border border-[var(--pk-border)] px-3.5 py-2.5 text-xs space-y-1">
              <p
                data-testid="calc-summary-sentence"
                className="font-bold text-[var(--pk-text)]"
              >
                {result.summarySentenceTh}
              </p>
              {result.targetProfitMessageTh && (
                <p
                  data-testid="calc-target-profit-output"
                  className="font-semibold text-[var(--pk-accent)]"
                >
                  {result.targetProfitMessageTh}
                </p>
              )}
              <p className="text-[11px] text-[var(--pk-text-muted)]">
                สูตร: {result.formulaExplanationTh} • แยกจากยอดรับจริงหลังปิดรอบและหักการคืนสินค้า
              </p>
            </div>
          </>
        )}
      </div>

      {/* Save / Load / Diff Scenarios Bar (GET/POST/DELETE /api/scenarios) */}
      <div className="border-t border-[var(--pk-border)] pt-3.5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-[var(--pk-text)] flex items-center gap-1.5">
            <BookmarkCheck className="size-4 text-[var(--pk-accent)]" />
            ฉากจำลองที่บันทึกไว้ ({scenarios.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              data-testid="scenario-name-input"
              value={scenarioName}
              onChange={(e) => setScenarioName(e.target.value)}
              placeholder="ตั้งชื่อฉากจำลอง เช่น งบ 500 ยิง 30 ออเดอร์"
              className="rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs w-full sm:w-60 max-w-full min-h-[38px]"
            />
            <button
              type="button"
              data-testid="save-scenario-btn"
              disabled={savingScenario || !parsed.ok}
              onClick={() => void handleSaveScenario()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50 min-h-[38px]"
            >
              {savingScenario ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              บันทึกฉากจำลอง
            </button>
          </div>
        </div>

        {scenarioError && (
          <p role="alert" className="text-[11px] font-semibold text-[var(--pk-danger)]">
            {scenarioError}
          </p>
        )}
        {scenarioNotice && (
          <p role="status" className="text-[11px] font-semibold text-[var(--pk-success)]">
            {scenarioNotice}
          </p>
        )}

        {scenarios.length > 0 && (
          <div className="space-y-2">
            {scenarios.map((sc) => {
              const savedBase =
                typeof sc.inputs?.eligibleBaseSatang === "number"
                  ? sc.inputs.eligibleBaseSatang
                  : null;
              const savedRate =
                typeof sc.inputs?.commissionBps === "number" ? sc.inputs.commissionBps : null;
              const savedCapPolicy = String(sc.inputs?.capPolicy || "unknown");
              const savedFixed =
                typeof sc.inputs?.fixedCostSatang === "number" ? sc.inputs.fixedCostSatang : null;

              const currentBase = activeVariant?.eligibleBaseSatang ?? null;
              const currentRate = activeVariant?.commissionBps ?? null;
              const currentCapPolicy = activeVariant?.capPolicy ?? "unknown";

              const priceOrRateChanged =
                savedBase !== currentBase ||
                savedRate !== currentRate ||
                savedCapPolicy !== currentCapPolicy;

              const isDiffExpanded = diffScenarioId === sc.id;

              return (
                <div
                  key={sc.id}
                  data-testid={`scenario-item-${sc.id}`}
                  className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/40 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[var(--pk-text)]">{sc.name}</span>
                        <span className="font-mono text-[10px] text-[var(--pk-text-muted)]">
                          v{sc.version}
                        </span>
                        {priceOrRateChanged && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-warning-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--pk-warning)]">
                            <GitCompare className="size-3" /> ราคา/เรตปัจจุบันต่างจากฉากนี้
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--pk-text-muted)] tabular-nums">
                        ฐาน {formatThbFromSatang(savedBase)} • เรต {formatBpsPercent(savedRate)} •
                        ต้นทุน F {formatThbPreciseFromSatang(savedFixed)} • บันทึกเมื่อ{" "}
                        {sc.updatedAt.slice(0, 10)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {priceOrRateChanged && (
                        <button
                          type="button"
                          onClick={() => setDiffScenarioId(isDiffExpanded ? null : sc.id)}
                          className="rounded-md border border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-warning)] cursor-pointer min-h-[32px]"
                        >
                          {isDiffExpanded ? "ซ่อนความต่าง" : "ดูความต่างก่อนทับ"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleLoadScenario(sc)}
                        className="rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer min-h-[32px]"
                      >
                        โหลดใช้
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveScenario(sc.id)}
                        className="rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-accent)] cursor-pointer min-h-[32px]"
                      >
                        อัปเดตทับ
                      </button>
                      <button
                        type="button"
                        aria-label={`ลบฉากจำลอง ${sc.name}`}
                        onClick={() => void handleDeleteScenario(sc.id)}
                        className="rounded-md p-1.5 text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  {isDiffExpanded && (
                    <div className="rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2.5 text-[11px] grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <span className="text-[var(--pk-text-muted)] block">ฐานคิดคอมฯ</span>
                        <span className="line-through text-[var(--pk-danger)] mr-1.5">
                          {formatThbFromSatang(savedBase)}
                        </span>
                        <span className="font-bold text-[var(--pk-success)]">
                          → {formatThbFromSatang(currentBase)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--pk-text-muted)] block">อัตราคอมฯ</span>
                        <span className="line-through text-[var(--pk-danger)] mr-1.5">
                          {formatBpsPercent(savedRate)}
                        </span>
                        <span className="font-bold text-[var(--pk-success)]">
                          → {formatBpsPercent(currentRate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--pk-text-muted)] block">เงื่อนไขเพดาน</span>
                        <span className="line-through text-[var(--pk-danger)] mr-1.5">
                          {savedCapPolicy}
                        </span>
                        <span className="font-bold text-[var(--pk-success)]">
                          → {currentCapPolicy}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
