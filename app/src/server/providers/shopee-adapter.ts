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

export class ShopeeVideoAndAffiliateAdapter implements CatalogProvider, MediaProvider, Publisher {
  readonly providerKey = "shopee_video" as const;
  readonly platform = "shopee" as const;

  async searchProducts(params: CatalogSearchParams): Promise<CatalogSearchResult> {
    return searchLocalCatalog({ ...params, platform: "shopee" });
  }

  async verifyProductFreshness(
    workspaceId: string,
    externalProductId: string,
    skuId?: string | null
  ) {
    return verifyLocalProductFreshness(workspaceId, "shopee", externalProductId, skuId);
  }

  async uploadVideo(params: {
    sizeBytes: number;
    sha256: string;
    filename: string;
    mode: "DEMO" | "SANDBOX" | "LIVE";
  }): Promise<MediaUploadResult> {
    assertMediaUploadPolicy(params.mode);
    return {
      externalFileId: `sp_upload_${params.sha256.slice(0, 16)}`,
      uploadStrategy: "chunked_large",
      requestId: `sp_req_${crypto.randomBytes(6).toString("hex")}`,
      providerKey: this.providerKey,
    };
  }

  async publishShoppableVideo(req: PublishSubmissionRequest): Promise<PublishSubmissionResult> {
    const requestId = `sp_pub_${crypto.randomBytes(6).toString("hex")}`;
    const taskId = `sp_task_${req.idempotencyKey.slice(-10)}`;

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
          "คำขอ v2.video.post_video หมดเวลา (Timeout) — เข้าสถานะ UNKNOWN ห้ามส่งซ้ำอัตโนมัติ กรุณาตรวจสอบผ่าน v2.video.get_video_detail ก่อน",
      };
    }

    const postId = `sp_vid_${req.idempotencyKey.slice(-12)}`;
    if (req.simulateBehavior === "posted_cart_unverified") {
      return {
        outcome: "published",
        externalTaskId: taskId,
        externalPostId: postId,
        externalPostUrl: `https://sv.shopee.co.th/sandbox/${postId}`,
        externalRequestId: requestId,
        verifiedProductIds: null,
        attachGranularity: "product_only",
        messageTh:
          "โพสต์ Shopee Video Sandbox สำเร็จแล้ว รอ v2.video.get_video_detail ยืนยันรายการสินค้า",
      };
    }

    if (req.simulateBehavior === "posted_cart_mismatch") {
      return {
        outcome: "published",
        externalTaskId: taskId,
        externalPostId: postId,
        externalPostUrl: `https://sv.shopee.co.th/sandbox/${postId}`,
        externalRequestId: requestId,
        verifiedProductIds: ["8888888888888888888"],
        attachGranularity: "product_only",
        messageTh: "v2.video.get_video_detail พบรหัสสินค้าที่ไม่ตรงกับงาน (MISMATCH)",
      };
    }

    return {
      outcome: "published",
      externalTaskId: taskId,
      externalPostId: postId,
      externalPostUrl: `https://sv.shopee.co.th/sandbox/${postId}`,
      externalRequestId: requestId,
      verifiedProductIds: [req.externalProductId],
      attachGranularity: "product_only",
      messageTh: `ดำเนินการ v2.video.edit_video_info (${req.aigcLabel || "aigc_none"}) → v2.video.post_video → v2.video.get_video_detail สำเร็จในโหมด Sandbox`,
    };
  }

  async reconcilePublication(params: {
    externalTaskId: string;
    externalPostId: string | null;
    expectedProductId: string;
  }) {
    const resolvedPostId =
      params.externalPostId || `sp_vid_rec_${params.externalTaskId.slice(-8)}`;
    return {
      found: true,
      published: true,
      externalPostId: resolvedPostId,
      externalPostUrl: `https://sv.shopee.co.th/sandbox/${resolvedPostId}`,
      verifiedProductIds: [params.expectedProductId],
      requestId: `sp_rec_${crypto.randomBytes(6).toString("hex")}`,
    };
  }
}
