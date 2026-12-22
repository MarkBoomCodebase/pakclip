export interface ConnectionItem {
  id: string;
  platform: string;
  accountDisplayName: string;
  externalAccountId: string;
  accountRole: string;
  mode: string;
  status: string;
  statusReasonTh: string | null;
}

export interface FreshnessSnapshot {
  verifiedAt: string;
  priceChangedSinceDraft: boolean;
  diffSummaryTh: string;
  currentPriceSatang: number | null;
  currentCommissionBps: number | null;
  currentStock: number | null;
  currentCanAttach: string;
}

export interface CapabilityCheck {
  allowed: boolean;
  status: string;
  reasonTh: string;
  remediationTh: string;
}

export type RecommendedPublishAction =
  | "connect_account"
  | "request_permissions"
  | "fix_before_publish"
  | "manual_handoff"
  | "confirm_publish_with_product";

export interface ValidationCheckItem {
  key: string;
  labelTh: string;
  passed: boolean;
  blocking: boolean;
  detailTh: string;
}

export interface ValidationPayload {
  connection: ConnectionItem;
  freshness: FreshnessSnapshot;
  capabilities: {
    videoPublish: CapabilityCheck;
    productAttach: CapabilityCheck;
  };
  attachGranularityNoteTh: string;
  approvalPayloadHash: string;
  validation: {
    canSubmitApi: boolean;
    recommendedAction: RecommendedPublishAction;
    primaryButtonLabelTh: string;
    checks: ValidationCheckItem[];
  };
}

export interface PublicationJobRow {
  id: string;
  publication_status: string;
  cart_status: string;
  cart_attach_granularity: string;
  external_task_id: string | null;
  external_post_id: string | null;
  external_post_url: string | null;
  verified_product_ids_json: string | null;
  user_reported_post_url: string | null;
  user_reported_at: string | null;
  error_message_th: string | null;
  idempotency_key: string;
  updated_at: string;
}

export interface PublishProductSnapshot {
  title: string;
  shopName: string;
  variantName: string;
  skuId: string;
  listPriceSatang: number | null;
}

export interface PublishProjectDto {
  id: string;
  source: string;
  externalProductId: string;
  activeScriptVersionId?: string | null;
  productAnchorTitle?: string;
  aiAssisted?: boolean;
  productSnapshot: PublishProductSnapshot;
}

export type SimulateBehavior =
  | "normal_verified"
  | "timeout_unknown"
  | "posted_cart_unverified"
  | "posted_cart_mismatch";

export interface PublishFeedback {
  type: "ok" | "warn" | "err";
  text: string;
}

export interface PublishAttestationState {
  aiAssisted: boolean;
  aiDisclosureConfirmed: boolean;
  aigcLabel: string;
  productMatchConfirmed: boolean;
  mediaRightsConfirmed: boolean;
}
