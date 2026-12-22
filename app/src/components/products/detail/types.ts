import type { PlatformId } from "@/lib/config";
import type { CapPolicy, CommissionInput } from "@/lib/domain/commission";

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
  observedAt: string;
}

export interface ProductDetailRecord {
  id: string;
  externalProductId: string;
  platform: PlatformId;
  accountId: string;
  source: string;
  shopId: string;
  shopName: string;
  title: string;
  categoryL1: string;
  categoryL2: string | null;
  imageRights: string;
  rating: number | null;
  reviewCount: number | null;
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

export interface ProductDetailData {
  product: ProductDetailRecord;
  variants: VariantRow[];
  snapshots: ProductSnapshotRow[];
  evidence: ProductEvidenceRow[];
  projects: ProductProjectRow[];
  savedEntry: SavedEntryRow | null;
}

export type DetailTabKey = "overview" | "why_film" | "specs" | "videos" | "my_work";
export type ChartMetricKey = "price" | "commission" | "sales";

export interface CalculatorDraft {
  baseBaht: string;
  ratePct: string;
  capPolicy: CapPolicy;
  capBaht: string;
  fixedCostBaht: string;
  varCostBaht: string;
}

export const DEFAULT_CALCULATOR_DRAFT: CalculatorDraft = {
  baseBaht: "",
  ratePct: "",
  capPolicy: "none",
  capBaht: "",
  fixedCostBaht: "500",
  varCostBaht: "0",
};

export function syncCalculatorDraftWithVariant(
  prev: CalculatorDraft,
  variant: VariantRow
): CalculatorDraft {
  return {
    ...prev,
    baseBaht: variant.eligibleBaseSatang !== null ? String(variant.eligibleBaseSatang / 100) : "",
    ratePct: variant.commissionBps !== null ? String(variant.commissionBps / 100) : "",
    capPolicy: variant.capPolicy,
    capBaht: variant.capSatang !== null ? String(variant.capSatang / 100) : "",
  };
}

export function buildCommissionInput(
  draft: CalculatorDraft,
  activeVariant: VariantRow | null
): CommissionInput {
  return {
    listPriceSatang: activeVariant?.listPriceSatang ?? null,
    eligibleBaseSatang:
      draft.baseBaht.trim() === "" ? null : Math.round(Number(draft.baseBaht) * 100),
    commissionBps:
      draft.ratePct.trim() === "" ? null : Math.round(Number(draft.ratePct) * 100),
    capPolicy: draft.capPolicy,
    capSatang:
      draft.capBaht.trim() === "" ? null : Math.round(Number(draft.capBaht) * 100),
    fixedCostSatang: Math.round((Number(draft.fixedCostBaht) || 0) * 100),
    variableCostPerOrderSatang: Math.round((Number(draft.varCostBaht) || 0) * 100),
  };
}
