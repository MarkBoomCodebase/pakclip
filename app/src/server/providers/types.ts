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

export interface CatalogSearchParams {
  workspaceId: string;
  platform: PlatformId;
  accountId?: string;
  source?: string;
  query?: string;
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
  sortBy?: "est_commission_desc" | "commission_pct_desc" | "price_asc" | "price_desc" | "video_sales_desc" | "growth_desc" | "updated_desc";
  cursor?: string;
  limit?: number;
}

export interface CatalogProductSummary {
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
  growth7dBps: number | null;
  promotingCreatorsCount: number | null;
  minPriceSatang: number | null;
  maxPriceSatang: number | null;
  maxCommissionBps: number | null;
  maxEstCommissionSatang: number | null;
  totalStock: number | null;
  attachStatus: "yes" | "no" | "unknown";
  demoShotIdea: string | null;
  observedAt: string;
  dataAsOf: string;
  variants: Array<{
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
  }>;
}

export interface CatalogSearchResult {
  items: CatalogProductSummary[];
  totalCount: number;
  nextCursor: string | null;
  scopeLabelTh: string;
  isPartialPageFilter: boolean;
  queryPlanSummary?: string;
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
  simulateBehavior?: "normal_verified" | "timeout_unknown" | "posted_cart_unverified" | "posted_cart_mismatch";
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
