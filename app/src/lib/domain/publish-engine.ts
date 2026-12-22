import crypto from "node:crypto";
import type { PlatformId } from "@/lib/config";
import { validateProductAnchorTitle } from "@/lib/domain/script-generator";

export type PublicationStatus =
  | "LOCAL_DRAFT"
  | "UPLOADING"
  | "PROCESSING"
  | "NEEDS_REVIEW"
  | "READY"
  | "SUBMITTING"
  | "UNKNOWN"
  | "PUBLISHED"
  | "FAILED"
  | "MANUAL_HANDOFF";

export type CartVerificationStatus = "UNVERIFIED" | "VERIFIED" | "MISMATCH" | "REJECTED";

const STATUS_RANK: Record<PublicationStatus, number> = {
  LOCAL_DRAFT: 10,
  UPLOADING: 20,
  PROCESSING: 30,
  NEEDS_REVIEW: 40,
  READY: 50,
  SUBMITTING: 60,
  UNKNOWN: 70,
  MANUAL_HANDOFF: 75,
  FAILED: 80,
  PUBLISHED: 100,
};

export function computeApprovalPayloadHash(input: {
  platform: PlatformId;
  connectionId: string;
  accountId: string;
  externalProductId: string;
  skuId: string | null;
  productAnchorTitle: string;
  captionFinal: string;
  mediaAssetId: string | null;
  mediaChecksum: string | null;
  coverAssetId: string | null;
  scheduledAt: string | null;
  aiDisclosureConfirmed: boolean;
  aigcLabel: string | null;
}): string {
  const canonical = JSON.stringify({
    platform: input.platform,
    connectionId: input.connectionId,
    accountId: input.accountId,
    externalProductId: input.externalProductId,
    skuId: input.skuId ?? "",
    productAnchorTitle: input.productAnchorTitle.trim(),
    captionFinal: input.captionFinal.trim(),
    mediaAssetId: input.mediaAssetId ?? "",
    mediaChecksum: input.mediaChecksum ?? "",
    coverAssetId: input.coverAssetId ?? "",
    scheduledAt: input.scheduledAt ?? "",
    aiDisclosureConfirmed: input.aiDisclosureConfirmed,
    aigcLabel: input.aigcLabel ?? "",
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function computePublishIdempotencyKey(input: {
  workspaceId: string;
  platform: PlatformId;
  accountId: string;
  projectId: string;
  mediaAssetId: string;
  approvalPayloadHash: string;
}): string {
  const raw = [
    input.workspaceId,
    input.platform,
    input.accountId,
    input.projectId,
    input.mediaAssetId,
    input.approvalPayloadHash,
  ].join("|");
  return `pub_${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
}

/**
 * Monotonic publication state transition guard.
 * Prevents out-of-order or duplicate webhooks from regressing status backward (Test Case #14).
 */
export function resolveMonotonicPublicationStatus(
  current: PublicationStatus,
  incoming: PublicationStatus
): { next: PublicationStatus; ignored: boolean; reason: string } {
  if (current === "PUBLISHED" && incoming !== "PUBLISHED") {
    return {
      next: current,
      ignored: true,
      reason: "สถานะ PUBLISHED เป็นสถานะปลายทางแล้ว ไม่อนุญาตให้ถอยกลับจากเหตุการณ์เก่า",
    };
  }
  if (STATUS_RANK[incoming] < STATUS_RANK[current] && current !== "UNKNOWN" && current !== "FAILED") {
    return {
      next: current,
      ignored: true,
      reason: `ละเว้นเหตุการณ์ผิดลำดับ (${incoming} ต่ำกว่าสถานะปัจจุบัน ${current})`,
    };
  }
  return {
    next: incoming,
    ignored: false,
    reason: `อัปเดตสถานะจาก ${current} → ${incoming}`,
  };
}

/**
 * Evaluates independent cart verification status based strictly on API evidence (Test Case #14).
 * Never marks VERIFIED unless externalPostId exists AND expectedProductId matches verifiedProductIds.
 */
export function evaluateCartVerification(params: {
  externalPostId: string | null;
  expectedProductId: string;
  verifiedProductIds: string[] | null;
  cartRejectedByPlatform?: boolean;
}): { cartStatus: CartVerificationStatus; reasonTh: string } {
  if (params.cartRejectedByPlatform) {
    return {
      cartStatus: "REJECTED",
      reasonTh: "แพลตฟอร์มปฏิเสธการแนบสินค้าในคลิปนี้ กรุณาตรวจนโยบายและสิทธิ์สินค้า",
    };
  }
  if (!params.externalPostId) {
    return {
      cartStatus: "UNVERIFIED",
      reasonTh: "ยังไม่พบรหัสคลิปจากแพลตฟอร์ม จึงยังยืนยันการปักตะกร้าไม่ได้",
    };
  }
  if (!params.verifiedProductIds || params.verifiedProductIds.length === 0) {
    return {
      cartStatus: "UNVERIFIED",
      reasonTh: "พบคลิปแล้วแต่ยังไม่มีหลักฐานรหัสสินค้าที่ผูกในตะกร้า (โพสต์แล้ว รอตรวจตะกร้า)",
    };
  }
  if (params.verifiedProductIds.includes(params.expectedProductId)) {
    return {
      cartStatus: "VERIFIED",
      reasonTh: `ยืนยันรหัสสินค้า ${params.expectedProductId} ตรงกับรายการที่ผูกในคลิป ${params.externalPostId}`,
    };
  }
  return {
    cartStatus: "MISMATCH",
    reasonTh: `รหัสสินค้าในคลิป (${params.verifiedProductIds.join(", ")}) ไม่ตรงกับสินค้าในงาน (${params.expectedProductId})`,
  };
}

export interface PrePublishValidationInput {
  platform: PlatformId;
  source: string;
  connectionStatus: string;
  accountRole: string;
  externalAccountId: string;
  canPublishCapability: boolean;
  canAttachCapability: boolean;
  productStock: number | null;
  productCanAttach: "yes" | "no" | "unknown";
  isAuctionOnly: boolean;
  priceChangedSinceDraft: boolean;
  priceDiffSummaryTh?: string;
  productAnchorTitle: string;
  captionFinal: string;
  hasActualVideoFile: boolean;
  videoSizeBytes: number | null;
  videoDurationSec: number | null;
  subtitlesPreviewOnly: boolean;
  aiAssisted: boolean;
  aiDisclosureConfirmed: boolean;
  aigcLabel: string | null;
  productMatchConfirmed: boolean;
  mediaRightsConfirmed: boolean;
}

export interface PrePublishCheckItem {
  key: string;
  labelTh: string;
  passed: boolean;
  blocking: boolean;
  detailTh: string;
}

export interface PrePublishValidationResult {
  canSubmitApi: boolean;
  recommendedAction:
    | "connect_account"
    | "request_permissions"
    | "fix_before_publish"
    | "manual_handoff"
    | "confirm_publish_with_product";
  primaryButtonLabelTh: string;
  checks: PrePublishCheckItem[];
}

const SHOPEE_OFF_PLATFORM_REGEX = /(ทักไลน์|แอดไลน์|line\s*@|ซื้อนอกแอป|ลิงก์หน้าโปรไฟล์|ไปซื้อที่\s*tiktok)/i;

export function runPrePublishValidation(
  input: PrePublishValidationInput
): PrePublishValidationResult {
  const checks: PrePublishCheckItem[] = [];

  // 1. Account connection & role check
  const accountOk = input.connectionStatus === "active" || input.connectionStatus === "partial";
  checks.push({
    key: "account_connection",
    labelTh: "การเชื่อมต่อบัญชีปลายทาง",
    passed: accountOk,
    blocking: true,
    detailTh: accountOk
      ? `เชื่อมบัญชี ${input.externalAccountId} (${input.accountRole}) แล้ว`
      : `สถานะบัญชีคือ ${input.connectionStatus} ต้องเชื่อมต่อหรือต่ออายุสิทธิ์ก่อน`,
  });

  // 2. Shopee user_id auth check (must NOT use seller/shop_id for Shopee Video Affiliate)
  if (input.platform === "shopee") {
    const validShopeeAuth = input.accountRole !== "seller" && !input.externalAccountId.startsWith("shop_");
    checks.push({
      key: "shopee_user_auth",
      labelTh: "สิทธิ์บัญชี Shopee Video (auth_type=user / user_id)",
      passed: validShopeeAuth,
      blocking: true,
      detailTh: validShopeeAuth
        ? `ใช้สิทธิ์ผู้ใช้ ${input.externalAccountId} แยกจาก shop_id ถูกต้อง`
        : "ห้ามใช้สิทธิ์ Seller หรือ shop_id แทน user_id สำหรับ Shopee Video Affiliate",
    });
  }

  // 3. Stock & Attachability
  const stockOk = input.productStock !== null && input.productStock > 0;
  checks.push({
    key: "product_stock",
    labelTh: "สต๊อกสินค้าพร้อมขาย",
    passed: stockOk,
    blocking: true,
    detailTh:
      input.productStock === 0
        ? "สินค้าหมดสต๊อก (0 ชิ้น) — ระงับการส่งจนกว่าจะเติมสต๊อกหรือเปลี่ยนรุ่น"
        : input.productStock === null
          ? "ยังไม่ทราบสต๊อกคงเหลือ กรุณาตรวจซ้ำจากต้นทาง"
          : `คงเหลือ ${input.productStock} ชิ้น`,
  });

  const attachOk = input.productCanAttach === "yes" && !input.isAuctionOnly;
  checks.push({
    key: "product_attachable",
    labelTh: "สิทธิ์แนบตะกร้าของสินค้า",
    passed: attachOk,
    blocking: true,
    detailTh: input.isAuctionOnly
      ? "ห้ามแนบสินค้าที่ขายแบบประมูลอย่างเดียว"
      : input.productCanAttach === "yes"
        ? "สินค้ารองรับการแนบตะกร้า"
        : "สินค้านี้ยังไม่ได้รับยืนยันว่าสามารถแนบตะกร้าได้",
  });

  // 4. Price/Terms drift check (Test Case #11)
  checks.push({
    key: "price_freshness",
    labelTh: "ความตรงกันของราคาและเงื่อนไขหลังทำบท",
    passed: !input.priceChangedSinceDraft,
    blocking: true,
    detailTh: input.priceChangedSinceDraft
      ? input.priceDiffSummaryTh || "ราคาหรือคอมมิชชันเปลี่ยนหลังสร้างบท ต้องแก้บรรทัดที่กระทบและตรวจยืนยันใหม่"
      : "ราคาและคอมมิชชันตรงกับตอนสร้างบรีฟ",
  });

  // 5. Anchor Title & Platform CTA rules
  const anchorWarnings = validateProductAnchorTitle(input.productAnchorTitle, input.platform);
  const anchorOk = anchorWarnings.filter((w) => w.severity === "error").length === 0;
  checks.push({
    key: "anchor_title",
    labelTh: "ชื่อป้ายตะกร้า (Product Anchor)",
    passed: anchorOk,
    blocking: true,
    detailTh: anchorOk
      ? `ผ่านข้อกำหนด (${input.productAnchorTitle})`
      : anchorWarnings.map((w) => w.messageTh).join(" / "),
  });

  if (input.platform === "shopee") {
    const offPlatform = SHOPEE_OFF_PLATFORM_REGEX.test(input.captionFinal);
    checks.push({
      key: "shopee_no_external_cta",
      labelTh: "ไม่มี CTA ชวนออกนอก Shopee",
      passed: !offPlatform,
      blocking: true,
      detailTh: offPlatform
        ? "พบข้อความชวนออกนอกแอป Shopee ในแคปชัน กรุณาแก้ไขก่อนโพสต์"
        : "แคปชันไม่พบลิงก์หรือ CTA ชวนออกนอกแอป",
    });
  }

  // 6. Video file & subtitle burn-in honesty (Test Case #09)
  const videoOk = input.hasActualVideoFile && !input.subtitlesPreviewOnly;
  const uploadPathNote =
    input.videoSizeBytes && input.videoSizeBytes > 10 * 1024 * 1024
      ? " (ไฟล์ >10 MB จะใช้ Large File / Chunked Upload ตามคู่มือ ห้ามตัดขนาดไฟล์)"
      : "";
  checks.push({
    key: "actual_video_file",
    labelTh: "ไฟล์วิดีโอจริงและซับไตเติล",
    passed: videoOk,
    blocking: true,
    detailTh: !input.hasActualVideoFile
      ? "ยังไม่ได้อัปโหลดไฟล์วิดีโอจริงใน Studio"
      : input.subtitlesPreviewOnly
        ? "พบซับไตเติลที่แสดงเฉพาะในพรีวิวแต่ยังไม่ได้เรนเดอร์ลงไฟล์จริง กรุณาปิดซับทับหรืออัปโหลดไฟล์เรนเดอร์เสร็จ"
        : `พร้อมส่งไฟล์วิดีโอจริง${uploadPathNote}`,
  });

  // 7. AI Disclosure & Shopee Announcement 1554 (Test Case #12)
  const aiOk = !input.aiAssisted || (input.aiDisclosureConfirmed && (input.platform !== "shopee" || Boolean(input.aigcLabel)));
  checks.push({
    key: "ai_disclosure",
    labelTh:
      input.platform === "shopee"
        ? "ยืนยันป้าย AI (aigc_label ตามประกาศ 1554)"
        : "ยืนยันป้าย AI (is_ai_generated)",
    passed: aiOk,
    blocking: true,
    detailTh: aiOk
      ? input.aiAssisted
        ? `ยืนยันการเปิดเผยการใช้ AI แล้ว (${input.aigcLabel || "is_ai_generated=true"})`
        : "ไม่ได้ใช้ AI สร้างเนื้อหา (หรือผู้ใช้ยืนยันแล้ว)"
      : "งานนี้มีการใช้ AI ช่วย กรุณาติ๊กยืนยันการเปิดเผยและเลือกป้าย AI ตามความจริง",
  });

  // 8. Creator attestations
  checks.push({
    key: "creator_attestation",
    labelTh: "ยืนยันสินค้าในคลิปตรงกับรายการและมีสิทธิ์สื่อ/เพลง",
    passed: input.productMatchConfirmed && input.mediaRightsConfirmed,
    blocking: true,
    detailTh:
      input.productMatchConfirmed && input.mediaRightsConfirmed
        ? "ผู้สร้างคอนเทนต์ยืนยันความตรงกันของสินค้าและสิทธิ์สื่อแล้ว"
        : "กรุณาติ๊กยืนยันว่าสินค้าในคลิปตรงรุ่นและมีสิทธิ์ใช้ภาพ/เสียงถูกต้อง",
  });

  // Determine exact single contextual primary CTA per Section 03 S06
  if (!accountOk) {
    return {
      canSubmitApi: false,
      recommendedAction: "connect_account",
      primaryButtonLabelTh: "เชื่อมบัญชี",
      checks,
    };
  }

  const contentBlockingFail = checks.some((c) => c.blocking && !c.passed);

  // If account lacks publish/attach permission (Test Case #10)
  if (!input.canPublishCapability || !input.canAttachCapability) {
    if (contentBlockingFail) {
      return {
        canSubmitApi: false,
        recommendedAction: "fix_before_publish",
        primaryButtonLabelTh: "แก้ไขก่อนโพสต์",
        checks,
      };
    }
    return {
      canSubmitApi: false,
      recommendedAction: "manual_handoff",
      primaryButtonLabelTh: "ส่งไปลงเอง",
      checks,
    };
  }

  if (contentBlockingFail) {
    return {
      canSubmitApi: false,
      recommendedAction: "fix_before_publish",
      primaryButtonLabelTh: "แก้ไขก่อนโพสต์",
      checks,
    };
  }

  // Demo source cannot be submitted to real external live API (Sandbox/Mock only)
  if (input.source === "DEMO") {
    return {
      canSubmitApi: true,
      recommendedAction: "confirm_publish_with_product",
      primaryButtonLabelTh: "ยืนยันโพสต์พร้อมสินค้า (โหมดทดสอบ Sandbox)",
      checks,
    };
  }

  return {
    canSubmitApi: true,
    recommendedAction: "confirm_publish_with_product",
    primaryButtonLabelTh: "ยืนยันโพสต์พร้อมสินค้า",
    checks,
  };
}
