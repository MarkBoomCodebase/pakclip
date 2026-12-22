export type CapPolicy = "none" | "capped" | "unknown";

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
  effectiveCommissionSatang: number | null;
  capApplied: boolean;
  contributionPerOrderSatang: number | null;
  breakEvenOrders: number | null;
  missingFields: string[];
  reasonTh: string;
  assumptionsLabelTh: string;
}

/**
 * Pure single-rate commission & break-even calculator per Master Spec Section 06.
 * Never coerces missing (null) values into 0.
 * Never stacks bonus rates unless bonusConfirmed === true.
 */
export function calculateCommissionAndBreakEven(input: CommissionInput): CommissionResult {
  const missingFields: string[] = [];

  if (input.eligibleBaseSatang === null || input.eligibleBaseSatang === undefined || Number.isNaN(input.eligibleBaseSatang)) {
    missingFields.push("ราคาฐานคำนวณคอมมิชชันหลังส่วนลด");
  }
  if (input.commissionBps === null || input.commissionBps === undefined || Number.isNaN(input.commissionBps)) {
    missingFields.push("อัตราค่าคอมมิชชัน (%)");
  }
  if (input.capPolicy === "unknown") {
    missingFields.push("เงื่อนไขเพดานค่าคอมมิชชัน (cap_policy)");
  }
  if (input.capPolicy === "capped" && (input.capSatang === null || input.capSatang === undefined)) {
    missingFields.push("จำนวนเพดานค่าคอมมิชชัน (บาท)");
  }

  if (missingFields.length > 0) {
    return {
      status: "insufficient_data",
      rawCommissionSatang: null,
      effectiveCommissionSatang: null,
      capApplied: false,
      contributionPerOrderSatang: null,
      breakEvenOrders: null,
      missingFields,
      reasonTh: `ยังคำนวณไม่ได้ เนื่องจากขาดข้อมูล: ${missingFields.join(", ")}`,
      assumptionsLabelTh: "ต้องกรอกสมมติฐานหรือซิงก์ข้อมูลเพิ่มเติมก่อนคำนวณ",
    };
  }

  const base = Math.max(0, Math.round(input.eligibleBaseSatang!));
  const effectiveBps =
    Math.max(0, Math.round(input.commissionBps!)) +
    (input.bonusConfirmed && input.bonusBps ? Math.max(0, Math.round(input.bonusBps)) : 0);

  // Integer satang math: (34900 * 1200) / 10000 = 4188 satang = 41.88 THB
  const rawCommissionSatang = Math.round((base * effectiveBps) / 10_000);
  const capApplied =
    input.capPolicy === "capped" &&
    input.capSatang !== null &&
    rawCommissionSatang > input.capSatang;
  const effectiveCommissionSatang = capApplied
    ? Math.max(0, Math.round(input.capSatang!))
    : rawCommissionSatang;

  const varCost = Math.max(0, Math.round(input.variableCostPerOrderSatang));
  const fixedCost = Math.max(0, Math.round(input.fixedCostSatang));
  const contributionPerOrderSatang = effectiveCommissionSatang - varCost;

  if (contributionPerOrderSatang <= 0) {
    return {
      status: "not_viable",
      rawCommissionSatang,
      effectiveCommissionSatang,
      capApplied,
      contributionPerOrderSatang,
      breakEvenOrders: null,
      missingFields: [],
      reasonTh: "ไม่คุ้มภายใต้เงื่อนไขนี้ เนื่องจากค่าคอมมิชชันสุทธิต่อออเดอร์ไม่มากกว่าค่าใช้จ่ายผันแปร",
      assumptionsLabelTh: "ค่าประมาณการก่อนหักภาษี/การคืนสินค้า (แยกจากเงินรับจริง)",
    };
  }

  const breakEvenOrders =
    fixedCost === 0 ? 0 : Math.ceil(fixedCost / contributionPerOrderSatang);

  return {
    status: "calculable",
    rawCommissionSatang,
    effectiveCommissionSatang,
    capApplied,
    contributionPerOrderSatang,
    breakEvenOrders,
    missingFields: [],
    reasonTh: capApplied
      ? `ติดเพดานค่าคอมมิชชันที่ ${formatThbFromSatang(input.capSatang!)} ต่อออเดอร์`
      : `คำนวณจากฐาน ${formatThbFromSatang(base)} × ${(effectiveBps / 100).toFixed(2).replace(/\.00$/, "")}%`,
    assumptionsLabelTh:
      "ค่าประมาณการจากเงื่อนไขปัจจุบัน (แยกจากเงินรับจริงหลังปิดรอบและหักรายการคืนสินค้า)",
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
 * Transparent rule-based grouping per Master Spec Section 06.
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
