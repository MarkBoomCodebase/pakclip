import crypto from "node:crypto";
import { assertMediaUploadPolicy } from "@/server/providers/capability";
import {
  searchLocalCatalog,
  verifyLocalProductFreshness,
} from "@/server/providers/catalog-query";
import type {
  CatalogProvider,
  CatalogSearchParams,
  CatalogSearchResult,
  MediaProvider,
  MediaUploadResult,
  Publisher,
  PublishSubmissionRequest,
  PublishSubmissionResult,
} from "@/server/providers/types";

export class TikTokShopCreatorAdapter implements CatalogProvider, MediaProvider, Publisher {
  readonly providerKey = "tiktok_shop_creator" as const;
  readonly platform = "tiktok_shop" as const;

  async searchProducts(params: CatalogSearchParams): Promise<CatalogSearchResult> {
    return searchLocalCatalog({ ...params, platform: "tiktok_shop" });
  }

  async verifyProductFreshness(
    workspaceId: string,
    externalProductId: string,
    skuId?: string | null
  ) {
    return verifyLocalProductFreshness(workspaceId, "tiktok_shop", externalProductId, skuId);
  }

  async uploadVideo(params: {
    sizeBytes: number;
    sha256: string;
    filename: string;
    mode: "DEMO" | "SANDBOX" | "LIVE";
  }): Promise<MediaUploadResult> {
    assertMediaUploadPolicy(params.mode);
    const uploadStrategy = params.sizeBytes > 10 * 1024 * 1024 ? "chunked_large" : "direct";
    const reqId = `tt_req_${crypto.randomBytes(6).toString("hex")}`;
    return {
      externalFileId: `tt_file_${params.sha256.slice(0, 16)}`,
      uploadStrategy,
      requestId: reqId,
      providerKey: this.providerKey,
    };
  }

  async runPrecheck(params: { externalFileId: string; externalProductId: string }) {
    return {
      passed: Boolean(params.externalFileId && params.externalProductId),
      reasonsTh: [],
      requestId: `tt_pre_${crypto.randomBytes(6).toString("hex")}`,
    };
  }

  async publishShoppableVideo(req: PublishSubmissionRequest): Promise<PublishSubmissionResult> {
    const requestId = `tt_pub_${crypto.randomBytes(6).toString("hex")}`;
    const taskId = `tt_task_${req.idempotencyKey.slice(-10)}`;

    if (req.simulateBehavior === "timeout_unknown") {
      return {
        outcome: "timeout_unknown",
        externalTaskId: taskId,
        externalPostId: null,
        externalPostUrl: null,
        externalRequestId: requestId,
        verifiedProductIds: null,
        attachGranularity: "product_only",
        messageTh:
          "คำขอหมดเวลา (Timeout) หลังส่งไปยัง TikTok Shop — เข้าสถานะ UNKNOWN ห้ามส่งซ้ำอัตโนมัติ กรุณากดตรวจสอบผลเดิมก่อน",
      };
    }

    const postId = `tt_vid_${req.idempotencyKey.slice(-12)}`;
    if (req.simulateBehavior === "posted_cart_unverified") {
      return {
        outcome: "published",
        externalTaskId: taskId,
        externalPostId: postId,
        externalPostUrl: `https://www.tiktok.com/@sandbox_creator/video/${postId}`,
        externalRequestId: requestId,
        verifiedProductIds: null,
        attachGranularity: "product_only",
        messageTh: "โพสต์คลิป Sandbox สำเร็จแล้ว แต่ยังไม่ได้รับหลักฐานยืนยันรหัสสินค้าในตะกร้า",
      };
    }

    if (req.simulateBehavior === "posted_cart_mismatch") {
      return {
        outcome: "published",
        externalTaskId: taskId,
        externalPostId: postId,
        externalPostUrl: `https://www.tiktok.com/@sandbox_creator/video/${postId}`,
        externalRequestId: requestId,
        verifiedProductIds: ["9999999999999999999"],
        attachGranularity: "product_only",
        messageTh: "พบคลิปแล้วแต่รหัสสินค้าที่แนบไม่ตรงกับงานนี้ (MISMATCH)",
      };
    }

    return {
      outcome: "published",
      externalTaskId: taskId,
      externalPostId: postId,
      externalPostUrl: `https://www.tiktok.com/@sandbox_creator/video/${postId}`,
      externalRequestId: requestId,
      verifiedProductIds: [req.externalProductId],
      attachGranularity: "product_only",
      messageTh: `โพสต์ทดสอบ Sandbox สำเร็จ (รหัสคลิป ${postId}) และยืนยันการแนบระดับสินค้า (product_id=${req.externalProductId})`,
    };
  }

  async reconcilePublication(params: {
    externalTaskId: string;
    externalPostId: string | null;
    expectedProductId: string;
  }) {
    const resolvedPostId =
      params.externalPostId || `tt_vid_rec_${params.externalTaskId.slice(-8)}`;
    return {
      found: true,
      published: true,
      externalPostId: resolvedPostId,
      externalPostUrl: `https://www.tiktok.com/@sandbox_creator/video/${resolvedPostId}`,
      verifiedProductIds: [params.expectedProductId],
      requestId: `tt_rec_${crypto.randomBytes(6).toString("hex")}`,
    };
  }
}
