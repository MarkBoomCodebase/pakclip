import type { PlatformId } from "@/lib/config";
import type {
  ComplianceWarning,
  ProductEvidenceItem,
  ScriptDurationSec,
  ScriptTone,
  ShotItem,
  ShotRewriteStyleHint,
} from "@/lib/domain/script-generator";

export type { ShotRewriteStyleHint };

export interface ScriptVersionDto {
  id: string;
  versionNumber: number;
  angleKey: string;
  angleLabel: string;
  generationMode: string;
  coverTitles: string[];
  captionShort: string;
  captionLong: string;
  hashtags: string[];
  voiceoverText: string;
  productAnchorTitle: string;
  complianceWarnings: ComplianceWarning[];
  testQuestions: string[];
  createdAt: string;
  shots: ShotItem[];
}

export interface MediaAssetDto {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  codec: string | null;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  coverTimeSec: number;
  subtitlesBurnedIn: boolean;
  uploadStatus: string;
  uploadStrategy: string;
  previewUrl: string;
}

export interface ProductSnapshotDto {
  title: string;
  shopName: string;
  variantName: string;
  skuId: string;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  stock: number | null;
  canAttach: string;
  verifiedAt: string;
}

export interface StudioProjectDto {
  id: string;
  platform: PlatformId;
  accountId: string;
  productPk: string;
  externalProductId: string;
  skuId: string | null;
  selectedSkuId?: string | null;
  source: string;
  importMethod?: string | null;
  title: string;
  tone: ScriptTone;
  durationSec: ScriptDurationSec;
  budgetThb: number;
  fixedCostSatang?: number | null;
  variableCostSatang?: number | null;
  targetOrders?: number | null;
  equipment: string;
  handsOnNotes: string;
  evidence: ProductEvidenceItem[];
  productSnapshot: ProductSnapshotDto;
  priceChangedSinceDraft: boolean;
  priceChangedNotice?: string | null;
  activeScriptVersionId: string | null;
  activeMediaAssetId: string | null;
  stage: string;
  aiAssisted: boolean;
  productAnchorTitle: string;
  version: number;
}

export interface ProjectPayload {
  project: StudioProjectDto;
  versions: ScriptVersionDto[];
  mediaAssets: MediaAssetDto[];
}

export interface StudioStatusBanner {
  type: "info" | "warn" | "ok";
  text: string;
}

export interface PausedUploadState {
  file: File;
  assetId: string;
  nextChunk: number;
  totalChunks: number;
  chunkSize: number;
}

export type StudioExportFormat = "txt" | "csv" | "srt" | "vtt" | "zip";
export type StudioMobileStep = 1 | 2 | 3 | 4;

export type StudioEditsOverride = Partial<{
  shots: ShotItem[];
  captionLong: string;
  captionShort: string;
  anchorTitle: string;
  handsOnNotes: string;
  evidence: ProductEvidenceItem[];
}>;

export interface StudioDraftState {
  tone: ScriptTone;
  durationSec: ScriptDurationSec;
  handsOnNotes: string;
  anchorTitle: string;
  captionShort: string;
  captionLong: string;
  shots: ShotItem[];
  evidence: ProductEvidenceItem[];
  activeVersionId: string;
}
