import type { PlatformId } from "@/lib/config";
import { TikTokShopCreatorAdapter } from "@/server/providers/tiktok-shop-adapter";
import { ShopeeVideoAndAffiliateAdapter } from "@/server/providers/shopee-adapter";

export {
  assertMediaUploadPolicy,
  checkConnectionCapability,
  checkConnectionReadiness,
  isLiveExternalPublishAllowed,
  type CapabilityCheckResult,
  type ConnectionReadinessResult,
} from "@/server/providers/capability";
export {
  D1_MAX_IN_PARAMS,
  loadVariantsByProductIds,
  resolveCatalogProductInput,
  searchLocalCatalog,
  verifyLocalProductFreshness,
  type ProductFreshnessResult,
  type WorkspaceCatalogResolution,
} from "@/server/providers/catalog-query";
export { TikTokShopCreatorAdapter } from "@/server/providers/tiktok-shop-adapter";
export { ShopeeVideoAndAffiliateAdapter } from "@/server/providers/shopee-adapter";

export function getPlatformAdapter(platform: PlatformId) {
  return platform === "tiktok_shop"
    ? new TikTokShopCreatorAdapter()
    : new ShopeeVideoAndAffiliateAdapter();
}
