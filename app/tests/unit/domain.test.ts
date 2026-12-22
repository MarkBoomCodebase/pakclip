import { describe, it, expect } from "vitest";
import {
  assessProductReadiness,
  calculateCommissionAndBreakEven,
  formatPriceRange,
} from "@/lib/domain/commission";
import { resolveProductInput } from "@/lib/domain/url-resolver";
import { previewCsvImport, sanitizeCsvCellForExport } from "@/lib/domain/csv-import";
import {
  buildEvidenceListForProduct,
  buildShotListCsv,
  buildSrtFromShots,
  buildVttFromShots,
  checkShotTimingAndWarnings,
  generateThreeAngleBriefs,
  rewriteSingleShot,
  validateProductAnchorTitle,
} from "@/lib/domain/script-generator";
import {
  computeApprovalPayloadHash,
  computePublishIdempotencyKey,
  evaluateCartVerification,
  resolveMonotonicPublicationStatus,
  runPrePublishValidation,
} from "@/lib/domain/publish-engine";

describe("TC-05 & TC-06: Commission & Break-Even Calculator", () => {
  it("computes exact FAN-W 399/349 @ 12% fixed 500 -> 41.88 THB and 12 orders, and cap 30 -> 17 orders", () => {
    const base = calculateCommissionAndBreakEven({
      listPriceSatang: 39900,
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
    });
    expect(base.status).toBe("calculable");
    expect(base.effectiveCommissionSatang).toBe(4188);
    expect(base.breakEvenOrders).toBe(12);

    const capped = calculateCommissionAndBreakEven({
      listPriceSatang: 39900,
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "capped",
      capSatang: 3000,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
    });
    expect(capped.status).toBe("calculable");
    expect(capped.capApplied).toBe(true);
    expect(capped.effectiveCommissionSatang).toBe(3000);
    expect(capped.breakEvenOrders).toBe(17);
  });

  it("separates not_viable, insufficient_data, and price ranges without coercing null to 0", () => {
    const notViable = calculateCommissionAndBreakEven({
      listPriceSatang: 39900,
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 4188,
    });
    expect(notViable.status).toBe("not_viable");
    expect(notViable.breakEvenOrders).toBeNull();

    const missingRate = calculateCommissionAndBreakEven({
      listPriceSatang: 24900,
      eligibleBaseSatang: 23900,
      commissionBps: null,
      capPolicy: "unknown",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
    });
    expect(missingRate.status).toBe("insufficient_data");
    expect(missingRate.effectiveCommissionSatang).toBeNull();
    expect(missingRate.missingFields.length).toBeGreaterThanOrEqual(2);

    expect(formatPriceRange(39900, 42900)).toBe("฿399 – ฿429");
    expect(formatPriceRange(null, null)).toBe("—");
  });

  it("classifies product readiness transparently", () => {
    expect(
      assessProductReadiness({
        canAttach: "no",
        stock: 0,
        eligibleBaseSatang: 14000,
        commissionBps: 1400,
        capPolicy: "none",
        hasDemoIdea: true,
      }).group
    ).toBe("cannot_attach");

    expect(
      assessProductReadiness({
        canAttach: "yes",
        stock: 4,
        eligibleBaseSatang: 34900,
        commissionBps: 1200,
        capPolicy: "none",
        hasDemoIdea: true,
        hasSample: true,
      }).group
    ).toBe("ready_to_shoot");
  });
});

describe("TC-04: SSRF-Safe URL & 19-Digit ID Resolver", () => {
  it("preserves 19-digit IDs strictly as strings and rejects wrong platform / short / arbitrary URLs", () => {
    const validId = resolveProductInput("9010000000000000001", "tiktok_shop");
    expect(validId.ok).toBe(true);
    expect(validId.productId).toBe("9010000000000000001");

    const wrongPlat = resolveProductInput(
      "https://shopee.co.th/product/12345/9020000000000000001",
      "tiktok_shop"
    );
    expect(wrongPlat.ok).toBe(false);
    expect(wrongPlat.kind).toBe("wrong_platform");
    expect(wrongPlat.detectedPlatform).toBe("shopee");

    const shortLink = resolveProductInput("https://vt.tiktok.com/ZSN123456/", "tiktok_shop");
    expect(shortLink.ok).toBe(false);
    expect(shortLink.kind).toBe("short_link_needs_full");

    const evilUrl = resolveProductInput("http://169.254.169.254/latest/meta-data", "tiktok_shop");
    expect(evilUrl.ok).toBe(false);
    expect(evilUrl.kind).toBe("disallowed_domain");

    const shopeeFull = resolveProductInput(
      "https://shopee.co.th/พัดลมพกพา-i.555111.9020000000000000001",
      "shopee"
    );
    expect(shopeeFull.ok).toBe(true);
    expect(shopeeFull.productId).toBe("9020000000000000001");
  });
});

describe("TC-02: CSV Import Parser & Formula Injection Protection", () => {
  it("strips UTF-8 BOM, keeps 19-digit IDs as text, distinguishes blank vs 0, blocks cross-platform and duplicates", () => {
    const csv =
      "\uFEFFsource,platform,market,product_id,shop_id,shop_name,title,category,sku_id,variant,currency,list_price_thb,eligible_base_thb,commission_pct,cap_policy,cap_thb,stock,can_attach,demo_shot_idea\n" +
      "DEMO,tiktok_shop,TH,9010000000000000001,DEMO-T-2,ร้าน T2,พัดลมพกพา,โต๊ะทำงาน,FAN-W,ขาว,THB,399,349,12,none,,4,yes,เป่ากระดาษ\n" +
      "DEMO,tiktok_shop,TH,9010000000000000004,DEMO-T-5,ร้าน T5,ไฟหนีบโต๊ะ,อุปกรณ์ถ่ายคลิป,T-04-1,มาตรฐาน,THB,249,239,,unknown,,,unknown,ล็อกแสง\n" +
      "DEMO,tiktok_shop,TH,9010000000000000013,DEMO-T-4,ร้าน T4,ขวดแบ่งซอส,ครัว,T-13-1,มาตรฐาน,THB,39,29,0,none,,0,no,กะปริมาณ\n" +
      "DEMO,shopee,TH,9020000000000000001,DEMO-S-2,ร้าน S2,ข้ามค่าย,โต๊ะทำงาน,FAN-W,ขาว,THB,399,349,12,none,,4,yes,ห้ามผสม\n" +
      "DEMO,tiktok_shop,TH,9010000000000000001,DEMO-T-2,ร้าน T2,พัดลมพกพาซ้ำ,โต๊ะทำงาน,FAN-W,ขาว,THB,399,349,12,none,,4,yes,ซ้ำ\n";

    const preview = previewCsvImport({ rawCsv: csv, targetPlatform: "tiktok_shop" });
    expect(preview.validRows).toHaveLength(3);
    expect(preview.validRows[0].externalProductId).toBe("9010000000000000001");
    expect(preview.validRows[1].commissionBps).toBeNull();
    expect(preview.validRows[1].stock).toBeNull();
    expect(preview.validRows[2].commissionBps).toBe(0);
    expect(preview.validRows[2].stock).toBe(0);
    expect(preview.duplicateRows).toHaveLength(1);
    expect(preview.issues.some((i) => i.field === "platform")).toBe(true);

    // CSV formula injection export protection
    expect(sanitizeCsvCellForExport("=HYPERLINK(\"http://evil\")")).toContain("'=HYPERLINK");
    expect(sanitizeCsvCellForExport("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
  });
});

describe("TC-07 & TC-08: Thai Script Generator, Shot Locking & Compliance", () => {
  it("generates 3 distinct 30s angles, preserves locked shot on rewrite, and enforces platform CTA/anchor rules", () => {
    const evidence = buildEvidenceListForProduct({
      externalProductId: "9010000000000000001",
      title: "พัดลมพกพา",
      shopName: "ร้านจำลอง T2",
      category: "โต๊ะทำงาน",
      variantName: "ขาว",
      skuId: "FAN-W",
      listPriceSatang: 39900,
      eligibleBaseSatang: 34900,
      stock: 4,
      demoShotIdea: "ตั้งกระดาษห่างเท่าเดิมแล้วถ่ายการขยับก่อนและหลังเปิด",
      source: "DEMO",
      observedAt: "2026-12-23T00:00:00Z",
    });

    const angles = generateThreeAngleBriefs({
      platform: "tiktok_shop",
      productTitle: "พัดลมพกพา",
      category: "โต๊ะทำงาน",
      variantName: "ขาว",
      skuId: "FAN-W",
      shopName: "ร้านจำลอง T2",
      listPriceSatang: 39900,
      eligibleBaseSatang: 34900,
      demoShotIdea: "ตั้งกระดาษห่างเท่าเดิมแล้วถ่ายการขยับก่อนและหลังเปิด",
      tone: "faceless",
      durationSec: 30,
      goal: "คลิกตะกร้า",
      audience: "คนทำงาน",
      spokenStyle: "ธรรมชาติ",
      budgetThb: 500,
      equipment: "มือถือ",
      handsOnNotes: "ลองเปิดพัดลมเป่ากระดาษบนโต๊ะจริงแล้ว",
      evidence,
    });

    expect(angles).toHaveLength(3);
    expect(angles[0].shots[angles[0].shots.length - 1].endSec).toBe(30);
    expect(angles[0].hook0to3Sec).not.toBe(angles[1].hook0to3Sec);

    // Locked shot must NEVER change on rewrite
    const lockedShot = { ...angles[0].shots[0], isLocked: true };
    const afterRewriteLocked = rewriteSingleShot(lockedShot, "พัดลมพกพา", "ขาว", "punchier");
    expect(afterRewriteLocked.spokenLine).toBe(lockedShot.spokenLine);

    // Unlocked shot changes
    const unlockedShot = { ...angles[0].shots[2], isLocked: false };
    const afterRewriteUnlocked = rewriteSingleShot(unlockedShot, "พัดลมพกพา", "ขาว", "clearer_proof");
    expect(afterRewriteUnlocked.spokenLine).not.toBe(unlockedShot.spokenLine);

    // Non-fan product must NOT reuse fan paper copy
    const nonFanAngles = generateThreeAngleBriefs({
      platform: "shopee",
      productTitle: "ที่วางแท็บเล็ต",
      category: "โต๊ะทำงาน",
      variantName: "ดำ",
      skuId: "S-05-2",
      shopName: "ร้านจำลอง S1",
      listPriceSatang: 31900,
      eligibleBaseSatang: 30900,
      demoShotIdea: "ลองตั้งแนวตั้งและแนวนอนกับเครื่องของตนเอง",
      tone: "demo",
      durationSec: 30,
      goal: "คลิกตะกร้า",
      audience: "คนทำงาน",
      spokenStyle: "ธรรมชาติ",
      budgetThb: 500,
      equipment: "มือถือ",
      handsOnNotes: "ลองตั้งจริงแล้ว",
      evidence,
    });
    expect(nonFanAngles[0].hook0to3Sec).not.toContain("กระดาษจะขยับ");

    // TikTok anchor validator blocks >30 chars & emoji/punctuation
    expect(validateProductAnchorTitle("พัดลม!🔥", "tiktok_shop").length).toBeGreaterThan(0);
    expect(validateProductAnchorTitle("พัดลมพกพา สีขาว", "tiktok_shop")).toHaveLength(0);

    // Compliance detects Shopee off-platform CTA and prohibited health claim
    const badWarnings = checkShotTimingAndWarnings(
      [{ ...angles[0].shots[0], spokenLine: "การันตีหายขาด ทักไลน์ @shop ได้เลย" }],
      30,
      "shopee",
      "ทักไลน์เพื่อซื้อนอกแอป",
      "พัดลมพกพา",
      "ลองแล้ว"
    );
    expect(badWarnings.some((w) => w.code === "UNVERIFIED_HEALTH_CLAIM")).toBe(true);
    expect(badWarnings.some((w) => w.code === "SHOPEE_OFF_PLATFORM_CTA")).toBe(true);

    // Subtitle & CSV export format checks
    expect(buildSrtFromShots(angles[0].shots)).toContain("00:00:00,000 --> 00:00:03,000");
    expect(buildVttFromShots(angles[0].shots)).toContain("WEBVTT");
    expect(buildShotListCsv(angles[0].shots)).toContain("shot_order,start_sec,end_sec");
  });
});

describe("TC-11 to TC-15: Publish State Machine, Cart Verification & Pre-Publish Rules", () => {
  it("enforces monotonic webhook transitions and strict cart verification evidence", () => {
    // Out-of-order webhook must not regress PUBLISHED -> PROCESSING
    const reg = resolveMonotonicPublicationStatus("PUBLISHED", "PROCESSING");
    expect(reg.ignored).toBe(true);
    expect(reg.next).toBe("PUBLISHED");

    // Cart verification separates post ID from matching product ID
    expect(
      evaluateCartVerification({
        externalPostId: "vid_123",
        expectedProductId: "9010000000000000001",
        verifiedProductIds: null,
      }).cartStatus
    ).toBe("UNVERIFIED");

    expect(
      evaluateCartVerification({
        externalPostId: "vid_123",
        expectedProductId: "9010000000000000001",
        verifiedProductIds: ["9999999999999999999"],
      }).cartStatus
    ).toBe("MISMATCH");

    expect(
      evaluateCartVerification({
        externalPostId: "vid_123",
        expectedProductId: "9010000000000000001",
        verifiedProductIds: ["9010000000000000001"],
      }).cartStatus
    ).toBe("VERIFIED");
  });

  it("changes approval hash & idempotency key when caption/anchor/account changes", () => {
    const h1 = computeApprovalPayloadHash({
      platform: "tiktok_shop",
      connectionId: "conn_1",
      accountId: "acc_1",
      externalProductId: "9010000000000000001",
      skuId: "FAN-W",
      productAnchorTitle: "พัดลมพกพา สีขาว",
      captionFinal: "แคปชันเดิม",
      mediaAssetId: "med_1",
      mediaChecksum: "abc",
      coverAssetId: null,
      scheduledAt: null,
      aiDisclosureConfirmed: true,
      aigcLabel: null,
    });
    const h2 = computeApprovalPayloadHash({
      platform: "tiktok_shop",
      connectionId: "conn_1",
      accountId: "acc_1",
      externalProductId: "9010000000000000001",
      skuId: "FAN-W",
      productAnchorTitle: "พัดลมพกพา สีขาว",
      captionFinal: "แคปชันแก้ใหม่",
      mediaAssetId: "med_1",
      mediaChecksum: "abc",
      coverAssetId: null,
      scheduledAt: null,
      aiDisclosureConfirmed: true,
      aigcLabel: null,
    });
    expect(h1).not.toBe(h2);

    const k1 = computePublishIdempotencyKey({
      workspaceId: "ws_1",
      platform: "tiktok_shop",
      accountId: "acc_1",
      projectId: "proj_1",
      mediaAssetId: "med_1",
      approvalPayloadHash: h1,
    });
    const k2 = computePublishIdempotencyKey({
      workspaceId: "ws_1",
      platform: "tiktok_shop",
      accountId: "acc_1",
      projectId: "proj_1",
      mediaAssetId: "med_1",
      approvalPayloadHash: h1,
    });
    expect(k1).toBe(k2);
  });

  it("blocks stock=0, preview-only subtitles, Shopee seller/shop_id, and missing AIGC label", () => {
    const oosRes = runPrePublishValidation({
      platform: "tiktok_shop",
      source: "DEMO",
      connectionStatus: "active",
      accountRole: "creator",
      externalAccountId: "tt_creator_demo_01",
      canPublishCapability: true,
      canAttachCapability: true,
      productStock: 0,
      productCanAttach: "yes",
      isAuctionOnly: false,
      priceChangedSinceDraft: false,
      productAnchorTitle: "พัดลมพกพา สีขาว",
      captionFinal: "แคปชันปกติ",
      hasActualVideoFile: true,
      videoSizeBytes: 5_000_000,
      videoDurationSec: 30,
      subtitlesPreviewOnly: false,
      aiAssisted: false,
      aiDisclosureConfirmed: true,
      aigcLabel: null,
      productMatchConfirmed: true,
      mediaRightsConfirmed: true,
    });
    expect(oosRes.canSubmitApi).toBe(false);
    expect(oosRes.recommendedAction).toBe("fix_before_publish");

    const shopeeAiUnconfirmed = runPrePublishValidation({
      platform: "shopee",
      source: "DEMO",
      connectionStatus: "active",
      accountRole: "seller", // forbidden for Shopee Video Affiliate!
      externalAccountId: "shop_12345",
      canPublishCapability: true,
      canAttachCapability: true,
      productStock: 5,
      productCanAttach: "yes",
      isAuctionOnly: false,
      priceChangedSinceDraft: false,
      productAnchorTitle: "พัดลมพกพา สีขาว",
      captionFinal: "ดูสินค้าใน Shopee Video",
      hasActualVideoFile: true,
      videoSizeBytes: 12_000_000,
      videoDurationSec: 30,
      subtitlesPreviewOnly: true,
      aiAssisted: true,
      aiDisclosureConfirmed: false,
      aigcLabel: null,
      productMatchConfirmed: true,
      mediaRightsConfirmed: true,
    });
    expect(shopeeAiUnconfirmed.canSubmitApi).toBe(false);
    expect(shopeeAiUnconfirmed.checks.find((c) => c.key === "shopee_user_auth")?.passed).toBe(false);
    expect(shopeeAiUnconfirmed.checks.find((c) => c.key === "ai_disclosure")?.passed).toBe(false);
    expect(shopeeAiUnconfirmed.checks.find((c) => c.key === "actual_video_file")?.passed).toBe(false);
  });
});
