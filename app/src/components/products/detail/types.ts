import type { PlatformId } from "@/lib/config";
import {
  parseBahtInputStrict,
  parsePercentInputStrict,
  type CapPolicy,
  type CapScope,
  type CommissionInput,
  type ProfitSimulationInput,
} from "@/lib/domain/commission";
import type {
  CalculatorScenarioDTO,
  ProductPriceHistoryDTO,
  ProvenanceMapDTO,
} from "@/server/providers/types";

export interface VariantRow {
  id: string;
  skuId: string;
  variantName: string;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  capPolicy: CapPolicy;
  capSatang: number | null;
  stock: number | null;
  canAttach: "yes" | "no" | "unknown";
  isAuctionOnly: boolean;
  isProductLevel?: boolean;
  provenance?: ProvenanceMapDTO | null;
  observedAt?: string | null;
}

export interface ProductDetailRecord {
  id: string;
  externalProductId: string;
  platform: PlatformId;
  accountId: string;
  source: string;
  importMethod?: string | null;
  sourceUrl?: string | null;
  affiliateUrl?: string | null;
  canonicalUrl?: string | null;
  provenance?: ProvenanceMapDTO | null;
  shopId: string;
  shopName: string;
  title: string;
  categoryL1: string;
  categoryL2: string | null;
  imageRights: string;
  imageMediaId?: string | null;
  imageUrl?: string | null;
  imageRightsNote?: string | null;
  rating: number | null;
  reviewCount: number | null;
  salesCountText?: string | null;
  freeSampleAvailable: boolean | null;
  listedAt: string | null;
  videoSales7d: number | null;
  liveSales7d: number | null;
  otherSales7d: number | null;
  attachStatus: string;
  demoShotIdea: string | null;
  observedAt: string;
  dataAsOf: string;
}

export interface ProductSnapshotRow {
  date: string;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  stock: number | null;
  videoSalesCount: number | null;
  liveSalesCount: number | null;
  otherSalesCount: number | null;
  source: string;
}

export interface ProductEvidenceRow {
  id: string;
  kind: string;
  label: string;
  detail: string;
  sourceRef: string;
}

export interface ProductProjectRow {
  id: string;
  title: string;
  skuId: string | null;
  stage: string;
  durationSec: number;
  priceStaleFlag: boolean;
  updatedAt: string;
}

export interface SavedEntryRow {
  id: string;
  collectionName: string;
  stage: string;
  hasSample: boolean;
  notes: string;
}

export interface AmbiguousProductCandidate {
  productPk: string;
  id?: string;
  externalProductId: string;
  title: string;
  shopName: string;
  accountId: string;
  source: string;
  importMethod?: string | null;
  observedAt?: string | null;
}

export interface ProductDetailData {
  product: ProductDetailRecord;
  variants: VariantRow[];
  matchedVariantId?: string | null;
  snapshots: ProductSnapshotRow[];
  priceHistory?: ProductPriceHistoryDTO[];
  scenarios?: CalculatorScenarioDTO[];
  evidence: ProductEvidenceRow[];
  projects: ProductProjectRow[];
  savedEntry: SavedEntryRow | null;
}

export type DetailTabKey = "specs" | "history" | "conversion" | "why_film" | "my_work";
export type ChartMetricKey = "price" | "commission" | "sales";

export interface CalculatorDraft {
  baseBaht: string;
  ratePct: string;
  capPolicy: CapPolicy;
  capBaht: string;
  capScope: CapScope;
  unitsPerOrder: string;
  fixedCostBaht: string;
  varCostBaht: string;
  targetOrders: string;
  targetProfitBaht: string;
  usingListPriceAssumption: boolean;
}

export const DEFAULT_CALCULATOR_DRAFT: CalculatorDraft = {
  baseBaht: "",
  ratePct: "",
  capPolicy: "unknown",
  capBaht: "",
  capScope: "per_order",
  unitsPerOrder: "1",
  fixedCostBaht: "500",
  varCostBaht: "0",
  targetOrders: "30",
  targetProfitBaht: "",
  usingListPriceAssumption: false,
};

function formatSatangForInput(satang: number | null | undefined): string {
  if (satang === null || satang === undefined) return "";
  const baht = satang / 100;
  return Number.isInteger(baht) ? String(baht) : baht.toFixed(2);
}

function formatBpsForInput(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "";
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0$/, "");
}

export function syncCalculatorDraftWithVariant(
  prev: CalculatorDraft,
  variant: VariantRow
): CalculatorDraft {
  return {
    ...prev,
    baseBaht: formatSatangForInput(variant.eligibleBaseSatang),
    ratePct: formatBpsForInput(variant.commissionBps),
    capPolicy: variant.capPolicy,
    capBaht: formatSatangForInput(variant.capSatang),
    usingListPriceAssumption: false,
  };
}

export interface ParsedCalculatorInputs {
  ok: boolean;
  fieldErrors: Partial<
    Record<
      | "baseBaht"
      | "ratePct"
      | "capBaht"
      | "fixedCostBaht"
      | "varCostBaht"
      | "targetOrders"
      | "targetProfitBaht"
      | "unitsPerOrder",
      string
    >
  >;
  simulationInput: ProfitSimulationInput;
  commissionInput: CommissionInput;
  fixedCostSatang: number | null;
  variableCostSatang: number | null;
  targetOrdersInt: number | null;
  modifiedFields: string[];
  isUserModified: boolean;
}

/**
 * Strictly parses CalculatorDraft using parseBahtInputStrict / parsePercentInputStrict (Spec §08 / T05).
 * NEVER coerces 0 to 500 or invalid inputs to 0!
 */
export function parseCalculatorDraftStrict(
  draft: CalculatorDraft,
  activeVariant: VariantRow | null
): ParsedCalculatorInputs {
  const fieldErrors: ParsedCalculatorInputs["fieldErrors"] = {};

  const parsedBase = parseBahtInputStrict(draft.baseBaht, {
    allowEmpty: true,
    labelTh: "ฐานคิดค่าคอมมิชชัน",
  });
  if (!parsedBase.ok && parsedBase.errorTh) fieldErrors.baseBaht = parsedBase.errorTh;

  const parsedRate = parsePercentInputStrict(draft.ratePct, {
    allowEmpty: true,
    labelTh: "อัตราค่าคอมมิชชัน (%)",
  });
  if (!parsedRate.ok && parsedRate.errorTh) fieldErrors.ratePct = parsedRate.errorTh;

  const parsedCap =
    draft.capPolicy === "capped"
      ? parseBahtInputStrict(draft.capBaht, {
          allowEmpty: true,
          labelTh: "เพดานค่าคอมมิชชัน",
        })
      : { ok: true, satang: null, baht: null, errorTh: null };
  if (!parsedCap.ok && parsedCap.errorTh) fieldErrors.capBaht = parsedCap.errorTh;

  const parsedFixed = parseBahtInputStrict(draft.fixedCostBaht, {
    allowEmpty: false,
    labelTh: "ต้นทุนคงที่ (F)",
  });
  if (!parsedFixed.ok && parsedFixed.errorTh) fieldErrors.fixedCostBaht = parsedFixed.errorTh;

  const parsedVar = parseBahtInputStrict(draft.varCostBaht, {
    allowEmpty: false,
    labelTh: "ต้นทุนผันแปรต่อออเดอร์ (V)",
  });
  if (!parsedVar.ok && parsedVar.errorTh) fieldErrors.varCostBaht = parsedVar.errorTh;

  const parsedTargetProfit = parseBahtInputStrict(draft.targetProfitBaht, {
    allowEmpty: true,
    labelTh: "กำไรเป้าหมาย (G)",
  });
  if (!parsedTargetProfit.ok && parsedTargetProfit.errorTh) {
    fieldErrors.targetProfitBaht = parsedTargetProfit.errorTh;
  }

  let targetOrdersInt: number | null = null;
  const rawN = draft.targetOrders.trim();
  if (rawN === "") {
    fieldErrors.targetOrders = "กรุณากรอกจำนวนออเดอร์เป้าหมาย (ตั้งแต่ 0 ขึ้นไป)";
  } else if (!/^\d+$/.test(rawN)) {
    fieldErrors.targetOrders = "จำนวนออเดอร์เป้าหมายต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป";
  } else {
    const parsedN = Number(rawN);
    if (!Number.isSafeInteger(parsedN) || parsedN < 0) {
      fieldErrors.targetOrders = "จำนวนออเดอร์เป้าหมายต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป";
    } else {
      targetOrdersInt = parsedN;
    }
  }

  let unitsInt = 1;
  const rawUnits = draft.unitsPerOrder.trim();
  if (rawUnits === "" || !/^\d+$/.test(rawUnits) || Number(rawUnits) < 1) {
    fieldErrors.unitsPerOrder = "จำนวนชิ้นต่อออเดอร์ต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป";
  } else {
    unitsInt = Number(rawUnits);
  }

  const modifiedFields: string[] = [];
  if (activeVariant) {
    if (parsedBase.ok && parsedBase.satang !== activeVariant.eligibleBaseSatang) {
      modifiedFields.push("ฐานคำนวณ");
    }
    if (parsedRate.ok && parsedRate.bps !== activeVariant.commissionBps) {
      modifiedFields.push("เรตค่าคอมฯ");
    }
    if (draft.capPolicy !== activeVariant.capPolicy) {
      modifiedFields.push("เงื่อนไขเพดาน");
    } else if (
      draft.capPolicy === "capped" &&
      parsedCap.ok &&
      parsedCap.satang !== activeVariant.capSatang
    ) {
      modifiedFields.push("จำนวนเพดาน");
    }
  }
  const isUserModified = modifiedFields.length > 0 || draft.usingListPriceAssumption;
  const hasErrors = Object.keys(fieldErrors).length > 0;

  const eligibleBaseSatang = parsedBase.ok ? parsedBase.satang : -1;
  const commissionBps = parsedRate.ok ? parsedRate.bps : -1;
  const capSatang = draft.capPolicy === "capped" ? (parsedCap.ok ? parsedCap.satang : -1) : null;
  const fixedCostSatang = parsedFixed.ok && parsedFixed.satang !== null ? parsedFixed.satang : -1;
  const variableCostPerOrderSatang =
    parsedVar.ok && parsedVar.satang !== null ? parsedVar.satang : -1;

  const simulationInput: ProfitSimulationInput = {
    listPriceSatang: activeVariant?.listPriceSatang ?? null,
    eligibleBaseSatang,
    commissionBps,
    capPolicy: draft.capPolicy,
    capSatang,
    capScope: draft.capScope,
    unitsPerOrder: fieldErrors.unitsPerOrder ? 0 : unitsInt,
    fixedCostSatang,
    variableCostPerOrderSatang,
    targetOrders: targetOrdersInt !== null ? targetOrdersInt : -1,
    targetProfitSatang: parsedTargetProfit.ok ? parsedTargetProfit.satang : -1,
    isAssumption: isUserModified,
  };

  const commissionInput: CommissionInput = {
    listPriceSatang: activeVariant?.listPriceSatang ?? null,
    eligibleBaseSatang: parsedBase.ok ? parsedBase.satang : null,
    commissionBps: parsedRate.ok ? parsedRate.bps : null,
    capPolicy: draft.capPolicy,
    capSatang: draft.capPolicy === "capped" && parsedCap.ok ? parsedCap.satang : null,
    fixedCostSatang: parsedFixed.ok && parsedFixed.satang !== null ? parsedFixed.satang : 0,
    variableCostPerOrderSatang: parsedVar.ok && parsedVar.satang !== null ? parsedVar.satang : 0,
  };

  return {
    ok: !hasErrors,
    fieldErrors,
    simulationInput,
    commissionInput,
    fixedCostSatang: parsedFixed.ok ? parsedFixed.satang : null,
    variableCostSatang: parsedVar.ok ? parsedVar.satang : null,
    targetOrdersInt,
    modifiedFields,
    isUserModified,
  };
}

// Legacy export kept strictly accurate using strict parsers
export function buildCommissionInput(
  draft: CalculatorDraft,
  activeVariant: VariantRow | null
): CommissionInput {
  return parseCalculatorDraftStrict(draft, activeVariant).commissionInput;
}
