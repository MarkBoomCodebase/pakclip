import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const EXAMPLES_DIR = path.join(REPO_ROOT, "examples");
const SAMPLE_SHOPEE_CSV = path.join(EXAMPLES_DIR, "sample-shopee-a.csv");
const SAMPLE_XLSX = path.join(EXAMPLES_DIR, "sample-multi-sheet.xlsx");
const SAMPLE_OCR_B = path.join(EXAMPLES_DIR, "sample-ocr-b.png");
const OCR_ROTATED = path.join(EXAMPLES_DIR, "ocr-fixtures", "sample-ocr-rotated.png");
const OCR_BLURRY = path.join(EXAMPLES_DIR, "ocr-fixtures", "sample-ocr-blurry.png");
const OCR_MULTI = path.join(EXAMPLES_DIR, "ocr-fixtures", "sample-ocr-multi.png");

function isLocalAppOrigin(urlStr: string): boolean {
  if (urlStr.startsWith("data:") || urlStr.startsWith("blob:") || urlStr.startsWith("about:")) {
    return true;
  }
  try {
    const u = new URL(urlStr);
    return (
      (u.protocol === "http:" || u.protocol === "https:") &&
      (u.hostname === "127.0.0.1" || u.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

async function commitCsvViaModal(page: Page, csvText: string): Promise<void> {
  await page.getByTestId("open-add-product-btn").click();
  await expect(page.getByTestId("add-product-modal")).toBeVisible();
  await page.getByTestId("import-tab-file").click();
  await page.getByTestId("bulk-paste-textarea").fill(csvText);
  await page.getByTestId("bulk-proceed-review-btn").click();
  await expect(page.getByTestId("preview-summary-bar")).toBeVisible();
  await page.getByTestId("rights-attestation-checkbox").check();
  await page.getByTestId("confirm-commit-btn").click();
  await expect(page.getByTestId("import-commit-summary")).toBeVisible();
  await page.getByTestId("view-imported-products-btn").click();
  await expect(page.getByTestId("add-product-modal")).toBeHidden();
}

test.describe("PakClip Free 4-Systems Upgrade — Full E2E Verification (T01–T18)", () => {
  test("T01–T04: Bulk Import Sample A CSV -> 19-digit ID & comma title -> Smart Calculator exact math, profit, ROI, target profit, cap & variable cost", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/shopee/products");
    await expect(page.getByRole("heading", { name: /ค้นหาสินค้าปักตะกร้า — Shopee/ })).toBeVisible();

    // Open Unified "เพิ่มสินค้า" modal and confirm all 3 tabs
    await page.getByTestId("open-add-product-btn").click();
    await expect(page.getByTestId("add-product-modal")).toBeVisible();
    await expect(page.getByTestId("import-tab-file")).toBeVisible();
    await expect(page.getByTestId("import-tab-screenshot")).toBeVisible();
    await expect(page.getByTestId("import-tab-quick")).toBeVisible();

    // Upload real examples/sample-shopee-a.csv
    await page.getByTestId("bulk-file-input").setInputFiles(SAMPLE_SHOPEE_CSV);
    await page.getByTestId("bulk-proceed-review-btn").click();

    // Step 2: Review table shows 2 new rows, 19-digit ID, comma in title, FAN-W & FAN-B
    await expect(page.getByTestId("preview-summary-bar")).toContainText("ทั้งหมด 2 แถว");
    await expect(page.getByTestId("preview-summary-bar")).toContainText("ใหม่: 2");
    await expect(page.getByTestId("import-review-virtual-container")).toContainText("9912345678901234567");
    await expect(page.getByTestId("import-review-virtual-container")).toContainText("พัดลม, พกพา");
    await expect(page.getByTestId("import-review-virtual-container")).toContainText("FAN-W");
    await expect(page.getByTestId("import-review-virtual-container")).toContainText("FAN-B");

    // Step 3: Attest rights & commit -> 1 product, 2 SKUs
    await page.getByTestId("rights-attestation-checkbox").check();
    await page.getByTestId("confirm-commit-btn").click();
    const summaryCard = page.getByTestId("import-commit-summary");
    await expect(summaryCard).toBeVisible();
    await expect(summaryCard).toContainText("เพิ่มสินค้า");
    await expect(summaryCard).toContainText("MANUAL_IMPORT");
    await expect(summaryCard.locator("p.text-xl").nth(0)).toHaveText("1"); // addedProducts
    await expect(summaryCard.locator("p.text-xl").nth(2)).toHaveText("2"); // addedSkus

    await page.getByTestId("view-imported-products-btn").click();
    await expect(page.getByTestId("add-product-modal")).toBeHidden();
    // Single-product commit navigates directly to its internal PK Detail page!
    await expect(page).toHaveURL(/\/shopee\/products\/.*9912345678901234567/);

    // T01: Verify exact title with comma, 19-digit ID, Shop ID 777777, and both SKUs
    await expect(page.getByRole("heading", { name: "พัดลม, พกพา" })).toBeVisible();
    await expect(page.getByText("9912345678901234567")).toBeVisible();
    await expect(page.getByText("777777")).toBeVisible();
    await expect(page.getByTestId("sku-btn-FAN-W")).toBeVisible();
    await expect(page.getByTestId("sku-btn-FAN-B")).toBeVisible();

    // Select FAN-W: base 349, rate 12%, cap none -> 41.88 THB (NO double deduction of 50!)
    await page.getByTestId("sku-btn-FAN-W").click();
    await expect(page.getByTestId("hero-price-value")).toContainText("399");
    await expect(page.getByTestId("detail-est-commission")).toContainText("41.88 บาท");
    await expect(page.getByTestId("calc-commission-output")).toContainText("41.88 บาท");

    // Expand "ดูวิธีคิด" formula panel
    await page.getByTestId("toggle-formula-panel-btn").click();
    await expect(page.getByTestId("formula-explanation-panel")).toBeVisible();
    await expect(page.getByTestId("formula-explanation-panel")).toContainText("349");

    // T02: F=500, V=0 -> break-even 12 orders; 11 orders -> -39.32; 12 orders -> +2.56
    await page.locator("#calc-fixed").fill("500");
    await page.locator("#calc-var").fill("0");
    await expect(page.getByTestId("calc-breakeven-output")).toContainText("12 ออเดอร์");
    await expect(page.getByTestId("hero-breakeven-value")).toContainText("12 ออเดอร์");

    await page.locator("#calc-target-orders").fill("11");
    await expect(page.getByTestId("calc-profit-output")).toContainText("-39.32 บาท");

    await page.locator("#calc-target-orders").fill("12");
    await expect(page.getByTestId("calc-profit-output")).toContainText("2.56 บาท");

    // T03: 30 orders -> revenue 1,256.40 / profit 756.40 / ROI 151.28%; target profit 1,000 -> 36 orders
    await page.getByTestId("preset-orders-30").click();
    await expect(page.getByTestId("calc-revenue-output")).toContainText("1,256.40 บาท");
    await expect(page.getByTestId("calc-profit-output")).toContainText("756.40 บาท");
    await expect(page.getByTestId("calc-roi-output")).toContainText("151.28%");
    await expect(page.getByTestId("calc-summary-sentence")).toContainText("756.40");

    await page.locator("#calc-target-profit").fill("1000");
    await expect(page.getByTestId("calc-target-profit-output")).toContainText("36 ออเดอร์");

    // T04: Cap 30 THB -> 17 orders; + V=5 -> margin 25.00 THB & break-even 20 orders
    await page.locator("#calc-cap-policy").selectOption("capped");
    await page.locator("#calc-cap-baht").fill("30");
    await expect(page.getByTestId("calc-commission-output")).toContainText("30.00 บาท");
    await expect(page.getByTestId("calc-breakeven-output")).toContainText("17 ออเดอร์");

    await page.locator("#calc-var").fill("5");
    await expect(page.getByTestId("calc-margin-output")).toContainText("25.00 บาท");
    await expect(page.getByTestId("calc-breakeven-output")).toContainText("20 ออเดอร์");

    // Save scenario & verify reload persistence + reset to source
    await page.getByTestId("scenario-name-input").fill("ฉากจำลอง T04 เพดาน 30");
    await page.getByTestId("save-scenario-btn").click();
    await expect(page.getByText("ฉากจำลอง T04 เพดาน 30").first()).toBeVisible();

    await page.getByTestId("calc-reset-source-btn").click();
    await expect(page.getByTestId("calc-commission-output")).toContainText("41.88 บาท");
    expect(consoleErrors).toEqual([]);
  });

  test("T05: Calculator Edge Cases (0/blank/unknown-cap/cap=0/M<=0/F=0/totalCost=0) + Exact Satang 0 and 500.49 (50,049 satang) Studio Reload Persistence", async ({
    page,
  }) => {
    await page.goto("/shopee/products");
    await page.getByTestId("product-search-input").fill("9912345678901234567");
    await page.getByTestId("product-search-submit-btn").click();
    await page.getByRole("link", { name: "พัดลม, พกพา" }).first().click();
    await page.getByTestId("sku-btn-FAN-W").click();
    await expect(page.getByTestId("calc-commission-output")).toContainText("41.88 บาท");

    // 1. base = 0
    await page.locator("#calc-base").fill("0");
    await expect(page.getByTestId("calc-commission-output")).toContainText("0.00 บาท");
    await expect(page.getByTestId("calc-breakeven-output")).toHaveText("—");
    await expect(page.getByTestId("calculator-result-box")).not.toContainText("NaN");
    await expect(page.getByTestId("calculator-result-box")).not.toContainText("Infinity");

    // 2. rate = 0
    await page.locator("#calc-base").fill("349");
    await page.locator("#calc-rate").fill("0");
    await expect(page.getByTestId("calc-commission-output")).toContainText("0.00 บาท");
    await expect(page.getByTestId("calc-breakeven-output")).toHaveText("—");

    // 3. blank base
    await page.locator("#calc-rate").fill("12");
    await page.locator("#calc-base").fill("");
    await expect(page.getByTestId("calculator-result-box")).toContainText("ยังคำนวณยอดสุทธิไม่ได้");

    // 4. unknown cap -> shows pre-cap warning, never certifies net
    await page.locator("#calc-base").fill("349");
    await page.locator("#calc-cap-policy").selectOption("unknown");
    await expect(page.getByTestId("calc-precap-warning")).toContainText("41.88 บาท");
    await expect(page.getByTestId("calc-precap-warning")).toContainText("ยังไม่ยืนยันยอดสุทธิ");

    // 5. cap = 0
    await page.locator("#calc-cap-policy").selectOption("capped");
    await page.locator("#calc-cap-baht").fill("0");
    await expect(page.getByTestId("calc-commission-output")).toContainText("0.00 บาท");

    // 6. M < 0 (V = 50 > C = 41.88) -> warns loss per order, never negative break-even
    await page.locator("#calc-cap-policy").selectOption("none");
    await page.locator("#calc-var").fill("50");
    await expect(page.getByTestId("calc-margin-output")).toContainText("-8.12 บาท");
    await expect(page.getByTestId("calc-breakeven-output")).toHaveText("—");

    // 7. F = 0 and totalCost = 0 (N = 0, V = 0) -> no fake 0% ROI or Infinity
    await page.locator("#calc-var").fill("0");
    await page.locator("#calc-fixed").fill("0");
    await page.locator("#calc-target-orders").fill("0");
    await expect(page.getByTestId("calc-breakeven-output")).toContainText("0 ออเดอร์");
    await expect(page.getByTestId("calc-roi-output")).toHaveText("—");
    await expect(page.getByTestId("calculator-result-box")).not.toContainText("Infinity");
    await expect(page.getByTestId("calculator-result-box")).not.toContainText("NaN");

    // 8. Create brief with F = 0 -> Studio persists exact 0 (NEVER coerced to 500!)
    await page.locator("#calc-target-orders").fill("30");
    await page.getByTestId("detail-create-brief-btn").click();
    await expect(page).toHaveURL(/\/shopee\/studio\/proj_/);
    const projIdZero = page.url().split("/").pop()!;
    await expect(page.getByTestId("studio-fixed-cost-value")).toContainText("0.00 บาท");
    await page.reload();
    await expect(page.getByTestId("studio-fixed-cost-value")).toContainText("0.00 บาท");
    const projZeroRes = await page.request.get(`/api/projects/${projIdZero}`);
    expect(projZeroRes.ok()).toBe(true);
    const projZeroJson = (await projZeroRes.json()) as {
      project: { fixedCostSatang: number };
    };
    expect(projZeroJson.project.fixedCostSatang).toBe(0);

    // 9. Create brief with F = 500.49 -> Studio persists exact 500.49 (50,049 satang!)
    await page.goto("/shopee/products");
    await page.getByTestId("product-search-input").fill("9912345678901234567");
    await page.getByTestId("product-search-submit-btn").click();
    await page.getByRole("link", { name: "พัดลม, พกพา" }).first().click();
    await page.getByTestId("sku-btn-FAN-W").click();
    await page.locator("#calc-fixed").fill("500.49");
    await page.locator("#calc-var").fill("0");
    await page.getByTestId("detail-create-brief-btn").click();
    await expect(page).toHaveURL(/\/shopee\/studio\/proj_/);
    const projIdDec = page.url().split("/").pop()!;
    await expect(page.getByTestId("studio-fixed-cost-value")).toContainText("500.49 บาท");
    await page.reload();
    await expect(page.getByTestId("studio-fixed-cost-value")).toContainText("500.49 บาท");
    const projDecRes = await page.request.get(`/api/projects/${projIdDec}`);
    expect(projDecRes.ok()).toBe(true);
    const projDecJson = (await projDecRes.json()) as {
      project: { fixedCostSatang: number };
    };
    expect(projDecJson.project.fixedCostSatang).toBe(50049);
  });

  test("T06 & T07: Paired SKU Range (15–20, NOT 60) + Same-SKU Filter -> Exact SKU B flows into Saved & Studio", async ({
    page,
  }) => {
    await page.goto("/shopee/products");

    const t06t07Csv = [
      "platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      "shopee,9910000000000000606,770606,ร้านคู่รุ่น T06,ชุดทดสอบคู่รุ่น T06,SKU-A,รุ่น A 100/20%,100,100,20,none,10",
      "shopee,9910000000000000606,770606,ร้านคู่รุ่น T06,ชุดทดสอบคู่รุ่น T06,SKU-B,รุ่น B 300/5%,300,300,5,none,10",
      "shopee,9910000000000000707,770707,ร้านกรองรุ่น T07,สินค้ากรองรุ่นเดียวกัน T07,SKU-A,รุ่นถูกหมด 99/1%,99,99,1,none,0",
      "shopee,9910000000000000707,770707,ร้านกรองรุ่น T07,สินค้ากรองรุ่นเดียวกัน T07,SKU-B,รุ่นพร้อมขาย 499/20%,499,499,20,none,12",
    ].join("\n");

    await commitCsvViaModal(page, t06t07Csv);

    // T06: Search 9910000000000000606 -> paired commission range 15–20 THB (NEVER 60!)
    await page.getByTestId("product-search-input").fill("9910000000000000606");
    await page.getByTestId("product-search-submit-btn").click();
    const t06Row = page.getByTestId("product-table-row").filter({ hasText: "9910000000000000606" }).first();
    await expect(t06Row).toBeVisible();
    await expect(t06Row).toContainText(/15(\.00)?/);
    await expect(t06Row).toContainText(/20(\.00)?/);
    await expect(t06Row).not.toContainText(/฿60|60\.00/);

    await t06Row.getByRole("link", { name: "ชุดทดสอบคู่รุ่น T06" }).click();
    await expect(page.getByTestId("sku-commission-range-summary")).toContainText(/15(\.00)?/);
    await expect(page.getByTestId("sku-commission-range-summary")).toContainText(/20(\.00)?/);
    await expect(page.getByTestId("sku-commission-range-summary")).not.toContainText(/฿60|60\.00/);

    // T07: Filter maxPrice=100, minCommPct=10, inStockOnly=true -> MUST return 0 for 9910000000000000707
    await page.goto("/shopee/products");
    await page.getByTestId("product-search-input").fill("9910000000000000707");
    await page.getByTestId("product-search-submit-btn").click();
    await expect(page.getByTestId("product-table-row").filter({ hasText: "9910000000000000707" }).first()).toBeVisible();

    await page.getByLabel("ราคาสูงสุดด่วน").fill("100");
    await page.getByLabel("คอมมิชชันขั้นต่ำ %").fill("10");
    await page.getByTestId("more-filters-toggle").click();
    await page.getByRole("checkbox", { name: /มีสต๊อกพร้อมขาย/ }).first().check();
    await page.getByRole("button", { name: "เสร็จสิ้น" }).click();

    await expect(page.getByText("ไม่พบสินค้าที่ตรงกับเงื่อนไขที่กรอง")).toBeVisible();

    // Raise maxPrice to 500 -> MUST find product with matched SKU-B!
    await page.getByLabel("ราคาสูงสุดด่วน").fill("500");
    const t07Row = page.getByTestId("product-table-row").filter({ hasText: "9910000000000000707" }).first();
    await expect(t07Row).toBeVisible();
    await expect(t07Row).toContainText("รุ่นตรงเงื่อนไข: SKU-B");

    // Open Detail -> SKU-B must be pre-selected via ?variantId=
    await t07Row.getByRole("link", { name: "สินค้ากรองรุ่นเดียวกัน T07" }).click();
    await expect(page.getByTestId("sku-btn-SKU-B")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("calc-commission-output")).toContainText("99.80 บาท");

    // Save SKU-B -> check Saved board -> Create Brief -> Studio receives SKU-B!
    await page.getByTestId("detail-save-product-btn").click();
    await expect(page.getByTestId("detail-action-success")).toBeVisible();

    await page.getByTestId("detail-create-brief-btn").click();
    await expect(page).toHaveURL(/\/shopee\/studio\/proj_/);
    await expect(page.getByTestId("studio-sku-id")).toHaveText("SKU-B");

    await page.goto("/shopee/saved");
    await expect(page.getByText("สินค้ากรองรุ่นเดียวกัน T07")).toBeVisible();
    await expect(page.getByText("SKU-B").first()).toBeVisible();
  });

  test("T08: Identical Re-import Skips All + Partial SKU Update Preserves Unlisted SKU, Blank Does Not Overwrite, Zero Updates, Price History & Locked Shots Preserved", async ({
    page,
  }) => {
    // 1. Prepare Saved stage/notes & a Studio project with locked Shot 1 for 9912345678901234567
    await page.goto("/shopee/products");
    await page.getByTestId("product-search-input").fill("9912345678901234567");
    await page.getByTestId("product-search-submit-btn").click();
    await page.getByRole("link", { name: "พัดลม, พกพา" }).first().click();
    await page.getByTestId("sku-btn-FAN-W").click();
    await page.getByTestId("detail-save-product-btn").click();
    await expect(page.getByTestId("detail-action-success")).toBeVisible();

    // Update Saved stage & notes via API so we verify exact preservation
    const savedListRes = await page.request.get("/api/saved?platform=shopee");
    const savedListJson = (await savedListRes.json()) as {
      items: Array<{ id: string; externalProductId: string }>;
    };
    const fanSaved = savedListJson.items.find((i) => i.externalProductId === "9912345678901234567");
    expect(fanSaved).toBeTruthy();
    const patchSavedRes = await page.request.patch("/api/saved", {
      data: { itemId: fanSaved!.id, stage: "ready_to_shoot", notes: "โน้ตห้ามหาย-T08" },
    });
    expect(patchSavedRes.ok()).toBe(true);

    // Create brief & lock shot 1
    await page.getByTestId("detail-create-brief-btn").click();
    await expect(page).toHaveURL(/\/shopee\/studio\/proj_/);
    const studioUrl = page.url();
    const shot1Before = await page.getByTestId("shot-spoken-1").inputValue();
    await page.getByTestId("lock-shot-1").click();

    // 2. Re-import IDENTICAL sample-shopee-a.csv -> 0 new, 0 updated, 2 identical!
    await page.goto("/shopee/products");
    await page.getByTestId("open-add-product-btn").click();
    await page.getByTestId("bulk-file-input").setInputFiles(SAMPLE_SHOPEE_CSV);
    await page.getByTestId("bulk-proceed-review-btn").click();
    await expect(page.getByTestId("preview-summary-bar")).toContainText("ใหม่: 0");
    await expect(page.getByTestId("preview-summary-bar")).toContainText("อัปเดต: 0");
    await expect(page.getByTestId("preview-summary-bar")).toContainText("เหมือนเดิม: 2");
    await expect(page.getByTestId("confirm-commit-btn")).toBeDisabled();
    await page.getByTestId("close-add-product-modal-btn").click();

    // 3. Partial update: ONLY FAN-W (base 360, rate 15%, stock 0, blank shop_name) — FAN-B omitted!
    const partialUpdateCsv = [
      "platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      'shopee,9912345678901234567,777777,,"พัดลม, พกพา",FAN-W,ขาว,399,360,15,none,0',
    ].join("\n");
    await page.getByTestId("open-add-product-btn").click();
    await page.getByTestId("bulk-paste-textarea").fill(partialUpdateCsv);
    await page.getByTestId("bulk-proceed-review-btn").click();
    await expect(page.getByTestId("preview-summary-bar")).toContainText("อัปเดต: 1");
    await page.getByTestId("rights-attestation-checkbox").check();
    await page.getByTestId("confirm-commit-btn").click();
    await expect(page.getByTestId("import-commit-summary")).toBeVisible();
    await page.getByTestId("view-imported-products-btn").click();
    await expect(page).toHaveURL(/\/shopee\/products\/.*9912345678901234567/);

    // 4. Verify Detail: FAN-W updated (360 / 15% / stock 0), blank shop_name did NOT wipe "ร้านตัวอย่าง", FAN-B intact, Price History populated!
    await expect(page.getByText("ร้านตัวอย่าง")).toBeVisible();
    await expect(page.getByTestId("sku-btn-FAN-B")).toBeVisible();
    await page.getByTestId("sku-btn-FAN-W").click();
    await expect(page.getByTestId("calc-commission-output")).toContainText("54.00 บาท"); // 360 * 15%
    await expect(page.getByText("หมด (0)").first()).toBeVisible();

    await page.getByTestId("detail-tab-history").click();
    await expect(page.getByText("349").first()).toBeVisible();
    await expect(page.getByText("360").first()).toBeVisible();

    // 5. Verify Saved stage/notes preserved & Studio locked shot preserved + price-changed notice!
    const savedAfterRes = await page.request.get("/api/saved?platform=shopee");
    const savedAfterJson = (await savedAfterRes.json()) as {
      items: Array<{ id: string; stage: string; notes: string }>;
    };
    const fanSavedAfter = savedAfterJson.items.find((i) => i.id === fanSaved!.id);
    expect(fanSavedAfter?.stage).toBe("ready_to_shoot");
    expect(fanSavedAfter?.notes).toBe("โน้ตห้ามหาย-T08");

    await page.goto(studioUrl);
    await expect(page.getByTestId("shot-spoken-1")).toHaveValue(shot1Before);
    await expect(page.getByTestId("studio-price-changed-notice")).toBeVisible();
  });

  test("T09: Real Multi-Sheet XLSX (%-formatted 0.12 -> 12% NOT 1200%), TSV Paste, 0.12 Unit Toggle, Formula/Scientific-Notation/Cross-Platform/DEMO-Collision", async ({
    page,
  }) => {
    await page.goto("/shopee/products");
    await page.getByTestId("open-add-product-btn").click();

    // 1. Real multi-sheet XLSX upload (examples/sample-multi-sheet.xlsx)
    await page.getByTestId("bulk-file-input").setInputFiles(SAMPLE_XLSX);
    const sheetSelect = page.getByTestId("xlsx-sheet-select");
    await expect(sheetSelect).toBeVisible();
    const sheetOptionsText = await sheetSelect.textContent();
    expect(sheetOptionsText).toContain("ShopeeFeed");
    expect(sheetOptionsText).toContain("SummaryNotes");

    await page.getByTestId("bulk-proceed-review-btn").click();
    await expect(page.getByTestId("preview-summary-bar")).toBeVisible();
    const reviewContainer = page.getByTestId("import-review-virtual-container");
    // Verify 0.12 %-formatted cell in XLSX is 12% (NOT 1200%!) and 19-digit ID intact
    await expect(reviewContainer).toContainText("9912345678901234567");
    await expect(reviewContainer).toContainText("12%");
    await expect(reviewContainer).not.toContainText("1200%");

    // 2. Return to Step 1 -> TSV paste with 0.12 (no % sign) -> test both "percent" (0.12%) and "ratio" (12%)
    await page.getByRole("button", { name: /กลับไปขั้น 1/ }).click();
    const tsvWith012 = [
      "platform\tproduct_id\tshop_name\ttitle\tsku_id\tlist_price_thb\teligible_base_thb\tcommission_pct\tcap_policy",
      "shopee\t9910000000000000909\tร้าน TSV\tสินค้าทดสอบหน่วย 0.12\tUNIT-1\t1000\t1000\t0.12\tnone",
    ].join("\n");
    await page.getByTestId("bulk-paste-textarea").fill(tsvWith012);

    // Percent mode: 0.12 => 0.12% (1.20 THB)
    await page.locator('input[name="commissionUnitMode"][value="percent"]').check();
    await page.getByTestId("bulk-proceed-review-btn").click();
    await expect(reviewContainer).toContainText("0.12%");
    await expect(reviewContainer).toContainText("1.20 บาท");

    // Ratio mode: 0.12 => 12% (120.00 THB)
    await page.getByRole("button", { name: /กลับไปขั้น 1/ }).click();
    await page.locator('input[name="commissionUnitMode"][value="ratio"]').check();
    await page.getByTestId("bulk-proceed-review-btn").click();
    await expect(reviewContainer).toContainText("12%");
    await expect(reviewContainer).toContainText("120.00 บาท");

    // 3. Scientific notation ID (9.91E+18), formula injection, cross-platform row, and DEMO collision (9020000000000000001)
    await page.getByRole("button", { name: /กลับไปขั้น 1/ }).click();
    await page.locator('input[name="commissionUnitMode"][value="percent"]').check();
    const mixedDangerCsv = [
      "platform,product_id,shop_name,title,sku_id,list_price_thb,eligible_base_thb,commission_pct,cap_policy",
      'shopee,9.91E+18,ร้านพัง,"=CMD(|""/C calc""!A0)",SCI-1,299,250,10,none',
      "tiktok_shop,9010000000000000001,ร้านข้ามค่าย,สินค้า TikTok ในไฟล์ Shopee,CROSS-1,299,250,10,none",
      "shopee,9020000000000000001,ร้านชน DEMO,สินค้าชื่อของฉันชนรหัส DEMO,DEMO-COL,399,350,12,none",
    ].join("\n");
    await page.getByTestId("bulk-paste-textarea").fill(mixedDangerCsv);
    await expect(page.getByTestId("bulk-source-warnings")).toContainText("9.91E+18");

    await page.getByTestId("bulk-proceed-review-btn").click();
    await expect(page.getByTestId("preview-summary-bar")).toContainText("ต้องแก้: 2");
    await expect(page.getByTestId("preview-summary-bar")).toContainText("รหัสชน DEMO: 1");
    await expect(page.getByTestId("download-failed-rows-btn")).toBeVisible();
    await page.getByTestId("close-add-product-modal-btn").click();
  });

  test("T10: REAL Local Offline Thai+Eng OCR on sample-ocr-b.png + Rotate 90° + Crop + Multi-Image Queue & Cancel Without Hanging + Clipboard Paste", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    await page.goto("/tiktok_shop/products");
    await page.getByTestId("open-add-product-btn").click();
    await page.getByTestId("import-tab-screenshot").click();

    // 1. REAL local Tesseract.js OCR on examples/sample-ocr-b.png
    await page.getByTestId("screenshot-file-input").setInputFiles(SAMPLE_OCR_B);
    await expect(page.getByTestId("ocr-result-meta")).toBeVisible({ timeout: 45_000 });

    // Capture honest raw OCR text & pre-edit extracted values
    await page.getByTestId("toggle-ocr-raw-text-btn").click();
    const rawOcrText = (await page.getByTestId("ocr-raw-text").textContent()) ?? "";
    const ocrMetaText = (await page.getByTestId("ocr-result-meta").textContent()) ?? "";
    const preEdit = {
      title: await page.getByTestId("ocr-input-title").inputValue(),
      listPrice: await page.getByTestId("ocr-input-list-price").inputValue(),
      promoPrice: await page.getByTestId("ocr-input-promo-price").inputValue(),
      eligibleBase: await page.getByTestId("ocr-input-eligible-base").inputValue(),
      commissionPct: await page.getByTestId("ocr-input-commission-pct").inputValue(),
      capPolicy: await page.getByTestId("ocr-select-cap-policy").inputValue(),
      rating: await page.locator("#ocr-field-rating").inputValue(),
      sales: await page.getByTestId("ocr-input-sales").inputValue(),
      stock: await page.getByTestId("ocr-input-stock").inputValue(),
    };

    // Context safety assertions (T10):
    expect(rawOcrText.trim().length).toBeGreaterThan(15);
    expect(preEdit.commissionPct).toBe("12"); // NEVER 35% discount!
    expect(preEdit.commissionPct).not.toBe("35");
    expect(preEdit.stock).toBe(""); // NEVER 1.2K sales as stock!
    expect(preEdit.sales.toUpperCase()).toContain("1.2K");
    expect(preEdit.rating).toBe("4.9");
    expect(preEdit.eligibleBase).toBe(""); // Unconfirmed until user chooses!
    expect(preEdit.capPolicy).toBe("unknown");
    await expect(page.getByTestId("ocr-context-warnings")).toBeVisible();

    // Human review/edit verification
    await page.getByTestId("ocr-input-title").fill("พัดลมตั้งโต๊ะ รุ่นลมเย็น");
    await page.getByTestId("ocr-input-eligible-base").fill("389.35");
    await page.getByTestId("ocr-select-cap-policy").selectOption("none");
    await expect(page.getByTestId("ocr-live-commission")).toContainText("46.72 บาท");

    const postEdit = {
      title: await page.getByTestId("ocr-input-title").inputValue(),
      eligibleBase: await page.getByTestId("ocr-input-eligible-base").inputValue(),
      commissionPct: await page.getByTestId("ocr-input-commission-pct").inputValue(),
      capPolicy: await page.getByTestId("ocr-select-cap-policy").inputValue(),
    };
    console.log(
      "[T10 REAL OCR REPORT]",
      JSON.stringify({ meta: ocrMetaText, rawOcrText, preEdit, postEdit })
    );

    // 2. Rotate 90°, Crop toggle, Enhance toggle & Re-run OCR
    await page.getByTestId("ocr-rotate-btn").click();
    await expect(page.getByTestId("ocr-rotate-btn")).toContainText("90°");
    await page.getByTestId("ocr-crop-toggle-btn").click();
    await expect(page.getByTestId("ocr-crop-toggle-btn")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("ocr-enhance-toggle").click();
    await expect(page.getByTestId("ocr-enhance-toggle")).toHaveAttribute("aria-pressed", "true");

    // 3. Multi-image queue (rotated, blurry, multi) & Cancel All without hanging
    await page
      .getByTestId("screenshot-file-input")
      .setInputFiles([OCR_ROTATED, OCR_BLURRY, OCR_MULTI]);
    await expect(page.getByTestId("ocr-queue-item-1")).toBeVisible();
    await expect(page.getByTestId("ocr-queue-item-3")).toBeVisible();

    const cancelAllBtn = page.getByTestId("ocr-cancel-all-btn");
    if (await cancelAllBtn.isVisible()) {
      await cancelAllBtn.click();
    }
    // Wait briefly and confirm UI remains responsive and does not hang
    await expect(page.getByTestId("ocr-cancel-all-btn")).toBeHidden({ timeout: 20_000 });

    // 4. Test Clipboard Paste of PNG image triggers event-driven paste router
    const pngBase64 = fs.readFileSync(SAMPLE_OCR_B).toString("base64");
    await page.evaluate((b64) => {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], "pasted-ocr.png", { type: "image/png" });
      const dt = new DataTransfer();
      dt.items.add(file);
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
    }, pngBase64);
    await expect(page.getByTestId("modal-paste-notice")).toContainText("วางรูปภาพ");

    // Cancel any newly queued paste job cleanly before closing
    if (await page.getByTestId("ocr-cancel-all-btn").isVisible()) {
      await page.getByTestId("ocr-cancel-all-btn").click();
    }
    await page.getByTestId("close-add-product-modal-btn").click();
  });

  test("T11: TRUE OFFLINE TEST — Fresh Context Blocking ALL Non-Localhost Origins, Empty Cache Real OCR, Zero Screenshot Bytes to /api/*, Manual Fallback", async ({
    browser,
  }) => {
    test.setTimeout(120_000);

    const offlineContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const externalRequests: string[] = [];
    const apiImageLeaks: string[] = [];
    const localOcrAssetsLoaded: string[] = [];

    await offlineContext.route("**/*", async (route) => {
      const req = route.request();
      const url = req.url();
      if (!isLocalAppOrigin(url)) {
        externalRequests.push(`${req.method()} ${url}`);
        await route.abort("blockedbyclient");
        return;
      }
      if (url.includes("/ocr/")) {
        localOcrAssetsLoaded.push(new URL(url).pathname);
      }
      if (url.includes("/api/")) {
        const postBuf = req.postDataBuffer();
        const postText = req.postData() ?? "";
        const hasPngMagic =
          postBuf !== null &&
          postBuf.length >= 4 &&
          postBuf[0] === 0x89 &&
          postBuf[1] === 0x50 &&
          postBuf[2] === 0x4e &&
          postBuf[3] === 0x47;
        if (hasPngMagic || postText.includes("data:image/") || postText.includes("iVBORw0KGgo")) {
          apiImageLeaks.push(`${req.method()} ${url}`);
        }
      }
      await route.continue();
    });

    const page = await offlineContext.newPage();
    try {
      await page.goto("/tiktok_shop/products");
      await page.getByTestId("open-add-product-btn").click();
      await page.getByTestId("import-tab-screenshot").click();

      // Run REAL local OCR completely offline with fresh empty browser cache!
      await page.getByTestId("screenshot-file-input").setInputFiles(SAMPLE_OCR_B);
      await expect(page.getByTestId("ocr-result-meta")).toBeVisible({ timeout: 50_000 });
      await expect(page.getByTestId("ocr-input-commission-pct")).toHaveValue("12");

      // Confirm local OCR assets were served from localhost /ocr/* and ZERO external requests happened
      expect(externalRequests).toEqual([]);
      expect(localOcrAssetsLoaded.some((p) => p.includes("/ocr/worker.min.js"))).toBe(true);
      expect(localOcrAssetsLoaded.some((p) => p.includes("/ocr/lang/"))).toBe(true);

      // Confirm manual entry fallback works seamlessly offline
      await page.getByTestId("ocr-input-title").fill("สินค้าออฟไลน์กรอกแก้เอง");
      await page.getByTestId("ocr-input-product-id").fill("9010000000000001111");
      await page.getByTestId("ocr-input-eligible-base").fill("389.35");
      await page.getByTestId("ocr-select-cap-policy").selectOption("none");
      await page.getByTestId("ocr-send-to-review-btn").click();
      await expect(page.getByTestId("preview-summary-bar")).toContainText("ใหม่: 1");

      expect(apiImageLeaks).toEqual([]);
      expect(externalRequests).toEqual([]);
    } finally {
      await offlineContext.close();
    }
  });

  test("T12 & T13: Quick Import URL Allowlist Security (Sample C + Invalid/Short/Spoofed/Overlong/Video) + Multi-Source Merge (TikTok URL + sample-ocr-b.png) + Product-ID Switch Reset", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const externalRequests: string[] = [];
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (!isLocalAppOrigin(url)) {
        externalRequests.push(url);
        await route.abort("blockedbyclient");
        return;
      }
      await route.continue();
    });

    // T12 on Shopee Quick Import tab
    await page.goto("/shopee/products");
    await page.getByTestId("open-add-product-btn").click();
    await page.getByTestId("import-tab-quick").click();

    // 1. Sample C Shopee URL -> exact 19-digit ID & shopId 777777
    await page
      .getByTestId("quick-url-input")
      .fill("https://shopee.co.th/product/777777/9912345678901234567");
    await page.getByTestId("quick-resolve-btn").click();
    await expect(page.getByTestId("quick-resolve-item-0")).toContainText("9912345678901234567");
    await expect(page.getByTestId("quick-resolve-item-0")).toContainText("777777");

    // 2. Short link, wrong platform, spoofed domain, >25-digit ID, TikTok video URL -> ALL handled safely!
    const securityLines = [
      "https://s.shopee.co.th/abc123",
      "https://shop.tiktok.com/view/product/9010000000000000001",
      "https://shopee.co.th.evil.com/product/123/9912345678901234567",
      "123456789012345678901234567890",
      "https://www.tiktok.com/@creator/video/7999999999999999999",
    ].join("\n");
    await page.getByTestId("quick-url-input").fill(securityLines);
    await page.getByTestId("quick-resolve-btn").click();

    await expect(page.getByTestId("quick-resolve-item-0")).toContainText(
      "กรุณาวางลิงก์เต็มหรือรหัสสินค้า"
    );
    await expect(page.getByTestId("short-link-open-tab")).toHaveAttribute(
      "rel",
      /noopener/
    );
    await expect(page.getByTestId("quick-resolve-item-1")).toContainText("TikTok Shop");
    await expect(page.getByTestId("quick-resolve-item-2")).not.toContainText("Product ID:");
    await expect(page.getByTestId("quick-resolve-item-3")).not.toContainText("Product ID:");
    await expect(page.getByTestId("quick-resolve-item-4")).not.toContainText("Product ID:");
    expect(externalRequests).toEqual([]);
    await page.getByTestId("close-add-product-modal-btn").click();

    // T13 on TikTok Shop: Paste Sample C TikTok URL -> attach real sample-ocr-b.png into SAME draft -> confirm assumption -> save as 1 item!
    await page.goto("/tiktok_shop/products");
    await page.getByTestId("open-add-product-btn").click();
    await page.getByTestId("import-tab-quick").click();

    // Resolve Sample C TikTok URL (extracts 19-digit ID, NO shopId!)
    await page
      .getByTestId("quick-url-input")
      .fill("https://shop.tiktok.com/view/product/9010000000000000001");
    await page.getByTestId("quick-resolve-btn").click();
    await expect(page.getByTestId("quick-resolve-item-0")).toContainText("9010000000000000001");
    await expect(page.getByTestId("quick-resolve-item-0")).not.toContainText("Shop ID:");
    await page
      .getByTestId("quick-resolve-item-0")
      .getByRole("button", { name: "โหลดเข้าฟอร์มร่าง" })
      .click();
    await expect(page.getByTestId("quick-form-product-id")).toHaveValue("9010000000000000001");

    // Attach real screenshot sample-ocr-b.png into SAME draft
    await page.getByTestId("attach-screenshot-to-draft-btn").click();
    await expect(page.getByTestId("screenshot-linked-draft-banner")).toBeVisible();
    await page.getByTestId("screenshot-file-input").setInputFiles(SAMPLE_OCR_B);
    await expect(page.getByTestId("ocr-result-meta")).toBeVisible({ timeout: 45_000 });
    await page.getByTestId("merge-ocr-to-active-draft-btn").click();
    await expect(page.getByText("รวมข้อมูลเข้าในร่างเดียวกันเรียบร้อย")).toBeVisible();

    // Switch back to Quick tab: verify merged title, 12% rate, and unknown-cap warning before confirmation
    await page.getByTestId("import-tab-quick").click();
    await expect(page.getByTestId("quick-form-commission-pct")).toHaveValue("12");
    await expect(page.getByTestId("quick-form-title")).not.toHaveValue("");
    await page.getByTestId("quick-form-title").fill("พัดลมตั้งโต๊ะ รุ่นลมเย็น (T13 รวมร่าง)");
    await page.getByTestId("quick-form-eligible-base").fill("389.35");

    // Unknown cap warns & displays pre-cap only until user confirms cap assumption
    await expect(page.getByTestId("quick-live-commission")).toContainText("ก่อนจำกัดเพดาน");
    await expect(page.getByTestId("quick-live-commission")).toContainText("ไม่ทราบเพดาน");

    // User confirms cap = none -> exact commission 46.72 THB
    await page.getByTestId("quick-form-cap-policy").selectOption("none");
    await expect(page.getByTestId("quick-live-commission")).toContainText("46.72 บาท");

    // Commit as 1 item
    await page.getByTestId("quick-send-to-review-btn").click();
    await expect(page.getByTestId("preview-summary-bar")).toContainText("ทั้งหมด 1 แถว");
    await page.getByTestId("rights-attestation-checkbox").check();
    await page.getByTestId("confirm-commit-btn").click();
    await expect(page.getByTestId("import-commit-summary")).toBeVisible();
    await expect(page.getByTestId("import-commit-summary").locator("p.text-xl").nth(0)).toHaveText("1");

    // T13 part 2: Switching URL/ID to another product MUST reset risky fields (prevent contamination!)
    await page.getByTestId("import-more-btn").click();
    await page.getByTestId("import-tab-quick").click();
    await page.getByTestId("quick-form-product-id").fill("9010000000000001313");
    await page.getByTestId("quick-form-title").fill("สินค้าชิ้นแรก T13");
    await page.getByTestId("quick-form-list-price").fill("599");
    await page.getByTestId("quick-form-eligible-base").fill("499");
    await page.getByTestId("quick-form-commission-pct").fill("15");

    // Now resolve a DIFFERENT product URL -> must reset risky fields!
    await page
      .getByTestId("quick-url-input")
      .fill("https://shop.tiktok.com/view/product/9010000000000001314");
    await page.getByTestId("quick-resolve-btn").click();
    await expect(page.getByTestId("quick-form-product-id")).toHaveValue("9010000000000001314");
    await expect(page.getByTestId("quick-merge-notice")).toBeVisible();
    await expect(page.getByTestId("quick-form-title")).toHaveValue("");
    await expect(page.getByTestId("quick-form-eligible-base")).toHaveValue("");
    await expect(page.getByTestId("quick-form-commission-pct")).toHaveValue("");

    expect(externalRequests).toEqual([]);
    await page.getByTestId("close-add-product-modal-btn").click();
  });

  test("T14–T16: Post-Preview Revision Invalidation (409) & Idempotency + Account/Workspace A vs B Isolation + Mock 500/422 State Preservation & Retry", async ({
    page,
    request,
  }) => {
    // T14 UI: Editing a row after checking rights invalidates revision & disables commit until re-confirmed
    await page.goto("/shopee/products");
    await page.getByTestId("open-add-product-btn").click();
    await page.getByTestId("bulk-paste-textarea").fill(
      [
        "platform,product_id,shop_name,title,sku_id,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
        "shopee,9910000000000001414,ร้าน T14,สินค้าก่อนแก้ T14,SKU-14,299,250,10,none,5",
      ].join("\n")
    );
    await page.getByTestId("bulk-proceed-review-btn").click();
    await expect(page.getByTestId("preview-summary-bar")).toContainText("ใหม่: 1");
    await page.getByTestId("rights-attestation-checkbox").check();
    await expect(page.getByTestId("confirm-commit-btn")).toBeEnabled();

    // Mutate row inline -> forces re-preview -> attestation MUST reset & commit button disabled!
    await page.getByTestId("review-edit-row-0").click();
    await expect(page.getByTestId("inline-row-editor")).toBeVisible();
    await page.getByTestId("inline-edit-title").fill("สินค้าหลังแก้ T14");
    await page.getByTestId("inline-edit-save-btn").click();
    await expect(page.getByTestId("preview-summary-bar")).toContainText("ใหม่: 1");
    await expect(page.getByTestId("rights-attestation-checkbox")).not.toBeChecked();
    await expect(page.getByTestId("confirm-commit-btn")).toBeDisabled();
    await page.getByTestId("close-add-product-modal-btn").click();

    // T14 API: Stale revisionHash -> 409 + Duplicate (batchId, chunkIndex) -> Idempotent (no duplicate rows)
    const t14Csv = [
      "platform,product_id,shop_name,title,sku_id,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      "shopee,9910000000000001415,ร้าน T14 API,สินค้าไอเด็มโพเทนต์ T14,SKU-IDEM,299,250,10,none,5",
    ].join("\n");
    const previewRes = await page.request.post("/api/imports/preview", {
      data: { platform: "shopee", rawCsv: t14Csv },
    });
    expect(previewRes.ok()).toBe(true);
    const previewJson = (await previewRes.json()) as { revisionHash: string };
    expect(previewJson.revisionHash).toBeTruthy();

    const staleCommit = await page.request.post("/api/imports/commit", {
      data: {
        platform: "shopee",
        rawCsv: t14Csv,
        revisionHash: "stale_hash_invalid_t14",
        rightsConfirmed: true,
        batchId: "batch_t14_stale",
      },
    });
    expect(staleCommit.status()).toBe(409);

    const commit1 = await page.request.post("/api/imports/commit", {
      data: {
        platform: "shopee",
        rawCsv: t14Csv,
        revisionHash: previewJson.revisionHash,
        rightsConfirmed: true,
        batchId: "batch_t14_idem_001",
        chunkIndex: 0,
        totalChunks: 1,
      },
    });
    expect(commit1.ok()).toBe(true);
    const commit2 = await page.request.post("/api/imports/commit", {
      data: {
        platform: "shopee",
        rawCsv: t14Csv,
        revisionHash: previewJson.revisionHash,
        rightsConfirmed: true,
        batchId: "batch_t14_idem_001",
        chunkIndex: 0,
        totalChunks: 1,
      },
    });
    expect(commit2.ok()).toBe(true);
    const commit2Json = (await commit2.json()) as { deduplicated?: boolean };
    expect(commit2Json.deduplicated).toBe(true);

    // T15: Same External ID across Account A vs Account B on TikTok Shop + Workspace B Isolation + Rapid Platform Toggle
    const accACsv = [
      "platform,product_id,shop_name,title,sku_id,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      "tiktok_shop,9010000000000001515,ร้านบัญชี A,สินค้าเฉพาะบัญชี A (T15),ACC-A,299,250,12,none,5",
    ].join("\n");
    const accBCsv = [
      "platform,product_id,shop_name,title,sku_id,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      "tiktok_shop,9010000000000001515,ร้านบัญชี B,สินค้าเฉพาะบัญชี B (T15),ACC-B,599,500,18,none,9",
    ].join("\n");
    const prevA = await (
      await page.request.post("/api/imports/preview", {
        data: { platform: "tiktok_shop", accountId: "tt_creator_demo_01", rawCsv: accACsv },
      })
    ).json();
    await page.request.post("/api/imports/commit", {
      data: {
        platform: "tiktok_shop",
        accountId: "tt_creator_demo_01",
        rawCsv: accACsv,
        revisionHash: prevA.revisionHash,
        rightsConfirmed: true,
      },
    });
    const prevB = await (
      await page.request.post("/api/imports/preview", {
        data: { platform: "tiktok_shop", accountId: "tt_creator_search_only", rawCsv: accBCsv },
      })
    ).json();
    await page.request.post("/api/imports/commit", {
      data: {
        platform: "tiktok_shop",
        accountId: "tt_creator_search_only",
        rawCsv: accBCsv,
        revisionHash: prevB.revisionHash,
        rightsConfirmed: true,
      },
    });

    await page.goto("/tiktok_shop/products");
    const accSelect = page.getByLabel("เลือกพื้นที่บัญชี");
    await accSelect.selectOption("tt_creator_demo_01");
    await page.getByTestId("product-search-input").fill("9010000000000001515");
    await page.getByTestId("product-search-submit-btn").click();
    await expect(page.getByTestId("product-table-row").filter({ hasText: "สินค้าเฉพาะบัญชี A (T15)" }).first()).toBeVisible();
    await expect(page.getByText("สินค้าเฉพาะบัญชี B (T15)")).toHaveCount(0);

    await accSelect.selectOption("tt_creator_search_only");
    await expect(page.getByTestId("product-table-row").filter({ hasText: "สินค้าเฉพาะบัญชี B (T15)" }).first()).toBeVisible();
    await expect(page.getByText("สินค้าเฉพาะบัญชี A (T15)")).toHaveCount(0);

    // Workspace B cross-tenant isolation
    const loginB = await request.post("/api/auth/login", {
      data: { email: "agency-b@pakclip.local", password: "pakclip-demo-b" },
    });
    expect(loginB.ok()).toBe(true);
    const searchB = await request.post("/api/catalog/search", {
      data: { platform: "tiktok_shop", query: "9010000000000001515" },
    });
    expect(searchB.ok()).toBe(true);
    const searchBJson = (await searchB.json()) as { items: unknown[] };
    expect(searchBJson.items.length).toBe(0);

    // Rapid platform toggle TikTok -> Shopee -> zero TikTok bleed
    await page.getByTestId("switch-platform-shopee").click();
    await expect(page).toHaveURL(/\/shopee\/products/);
    await expect(page.getByText("สินค้าเฉพาะบัญชี B (T15)")).toHaveCount(0);

    // T16: Mock HTTP 500 on POST /api/saved & HTTP 422 on POST /api/projects -> preserves inputs/state + Retry works!
    await page.getByTestId("product-search-input").fill("9910000000000001415");
    await page.getByTestId("product-search-submit-btn").click();
    await page.getByRole("link", { name: "สินค้าไอเด็มโพเทนต์ T14" }).first().click();
    await expect(page.locator("#calc-fixed")).toBeVisible();
    await page.locator("#calc-fixed").fill("321.50");

    // 1. Mock 500 on POST /api/saved once
    let savedMockHit = false;
    await page.route("**/api/saved", async (route) => {
      if (route.request().method() === "POST" && !savedMockHit) {
        savedMockHit = true;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, messageTh: "จำลองฐานข้อมูลขัดข้องชั่วคราว (HTTP 500)" }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByTestId("detail-save-product-btn").click();
    await expect(page.getByTestId("detail-action-error")).toContainText("HTTP 500");
    await expect(page.locator("#calc-fixed")).toHaveValue("321.50"); // Preserved!
    await page.getByTestId("detail-action-retry-btn").click();
    await expect(page.getByTestId("detail-action-success")).toBeVisible();
    await expect(page.locator("#calc-fixed")).toHaveValue("321.50");

    // 2. Mock 422 on POST /api/projects once
    let projMockHit = false;
    await page.route("**/api/projects", async (route) => {
      if (route.request().method() === "POST" && !projMockHit) {
        projMockHit = true;
        await route.fulfill({
          status: 422,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, messageTh: "จำลองข้อมูลไม่ครบ (HTTP 422)" }),
        });
        return;
      }
      await route.continue();
    });

    const detailUrlBefore = page.url();
    await page.getByTestId("detail-create-brief-btn").click();
    await expect(page.getByTestId("detail-action-error")).toContainText("HTTP 422");
    expect(page.url()).toBe(detailUrlBefore); // Did NOT navigate away!
    await expect(page.locator("#calc-fixed")).toHaveValue("321.50"); // Preserved!

    await page.getByTestId("detail-action-retry-btn").click();
    await expect(page).toHaveURL(/\/shopee\/studio\/proj_/);
    await expect(page.getByTestId("studio-fixed-cost-value")).toContainText("321.50 บาท");
    await page.reload();
    await expect(page.getByTestId("studio-fixed-cost-value")).toContainText("321.50 บาท");
  });

  test("T17: Local 10,000-Row Chunked Import, UI Virtualization (<50 DOM rows) & Timing Measurements", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    // Ensure session cookie is initialized on Shopee
    await page.goto("/shopee/products");
    await expect(page.getByTestId("open-add-product-btn")).toBeVisible();

    // Commit 10,000 synthetic Shopee products in 20 x 500 chunks sharing 1 parent batchId & revisionHash (real T17 batching!)
    // Use low commission (0.80 THB) so synthetic 10k rows sort below seeded DEMO rows on page 1.
    const CHUNK_SIZE = 500;
    const TOTAL_CHUNKS = 20;
    const batchId = `batch_e2e_10k_${Date.now()}`;
    const parentRevisionHash = `rev_e2e_10k_${Date.now()}`;
    const tImport0 = Date.now();
    for (let c = 0; c < TOTAL_CHUNKS; c++) {
      const lines = [
        "platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      ];
      for (let i = 0; i < CHUNK_SIZE; i++) {
        const seq = c * CHUNK_SIZE + i + 1;
        const extId = `988${String(seq).padStart(16, "0")}`;
        lines.push(
          `shopee,${extId},788001,ร้านทดสอบ 10K,สินค้าทดสอบหมื่นแถว #${seq},SKU10K-${seq},รุ่น ${seq},50,40,2,none,25`
        );
      }
      const chunkCsv = lines.join("\n");
      const commitRes = await page.request.post("/api/imports/commit", {
        data: {
          platform: "shopee",
          rawCsv: chunkCsv,
          revisionHash: parentRevisionHash,
          rightsConfirmed: true,
          batchId,
          chunkIndex: c,
          totalChunks: TOTAL_CHUNKS,
        },
      });
      expect(commitRes.ok()).toBe(true);
    }
    const chunkedImportMs = Date.now() - tImport0;

    await page.setViewportSize({ width: 1440, height: 900 });
    const tLoad0 = Date.now();
    await page.goto("/shopee/products");
    await expect(page.getByText(/10,0\d\d/).first()).toBeVisible({ timeout: 20_000 });
    const explorerLoadMs = Date.now() - tLoad0;

    const domRowsBeforeScroll = await page.getByTestId("product-table-row").count();
    expect(domRowsBeforeScroll).toBeGreaterThan(0);
    expect(domRowsBeforeScroll).toBeLessThan(50);

    // Measure virtualized scroll timing
    const tScroll0 = Date.now();
    await page.getByTestId("virtualized-table-container").evaluate((el) => {
      el.scrollTop = 3200;
      el.dispatchEvent(new Event("scroll"));
    });
    await page.waitForTimeout(120);
    const scrollMs = Date.now() - tScroll0;
    const domRowsAfterScroll = await page.getByTestId("product-table-row").count();
    expect(domRowsAfterScroll).toBeGreaterThan(0);
    expect(domRowsAfterScroll).toBeLessThan(50);

    // Measure indexed search timing on 10,000+ rows
    const tSearch0 = Date.now();
    await page.getByTestId("product-search-input").fill("9880000000000009999");
    await page.getByTestId("product-search-submit-btn").click();
    await expect(page.getByText("สินค้าทดสอบหมื่นแถว #9999").first()).toBeVisible();
    const searchMs = Date.now() - tSearch0;

    console.log(
      "[T17 UI 10K BENCHMARK]",
      JSON.stringify({
        chunkedImportMs,
        chunks: `${TOTAL_CHUNKS}x${CHUNK_SIZE}`,
        explorerLoadMs,
        scrollMs,
        searchMs,
        domRowsBeforeScroll,
        domRowsAfterScroll,
      })
    );
  });

  test("T18: Responsive (1440/1280/768/430/390/360px), Light & Dark, Keyboard & 44px Touch Targets, Axe WCAG AA (0 critical/serious), 0 Console/External Calls, Free Mode & Export Pack", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors: string[] = [];
    const server5xx: string[] = [];
    const externalRequests: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
    });
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (!isLocalAppOrigin(url)) {
        externalRequests.push(url);
        await route.abort("blockedbyclient");
        return;
      }
      await route.continue();
    });

    // 1. Desktop Light + Axe WCAG AA + Keyboard Escape on Modal + Zero Fake LIVE status
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/tiktok_shop/products");
    await expect(page.getByTestId("open-add-product-btn")).toBeVisible();

    const bodyText = (await page.locator("body").textContent()) ?? "";
    expect(bodyText).not.toMatch(/\bLIVE API\b/i);

    const axeLight = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(
      axeLight.violations.filter((v) => v.impact === "critical" || v.impact === "serious")
    ).toEqual([]);

    // 44px touch target verification on primary CTAs
    const addBtnBox = await page.getByTestId("open-add-product-btn").boundingBox();
    const searchBtnBox = await page.getByTestId("product-search-submit-btn").boundingBox();
    expect(addBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(searchBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Keyboard navigation: open Add Product modal -> Axe check -> press Escape closes modal
    await page.getByTestId("open-add-product-btn").click();
    await expect(page.getByTestId("add-product-modal")).toBeVisible();
    const axeModal = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(
      axeModal.violations.filter((v) => v.impact === "critical" || v.impact === "serious")
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("add-product-modal")).toBeHidden();

    // 2. Dark Mode + Axe WCAG AA (wait for CSS transition-colors to settle before measuring contrast)
    await page.getByTestId("theme-toggle-btn").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(400);
    const axeDark = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(
      axeDark.violations.filter((v) => v.impact === "critical" || v.impact === "serious")
    ).toEqual([]);

    // Restore Light mode
    await page.getByTestId("theme-toggle-btn").click();
    await page.getByTestId("theme-toggle-btn").click();

    // 3. Responsive checks across ALL 6 viewports: 1440, 1280, 768, 430, 390, 360 -> <=2px horizontal overflow!
    for (const width of [1440, 1280, 768, 430, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/tiktok_shop/products");
      await expect(page.getByTestId("open-add-product-btn")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `Overflow at width ${width}px`).toBeLessThanOrEqual(2);
    }

    // 4. Free Mode Settings check (no API keys required, zero external sync)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings/connections");
    await expect(page.getByTestId("free-mode-connections-banner")).toBeVisible();
    const axeConn = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(
      axeConn.violations.filter((v) => v.impact === "critical" || v.impact === "serious")
    ).toEqual([]);

    await page.goto("/settings/usage");
    await expect(page.getByTestId("usage-free-mode-summary")).toBeVisible();

    // 5. Product Detail -> Axe check -> Studio -> Export Pack (ZIP) with zero API keys
    await page.goto("/shopee/products");
    await page.getByTestId("product-search-input").fill("9912345678901234567");
    await page.getByTestId("product-search-submit-btn").click();
    const t18RowLink = page
      .getByTestId("product-table-row")
      .filter({ hasText: "9912345678901234567" })
      .getByRole("link", { name: "พัดลม, พกพา" })
      .first();
    await expect(t18RowLink).toBeVisible();
    await t18RowLink.click();
    await expect(page).toHaveURL(/\/shopee\/products\/.*9912345678901234567/);
    await expect(page.getByTestId("hero-price-value")).toBeVisible();

    const axeDetail = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(
      axeDetail.violations.filter((v) => v.impact === "critical" || v.impact === "serious")
    ).toEqual([]);

    await page.getByTestId("detail-create-brief-btn").click();
    await expect(page).toHaveURL(/\/shopee\/studio\/proj_/);
    const projectId = page.url().split("/").pop()!;

    // Verify ZIP Export Pack works cleanly without any external API keys
    const exportRes = await page.request.post(`/api/projects/${projectId}/export`, {
      data: { format: "zip" },
    });
    expect(exportRes.ok()).toBe(true);
    const exportBuf = await exportRes.body();
    expect(exportBuf.length).toBeGreaterThan(100);
    // ZIP magic bytes PK\x03\x04
    expect(exportBuf[0]).toBe(0x50);
    expect(exportBuf[1]).toBe(0x4b);

    expect(consoleErrors).toEqual([]);
    expect(server5xx).toEqual([]);
    expect(externalRequests).toEqual([]);
  });

  test("T19: Local Product Image Upload (Detail + Explorer), Inline Product & Affiliate Links Editor (PATCH + Spoofed Domain Rejection), and Screenshot Crop-to-Image Attachment", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const unexpectedConsoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const server5xx: string[] = [];
    const externalRequests: string[] = [];

    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
    });
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      // Ignore expected 422 log from intentional spoofed-domain validation test & Tesseract WASM init warnings
      if (
        text.includes("status of 422") ||
        text.includes("Warning: Parameter not found:")
      ) {
        return;
      }
      unexpectedConsoleErrors.push(text);
    });
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (!isLocalAppOrigin(url)) {
        externalRequests.push(url);
        await route.abort("blockedbyclient");
        return;
      }
      await route.continue();
    });

    // 1. Seed a fresh Shopee product for self-contained image + links E2E
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/shopee/products");
    const t19Csv = [
      "platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      "shopee,9910000000000001919,771919,ร้านทดสอบรูปและลิงก์ T19,สินค้าทดสอบรูปและลิงก์ T19,IMG-19,สีมาตรฐาน,399,350,12,none,20",
    ].join("\n");
    await commitCsvViaModal(page, t19Csv);
    await expect(page).toHaveURL(/\/shopee\/products\/.*9910000000000001919/);
    await expect(page.getByRole("heading", { name: "สินค้าทดสอบรูปและลิงก์ T19" })).toBeVisible();

    // 2. Upload local product image on Product Detail (with explicit rights confirmation)
    await page.getByTestId("toggle-product-image-upload-btn").click();
    await page.getByTestId("detail-image-rights-checkbox").check();
    await page.getByTestId("detail-image-file-input").setInputFiles(SAMPLE_OCR_B);
    await expect(page.getByTestId("detail-image-feedback")).toBeVisible();

    const detailImg = page.locator('aside img[src^="/api/products/images/"]').first();
    await expect(detailImg).toBeVisible();
    await expect
      .poll(async () =>
        detailImg.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        })
      )
      .toBe(true);

    // Reload and confirm persistence
    await page.reload();
    await expect(detailImg).toBeVisible();
    await expect
      .poll(async () =>
        detailImg.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        })
      )
      .toBe(true);

    // 3. Inline Product Links Editor: reject spoofed domain (422), then save valid sourceUrl + affiliateUrl
    await page.getByTestId("edit-product-links-btn").click();
    await expect(page.getByTestId("product-links-editor")).toBeVisible();

    await page
      .getByTestId("detail-source-url-input")
      .fill("https://shopee.co.th.evil.com/product/771919/9910000000000001919");
    await page.getByTestId("save-product-links-btn").click();
    await expect(page.getByTestId("product-links-error")).toBeVisible();

    // Use 1-click canonical URL helper + add separate affiliate link
    const expectedSourceUrl = "https://shopee.co.th/product/771919/9910000000000001919";
    const expectedAffiliateUrl =
      "https://shopee.co.th/product/771919/9910000000000001919?af_siteid=pakclip19&utm_medium=affiliate";
    await page.getByTestId("use-canonical-url-btn").click();
    await expect(page.getByTestId("detail-source-url-input")).toHaveValue(expectedSourceUrl);
    await page.getByTestId("detail-affiliate-url-input").fill(expectedAffiliateUrl);
    await page.getByTestId("save-product-links-btn").click();

    await expect(page.getByTestId("product-links-editor")).toBeHidden();
    const openSourceLink = page.getByTestId("open-source-product-link");
    const openAffiliateLink = page.getByTestId("open-affiliate-product-link");
    await expect(openSourceLink).toBeVisible();
    await expect(openSourceLink).toHaveAttribute("href", expectedSourceUrl);
    await expect(openSourceLink).toHaveAttribute("rel", /noopener/);
    await expect(openAffiliateLink).toBeVisible();
    await expect(openAffiliateLink).toHaveAttribute("href", expectedAffiliateUrl);
    await expect(openAffiliateLink).toHaveAttribute("rel", /noopener/);

    // Verify WCAG AA on Product Detail with uploaded local image + both links
    const axeDetailWithImageAndLinks = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(
      axeDetailWithImageAndLinks.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious"
      )
    ).toEqual([]);

    // 4. Verify local image (naturalWidth > 0) AND external link + affiliate copy button on Product Explorer
    await page.goto("/shopee/products");
    await page.getByTestId("product-search-input").fill("9910000000000001919");
    await page.getByTestId("product-search-submit-btn").click();

    const explorerRow = page
      .getByTestId("product-table-row")
      .filter({ hasText: "9910000000000001919" })
      .first();
    await expect(explorerRow).toBeVisible();
    const explorerImg = explorerRow.locator('img[src^="/api/products/images/"]').first();
    await expect(explorerImg).toBeVisible();
    await expect
      .poll(async () =>
        explorerImg.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        })
      )
      .toBe(true);

    const explorerExtLink = explorerRow.locator('a[data-testid^="open-product-link-"]').first();
    await expect(explorerExtLink).toBeVisible();
    await expect(explorerExtLink).toHaveAttribute("href", expectedSourceUrl);
    await expect(explorerExtLink).toHaveAttribute("rel", /noopener/);
    await expect(explorerRow.locator('button[data-testid^="copy-affiliate-link-"]').first()).toBeVisible();

    // Check mobile 360px & 390px horizontal overflow with image + link buttons rendered on cards
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByTestId("product-card-9910000000000001919")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `Mobile card overflow at ${width}px`).toBeLessThanOrEqual(2);
    }

    // 5. Screenshot Import Tab: crop ONLY a selected region of sample-ocr-b.png -> attach to draft & commit!
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/tiktok_shop/products");
    await page.getByTestId("open-add-product-btn").click();
    await page.getByTestId("import-tab-screenshot").click();
    await page.getByTestId("screenshot-file-input").setInputFiles(SAMPLE_OCR_B);
    await expect(page.getByTestId("ocr-result-meta")).toBeVisible({ timeout: 45_000 });

    await page.getByTestId("ocr-select-product-crop-btn").click();
    await page.getByTestId("ocr-crop-rights-checkbox").check();
    await page.getByTestId("ocr-save-cropped-image-btn").click();

    const croppedPreview = page.getByTestId("ocr-cropped-image-preview");
    await expect(croppedPreview).toBeVisible();
    await expect(croppedPreview).toHaveAttribute("src", /^\/api\/products\/images\//);
    await expect
      .poll(async () =>
        croppedPreview.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        })
      )
      .toBe(true);

    await page.getByTestId("ocr-input-product-id").fill("9010000000000001920");
    await page.getByTestId("ocr-input-title").fill("พัดลมครอปจากรูปแคป T19");
    await page.getByTestId("ocr-input-eligible-base").fill("389.35");
    await page.getByTestId("ocr-select-cap-policy").selectOption("none");
    await page.getByTestId("ocr-send-to-review-btn").click();

    await expect(page.getByTestId("preview-summary-bar")).toContainText("ใหม่: 1");
    await page.getByTestId("rights-attestation-checkbox").check();
    await page.getByTestId("confirm-commit-btn").click();
    await expect(page.getByTestId("import-commit-summary")).toBeVisible();
    await page.getByTestId("view-imported-products-btn").click();

    await expect(page).toHaveURL(/\/tiktok_shop\/products\/.*9010000000000001920/);
    const committedImg = page.locator('aside img[src^="/api/products/images/"]').first();
    await expect(committedImg).toBeVisible();
    await expect
      .poll(async () =>
        committedImg.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        })
      )
      .toBe(true);
    await expect(page.getByTestId("open-source-product-link")).toHaveAttribute(
      "href",
      "https://shop.tiktok.com/view/product/9010000000000001920"
    );

    expect(pageErrors).toEqual([]);
    expect(server5xx).toEqual([]);
    expect(unexpectedConsoleErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
});
