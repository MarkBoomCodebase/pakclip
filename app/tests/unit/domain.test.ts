import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, it, expect } from "vitest";
import { APP_CONFIG } from "@/lib/config";
import {
  assessProductReadiness,
  calculateCommissionAndBreakEven,
  calculateConversionMetrics,
  calculateEligibleBaseFromDeductions,
  calculateSkuCommissionRange,
  formatPriceRange,
  parseBahtInputStrict,
  parsePercentInputStrict,
  simulateProfitability,
} from "@/lib/domain/commission";
import {
  extractUrlsOrIdsFromText,
  resolveProductInput,
} from "@/lib/domain/url-resolver";
import {
  autoDetectColumnMapping,
  evaluateImportDraftRows,
  exportFailedRowsCsv,
  exportPakClipCsv,
  parseCommissionRateToBps,
  parseTabularText,
  previewCsvImport,
  sanitizeCsvCellForExport,
  tabularRecordsToDraftRows,
  xlsxGridToTabularRecords,
  type ExistingCatalogRecord,
} from "@/lib/domain/csv-import";
import {
  applyUserDraftEdit,
  canMergeDraftRows,
  computeDraftRevision,
  createEmptyImportDraftRow,
  isDraftRowCommitReady,
  mergeDraftRows,
  resolveDraftConflict,
} from "@/lib/domain/import-draft";
import { parseXlsxWorkbook } from "@/lib/domain/xlsx-parser";
import { parseOcrScreenshotText } from "@/lib/domain/ocr-parser";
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


describe("Free 4-Systems Config Guard", () => {
  it("keeps freeOfflineMode enabled and allowLiveExternalPublish disabled", () => {
    expect(APP_CONFIG.freeOfflineMode).toBe(true);
    expect(APP_CONFIG.allowLiveExternalPublish).toBe(false);
  });
});

describe("T01–T06: Upgraded Smart Calculator, Deductions, Profitability, Multi-SKU & Metrics", () => {
  it("T01: parses Sample A CSV verbatim (19-digit ID, comma title, 2 SKUs) and computes FAN-W 41.88 THB without double-deducting discount", () => {
    const sampleCsvPath = path.resolve(process.cwd(), "..", "examples", "sample-shopee-a.csv");
    const rawCsv = fs.readFileSync(sampleCsvPath, "utf8");
    const parsed = parseTabularText(rawCsv);
    const detected = autoDetectColumnMapping(parsed.headers);
    const { rows, parseIssuesByRowId } = tabularRecordsToDraftRows({
      records: parsed.records,
      targetPlatform: "shopee",
      mapping: detected.mapping,
      commissionUnitMode: "percent",
    });

    expect(Object.keys(parseIssuesByRowId)).toHaveLength(0);
    expect(rows).toHaveLength(2);
    expect(rows[0].externalProductId).toBe("9912345678901234567");
    expect(rows[1].externalProductId).toBe("9912345678901234567");
    expect(rows[0].title).toBe("พัดลม, พกพา");
    expect(rows[0].skuId).toBe("FAN-W");
    expect(rows[1].skuId).toBe("FAN-B");
    expect(rows[1].stock).toBe(0);

    // Confirm eligible base deduction does NOT double-subtract 50 THB discount when net base 349 is confirmed
    const baseCalc = calculateEligibleBaseFromDeductions({
      platform: "shopee",
      confirmedNetBaseSatang: rows[0].eligibleBaseSatang,
      grossPriceSatang: rows[0].listPriceSatang,
      sellerDiscountSatang: 5000,
      sampleShippingCostSatang: 3500,
    });
    expect(baseCalc.eligibleBaseSatang).toBe(34900);
    expect(baseCalc.isAssumption).toBe(false);
    expect(baseCalc.sampleShippingNoteTh).toContain("ต้นทุนคงที่");

    const sim = simulateProfitability({
      listPriceSatang: rows[0].listPriceSatang,
      eligibleBaseSatang: baseCalc.eligibleBaseSatang,
      commissionBps: rows[0].commissionBps,
      capPolicy: rows[0].capPolicy,
      capSatang: rows[0].capSatang,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 1,
    });
    expect(sim.status).toBe("calculable");
    expect(sim.effectiveCommissionSatang).toBe(4188); // 41.88 THB
  });

  it("T02 & T03: exact break-even (12), 11 vs 12 profit (-39.32 / +2.56), 30 orders (1,256.40 / 756.40 / ROI 151.28%), target profit 1,000 -> 36 orders", () => {
    const at11 = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 11,
    });
    expect(at11.breakEvenOrders).toBe(12);
    expect(at11.estimatedProfitSatang).toBe(-3932); // -39.32 THB

    const at12 = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 12,
    });
    expect(at12.estimatedProfitSatang).toBe(256); // +2.56 THB

    const at30 = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 30,
      targetProfitSatang: 100000,
    });
    expect(at30.estimatedRevenueSatang).toBe(125640); // 1,256.40 THB
    expect(at30.totalCostSatang).toBe(50000);
    expect(at30.estimatedProfitSatang).toBe(75640); // 756.40 THB
    expect(at30.roiPct).toBe(151.28);
    expect(at30.targetProfitOrders).toBe(36);
    expect(at30.summarySentenceTh).toContain("30 ออเดอร์");
    expect(at30.summarySentenceTh).toContain("756.40 บาท");
    expect(at30.roundingMethodTh).toContain("ปัดครึ่งขึ้น 2 ตำแหน่ง");
  });

  it("T04: cap 30 THB -> 17 orders; +5 THB variable cost -> M=25 THB & 20 orders; per-order cap never multiplied across units", () => {
    const capped = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "capped",
      capSatang: 3000,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 20,
    });
    expect(capped.capApplied).toBe(true);
    expect(capped.effectiveCommissionSatang).toBe(3000);
    expect(capped.breakEvenOrders).toBe(17);

    const withVar = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "capped",
      capSatang: 3000,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 500,
      targetOrders: 20,
    });
    expect(withVar.contributionPerOrderSatang).toBe(2500);
    expect(withVar.breakEvenOrders).toBe(20);

    // Multi-unit order: per_order cap stays 30 THB; per_unit cap allows 30 * 3 = 90 THB
    const perOrderCap = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "capped",
      capSatang: 3000,
      capScope: "per_order",
      unitsPerOrder: 3,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 10,
    });
    expect(perOrderCap.effectiveCommissionSatang).toBe(3000);

    const perUnitCap = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "capped",
      capSatang: 3000,
      capScope: "per_unit",
      unitsPerOrder: 3,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 10,
    });
    expect(perUnitCap.effectiveCommissionSatang).toBe(9000);
  });

  it("T05: handles 0 base, 0 rate, blank, unknown cap (pre-cap warning), 0 cap, M<=0, F=0, totalCost=0 ROI, and strict 0 & 500.49 parsing", () => {
    // Strict baht & percent parsers
    expect(parseBahtInputStrict("0")).toEqual({ ok: true, satang: 0, baht: 0, errorTh: null });
    expect(parseBahtInputStrict("500.49")).toEqual({ ok: true, satang: 50049, baht: 500.49, errorTh: null });
    expect(parseBahtInputStrict("๕๐๐.๔๙").satang).toBe(50049);
    expect(parseBahtInputStrict("").ok).toBe(false);
    expect(parseBahtInputStrict("-10").ok).toBe(false);
    expect(parseBahtInputStrict("NaN").ok).toBe(false);
    expect(parseBahtInputStrict("Infinity").ok).toBe(false);
    expect(parsePercentInputStrict("0").bps).toBe(0);
    expect(parsePercentInputStrict("101").ok).toBe(false);

    // Unknown capPolicy shows pre-cap estimate + warning, NEVER certifies effectiveCommissionSatang
    const unknownCapCore = calculateCommissionAndBreakEven({
      listPriceSatang: 39900,
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "unknown",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
    });
    expect(unknownCapCore.status).toBe("insufficient_data");
    expect(unknownCapCore.effectiveCommissionSatang).toBeNull();
    expect(unknownCapCore.preCapCommissionSatang).toBe(4188);
    expect(unknownCapCore.warningTh).toContain("ก่อนจำกัดเพดาน");

    // Cap = 0 THB
    const capZero = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "capped",
      capSatang: 0,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 10,
    });
    expect(capZero.status).toBe("not_viable");
    expect(capZero.effectiveCommissionSatang).toBe(0);
    expect(capZero.breakEvenOrders).toBeNull();

    // Base = 0 & Rate = 0
    const baseZero = simulateProfitability({
      eligibleBaseSatang: 0,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 10,
    });
    expect(baseZero.status).toBe("not_viable");
    expect(baseZero.effectiveCommissionSatang).toBe(0);

    const rateZero = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 0,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 0,
      targetOrders: 10,
    });
    expect(rateZero.status).toBe("not_viable");
    expect(rateZero.effectiveCommissionSatang).toBe(0);

    // M = 0 vs M < 0
    const mZero = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 4188,
      targetOrders: 10,
    });
    expect(mZero.breakEvenOrders).toBeNull();
    expect(mZero.breakEvenMessageTh).toContain("ไม่เพิ่มกำไร");

    const mNeg = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 50000,
      variableCostPerOrderSatang: 5000,
      targetOrders: 10,
    });
    expect(mNeg.breakEvenOrders).toBeNull();
    expect(mNeg.breakEvenMessageTh).toContain("ยิ่งขายยิ่งขาดทุน");

    // F = 0 and totalCost = 0 -> breakEvenOrders = 0, roiPct = null (never Infinity/NaN/fake 0%)
    const zeroCost = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 0,
      variableCostPerOrderSatang: 0,
      targetOrders: 10,
    });
    expect(zeroCost.breakEvenOrders).toBe(0);
    expect(zeroCost.breakEvenMessageTh).toContain("ไม่มีต้นทุนคงที่ต้องคืน");
    expect(zeroCost.roiPct).toBeNull();
    expect(zeroCost.roiMessageTh).toContain("ต้นทุนรวมเป็น 0");
  });

  it("T06: calculates per-SKU commission range from paired price×rate first (15–20 THB, NEVER 60 THB) and conversion metrics safely", () => {
    const range = calculateSkuCommissionRange([
      {
        skuId: "SKU-A",
        variantName: "รุ่น A",
        eligibleBaseSatang: 10000, // 100 THB
        commissionBps: 2000, // 20% => 20 THB
        capPolicy: "none",
        capSatang: null,
      },
      {
        skuId: "SKU-B",
        variantName: "รุ่น B",
        eligibleBaseSatang: 30000, // 300 THB
        commissionBps: 500, // 5% => 15 THB
        capPolicy: "none",
        capSatang: null,
      },
    ]);
    expect(range.minCommissionSatang).toBe(1500);
    expect(range.maxCommissionSatang).toBe(2000);
    expect(range.formattedRangeTh).toBe("฿15 – ฿20");

    // Conversion metrics with real numbers vs zero denominators
    const metrics = calculateConversionMetrics({
      views: 10_000,
      productClicks: 500,
      attributedOrders: 25,
      confirmedCommissionSatang: 104700,
      commissionStatusLabel: "confirmed",
    });
    expect(metrics.ctrPct).toBe(5);
    expect(metrics.orderFromClickPct).toBe(5);
    expect(metrics.commissionPer1000ViewsSatang).toBe(10470);

    const zeroDenom = calculateConversionMetrics({
      views: 0,
      productClicks: 0,
      attributedOrders: 0,
      confirmedCommissionSatang: 0,
    });
    expect(zeroDenom.ctrPct).toBeNull();
    expect(zeroDenom.orderFromClickPct).toBeNull();
    expect(zeroDenom.commissionPer1000ViewsSatang).toBeNull();
  });
});

describe("T09: Bulk Import — TSV, Multi-Sheet XLSX, Percent Style, Unit Toggle, Precision Risk, Diffs & Safe Export", () => {
  it("reads real examples/sample-multi-sheet.xlsx (2 sheets, Thai headers, % format 0.12 -> 12% once, 19-digit ID intact)", () => {
    const xlsxPath = path.resolve(process.cwd(), "..", "examples", "sample-multi-sheet.xlsx");
    const buf = fs.readFileSync(xlsxPath);

    const wb = parseXlsxWorkbook(buf, { sheetName: "ShopeeFeed" });
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;

    expect(wb.sheets.map((s) => s.name)).toEqual(["ShopeeFeed", "SummaryNotes"]);
    expect(wb.selectedSheetName).toBe("ShopeeFeed");

    const { headers, records } = xlsxGridToTabularRecords(wb.rows, 0);
    const detected = autoDetectColumnMapping(headers);
    expect(detected.mapping.product_id).toBe("รหัสสินค้า");
    expect(detected.mapping.commission_pct).toBe("อัตราค่าคอมมิชชัน");

    // Verify XLSX percent cell (0.12 formatted as 12%) converts ONCE to 1200 bps (12%) — NOT 120000 or 12!
    const { rows, parseIssuesByRowId } = tabularRecordsToDraftRows({
      records,
      targetPlatform: "shopee",
      mapping: detected.mapping,
      commissionUnitMode: "percent",
    });
    expect(Object.keys(parseIssuesByRowId)).toHaveLength(0);
    expect(rows).toHaveLength(2);
    expect(rows[0].externalProductId).toBe("9912345678901234567");
    expect(rows[0].commissionBps).toBe(1200); // 12%
    expect(rows[1].commissionBps).toBe(800); // 8%
    expect(rows[1].stock).toBe(0);
  });

  it("rejects legacy .xls magic bytes, encrypted ZIP, and detects formula cells & Excel numeric 16+ digit truncation", () => {
    // Legacy .xls OLE2 magic bytes
    const legacyXls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
    const xlsRes = parseXlsxWorkbook(legacyXls);
    expect(xlsRes.ok).toBe(false);
    if (!xlsRes.ok) {
      expect(xlsRes.errorCode).toBe("LEGACY_XLS");
      expect(xlsRes.remediationTh).toContain("คัดลอก");
    }

    // Synthetic XLSX with formula cell + truncated 19-digit numeric ID (t="n")
    const miniZip = zipSync({
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
          `<row r="1"><c r="A1" t="inlineStr"><is><t>product_id</t></is></c><c r="B1" t="inlineStr"><is><t>title</t></is></c><c r="C1" t="inlineStr"><is><t>list_price_thb</t></is></c></row>` +
          `<row r="2"><c r="A2"><v>9912345678901230000</v></c><c r="B2" t="inlineStr"><is><t>=HYPERLINK("http://evil")</t></is></c><c r="C2"><f>100+200</f><v>300</v></c></row>` +
          `</sheetData></worksheet>`
      ),
    });

    const parsedMini = parseXlsxWorkbook(miniZip);
    expect(parsedMini.ok).toBe(true);
    if (!parsedMini.ok) return;
    expect(parsedMini.hasFormulas).toBe(true);
    expect(parsedMini.rows[1][0].isNumericPrecisionRisk).toBe(true);
    expect(parsedMini.rows[1][2].hasFormula).toBe(true);
    expect(parsedMini.rows[1][2].formatted).toBe("300");

    // Converting to draft flags truncated ID as error!
    const tab = xlsxGridToTabularRecords(parsedMini.rows, 0);
    const conv = tabularRecordsToDraftRows({
      records: tab.records,
      targetPlatform: "shopee",
      mapping: { product_id: "product_id", title: "title", list_price_thb: "list_price_thb" },
    });
    expect(conv.parseIssuesByRowId[conv.rows[0].rowId]?.some((i) => i.field === "product_id")).toBe(true);
  });

  it("handles TSV paste, 0.12 explicit unit mode toggle, aggregate/PII filtering, evaluation statuses, DEMO collision, and safe CSV export", () => {
    // 0.12 unit mode toggle (never guesses by magnitude!)
    expect(parseCommissionRateToBps("0.12", { unitMode: "percent" }).value).toBe(12); // 0.12%
    expect(parseCommissionRateToBps("0.12", { unitMode: "ratio" }).value).toBe(1200); // 12%
    expect(parseCommissionRateToBps("12", { unitMode: "percent" }).value).toBe(1200); // 12%
    expect(parseCommissionRateToBps("12%", { unitMode: "ratio" }).value).toBe(1200); // explicit %
    expect(parseCommissionRateToBps("12", { unitMode: "ratio" }).invalid).toBe(true); // > 1.0 in ratio mode

    // Auto-detect skips GMV/total commission/PII columns
    const det = autoDetectColumnMapping([
      "Item ID",
      "Product Name",
      "Price",
      "Commission Rate",
      "GMV",
      "ยอดขายสะสม",
      "คอมฯ รวม",
      "Buyer Name",
      "เบอร์โทร",
    ]);
    expect(det.mapping.product_id).toBe("Item ID");
    expect(det.ignoredAggregateColumns).toEqual(["GMV", "ยอดขายสะสม", "คอมฯ รวม"]);
    expect(det.ignoredPiiColumns).toEqual(["Buyer Name", "เบอร์โทร"]);

    // TSV table with Thai numerals, ฿, HTML script stripping, missing SKU (must stay null, NOT "DEFAULT"), and cross-platform row
    const tsv = [
      "platform\tproduct_id\tshop_id\ttitle\tsku_id\tlist_price_thb\teligible_base_thb\tcommission_pct\tcap_policy\tcap_thb\tstock",
      "shopee\t9912345678901234567\t777777\t<script>alert(1)</script>พัดลมตั้งโต๊ะ\t\t฿๓๙๙\t349\t12%\tcapped\t0\t0",
      "shopee\t9912345678901234567\t777777\tพัดลมซ้ำในไฟล์\t\t399\t349\t12\tnone\t\t5",
      "tiktok_shop\t9010000000000000001\t111\tข้ามค่าย\tSKU1\t299\t250\t10\tnone\t\t3",
    ].join("\n");

    const parsedTsv = parseTabularText(tsv);
    expect(parsedTsv.delimiter).toBe("\t");
    const { rows, parseIssuesByRowId } = tabularRecordsToDraftRows({
      records: parsedTsv.records,
      targetPlatform: "shopee",
      mapping: autoDetectColumnMapping(parsedTsv.headers).mapping,
    });
    expect(rows[0].title).toBe("พัดลมตั้งโต๊ะ");
    expect(rows[0].skuId).toBeNull();
    expect(rows[0].isProductLevel).toBe(true);
    expect(rows[0].listPriceSatang).toBe(39900);
    expect(rows[0].capPolicy).toBe("capped");
    expect(rows[0].capSatang).toBe(0);

    const existing = new Map<string, ExistingCatalogRecord>([
      [
        "9912345678901234567::__PRODUCT__",
        {
          productPk: "pk_1",
          externalProductId: "9912345678901234567",
          shopId: "777777",
          shopName: "ร้านเดิม",
          title: "พัดลมตั้งโต๊ะ",
          category: "โต๊ะทำงาน",
          skuId: null,
          variantName: null,
          listPriceSatang: 39900,
          eligibleBaseSatang: 34900,
          commissionBps: 1200,
          capPolicy: "none",
          capSatang: null,
          stock: 10,
          canAttach: "yes",
          demoShotIdea: null,
          source: "MANUAL_IMPORT",
        },
      ],
    ]);

    const evalRes = evaluateImportDraftRows({
      rows,
      targetPlatform: "shopee",
      existingRecords: existing,
      demoProductIds: new Set(["9912345678901234567"]),
      parseIssuesByRowId,
    });

    expect(evalRes.rows[0].status).toBe("update");
    expect(evalRes.rows[0].isDemoCollision).toBe(true);
    // Explicit 0 stock updates existing 10; blank shopName does NOT overwrite existing shopName
    expect(evalRes.rows[0].diffs.some((d) => d.field === "stock" && d.oldValue === 10 && d.newValue === 0)).toBe(true);
    expect(evalRes.rows[0].diffs.some((d) => d.field === "shopName")).toBe(false);
    expect(evalRes.rows[1].status).toBe("in_file_duplicate");
    expect(evalRes.rows[2].status).toBe("invalid");

    // 19-col UTF-8 BOM export & failed rows export with formula neutralization
    const exported = exportPakClipCsv([{ ...rows[0], title: "=SUM(A1:A2)" }]);
    expect(exported.startsWith("\uFEFFsource,platform,market,product_id,")).toBe(true);
    expect(exported).toContain("'=SUM(A1:A2)");

    const failedCsv = exportFailedRowsCsv(evalRes.rows);
    expect(failedCsv.startsWith("\uFEFFline_number,status,")).toBe(true);
    expect(failedCsv).toContain("in_file_duplicate");
    expect(failedCsv).toContain("invalid");
  });
});

describe("T10: Context-Aware Local OCR Parser", () => {
  it("extracts Sample B accurately for both ฿ and Tesseract v7 B currency glyph without misclassifying discount/rating/sales", () => {
    const tesseractOutput = [
      "พัดลมตั้งโต๊ะ รุ่นลมเย็น",
      "ราคาเดิม B599    ลด 35%",
      "ราคาพิเศษ B389.35",
      "ค่าคอมมิชชัน 12%    คะแนน 4.9    ขายแล้ว 1.2K",
    ].join("\n");

    const parsed = parseOcrScreenshotText({
      rawText: tesseractOutput,
      platform: "tiktok_shop",
      words: [
        { text: "พัดลมตั้งโต๊ะ", confidence: 94, bbox: { x0: 10, y0: 10, x1: 200, y1: 45 } },
        { text: "B599", confidence: 91, bbox: { x0: 100, y0: 60, x1: 180, y1: 90 } },
        { text: "B389.35", confidence: 92, bbox: { x0: 120, y0: 110, x1: 230, y1: 145 } },
        { text: "12%", confidence: 95, bbox: { x0: 150, y0: 160, x1: 210, y1: 190 } },
      ],
    });

    expect(parsed.extracted.title).toBe("พัดลมตั้งโต๊ะ รุ่นลมเย็น");
    expect(parsed.extracted.listPriceSatang).toBe(59900);
    expect(parsed.extracted.promoPriceSatang).toBe(38935);
    expect(parsed.extracted.discountPct).toBe(35);
    expect(parsed.extracted.commissionBps).toBe(1200); // 12%, NEVER 35%!
    expect(parsed.extracted.rating).toBe(4.9);
    expect(parsed.extracted.salesCountText).toBe("1.2K");
    expect(parsed.draft.stock).toBeNull(); // 1.2K is NEVER stock!
    expect(parsed.draft.eligibleBaseSatang).toBeNull(); // NEVER inferred!
    expect(parsed.draft.capPolicy).toBe("unknown");
    expect(parsed.unconfirmedFields).toEqual(
      expect.arrayContaining(["eligibleBaseSatang", "capPolicy", "externalProductId"])
    );
    expect(parsed.fieldEvidence.commissionBps.confidence).toBe(95);
    expect(parsed.fieldEvidence.commissionBps.bbox).not.toBeNull();
  });

  it("handles fixed THB commission (฿42/ชิ้น != 42%), price ranges (฿199 - ฿299), and never fabricates confidence without word evidence", () => {
    const fixedText = "แก้วเก็บความเย็น\nราคา ฿199 - ฿299\nลด 35% OFF\nB42/ชิ้น\n★ 4.8 (250 รีวิว)\nSold 1.2K";
    const parsed = parseOcrScreenshotText({
      rawText: fixedText,
      platform: "shopee",
    });

    expect(parsed.extracted.priceRangeMinSatang).toBe(19900);
    expect(parsed.extracted.priceRangeMaxSatang).toBe(29900);
    expect(parsed.draft.eligibleBaseSatang).toBeNull();
    expect(parsed.extracted.commissionFixedSatang).toBe(4200);
    expect(parsed.extracted.commissionBps).toBeNull(); // NEVER 42% or 35%!
    expect(parsed.extracted.rating).toBe(4.8);
    expect(parsed.extracted.reviewCount).toBe(250);
    expect(parsed.extracted.salesCountText).toBe("1.2K");
    expect(parsed.draft.stock).toBeNull();
    // Without words evidence, confidence MUST be null and label "กรุณาตรวจ"
    expect(parsed.fieldEvidence.commissionFixedSatang.confidence).toBeNull();
    expect(parsed.fieldEvidence.commissionFixedSatang.labelTh).toBe("กรุณาตรวจ");
  });
});

describe("T12, T13 & T14: Upgraded URL Resolver, Draft Merge Safety & Stale Revision Hash", () => {
  it("T12: parses Sample C URLs, extracts Shopee shopId only, rejects TikTok video URL, spoofed domains, credentials, conflicting & >25-digit IDs", () => {
    const shopeeC = resolveProductInput(
      "https://shopee.co.th/product/777777/9912345678901234567?sp_atk=secret_token&utm_medium=affiliates",
      "shopee"
    );
    expect(shopeeC.ok).toBe(true);
    expect(shopeeC.productId).toBe("9912345678901234567");
    expect(shopeeC.shopId).toBe("777777");
    expect(shopeeC.cleanProductUrl).toBe("https://shopee.co.th/product/777777/9912345678901234567");
    expect(shopeeC.isAffiliateUrl).toBe(true);
    expect(shopeeC.isSafeExternalUrl).toBe(true);

    const tiktokC = resolveProductInput(
      "https://shop.tiktok.com/view/product/9010000000000000001?token=abc",
      "tiktok_shop"
    );
    expect(tiktokC.ok).toBe(true);
    expect(tiktokC.productId).toBe("9010000000000000001");
    expect(tiktokC.shopId).toBeNull();
    expect(tiktokC.cleanProductUrl).toBe("https://shop.tiktok.com/view/product/9010000000000000001");

    // TikTok video URL MUST BE REJECTED (no generic numeric fallback!)
    const ttVideo = resolveProductInput(
      "https://www.tiktok.com/@creator/video/7321000000000000001",
      "tiktok_shop"
    );
    expect(ttVideo.ok).toBe(false);
    expect(ttVideo.kind).toBe("invalid_input");

    // Short links return required Thai guidance and safe external URL flag
    const shortSp = resolveProductInput("https://s.shopee.co.th/abc123?secret=1", "shopee");
    expect(shortSp.ok).toBe(false);
    expect(shortSp.kind).toBe("short_link_needs_full");
    expect(shortSp.messageTh).toContain("กรุณาวางลิงก์เต็มหรือรหัสสินค้า");
    expect(shortSp.isSafeExternalUrl).toBe(true);
    expect(shortSp.cleanProductUrl).toBe("https://s.shopee.co.th/abc123");

    // Spoofed domain, credentials, non-http, conflicting IDs, overlong (>25 digits)
    expect(
      resolveProductInput("https://shopee.co.th.evil.com/product/777777/9912345678901234567", "shopee").kind
    ).toBe("disallowed_domain");
    expect(
      resolveProductInput("https://user:pass@shopee.co.th/product/777777/9912345678901234567", "shopee").kind
    ).toBe("disallowed_domain");
    expect(resolveProductInput("javascript:alert(1)", "shopee").kind).toBe("disallowed_domain");
    expect(
      resolveProductInput(
        "https://shopee.co.th/product/777777/9912345678901234567?itemId=9999999999999999999",
        "shopee"
      ).ok
    ).toBe(false);
    expect(resolveProductInput("12345678901234567890123456", "shopee").ok).toBe(false); // 26 digits
    expect(
      resolveProductInput("https://shop.tiktok.com/view/product/12345678901234567890123456789", "tiktok_shop").ok
    ).toBe(false); // 29 digits in URL — never truncated!

    // Multi-line & Thai share text extraction
    const multi = extractUrlsOrIdsFromText(
      "สินค้าดีมาก แนะนำเลย https://shopee.co.th/product/777777/9912345678901234567\nhttps://shop.tiktok.com/view/product/9010000000000000001\n9020000000000000005",
      "shopee"
    );
    expect(multi).toHaveLength(3);
    expect(multi[0].resolved.ok).toBe(true);
    expect(multi[1].resolved.kind).toBe("wrong_platform");
    expect(multi[2].resolved.productId).toBe("9020000000000000005");
  });

  it("T13 & T14: merges Link C + Screenshot B into 1 draft, protects user-edited fields, resets on different product ID, and invalidates draft revision", () => {
    const linkDraft = createEmptyImportDraftRow({
      platform: "tiktok_shop",
      importMethod: "link",
    });
    linkDraft.externalProductId = "9010000000000000001";
    linkDraft.sourceUrl = "https://shop.tiktok.com/view/product/9010000000000000001";
    linkDraft.provenance.externalProductId = {
      sourceMethod: "link",
      userEdited: false,
      confirmed: true,
      observedAt: linkDraft.observedAt,
    };

    const ocr = parseOcrScreenshotText({
      rawText: "พัดลมตั้งโต๊ะ รุ่นลมเย็น\nราคาเดิม B599 ลด 35%\nราคาพิเศษ B389.35\nค่าคอมมิชชัน 12%",
      platform: "tiktok_shop",
    });

    const mergedRes = mergeDraftRows(linkDraft, ocr.draft, "screenshot");
    expect(mergedRes.action).toBe("merged");
    expect(mergedRes.merged.externalProductId).toBe("9010000000000000001");
    expect(mergedRes.merged.title).toBe("พัดลมตั้งโต๊ะ รุ่นลมเย็น");
    expect(mergedRes.merged.commissionBps).toBe(1200);
    expect(mergedRes.merged.capPolicy).toBe("unknown");
    expect(isDraftRowCommitReady(mergedRes.merged).ready).toBe(true);

    // User edits title -> subsequent merge must NEVER overwrite it, must record conflict instead
    const userEdited = applyUserDraftEdit(mergedRes.merged, "title", "ชื่อที่ผู้ใช้แก้เอง");
    const afterIncomingConflict = mergeDraftRows(
      userEdited,
      { title: "ชื่อจากไฟล์ใหม่", externalProductId: "9010000000000000001" },
      "file"
    );
    expect(afterIncomingConflict.merged.title).toBe("ชื่อที่ผู้ใช้แก้เอง");
    expect(afterIncomingConflict.conflictsAdded).toHaveLength(1);
    const resolvedChoice = resolveDraftConflict(afterIncomingConflict.merged, "title", "incoming");
    expect(resolvedChoice.title).toBe("ชื่อจากไฟล์ใหม่");

    // Different products with similar title MUST NOT merge in strict mode
    expect(
      canMergeDraftRows(userEdited, { externalProductId: "9010000000000000999", title: userEdited.title }).canMerge
    ).toBe(false);

    // Changing link on active draft to a DIFFERENT product resets risk-carrying fields (T13)
    const switched = mergeDraftRows(
      userEdited,
      {
        externalProductId: "9010000000000000999",
        sourceUrl: "https://shop.tiktok.com/view/product/9010000000000000999",
      },
      "link"
    );
    expect(switched.action).toBe("product_changed_reset");
    expect(switched.merged.externalProductId).toBe("9010000000000000999");
    expect(switched.merged.title).toBeNull();
    expect(switched.merged.listPriceSatang).toBeNull();
    expect(switched.merged.commissionBps).toBeNull();
    expect(switched.resetFields).toEqual(expect.arrayContaining(["title", "listPriceSatang", "commissionBps"]));

    // Deterministic draft revision hash changes on account / platform / unitMode / value change (T14)
    const rev1 = computeDraftRevision([mergedRes.merged], {
      platform: "tiktok_shop",
      accountId: "acc_1",
      unitMode: "percent",
    });
    const rev1Again = computeDraftRevision([mergedRes.merged], {
      platform: "tiktok_shop",
      accountId: "acc_1",
      unitMode: "percent",
    });
    const revAcc2 = computeDraftRevision([mergedRes.merged], {
      platform: "tiktok_shop",
      accountId: "acc_2",
      unitMode: "percent",
    });
    const revEdited = computeDraftRevision([userEdited], {
      platform: "tiktok_shop",
      accountId: "acc_1",
      unitMode: "percent",
    });
    expect(rev1).toBe(rev1Again);
    expect(rev1).not.toBe(revAcc2);
    expect(rev1).not.toBe(revEdited);
  });
});


describe("Additional Security & Edge-Case Coverage (XLSX Guards, Deductions, Conflicts, Fixed Commission)", () => {
  it("enforces XLSX encrypted ZIP, zip-bomb/size/row/cell limits, custom % numFmt, and externalLinks blocking", () => {
    // Build a valid minimal XLSX with custom numFmtId=164 ("0.0%") + externalLinks
    const customXlsx = zipSync({
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Rates" sheetId="1" r:id="rId1"/></sheets></workbook>`
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
      ),
      "xl/styles.xml": strToU8(
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>` +
          `<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs>` +
          `</styleSheet>`
      ),
      "xl/externalLinks/externalLink1.xml": strToU8(`<externalLink/>`),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
          `<row r="1"><c r="A1" t="inlineStr"><is><t>commission_pct</t></is></c></row>` +
          `<row r="2"><c r="A2" s="1"><v>0.125</v></c></row>` +
          `<row r="3"><c r="A3" s="1"><v>0.08</v></c></row>` +
          `</sheetData></worksheet>`
      ),
    });

    const okRes = parseXlsxWorkbook(customXlsx);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.hasExternalLinks).toBe(true);
      expect(okRes.rows[1][0].isPercentFormat).toBe(true);
      expect(okRes.rows[1][0].formatted).toBe("12.5%");
      expect(
        parseCommissionRateToBps(okRes.rows[1][0].raw, {
          unitMode: "percent",
          isPercentFormat: okRes.rows[1][0].isPercentFormat,
        }).value
      ).toBe(1250);
    }

    // Zip-bomb / uncompressed size guard
    const bombRes = parseXlsxWorkbook(customXlsx, { limits: { maxUncompressedTotalBytes: 100 } });
    expect(bombRes.ok).toBe(false);
    if (!bombRes.ok) expect(bombRes.errorCode).toBe("ZIP_BOMB_OR_TOO_LARGE");

    // Row & cell guards
    const rowLimitRes = parseXlsxWorkbook(customXlsx, { limits: { maxRows: 1 } });
    expect(rowLimitRes.ok).toBe(false);
    if (!rowLimitRes.ok) expect(rowLimitRes.errorCode).toBe("ROW_OR_CELL_LIMIT");

    // Encrypted ZIP header bit-0 flag
    const encZip = new Uint8Array(customXlsx);
    encZip[6] = encZip[6] | 0x01;
    const encRes = parseXlsxWorkbook(encZip);
    expect(encRes.ok).toBe(false);
    if (!encRes.ok) expect(encRes.errorCode).toBe("ENCRYPTED_OR_LOCKED");
  });

  it("handles CSV multiline quotes, custom headerRowIndex, CSV Excel-truncated ID, identical status, shop_id conflict & multi-SKU ambiguity", () => {
    const csvWithBanner = [
      "Shopee Export Report 2026",
      "product_id,shop_id,title,sku_id,stock",
      '9912345678901234567,777777,"พัดลม\nตั้งโต๊ะ",FAN-W,8',
      "9912345678901234567,999999,ร้านชน,FAN-B,5",
      "9912345678901234567,777777,ไม่ระบุรุ่น,,3",
      "9912345678901230000,777777,ไอดีถูกตัดใน Excel,SKU-X,2",
    ].join("\n");

    const parsed = parseTabularText(csvWithBanner, { headerRowIndex: 1 });
    expect(parsed.headers).toEqual(["product_id", "shop_id", "title", "sku_id", "stock"]);
    expect(parsed.records[0].values.title).toBe("พัดลม\nตั้งโต๊ะ");

    const conv = tabularRecordsToDraftRows({
      records: parsed.records,
      targetPlatform: "shopee",
      mapping: autoDetectColumnMapping(parsed.headers).mapping,
    });

    const existing = new Map<string, ExistingCatalogRecord>([
      [
        "9912345678901234567::FAN-W",
        {
          productPk: "pk_fan",
          externalProductId: "9912345678901234567",
          shopId: "777777",
          shopName: "ร้านตัวอย่าง",
          title: "พัดลม\nตั้งโต๊ะ",
          category: "โต๊ะทำงาน",
          skuId: "FAN-W",
          variantName: "ขาว",
          listPriceSatang: 39900,
          eligibleBaseSatang: 34900,
          commissionBps: 1200,
          capPolicy: "none",
          capSatang: null,
          stock: 8,
          canAttach: "yes",
          demoShotIdea: null,
          source: "MANUAL_IMPORT",
        },
      ],
      [
        "9912345678901234567::FAN-B",
        {
          productPk: "pk_fan",
          externalProductId: "9912345678901234567",
          shopId: "777777",
          shopName: "ร้านตัวอย่าง",
          title: "พัดลม\nตั้งโต๊ะ",
          category: "โต๊ะทำงาน",
          skuId: "FAN-B",
          variantName: "ดำ",
          listPriceSatang: 45900,
          eligibleBaseSatang: 40000,
          commissionBps: 800,
          capPolicy: "none",
          capSatang: null,
          stock: 0,
          canAttach: "no",
          demoShotIdea: null,
          source: "MANUAL_IMPORT",
        },
      ],
    ]);

    const evalRes = evaluateImportDraftRows({
      rows: conv.rows,
      targetPlatform: "shopee",
      existingRecords: existing,
      parseIssuesByRowId: conv.parseIssuesByRowId,
    });

    expect(evalRes.rows[0].status).toBe("identical");
    expect(evalRes.rows[1].status).toBe("conflict"); // shop_id 777777 vs 999999
    expect(evalRes.rows[2].status).toBe("conflict"); // existing has 2 SKUs, incoming has null skuId
    expect(evalRes.rows[3].status).toBe("invalid"); // Excel truncated 19-digit ID in CSV
  });

  it("calculates platform-aware gross deductions, direct fixed commission without double-rate, and rejects invalid simulator inputs", () => {
    const ttGross = calculateEligibleBaseFromDeductions({
      platform: "tiktok_shop",
      grossPriceSatang: 50000,
      platformCouponSatang: 3000,
      shopCouponSatang: 2000,
      productTaxSatang: 1000,
      alreadyDeducted: { shopCoupon: true },
    });
    expect(ttGross.isAssumption).toBe(true);
    expect(ttGross.eligibleBaseSatang).toBe(46000); // 500 - 30 - 10 (skipped already-deducted shopCoupon 20)
    expect(ttGross.skippedAlreadyDeducted).toContain("คูปองร้านค้า");

    // Fixed THB commission from screenshot (฿42/order) — NEVER multiplied by % rate
    const fixedSim = simulateProfitability({
      eligibleBaseSatang: null,
      commissionBps: null,
      fixedCommissionSatang: 4200,
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: 42000,
      variableCostPerOrderSatang: 0,
      targetOrders: 15,
    });
    expect(fixedSim.status).toBe("calculable");
    expect(fixedSim.commissionSource).toBe("platform_fixed_estimate");
    expect(fixedSim.effectiveCommissionSatang).toBe(4200);
    expect(fixedSim.breakEvenOrders).toBe(10);

    // Invalid inputs never coerced to 0
    const badInput = simulateProfitability({
      eligibleBaseSatang: 34900,
      commissionBps: 15000, // > 100%
      capPolicy: "none",
      capSatang: null,
      fixedCostSatang: -100,
      variableCostPerOrderSatang: Number.NaN,
      targetOrders: 1.5,
    });
    expect(badInput.status).toBe("invalid_input");
    expect(badInput.validationErrors.length).toBeGreaterThanOrEqual(4);
  });
});
