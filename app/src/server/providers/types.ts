import type { PlatformId } from "@/lib/config";
import type { CapPolicy } from "@/lib/domain/commission";

export type CapabilityName =
  | "catalog_search"
  | "showcase_read"
  | "media_upload"
  | "product_attach"
  | "video_publish"
  | "status_read"
  | "performance_read"
  | "ai_assist"
  | "export_pack";

export type ProviderKey =
  | "demo"
  | "manual_import"
  | "tiktok_shop_creator"
  | "shopee_affiliate"
  | "shopee_video";

export interface FieldProvenanceDTO {
  sourceMethod: string;
  rawText?: string;
  confidence?: number;
  userEdited?: boolean;
  confirmed?: boolean;
  observedAt?: string;
}

export type ProvenanceMapDTO = Record<string, FieldProvenanceDTO>;

export interface CatalogSearchParams {
  workspaceId: string;
  platform: PlatformId;
  accountId?: string;
  /** When true and accountId is omitted, scope strictly to the workspace's active account. */
  defaultToActiveAccount?: boolean;
  source?: string;
  importMethod?: string;
  query?: string;
  skuQuery?: string;
  category?: string;
  minPriceSatang?: number;
  maxPriceSatang?: number;
  minCommissionBps?: number;
  maxCommissionBps?: number;
  minCommissionSatang?: number;
  inStockOnly?: boolean;
  attachableOnly?: boolean;
  freeSampleOnly?: boolean;
  preset?: "demo_3s" | "faceless" | "high_commission" | "budget_500" | "has_sample";
  sortBy?:
    | "est_commission_desc"
    | "commission_pct_desc"
    | "price_asc"
    | "price_desc"
    | "video_sales_desc"
    | "growth_desc"
    | "updated_desc";
  cursor?: string;
  limit?: number;
}

export interface CatalogVariantDTO {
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
  provenance?: ProvenanceMapDTO | null;
  observedAt?: string | null;
  isProductLevel?: boolean;
  estimatedCommissionSatang?: number | null;
}

export interface CatalogProductSummary {
  id: string;
  externalProductId: string;
  platform: PlatformId;
  accountId: string;
  source: string;
  importMethod?: string | null;
  shopId: string;
  shopName: string;
  title: string;
  categoryL1: string;
  categoryL2: string | null;
  imageRights: string;
  imageMediaId?: string | null;
  imageUrl?: string | null;
  imageRightsNote?: string | null;
  sourceUrl?: string | null;
  affiliateUrl?: string | null;
  canonicalUrl?: string | null;
  provenance?: ProvenanceMapDTO | null;
  rating: number | null;
  reviewCount: number | null;
  salesCountText?: string | null;
  freeSampleAvailable: boolean | null;
  listedAt: string | null;
  videoSales7d: number | null;
  liveSales7d: number | null;
  otherSales7d: number | null;
  growth7dBps: number | null;
  promotingCreatorsCount: number | null;
  minPriceSatang: number | null;
  maxPriceSatang: number | null;
  maxCommissionBps: number | null;
  minCommissionSatang?: number | null;
  maxCommissionSatang?: number | null;
  maxEstCommissionSatang: number | null;
  totalStock: number | null;
  attachStatus: "yes" | "no" | "unknown";
  demoShotIdea: string | null;
  observedAt: string;
  dataAsOf: string;
  matchedVariantId?: string | null;
  hasMultipleSkus?: boolean;
  variants: CatalogVariantDTO[];
}

export type CatalogProductDTO = CatalogProductSummary;

export interface CatalogSearchResult {
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  scopeLabelTh: string;
  isPartialPageFilter: boolean;
  activeAccountId?: string | null;
  queryPlanSummary?: string;
}

export interface ImportBatchDTO {
  id: string;
  workspaceId: string;
  accountId: string;
  platform: PlatformId;
  importMethod: string;
  fileName: string | null;
  revisionHash: string;
  totalRows: number;
  addedProducts: number;
  updatedProducts: number;
  addedSkus: number;
  updatedSkus: number;
  skippedIdentical: number;
  failedRows: number;
  status: string;
  errorSummary: unknown | null;
  observedAt: string | null;
  createdAt: string;
}

export interface ImportDraftDTO {
  id: string;
  workspaceId: string;
  accountId: string;
  platform: PlatformId;
  title: string | null;
  revision: string;
  status: string;
  payload: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface ImportMappingPresetDTO {
  id: string;
  workspaceId: string;
  platform: PlatformId;
  name: string;
  mapping: Record<string, string>;
  unitMode: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductPriceHistoryDTO {
  id: string;
  workspaceId: string;
  productPk: string;
  variantPk: string | null;
  batchId: string | null;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  importMethod: string;
  observedAt: string | null;
  createdAt: string;
}

export interface CalculatorScenarioDTO {
  id: string;
  workspaceId: string;
  accountId: string;
  productPk: string;
  variantPk: string | null;
  name: string;
  inputs: Record<string, unknown>;
  assumptions: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MediaUploadResult {
  externalFileId: string;
  uploadStrategy: "direct" | "chunked_large";
  requestId: string;
  providerKey: ProviderKey;
}

export interface PublishSubmissionRequest {
  workspaceId: string;
  platform: PlatformId;
  connectionId: string;
  accountId: string;
  externalProductId: string;
  skuId: string | null;
  productAnchorTitle: string;
  captionFinal: string;
  externalFileId: string;
  aiAssisted: boolean;
  aigcLabel: string | null;
  idempotencyKey: string;
  simulateBehavior?:
    | "normal_verified"
    | "timeout_unknown"
    | "posted_cart_unverified"
    | "posted_cart_mismatch";
}

export interface PublishSubmissionResult {
  outcome: "published" | "timeout_unknown" | "failed";
  externalTaskId: string;
  externalPostId: string | null;
  externalPostUrl: string | null;
  externalRequestId: string;
  verifiedProductIds: string[] | null;
  attachGranularity: "product_only" | "sku_level" | "unknown";
  messageTh: string;
}

export interface CatalogProvider {
  readonly providerKey: ProviderKey;
  readonly platform: PlatformId;
  searchProducts(params: CatalogSearchParams): Promise<CatalogSearchResult>;
  verifyProductFreshness(
    workspaceId: string,
    externalProductId: string,
    skuId?: string | null
  ): Promise<{
    found: boolean;
    listPriceSatang: number | null;
    eligibleBaseSatang: number | null;
    commissionBps: number | null;
    stock: number | null;
    canAttach: "yes" | "no" | "unknown";
    observedAt: string;
  }>;
}

export interface MediaProvider {
  readonly providerKey: ProviderKey;
  readonly platform: PlatformId;
  uploadVideo(params: {
    sizeBytes: number;
    sha256: string;
    filename: string;
    mode: "DEMO" | "SANDBOX" | "LIVE";
  }): Promise<MediaUploadResult>;
}

export interface Publisher {
  readonly providerKey: ProviderKey;
  readonly platform: PlatformId;
  runPrecheck?(params: {
    externalFileId: string;
    externalProductId: string;
  }): Promise<{ passed: boolean; reasonsTh: string[]; requestId: string }>;
  publishShoppableVideo(req: PublishSubmissionRequest): Promise<PublishSubmissionResult>;
  reconcilePublication(params: {
    externalTaskId: string;
    externalPostId: string | null;
    expectedProductId: string;
  }): Promise<{
    found: boolean;
    published: boolean;
    externalPostId: string | null;
    externalPostUrl: string | null;
    verifiedProductIds: string[] | null;
    requestId: string;
  }>;
}

export interface PerformanceProvider {
  readonly providerKey: ProviderKey;
  readonly platform: PlatformId;
  supportsDirectApi: boolean;
  delayNoteTh: string;
}
