import type { PlatformId } from "@/lib/config";

export type ScriptTone = "honest" | "demo" | "review" | "faceless";
export type ScriptDurationSec = 15 | 30 | 45 | 60;
export type ShotRewriteStyleHint = "punchier" | "clearer_proof" | "shorter";

export interface ProductEvidenceItem {
  id: string;
  kind: "verified_fact" | "needs_test" | "demo_idea" | "limitation" | "prohibited_claim";
  label: string;
  detail: string;
  sourceRef: string;
  selected?: boolean;
}

export interface BriefInput {
  platform: PlatformId;
  productTitle: string;
  category: string;
  variantName: string;
  skuId: string;
  shopName: string;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  demoShotIdea: string | null;
  tone: ScriptTone;
  durationSec: ScriptDurationSec;
  goal: string;
  audience: string;
  spokenStyle: string;
  budgetThb: number;
  equipment: string;
  handsOnNotes: string;
  evidence: ProductEvidenceItem[];
}

export interface ShotItem {
  id: string;
  shotOrder: number;
  startSec: number;
  endSec: number;
  spokenLine: string;
  visualDirection: string;
  onScreenText: string;
  proofToFilm: string;
  ctaText: string;
  evidenceIds: string[];
  isLocked: boolean;
  priceFlagged: boolean;
}

export interface ShotTemplateDraft {
  spoken: string;
  visual: string;
  onScreen: string;
  proof: string;
  cta?: string;
}

export interface ComplianceWarning {
  code: string;
  severity: "warning" | "error";
  messageTh: string;
  shotOrder?: number;
}

export interface GeneratedAngleBrief {
  angleKey: "problem_solution" | "live_demo_test" | "buyer_qa";
  angleLabel: string;
  hook0to3Sec: string;
  openingVisual: string;
  coverTitles: string[];
  captionShort: string;
  captionLong: string;
  hashtags: string[];
  voiceoverText: string;
  productAnchorTitle: string;
  shots: ShotItem[];
  complianceWarnings: ComplianceWarning[];
  testQuestions: string[];
}

export interface BuildEvidenceParams {
  externalProductId: string;
  title: string;
  shopName: string;
  category: string;
  variantName: string;
  skuId: string;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  stock: number | null;
  demoShotIdea: string | null;
  source: string;
  observedAt: string;
}

export interface BuildBriefTxtParams {
  projectTitle: string;
  platformLabel: string;
  accountName: string;
  externalProductId: string;
  skuId: string;
  shopName: string;
  source: string;
  anchorTitle: string;
  coverTitles: string[];
  captionShort: string;
  captionLong: string;
  hashtags: string[];
  shots: ShotItem[];
  manualSteps: string[];
}
