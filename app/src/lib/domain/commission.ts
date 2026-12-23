import type { PlatformId } from "@/lib/config";

export type CapPolicy = "none" | "capped" | "unknown";

export const SIMULATION_ROUNDING_METHOD_TH = "ปัดครึ่งขึ้น 2 ตำแหน่งสำหรับโหมดจำลอง";
export const PRESET_TARGET_ORDERS = [10, 30, 100] as const;

export interface CommissionInput {
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null; // e.g. 12% = 1200 bps
  capPolicy: CapPolicy;
  capSatang: number | null;
  fixedCostSatang: number;
  variableCostPerOrderSatang: number;
  bonusBps?: number | null; // Never auto-added unless explicitly confirmed
  bonusConfirmed?: boolean;
}

export type CommissionStatus = "calculable" | "insufficient_data" | "not_viable";

export interface CommissionResult {
  status: CommissionStatus;
  rawCommissionSatang: number | null;
  preCapCommissionSatang?: number | null;
  effectiveCommissionSatang: number | null;
  capApplied: boolean;
  contributionPerOrderSatang: number | null;
  breakEvenOrders: number | null;
  missingFields: string[];
  reasonTh: string;
  warningTh?: string | null;
  assumptionsLabelTh: string;
  roundingMethodTh?: string;
}

/**
 * Exact half-up integer rounding (for non-negative values: 2.5 -> 3; for negative: -2.5 -> -3).
 */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value >= 0 ? Math.floor(value + 0.5) : -Math.floor(-value + 0.5);
}

/**
 * Exact integer multiply-then-divide with half-up rounding: roundHalfUp((a * b) / denominator).
 * Uses BigInt to guarantee zero IEEE-754 precision loss on large satang figures.
 */
export function mulDivHalfUp(a: number, b: number, denominator: number): number {
  if (denominator <= 0) return 0;
  const prod = BigInt(Math.trunc(a)) * BigInt(Math.trunc(b));
  const denom = BigInt(Math.trunc(denominator));
  const half = denom / BigInt(2);
  if (prod >= BigInt(0)) {
    return Number((prod + half) / denom);
  }
  return -Number((-prod + half) / denom);
}

const THAI_DIGITS_MAP: Record<string, string> = {
  "๐": "0",
  "๑": "1",
  "๒": "2",
  "๓": "3",
  "๔": "4",
  "๕": "5",
  "๖": "6",
  "๗": "7",
  "๘": "8",
  "๙": "9",
};

function normalizeThaiDigits(raw: string): string {
  return raw.replace(/[๐-๙]/g, (ch) => THAI_DIGITS_MAP[ch] ?? ch);
}

/**
 * Parses a decimal string into integer hundredths (satang or basis points) strictly via string digits
 * with half-up rounding on the 3rd+ decimal place — avoids floating point bugs like 500.49 * 100.
 */
function parseDecimalToHundredths(cleaned: string): number | null {
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const [intPart, fracPart = ""] = cleaned.split(".");
  const whole = Number(intPart);
  if (!Number.isSafeInteger(whole)) return null;

  const paddedFrac = fracPart.padEnd(3, "0");
  const twoDigits = parseInt(paddedFrac.slice(0, 2), 10);
  const thirdDigit = parseInt(paddedFrac[2], 10);
  const roundUp = thirdDigit >= 5 ? 1 : 0;

  const total = whole * 100 + twoDigits + roundUp;
  if (!Number.isSafeInteger(total)) return null;
  return total;
}

export interface StrictBahtParseResult {
  ok: boolean;
  satang: number | null;
  baht: number | null;
  errorTh: string | null;
}

/**
 * Strict THB input parser (Spec §08 / T05).
 * Preserves 0 ("0" -> 0 satang) and exact satang ("500.49" -> 50049 satang).
 * Rejects blank (unless allowEmpty), negative, NaN, Infinity, or malformed text — never coerces to 500 or 0.
 */
export function parseBahtInputStrict(
  raw: string | number | null | undefined,
  options?: { allowEmpty?: boolean; maxBaht?: number; labelTh?: string }
): StrictBahtParseResult {
  const label = options?.labelTh ?? "จำนวนเงิน";
  if (raw === null || raw === undefined) {
    if (options?.allowEmpty) return { ok: true, satang: null, baht: null, errorTh: null };
    return { ok: false, satang: null, baht: null, errorTh: `กรุณากรอก${label}` };
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      return { ok: false, satang: null, baht: null, errorTh: `${label}ต้องเป็นตัวเลขที่ถูกต้อง (ไม่รองรับ NaN หรือ Infinity)` };
    }
    if (raw < 0) {
      return { ok: false, satang: null, baht: null, errorTh: `${label}ต้องไม่ติดลบ` };
    }
    if (options?.maxBaht !== undefined && raw > options.maxBaht) {
      return { ok: false, satang: null, baht: null, errorTh: `${label}เกินขีดจำกัดที่อนุญาต (${options.maxBaht.toLocaleString("th-TH")} บาท)` };
    }
    const satang = parseDecimalToHundredths(raw.toFixed(4));
    if (satang === null) {
      return { ok: false, satang: null, baht: null, errorTh: `${label}มีค่ามากเกินไป` };
    }
    return { ok: true, satang, baht: satang / 100, errorTh: null };
  }

  const trimmed = normalizeThaiDigits(String(raw)).trim();
  if (trimmed === "") {
    if (options?.allowEmpty) return { ok: true, satang: null, baht: null, errorTh: null };
    return { ok: false, satang: null, baht: null, errorTh: `กรุณากรอก${label}` };
  }

  if (/^(?:nan|infinity|\+infinity|-infinity)$/i.test(trimmed)) {
    return { ok: false, satang: null, baht: null, errorTh: `${label}ต้องเป็นตัวเลขที่ถูกต้อง` };
  }

  const withoutCurrency = trimmed
    .replace(/^฿\s*/, "")
    .replace(/\s*(?:บาท|THB)$/i, "")
    .replace(/,/g, "")
    .trim();

  if (withoutCurrency.startsWith("-")) {
    return { ok: false, satang: null, baht: null, errorTh: `${label}ต้องไม่ติดลบ` };
  }

  const withoutPlus = withoutCurrency.startsWith("+") ? withoutCurrency.slice(1) : withoutCurrency;
  const satang = parseDecimalToHundredths(withoutPlus);
  if (satang === null) {
    return { ok: false, satang: null, baht: null, errorTh: `${label} "${raw}" ไม่ใช่รูปแบบตัวเลขที่ถูกต้อง` };
  }

  if (options?.maxBaht !== undefined && satang > options.maxBaht * 100) {
    return { ok: false, satang: null, baht: null, errorTh: `${label}เกินขีดจำกัดที่อนุญาต (${options.maxBaht.toLocaleString("th-TH")} บาท)` };
  }

  return { ok: true, satang, baht: satang / 100, errorTh: null };
}

export interface StrictPercentParseResult {
  ok: boolean;
  bps: number | null;
  percent: number | null;
  errorTh: string | null;
}

/**
 * Strict commission percentage parser (0%–100%).
 * Preserves 0% ("0" -> 0 bps) and rejects negative, >100%, NaN, Infinity.
 */
export function parsePercentInputStrict(
  raw: string | number | null | undefined,
  options?: { allowEmpty?: boolean; labelTh?: string }
): StrictPercentParseResult {
  const label = options?.labelTh ?? "อัตราค่าคอมมิชชัน (%)";
  if (raw === null || raw === undefined) {
    if (options?.allowEmpty) return { ok: true, bps: null, percent: null, errorTh: null };
    return { ok: false, bps: null, percent: null, errorTh: `กรุณากรอก${label}` };
  }

  const trimmed = normalizeThaiDigits(String(raw)).trim();
  if (trimmed === "") {
    if (options?.allowEmpty) return { ok: true, bps: null, percent: null, errorTh: null };
    return { ok: false, bps: null, percent: null, errorTh: `กรุณากรอก${label}` };
  }

  if (/^(?:nan|infinity|\+infinity|-infinity)$/i.test(trimmed)) {
    return { ok: false, bps: null, percent: null, errorTh: `${label}ต้องเป็นตัวเลขที่ถูกต้อง` };
  }

  const cleaned = trimmed.replace(/%/g, "").trim();
  if (cleaned.startsWith("-")) {
    return { ok: false, bps: null, percent: null, errorTh: `${label}ต้องไม่ติดลบ` };
  }
  const withoutPlus = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  const bps = parseDecimalToHundredths(withoutPlus);
  if (bps === null) {
    return { ok: false, bps: null, percent: null, errorTh: `${label} "${raw}" ไม่ใช่ตัวเลขที่ถูกต้อง` };
  }
  if (bps > 10_000) {
    return { ok: false, bps: null, percent: null, errorTh: `${label}ต้องไม่เกิน 100%` };
  }
  return { ok: true, bps, percent: bps / 100, errorTh: null };
}

/**
 * Pure single-rate commission & break-even calculator per Master Spec Section 08.
 * Never coerces missing (null) values into 0.
 * Never stacks bonus rates unless bonusConfirmed === true.
 * When capPolicy === "unknown" but base & rate exist, returns preCapCommissionSatang with warning
 * while leaving effectiveCommissionSatang = null (does NOT certify net!).
 */
export function calculateCommissionAndBreakEven(input: CommissionInput): CommissionResult {
  const missingFields: string[] = [];

  const hasValidBase =
    input.eligibleBaseSatang !== null &&
    input.eligibleBaseSatang !== undefined &&
    Number.isFinite(input.eligibleBaseSatang) &&
    input.eligibleBaseSatang >= 0;
  const hasValidRate =
    input.commissionBps !== null &&
    input.commissionBps !== undefined &&
    Number.isFinite(input.commissionBps) &&
    input.commissionBps >= 0 &&
    input.commissionBps <= 10_000;

  if (!hasValidBase) {
    missingFields.push("ราคาฐานคำนวณคอมมิชชันหลังส่วนลด");
  }
  if (!hasValidRate) {
    missingFields.push("อัตราค่าคอมมิชชัน (%)");
  }
  if (input.capPolicy === "unknown") {
    missingFields.push("เงื่อนไขเพดานค่าคอมมิชชัน (cap_policy)");
  }
  if (
    input.capPolicy === "capped" &&
    (input.capSatang === null ||
      input.capSatang === undefined ||
      !Number.isFinite(input.capSatang) ||
      input.capSatang < 0)
  ) {
    missingFields.push("จำนวนเพดานค่าคอมมิชชัน (บาท)");
  }

  let preCapEstimate: number | null = null;
  if (hasValidBase && hasValidRate) {
    const baseTmp = Math.max(0, roundHalfUp(input.eligibleBaseSatang!));
    const effBpsTmp =
      Math.max(0, roundHalfUp(input.commissionBps!)) +
      (input.bonusConfirmed && input.bonusBps && Number.isFinite(input.bonusBps)
        ? Math.max(0, roundHalfUp(input.bonusBps))
        : 0);
    preCapEstimate = mulDivHalfUp(baseTmp, effBpsTmp, 10_000);
  }

  if (missingFields.length > 0) {
    const onlyCapUnknown =
      input.capPolicy === "unknown" && hasValidBase && hasValidRate && missingFields.length === 1;
    return {
      status: "insufficient_data",
      rawCommissionSatang: null,
      preCapCommissionSatang: preCapEstimate,
      effectiveCommissionSatang: null,
      capApplied: false,
      contributionPerOrderSatang: null,
      breakEvenOrders: null,
      missingFields,
      reasonTh: onlyCapUnknown
        ? `ยังไม่ทราบเพดานค่าคอมมิชชัน — แสดงเฉพาะยอดก่อนจำกัดเพดาน (${formatThbPreciseFromSatang(preCapEstimate)}) และยังไม่ยืนยันยอดสุทธิ`
        : `ยังคำนวณไม่ได้ เนื่องจากขาดข้อมูล: ${missingFields.join(", ")}`,
      warningTh: onlyCapUnknown
        ? "ยังไม่ทราบเพดานค่าคอมมิชชัน จึงแสดงเฉพาะค่าก่อนจำกัดเพดานและไม่ยืนยันยอดสุทธิ"
        : null,
      assumptionsLabelTh: "ต้องกรอกสมมติฐานหรือยืนยันข้อมูลเพิ่มเติมก่อนคำนวณ",
      roundingMethodTh: SIMULATION_ROUNDING_METHOD_TH,
    };
  }

  const base = Math.max(0, roundHalfUp(input.eligibleBaseSatang!));
  const effectiveBps =
    Math.max(0, roundHalfUp(input.commissionBps!)) +
    (input.bonusConfirmed && input.bonusBps && Number.isFinite(input.bonusBps)
      ? Math.max(0, roundHalfUp(input.bonusBps))
      : 0);

  // Integer satang math with half-up rounding: (34900 * 1200) / 10000 = 4188 satang = 41.88 THB
  const rawCommissionSatang = mulDivHalfUp(base, effectiveBps, 10_000);
  const capValue = input.capPolicy === "capped" ? Math.max(0, roundHalfUp(input.capSatang!)) : null;
  const capApplied = input.capPolicy === "capped" && capValue !== null && rawCommissionSatang > capValue;
  const effectiveCommissionSatang = capApplied ? capValue! : rawCommissionSatang;

  const varCost = Number.isFinite(input.variableCostPerOrderSatang)
    ? Math.max(0, roundHalfUp(input.variableCostPerOrderSatang))
    : 0;
  const fixedCost = Number.isFinite(input.fixedCostSatang)
    ? Math.max(0, roundHalfUp(input.fixedCostSatang))
    : 0;
  const contributionPerOrderSatang = effectiveCommissionSatang - varCost;

  if (contributionPerOrderSatang <= 0) {
    const detailReason =
      contributionPerOrderSatang < 0
        ? "เตือน: ยิ่งขายยิ่งขาดทุนต่อออเดอร์ (ค่าคอมมิชชันสุทธิน้อยกว่าต้นทุนผันแปรต่อออเดอร์)"
        : input.capPolicy === "capped" && capValue === 0
          ? "เพดานค่าคอมมิชชันเป็น 0 บาทต่อออเดอร์ จึงไม่เพิ่มกำไรต่อออเดอร์"
          : base === 0
            ? "ฐานคำนวณเป็น 0 บาท จึงได้ค่าคอมมิชชัน 0 บาทต่อออเดอร์"
            : effectiveBps === 0
              ? "อัตราค่าคอมมิชชันเป็น 0% จึงได้ค่าคอมมิชชัน 0 บาทต่อออเดอร์"
              : "ไม่คุ้มภายใต้เงื่อนไขนี้ เนื่องจากค่าคอมมิชชันสุทธิต่อออเดอร์ไม่มากกว่าค่าใช้จ่ายผันแปร";
    return {
      status: "not_viable",
      rawCommissionSatang,
      preCapCommissionSatang: rawCommissionSatang,
      effectiveCommissionSatang,
      capApplied,
      contributionPerOrderSatang,
      breakEvenOrders: null,
      missingFields: [],
      reasonTh: detailReason,
      warningTh: contributionPerOrderSatang < 0 ? "เตือน: ยิ่งขายยิ่งขาดทุนต่อออเดอร์" : null,
      assumptionsLabelTh: "ค่าประมาณการก่อนหักภาษี/การคืนสินค้า (แยกจากเงินรับจริง)",
      roundingMethodTh: SIMULATION_ROUNDING_METHOD_TH,
    };
  }

  const breakEvenOrders =
    fixedCost === 0 ? 0 : Math.ceil(fixedCost / contributionPerOrderSatang);

  return {
    status: "calculable",
    rawCommissionSatang,
    preCapCommissionSatang: rawCommissionSatang,
    effectiveCommissionSatang,
    capApplied,
    contributionPerOrderSatang,
    breakEvenOrders,
    missingFields: [],
    reasonTh: capApplied
      ? `ติดเพดานค่าคอมมิชชันที่ ${formatThbFromSatang(capValue!)} ต่อออเดอร์`
      : `คำนวณจากฐาน ${formatThbFromSatang(base)} × ${(effectiveBps / 100).toFixed(2).replace(/\.00$/, "")}%`,
    warningTh: null,
    assumptionsLabelTh:
      "ค่าประมาณการจากเงื่อนไขปัจจุบัน (แยกจากเงินรับจริงหลังปิดรอบและหักรายการคืนสินค้า)",
    roundingMethodTh: SIMULATION_ROUNDING_METHOD_TH,
  };
}

export interface EligibleBaseDeductionInput {
  platform: PlatformId;
  confirmedNetBaseSatang?: number | null;
  grossPriceSatang?: number | null;
  isAlreadyNetBase?: boolean;
  sellerDiscountSatang?: number | null;
  platformCouponSatang?: number | null;
  shopCouponSatang?: number | null;
  /** TikTok Shop: user-confirmed applicable product tax ONLY (never hardcoded VAT) */
  productTaxSatang?: number | null;
  /** Shopee: buyer order shipping included in starting amount (NEVER creator's sample shipping!) */
  buyerShippingIncludedSatang?: number | null;
  /** Shopee: Coins/cashback included in starting amount */
  coinsCashbackSatang?: number | null;
  /** Track creator sample shipping separately so it is NEVER subtracted from eligible base */
  sampleShippingCostSatang?: number | null;
  alreadyDeducted?: {
    sellerDiscount?: boolean;
    platformCoupon?: boolean;
    shopCoupon?: boolean;
    productTax?: boolean;
    buyerShipping?: boolean;
    coinsCashback?: boolean;
  };
}

export interface EligibleBaseDeductionResult {
  eligibleBaseSatang: number | null;
  isAssumption: boolean;
  deductionsAppliedSatang: number;
  appliedItems: Array<{ key: string; labelTh: string; amountSatang: number }>;
  skippedAlreadyDeducted: string[];
  formulaBreakdownTh: string;
  sampleShippingNoteTh: string | null;
}

/**
 * Platform-aware eligible base calculator (Spec §08 / T01).
 * - Uses confirmed net base directly without double-subtracting discounts.
 * - Subtracts ONLY confirmed non-already-deducted items when starting from gross price.
 * - Never hardcodes a universal VAT/tax rate.
 * - Never subtracts creator sample purchase shipping from buyer eligible base.
 */
export function calculateEligibleBaseFromDeductions(
  input: EligibleBaseDeductionInput
): EligibleBaseDeductionResult {
  const sampleShippingNoteTh =
    input.sampleShippingCostSatang && input.sampleShippingCostSatang > 0
      ? `ค่าส่งซื้อตัวอย่าง ${formatThbPreciseFromSatang(input.sampleShippingCostSatang)} แยกเป็นต้นทุนคงที่ (F) ไม่นำมาหักจากฐานคิดค่าคอมมิชชันของออเดอร์ลูกค้า`
      : null;

  if (
    input.confirmedNetBaseSatang !== null &&
    input.confirmedNetBaseSatang !== undefined &&
    Number.isFinite(input.confirmedNetBaseSatang) &&
    input.confirmedNetBaseSatang >= 0
  ) {
    const net = roundHalfUp(input.confirmedNetBaseSatang);
    return {
      eligibleBaseSatang: net,
      isAssumption: false,
      deductionsAppliedSatang: 0,
      appliedItems: [],
      skippedAlreadyDeducted: [],
      formulaBreakdownTh: `ใช้ฐานสุทธิที่ยืนยันแล้ว ${formatThbPreciseFromSatang(net)} โดยไม่หักส่วนลดซ้ำ`,
      sampleShippingNoteTh,
    };
  }

  if (
    input.grossPriceSatang === null ||
    input.grossPriceSatang === undefined ||
    !Number.isFinite(input.grossPriceSatang) ||
    input.grossPriceSatang < 0
  ) {
    return {
      eligibleBaseSatang: null,
      isAssumption: true,
      deductionsAppliedSatang: 0,
      appliedItems: [],
      skippedAlreadyDeducted: [],
      formulaBreakdownTh: "ยังไม่มีราคาฐานหรือราคาตั้งต้นสำหรับคำนวณ",
      sampleShippingNoteTh,
    };
  }

  const gross = roundHalfUp(input.grossPriceSatang);
  if (input.isAlreadyNetBase) {
    return {
      eligibleBaseSatang: gross,
      isAssumption: false,
      deductionsAppliedSatang: 0,
      appliedItems: [],
      skippedAlreadyDeducted: [],
      formulaBreakdownTh: `ราคานี้เป็นยอดสุทธิหลังส่วนลดแล้ว (${formatThbPreciseFromSatang(gross)}) ไม่หักส่วนลดซ้ำ`,
      sampleShippingNoteTh,
    };
  }

  const already = input.alreadyDeducted ?? {};
  const appliedItems: Array<{ key: string; labelTh: string; amountSatang: number }> = [];
  const skippedAlreadyDeducted: string[] = [];

  const maybeDeduct = (
    key: string,
    labelTh: string,
    amount: number | null | undefined,
    isAlready: boolean | undefined
  ) => {
    if (amount === null || amount === undefined || !Number.isFinite(amount) || amount <= 0) return;
    if (isAlready) {
      skippedAlreadyDeducted.push(labelTh);
      return;
    }
    appliedItems.push({ key, labelTh, amountSatang: roundHalfUp(amount) });
  };

  maybeDeduct("sellerDiscount", "ส่วนลดร้านค้า", input.sellerDiscountSatang, already.sellerDiscount);
  maybeDeduct("platformCoupon", "คูปองแพลตฟอร์ม", input.platformCouponSatang, already.platformCoupon);
  maybeDeduct("shopCoupon", "คูปองร้านค้า", input.shopCouponSatang, already.shopCoupon);

  if (input.platform === "tiktok_shop") {
    maybeDeduct("productTax", "ภาษีสินค้าที่เกี่ยวข้อง (ผู้ใช้ยืนยัน)", input.productTaxSatang, already.productTax);
  } else {
    maybeDeduct(
      "buyerShipping",
      "ค่าส่งในออเดอร์ลูกค้าที่รวมในยอดตั้งต้น",
      input.buyerShippingIncludedSatang,
      already.buyerShipping
    );
    maybeDeduct("coinsCashback", "เงินคืน/Shopee Coins", input.coinsCashbackSatang, already.coinsCashback);
  }

  const totalDeducted = appliedItems.reduce((sum, item) => sum + item.amountSatang, 0);
  const netBase = Math.max(0, gross - totalDeducted);
  const parts = appliedItems.map((i) => `${i.labelTh} ${formatThbPreciseFromSatang(i.amountSatang)}`);
  const formulaBreakdownTh =
    appliedItems.length > 0
      ? `สมมติฐานฐานคิดคอมฯ = ${formatThbPreciseFromSatang(gross)} − (${parts.join(" + ")}) = ${formatThbPreciseFromSatang(netBase)}`
      : `สมมติฐานจากราคาตั้งต้น ${formatThbPreciseFromSatang(gross)} (ยังไม่ได้หักคูปอง/ค่าธรรมเนียมเพิ่มเติม)`;

  return {
    eligibleBaseSatang: netBase,
    isAssumption: true,
    deductionsAppliedSatang: totalDeducted,
    appliedItems,
    skippedAlreadyDeducted,
    formulaBreakdownTh,
    sampleShippingNoteTh,
  };
}

export type CapScope = "per_order" | "per_unit";

export interface ProfitSimulationInput {
  listPriceSatang?: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  /** Optional direct fixed commission amount from platform/screenshot (THB satang) — never multiplied by rate */
  fixedCommissionSatang?: number | null;
  capPolicy: CapPolicy;
  capSatang: number | null;
  capScope?: CapScope;
  unitsPerOrder?: number;
  fixedCostSatang: number;
  variableCostPerOrderSatang: number;
  targetOrders: number;
  targetProfitSatang?: number | null;
  bonusBps?: number | null;
  bonusConfirmed?: boolean;
  isAssumption?: boolean;
}

export type ProfitSimulationStatus = "calculable" | "insufficient_data" | "not_viable" | "invalid_input";

export interface ProfitSimulationResult {
  status: ProfitSimulationStatus;
  commissionSource: "rate_simulated" | "platform_fixed_estimate" | "missing";
  isAssumption: boolean;
  unitsPerOrder: number;
  capScope: CapScope;
  rawCommissionPerOrderSatang: number | null;
  preCapCommissionPerOrderSatang: number | null;
  effectiveCommissionSatang: number | null; // C (per qualifying order)
  capApplied: boolean;
  fixedCostSatang: number; // F
  variableCostPerOrderSatang: number; // V
  contributionPerOrderSatang: number | null; // M = C - V
  targetOrders: number; // N
  estimatedRevenueSatang: number | null; // C * N
  totalCostSatang: number | null; // F + V * N
  estimatedProfitSatang: number | null; // M * N - F
  breakEvenOrders: number | null; // ceil(F / M) when M > 0, 0 when F === 0 && M > 0
  breakEvenMessageTh: string;
  targetProfitSatang: number | null; // G
  targetProfitOrders: number | null; // ceil((F + G) / M) when M > 0 && G >= 0
  targetProfitMessageTh: string | null;
  roiPct: number | null; // 2 decimals when totalCostSatang > 0
  roiMessageTh: string;
  formulaExplanationTh: string;
  summarySentenceTh: string;
  roundingMethodTh: string;
  missingFields: string[];
  validationErrors: string[];
  warnings: string[];
}

/**
 * Unified Clip Profitability Simulator (Spec §08 / T01–T05).
 * Exact satang math with disclosed half-up rounding.
 */
export function simulateProfitability(input: ProfitSimulationInput): ProfitSimulationResult {
  const validationErrors: string[] = [];
  const warnings: string[] = [];
  const unitsPerOrder = input.unitsPerOrder ?? 1;
  const capScope: CapScope = input.capScope ?? "per_order";
  const isAssumption = Boolean(input.isAssumption);

  if (!Number.isFinite(input.fixedCostSatang) || input.fixedCostSatang < 0) {
    validationErrors.push("ต้นทุนคงที่ (F) ต้องเป็นตัวเลขที่ไม่ติดลบ");
  }
  if (!Number.isFinite(input.variableCostPerOrderSatang) || input.variableCostPerOrderSatang < 0) {
    validationErrors.push("ต้นทุนผันแปรต่อออเดอร์ (V) ต้องเป็นตัวเลขที่ไม่ติดลบ");
  }
  if (
    !Number.isFinite(input.targetOrders) ||
    input.targetOrders < 0 ||
    !Number.isInteger(input.targetOrders)
  ) {
    validationErrors.push("จำนวนออเดอร์เป้าหมาย (N) ต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป");
  }
  if (!Number.isFinite(unitsPerOrder) || unitsPerOrder < 1 || !Number.isInteger(unitsPerOrder)) {
    validationErrors.push("จำนวนชิ้นต่อออเดอร์ต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป");
  }
  if (
    input.targetProfitSatang !== undefined &&
    input.targetProfitSatang !== null &&
    (!Number.isFinite(input.targetProfitSatang) || input.targetProfitSatang < 0)
  ) {
    validationErrors.push("กำไรเป้าหมาย (G) ต้องเป็นตัวเลขที่ไม่ติดลบ");
  }
  if (
    input.commissionBps !== null &&
    input.commissionBps !== undefined &&
    (!Number.isFinite(input.commissionBps) || input.commissionBps < 0 || input.commissionBps > 10_000)
  ) {
    validationErrors.push("อัตราค่าคอมมิชชันต้องอยู่ระหว่าง 0% ถึง 100%");
  }
  if (
    input.eligibleBaseSatang !== null &&
    input.eligibleBaseSatang !== undefined &&
    (!Number.isFinite(input.eligibleBaseSatang) || input.eligibleBaseSatang < 0)
  ) {
    validationErrors.push("ฐานคิดค่าคอมมิชชันต้องไม่ติดลบ");
  }
  if (
    input.capPolicy === "capped" &&
    input.capSatang !== null &&
    input.capSatang !== undefined &&
    (!Number.isFinite(input.capSatang) || input.capSatang < 0)
  ) {
    validationErrors.push("เพดานค่าคอมมิชชันต้องไม่ติดลบ");
  }

  if (validationErrors.length > 0) {
    return {
      status: "invalid_input",
      commissionSource: "missing",
      isAssumption,
      unitsPerOrder: Number.isInteger(unitsPerOrder) && unitsPerOrder >= 1 ? unitsPerOrder : 1,
      capScope,
      rawCommissionPerOrderSatang: null,
      preCapCommissionPerOrderSatang: null,
      effectiveCommissionSatang: null,
      capApplied: false,
      fixedCostSatang: 0,
      variableCostPerOrderSatang: 0,
      contributionPerOrderSatang: null,
      targetOrders: 0,
      estimatedRevenueSatang: null,
      totalCostSatang: null,
      estimatedProfitSatang: null,
      breakEvenOrders: null,
      breakEvenMessageTh: "ไม่สามารถคำนวณได้เนื่องจากข้อมูลที่กรอกไม่ถูกต้อง",
      targetProfitSatang: null,
      targetProfitOrders: null,
      targetProfitMessageTh: null,
      roiPct: null,
      roiMessageTh: "ไม่สามารถคำนวณ ROI ได้เนื่องจากข้อมูลไม่ถูกต้อง",
      formulaExplanationTh: validationErrors.join(" / "),
      summarySentenceTh: `ยังคำนวณไม่ได้: ${validationErrors[0]}`,
      roundingMethodTh: SIMULATION_ROUNDING_METHOD_TH,
      missingFields: [],
      validationErrors,
      warnings,
    };
  }

  const F = roundHalfUp(input.fixedCostSatang);
  const V = roundHalfUp(input.variableCostPerOrderSatang);
  const N = input.targetOrders;
  const G =
    input.targetProfitSatang !== undefined && input.targetProfitSatang !== null
      ? roundHalfUp(input.targetProfitSatang)
      : null;

  // Determine commission per qualifying order (C)
  let commissionSource: ProfitSimulationResult["commissionSource"] = "missing";
  let rawOrderComm: number | null = null;
  let preCapOrderComm: number | null = null;
  let effectiveOrderComm: number | null = null;
  let capApplied = false;
  let formulaExplanationTh = "";
  const missingFields: string[] = [];

  const useFixedAmount =
    input.fixedCommissionSatang !== undefined &&
    input.fixedCommissionSatang !== null &&
    Number.isFinite(input.fixedCommissionSatang) &&
    input.fixedCommissionSatang >= 0 &&
    (input.eligibleBaseSatang === null || input.commissionBps === null);

  if (useFixedAmount) {
    commissionSource = "platform_fixed_estimate";
    const fixedPerUnit = roundHalfUp(input.fixedCommissionSatang!);
    const totalFixedBeforeCap = fixedPerUnit * unitsPerOrder;
    preCapOrderComm = totalFixedBeforeCap;

    if (input.capPolicy === "unknown") {
      missingFields.push("เงื่อนไขเพดานค่าคอมมิชชัน (cap_policy)");
      warnings.push("ยังไม่ทราบเพดานค่าคอมมิชชัน จึงแสดงเฉพาะค่าก่อนจำกัดเพดานและไม่ยืนยันยอดสุทธิ");
    } else if (input.capPolicy === "capped" && input.capSatang === null) {
      missingFields.push("จำนวนเพดานค่าคอมมิชชัน (บาท)");
    } else {
      rawOrderComm = totalFixedBeforeCap;
      if (input.capPolicy === "capped" && input.capSatang !== null) {
        const capVal = roundHalfUp(input.capSatang);
        if (capScope === "per_unit") {
          const cappedPerUnit = Math.min(fixedPerUnit, capVal);
          capApplied = fixedPerUnit > capVal;
          effectiveOrderComm = cappedPerUnit * unitsPerOrder;
        } else {
          capApplied = totalFixedBeforeCap > capVal;
          effectiveOrderComm = capApplied ? capVal : totalFixedBeforeCap;
        }
      } else {
        effectiveOrderComm = totalFixedBeforeCap;
      }
      formulaExplanationTh =
        unitsPerOrder > 1
          ? `ค่าคอมฯ แบบจำนวนเงินตรง ${formatThbPreciseFromSatang(fixedPerUnit)} × ${unitsPerOrder} ชิ้น (ไม่คูณอัตรา % ซ้ำ)`
          : `ใช้ยอดค่าคอมฯ เป็นจำนวนเงินตรง ${formatThbPreciseFromSatang(fixedPerUnit)} ต่อออเดอร์ (ไม่คูณอัตรา % ซ้ำ)`;
    }
  } else {
    // Rate-based calculation via core commission engine
    if (input.eligibleBaseSatang === null || input.eligibleBaseSatang === undefined) {
      missingFields.push("ราคาฐานคำนวณคอมมิชชันหลังส่วนลด");
    }
    if (input.commissionBps === null || input.commissionBps === undefined) {
      missingFields.push("อัตราค่าคอมมิชชัน (%)");
    }
    if (input.capPolicy === "unknown") {
      missingFields.push("เงื่อนไขเพดานค่าคอมมิชชัน (cap_policy)");
    }
    if (input.capPolicy === "capped" && (input.capSatang === null || input.capSatang === undefined)) {
      missingFields.push("จำนวนเพดานค่าคอมมิชชัน (บาท)");
    }

    const hasBaseAndRate =
      input.eligibleBaseSatang !== null &&
      input.eligibleBaseSatang !== undefined &&
      input.commissionBps !== null &&
      input.commissionBps !== undefined;

    if (hasBaseAndRate) {
      commissionSource = "rate_simulated";
      const base = roundHalfUp(input.eligibleBaseSatang!);
      const effectiveBps =
        roundHalfUp(input.commissionBps!) +
        (input.bonusConfirmed && input.bonusBps && Number.isFinite(input.bonusBps)
          ? Math.max(0, roundHalfUp(input.bonusBps))
          : 0);

      const singleUnitRaw = mulDivHalfUp(base, effectiveBps, 10_000);
      const orderRaw =
        capScope === "per_unit"
          ? singleUnitRaw * unitsPerOrder
          : mulDivHalfUp(base * unitsPerOrder, effectiveBps, 10_000);
      preCapOrderComm = orderRaw;

      if (missingFields.length === 0) {
        rawOrderComm = orderRaw;
        if (input.capPolicy === "capped" && input.capSatang !== null) {
          const capVal = roundHalfUp(input.capSatang);
          if (capScope === "per_unit") {
            const perUnitEff = Math.min(singleUnitRaw, capVal);
            capApplied = singleUnitRaw > capVal;
            effectiveOrderComm = perUnitEff * unitsPerOrder;
            formulaExplanationTh =
              unitsPerOrder > 1
                ? `(${formatThbPreciseFromSatang(base)} × ${formatBpsPercent(effectiveBps)} เพดานต่อชิ้น ${formatThbPreciseFromSatang(capVal)}) × ${unitsPerOrder} ชิ้น = ${formatThbPreciseFromSatang(effectiveOrderComm)}`
                : `min(${formatThbPreciseFromSatang(base)} × ${formatBpsPercent(effectiveBps)}, เพดาน ${formatThbPreciseFromSatang(capVal)}) = ${formatThbPreciseFromSatang(effectiveOrderComm)}`;
          } else {
            // Per-order cap is NEVER multiplied by unitsPerOrder!
            capApplied = orderRaw > capVal;
            effectiveOrderComm = capApplied ? capVal : orderRaw;
            formulaExplanationTh =
              unitsPerOrder > 1
                ? `min(${formatThbPreciseFromSatang(base)} × ${unitsPerOrder} ชิ้น × ${formatBpsPercent(effectiveBps)}, เพดานต่อออเดอร์ ${formatThbPreciseFromSatang(capVal)}) = ${formatThbPreciseFromSatang(effectiveOrderComm)}`
                : `min(${formatThbPreciseFromSatang(base)} × ${formatBpsPercent(effectiveBps)}, เพดาน ${formatThbPreciseFromSatang(capVal)}) = ${formatThbPreciseFromSatang(effectiveOrderComm)}`;
          }
        } else {
          effectiveOrderComm = orderRaw;
          formulaExplanationTh =
            unitsPerOrder > 1
              ? `${formatThbPreciseFromSatang(base)} × ${unitsPerOrder} ชิ้น × ${formatBpsPercent(effectiveBps)} = ${formatThbPreciseFromSatang(effectiveOrderComm)} (ไม่มีเพดาน)`
              : `${formatThbPreciseFromSatang(base)} × ${formatBpsPercent(effectiveBps)} = ${formatThbPreciseFromSatang(effectiveOrderComm)} (ไม่มีเพดาน)`;
        }
      } else if (input.capPolicy === "unknown") {
        warnings.push("ยังไม่ทราบเพดานค่าคอมมิชชัน จึงแสดงเฉพาะค่าก่อนจำกัดเพดานและไม่ยืนยันยอดสุทธิ");
      }
    }
  }

  if (missingFields.length > 0 || effectiveOrderComm === null) {
    return {
      status: "insufficient_data",
      commissionSource,
      isAssumption,
      unitsPerOrder,
      capScope,
      rawCommissionPerOrderSatang: null,
      preCapCommissionPerOrderSatang: preCapOrderComm,
      effectiveCommissionSatang: null,
      capApplied: false,
      fixedCostSatang: F,
      variableCostPerOrderSatang: V,
      contributionPerOrderSatang: null,
      targetOrders: N,
      estimatedRevenueSatang: null,
      totalCostSatang: F + V * N,
      estimatedProfitSatang: null,
      breakEvenOrders: null,
      breakEvenMessageTh: `ยังคำนวณไม่ได้ เนื่องจากขาด: ${missingFields.join(", ")}`,
      targetProfitSatang: G,
      targetProfitOrders: null,
      targetProfitMessageTh: G !== null ? "ต้องเติมข้อมูลฐานคำนวณและเพดานให้ครบก่อนคำนวณเป้ายอดขาย" : null,
      roiPct: null,
      roiMessageTh: "ยังคำนวณ ROI ไม่ได้เนื่องจากข้อมูลค่าคอมมิชชันไม่ครบ",
      formulaExplanationTh:
        preCapOrderComm !== null
          ? `ยอดก่อนจำกัดเพดาน ${formatThbPreciseFromSatang(preCapOrderComm)} ต่อออเดอร์ (ยังไม่ยืนยันยอดสุทธิเพราะไม่ทราบเพดาน)`
          : `ขาดข้อมูล: ${missingFields.join(", ")}`,
      summarySentenceTh: `ยังคำนวณไม่ได้ เนื่องจากขาดข้อมูล: ${missingFields.join(", ")}`,
      roundingMethodTh: SIMULATION_ROUNDING_METHOD_TH,
      missingFields,
      validationErrors: [],
      warnings,
    };
  }

  const C = effectiveOrderComm;
  const M = C - V;
  const estimatedRevenueSatang = C * N;
  const totalCostSatang = F + V * N;
  const estimatedProfitSatang = M * N - F;

  let breakEvenOrders: number | null;
  let breakEvenMessageTh: string;

  if (M < 0) {
    breakEvenOrders = null;
    breakEvenMessageTh = "เตือน: ยิ่งขายยิ่งขาดทุนต่อออเดอร์";
    warnings.push("เตือน: ยิ่งขายยิ่งขาดทุนต่อออเดอร์");
  } else if (M === 0) {
    breakEvenOrders = null;
    breakEvenMessageTh = "แต่ละออเดอร์ไม่เพิ่มกำไร (เงินเหลือต่อออเดอร์ 0 บาท)";
  } else if (F === 0) {
    breakEvenOrders = 0;
    breakEvenMessageTh = "ไม่มีต้นทุนคงที่ต้องคืน";
  } else {
    breakEvenOrders = Math.ceil(F / M);
    breakEvenMessageTh = `ต้องขายอย่างน้อย ${breakEvenOrders.toLocaleString("th-TH")} ออเดอร์เพื่อคืนทุนคงที่ ${formatThbPreciseFromSatang(F)}`;
  }

  let targetProfitOrders: number | null = null;
  let targetProfitMessageTh: string | null = null;
  if (G !== null) {
    if (M > 0) {
      targetProfitOrders = F + G === 0 ? 0 : Math.ceil((F + G) / M);
      targetProfitMessageTh = `ถ้าตั้งเป้ากำไร ${formatThbPreciseFromSatang(G)} ต้องขายอย่างน้อย ${targetProfitOrders.toLocaleString("th-TH")} ออเดอร์`;
    } else if (M === 0) {
      targetProfitMessageTh = "ไม่สามารถถึงกำไรเป้าหมายได้ เพราะเงินเหลือต่อออเดอร์เป็น 0 บาท";
    } else {
      targetProfitMessageTh = "ไม่สามารถถึงกำไรเป้าหมายได้ เพราะยิ่งขายยิ่งขาดทุนต่อออเดอร์";
    }
  }

  let roiPct: number | null = null;
  let roiMessageTh: string;
  if (totalCostSatang > 0) {
    // Half-up rounding to 2 decimal places: e.g. (75640 / 50000) * 100 = 151.28%
    roiPct = mulDivHalfUp(estimatedProfitSatang, 10_000, totalCostSatang) / 100;
    roiMessageTh = `ROI จำลอง ${roiPct.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  } else {
    roiPct = null;
    roiMessageTh = "ไม่สามารถคำนวณ ROI ได้เพราะต้นทุนรวมเป็น 0 บาท";
  }

  const assumptionPrefix = isAssumption ? "สมมติฐาน: " : "";
  let summarySentenceTh: string;
  if (estimatedProfitSatang >= 0) {
    summarySentenceTh = `${assumptionPrefix}ถ้าขายได้ ${N.toLocaleString("th-TH")} ออเดอร์ คาดว่าจะเหลือ ${formatThbPreciseFromSatang(estimatedProfitSatang)} หลังหักต้นทุนคลิป ${formatThbPreciseFromSatang(totalCostSatang)}`;
  } else {
    summarySentenceTh = `${assumptionPrefix}ถ้าขายได้ ${N.toLocaleString("th-TH")} ออเดอร์ คาดว่าจะขาดทุน ${formatThbPreciseFromSatang(Math.abs(estimatedProfitSatang))} จากต้นทุนรวม ${formatThbPreciseFromSatang(totalCostSatang)}`;
  }

  return {
    status: M > 0 ? "calculable" : "not_viable",
    commissionSource,
    isAssumption,
    unitsPerOrder,
    capScope,
    rawCommissionPerOrderSatang: rawOrderComm,
    preCapCommissionPerOrderSatang: preCapOrderComm,
    effectiveCommissionSatang: C,
    capApplied,
    fixedCostSatang: F,
    variableCostPerOrderSatang: V,
    contributionPerOrderSatang: M,
    targetOrders: N,
    estimatedRevenueSatang,
    totalCostSatang,
    estimatedProfitSatang,
    breakEvenOrders,
    breakEvenMessageTh,
    targetProfitSatang: G,
    targetProfitOrders,
    targetProfitMessageTh,
    roiPct,
    roiMessageTh,
    formulaExplanationTh,
    summarySentenceTh,
    roundingMethodTh: SIMULATION_ROUNDING_METHOD_TH,
    missingFields: [],
    validationErrors: [],
    warnings,
  };
}

export interface SkuCommissionVariantInput {
  skuId?: string | null;
  variantName?: string | null;
  listPriceSatang?: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  capPolicy: CapPolicy;
  capSatang: number | null;
  isMaxRateOnly?: boolean;
}

export interface SkuCommissionRangeResult {
  totalCount: number;
  calculableCount: number;
  minCommissionSatang: number | null;
  maxCommissionSatang: number | null;
  minSkuId: string | null;
  maxSkuId: string | null;
  formattedRangeTh: string;
  hasUncalculableVariants: boolean;
  hasMaxRateOnlyWarning: boolean;
  perVariant: Array<{
    skuId: string | null;
    variantName: string | null;
    effectiveCommissionSatang: number | null;
    preCapCommissionSatang: number | null;
    status: CommissionStatus;
    isMaxRateOnly: boolean;
  }>;
}

/**
 * Multi-SKU Commission Range Calculator (Spec §08 / T06).
 * Computes each SKU's commission from ITS OWN price & rate FIRST, then takes min–max.
 * NEVER multiplies max price of one SKU by max rate of another SKU!
 */
export function calculateSkuCommissionRange(
  variants: SkuCommissionVariantInput[]
): SkuCommissionRangeResult {
  const perVariant: SkuCommissionRangeResult["perVariant"] = [];
  let minCommissionSatang: number | null = null;
  let maxCommissionSatang: number | null = null;
  let minSkuId: string | null = null;
  let maxSkuId: string | null = null;
  let calculableCount = 0;
  let hasMaxRateOnlyWarning = false;

  for (const v of variants) {
    const res = calculateCommissionAndBreakEven({
      listPriceSatang: v.listPriceSatang ?? null,
      eligibleBaseSatang: v.eligibleBaseSatang,
      commissionBps: v.commissionBps,
      capPolicy: v.capPolicy,
      capSatang: v.capSatang,
      fixedCostSatang: 0,
      variableCostPerOrderSatang: 0,
    });
    const eff = res.effectiveCommissionSatang;
    const isMaxRateOnly = Boolean(v.isMaxRateOnly);
    if (isMaxRateOnly) hasMaxRateOnlyWarning = true;

    perVariant.push({
      skuId: v.skuId ?? null,
      variantName: v.variantName ?? null,
      effectiveCommissionSatang: eff,
      preCapCommissionSatang: res.preCapCommissionSatang ?? null,
      status: res.status,
      isMaxRateOnly,
    });

    if (eff !== null) {
      calculableCount++;
      if (minCommissionSatang === null || eff < minCommissionSatang) {
        minCommissionSatang = eff;
        minSkuId = v.skuId ?? null;
      }
      if (maxCommissionSatang === null || eff > maxCommissionSatang) {
        maxCommissionSatang = eff;
        maxSkuId = v.skuId ?? null;
      }
    }
  }

  let formattedRangeTh = formatPriceRange(minCommissionSatang, maxCommissionSatang);
  if (hasMaxRateOnlyWarning && formattedRangeTh !== "—") {
    formattedRangeTh = `สูงสุด ${formattedRangeTh}`;
  }

  return {
    totalCount: variants.length,
    calculableCount,
    minCommissionSatang,
    maxCommissionSatang,
    minSkuId,
    maxSkuId,
    formattedRangeTh,
    hasUncalculableVariants: calculableCount < variants.length,
    hasMaxRateOnlyWarning,
    perVariant,
  };
}

export interface ConversionMetricsInput {
  views: number | null;
  productClicks: number | null;
  attributedOrders: number | null;
  confirmedCommissionSatang: number | null;
  commissionStatusLabel?: "estimated" | "pending" | "confirmed" | "cancelled";
  periodLabel?: string | null;
  sourceLabel?: string | null;
}

export interface ConversionMetricsResult {
  ctrPct: number | null;
  ctrNoteTh: string;
  orderFromClickPct: number | null;
  orderFromClickNoteTh: string;
  commissionPer1000ViewsSatang: number | null;
  commissionPer1000ViewsNoteTh: string;
  commissionStatusLabelTh: string;
  periodNoteTh: string;
}

const COMMISSION_STATUS_LABEL_TH: Record<
  NonNullable<ConversionMetricsInput["commissionStatusLabel"]>,
  string
> = {
  estimated: "ค่าคอมฯ ประมาณการ",
  pending: "ค่าคอมฯ รอดำเนินการ",
  confirmed: "ค่าคอมฯ ยืนยันแล้ว",
  cancelled: "รายการยกเลิก",
};

/**
 * Creator Funnel & Conversion Metrics (Spec §08).
 * Computed strictly from real user-provided / authorized same-period creator figures.
 * Never uses market-wide sales as creator orders; returns null + Thai note on missing/zero denominator.
 */
export function calculateConversionMetrics(input: ConversionMetricsInput): ConversionMetricsResult {
  const isValidNonNeg = (n: number | null | undefined): n is number =>
    n !== null && n !== undefined && Number.isFinite(n) && n >= 0;

  const views = isValidNonNeg(input.views) ? input.views : null;
  const clicks = isValidNonNeg(input.productClicks) ? input.productClicks : null;
  const orders = isValidNonNeg(input.attributedOrders) ? input.attributedOrders : null;
  const commSatang = isValidNonNeg(input.confirmedCommissionSatang)
    ? roundHalfUp(input.confirmedCommissionSatang)
    : null;

  let ctrPct: number | null = null;
  let ctrNoteTh: string;
  if (views === null || clicks === null) {
    ctrNoteTh = "ยังไม่มีข้อมูลยอดดูหรือยอดคลิกสินค้าจากช่วงเวลาเดียวกัน";
  } else if (views === 0) {
    ctrNoteTh = "ไม่สามารถคำนวณ CTR ได้เนื่องจากยอดดูเป็น 0";
  } else {
    ctrPct = roundHalfUp((clicks / views) * 10_000) / 100;
    ctrNoteTh = `CTR = ${ctrPct.toFixed(2)}% (${clicks.toLocaleString("th-TH")} คลิก / ${views.toLocaleString("th-TH")} วิว)`;
  }

  let orderFromClickPct: number | null = null;
  let orderFromClickNoteTh: string;
  if (clicks === null || orders === null) {
    orderFromClickNoteTh = "ยังไม่มีข้อมูลยอดคลิกสินค้าหรือออเดอร์ที่สัมพันธ์กับคลิปจากช่วงเวลาเดียวกัน";
  } else if (clicks === 0) {
    orderFromClickNoteTh = "ไม่สามารถคำนวณอัตราสั่งซื้อจากคลิกได้เนื่องจากยอดคลิกเป็น 0";
  } else {
    orderFromClickPct = roundHalfUp((orders / clicks) * 10_000) / 100;
    orderFromClickNoteTh = `อัตราสั่งซื้อจากคลิก = ${orderFromClickPct.toFixed(2)}% (${orders.toLocaleString("th-TH")} ออเดอร์ / ${clicks.toLocaleString("th-TH")} คลิก)`;
  }

  const statusKey = input.commissionStatusLabel ?? "confirmed";
  const commissionStatusLabelTh = COMMISSION_STATUS_LABEL_TH[statusKey];

  let commissionPer1000ViewsSatang: number | null = null;
  let commissionPer1000ViewsNoteTh: string;
  if (views === null || commSatang === null) {
    commissionPer1000ViewsNoteTh = `ยังไม่มีข้อมูลยอดดูหรือ${commissionStatusLabelTh}จากช่วงเวลาเดียวกัน`;
  } else if (views === 0) {
    commissionPer1000ViewsNoteTh = "ไม่สามารถคำนวณคอมฯ ต่อ 1,000 วิวได้เนื่องจากยอดดูเป็น 0";
  } else {
    commissionPer1000ViewsSatang = roundHalfUp((commSatang * 1_000) / views);
    commissionPer1000ViewsNoteTh = `${commissionStatusLabelTh}ต่อ 1,000 วิว = ${formatThbPreciseFromSatang(commissionPer1000ViewsSatang)}`;
  }

  const periodParts: string[] = [];
  if (input.sourceLabel) periodParts.push(`แหล่งข้อมูล: ${input.sourceLabel}`);
  if (input.periodLabel) periodParts.push(`ช่วงเวลา: ${input.periodLabel}`);
  const periodNoteTh =
    periodParts.length > 0
      ? periodParts.join(" • ")
      : "ใช้เฉพาะตัวเลขของครีเอเตอร์จากแหล่งและช่วงเวลาเดียวกัน (ไม่ใช้ยอดขายรวมของร้านแทนออเดอร์ครีเอเตอร์)";

  return {
    ctrPct,
    ctrNoteTh,
    orderFromClickPct,
    orderFromClickNoteTh,
    commissionPer1000ViewsSatang,
    commissionPer1000ViewsNoteTh,
    commissionStatusLabelTh,
    periodNoteTh,
  };
}

export function formatThbFromSatang(satang: number | null | undefined): string {
  if (satang === null || satang === undefined || Number.isNaN(satang)) {
    return "—";
  }
  const baht = satang / 100;
  return `฿${baht.toLocaleString("th-TH", {
    minimumFractionDigits: baht % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatThbPreciseFromSatang(satang: number | null | undefined): string {
  if (satang === null || satang === undefined || Number.isNaN(satang)) {
    return "—";
  }
  const baht = satang / 100;
  return `${baht.toLocaleString("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} บาท`;
}

export function formatPriceRange(
  minSatang: number | null | undefined,
  maxSatang: number | null | undefined
): string {
  if (minSatang === null || minSatang === undefined) return "—";
  if (maxSatang === null || maxSatang === undefined || minSatang === maxSatang) {
    return formatThbFromSatang(minSatang);
  }
  return `${formatThbFromSatang(minSatang)} – ${formatThbFromSatang(maxSatang)}`;
}

export function formatBpsPercent(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || Number.isNaN(bps)) return "—";
  const pct = bps / 100;
  return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(2)}%`;
}

export type ReadinessGroup = "ready_to_shoot" | "needs_check" | "cannot_attach";

export interface ReadinessInput {
  canAttach: "yes" | "no" | "unknown";
  stock: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  capPolicy: CapPolicy;
  hasDemoIdea: boolean;
  hasSample?: boolean;
  accountCanPublish?: boolean;
}

export interface ReadinessAssessment {
  group: ReadinessGroup;
  labelTh: string;
  reasons: string[];
}

/**
 * Transparent rule-based grouping per Master Spec Section 08/09.
 * Never fabricates opaque AI scores when data is missing.
 */
export function assessProductReadiness(input: ReadinessInput): ReadinessAssessment {
  const reasons: string[] = [];

  if (input.stock === 0) {
    reasons.push("สินค้าหมดสต๊อก (0 ชิ้น)");
    return { group: "cannot_attach", labelTh: "ยังปักไม่ได้", reasons };
  }
  if (input.canAttach === "no") {
    reasons.push("รายการสินค้านี้ยังไม่เปิดให้แนบตะกร้า");
    return { group: "cannot_attach", labelTh: "ยังปักไม่ได้", reasons };
  }

  const checkItems: string[] = [];
  if (input.canAttach === "unknown") {
    checkItems.push("ยังไม่ทราบสถานะการแนบตะกร้า ต้องตรวจซ้ำกับต้นทาง");
  }
  if (input.stock === null) {
    checkItems.push("ยังไม่มีข้อมูลจำนวนสต๊อกคงเหลือ");
  }
  if (input.eligibleBaseSatang === null || input.commissionBps === null) {
    checkItems.push("ข้อมูลฐานราคาหรืออัตราค่าคอมมิชชันไม่ครบ");
  }
  if (input.capPolicy === "unknown") {
    checkItems.push("ยังไม่ทราบเพดานค่าคอมมิชชัน");
  }
  if (input.commissionBps === 0) {
    checkItems.push("อัตราค่าคอมมิชชันเป็น 0% (ควรตรวจแคมเปญพิเศษก่อนถ่าย)");
  }
  if (input.accountCanPublish === false) {
    checkItems.push("บัญชีนี้ยังไม่มีสิทธิ์โพสต์อัตโนมัติ (ส่งออกชุดโพสต์เองได้)");
  }

  if (checkItems.length > 0) {
    return { group: "needs_check", labelTh: "ควรเช็กเพิ่ม", reasons: checkItems };
  }

  if (input.hasSample) reasons.push("มีสินค้าตัวอย่างพร้อมถ่าย");
  if (input.hasDemoIdea) reasons.push("มีแนวทางสาธิตเห็นภาพชัด");
  reasons.push(`สต๊อกพร้อม (${input.stock} ชิ้น) และข้อมูลค่าคอมมิชชันครบถ้วน`);
  return { group: "ready_to_shoot", labelTh: "พร้อมถ่าย", reasons };
}
