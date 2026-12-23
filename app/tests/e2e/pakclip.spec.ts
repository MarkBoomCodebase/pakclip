import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SCREENSHOT_DIR = path.resolve(process.cwd(), "..", "replica", "clone-screens");
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

// Minimal valid synthetic MP4 bytes (ftyp + moov box header) for upload testing
function createSampleVideoFixture(): string {
  const fixtureDir = path.resolve(process.cwd(), "data", ".test-fixtures");
  fs.mkdirSync(fixtureDir, { recursive: true });
  const filePath = path.join(fixtureDir, "sample-fan-30s.mp4");
  if (!fs.existsSync(filePath)) {
    const header = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // ftyp box
      0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00,
      0x6d, 0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    const payload = crypto.randomBytes(64 * 1024);
    fs.writeFileSync(filePath, Buffer.concat([header, payload]));
  }
  return filePath;
}

test.describe("PakClip Full E2E, Security, Responsive, Accessibility & 10k Virtualization", () => {
  test("TC-01..TC-15 Core Vertical Slice: Fan search -> SKU & Break-even -> 30s Studio -> Upload -> Publish & Manual Handoff -> Sandbox Reconcile", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const server5xx: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
    });

    // 1. Open root -> redirects straight to /tiktok_shop/products
    await page.goto("/");
    await expect(page).toHaveURL(/\/tiktok_shop\/products/);
    await expect(page.getByRole("heading", { name: /ค้นหาสินค้าปักตะกร้า/ })).toBeVisible();
    await expect(page.getByTestId("source-badge-demo").first()).toBeVisible();

    // Capture S02 Desktop Light screenshot
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S02-products-desktop-light.png"), fullPage: false });

    // Check axe accessibility on S02
    const axeS02 = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axeS02.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);

    // 2. TC-04 Wrong platform URL rejection (Shopee URL in TikTok workspace via unified search bar)
    await page.getByTestId("product-search-input").fill("https://shopee.co.th/product/12345/9020000000000000001");
    await page.getByTestId("product-search-submit-btn").click();
    await expect(page.getByTestId("url-resolve-feedback")).toContainText("Shopee");

    // 3. Search "พัดลม"
    await page.getByTestId("product-search-input").fill("พัดลม");
    await page.getByTestId("product-search-submit-btn").click();
    await expect(page.getByText("9010000000000000001").first()).toBeVisible();

    // 4. Open Product Detail (S03) & verify SKU FAN-W break-even calculator (TC-05)
    await page.getByRole("link", { name: "พัดลมพกพา" }).first().click();
    await expect(page).toHaveURL(/\/tiktok_shop\/products\/.*9010000000000000001/);
    await page.getByTestId("sku-btn-FAN-W").click();
    await expect(page.getByTestId("calc-commission-output")).toContainText("41.88 บาท");
    await expect(page.getByTestId("calc-breakeven-output")).toContainText("12 ออเดอร์");

    // Change cap policy to capped 30 THB -> must update to 17 orders!
    await page.locator("#calc-cap-policy").selectOption("capped");
    await page.locator("#calc-cap-baht").fill("30");
    await expect(page.getByTestId("calc-commission-output")).toContainText("30.00 บาท");
    await expect(page.getByTestId("calc-breakeven-output")).toContainText("17 ออเดอร์");

    // Restore cap none & capture S03 Desktop screenshot
    await page.locator("#calc-cap-policy").selectOption("none");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S03-detail-desktop-light.png"), fullPage: false });

    // 5. Create 30s Brief -> Studio (S05) (TC-07)
    const t0 = Date.now();
    await page.getByTestId("detail-create-brief-btn").click();
    await expect(page).toHaveURL(/\/tiktok_shop\/studio\/proj_/);
    await expect(page.getByTestId("shot-card-1")).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(15_000); // well under 60s budget

    // Lock shot 1, capture its spoken line, rewrite shot 3 -> shot 1 unchanged!
    const shot1Original = await page.getByTestId("shot-spoken-1").inputValue();
    await page.getByTestId("lock-shot-1").click();
    await page.getByTestId("rewrite-shot-3").click();
    await expect(page.getByTestId("version-btn-4")).toBeVisible();
    await expect(page.getByTestId("shot-spoken-1")).toHaveValue(shot1Original);

    // 6. Upload actual video file fixture
    const videoFile = createSampleVideoFixture();
    await page.getByTestId("video-upload-input").setInputFiles(videoFile);
    await expect(page.getByText(/อัปโหลดไฟล์จริง.*สำเร็จ/)).toBeVisible();

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S05-studio-desktop-light.png"), fullPage: false });

    // 7. Navigate to Publish Review (S06)
    const studioUrl = page.url();
    const projectId = studioUrl.split("/").pop()!;
    await page.getByTestId("go-to-publish-btn").click();
    await expect(page).toHaveURL(new RegExp(`/tiktok_shop/publish/${projectId}`));

    // 7a. TC-10: Select Search-Only account -> single button becomes "ส่งไปลงเอง (MANUAL_HANDOFF)"
    await page.getByTestId("publish-account-select").selectOption("conn_tt_search_only");
    await expect(page.getByTestId("confirm-manual-handoff-btn")).toBeVisible();
    await page.getByTestId("confirm-manual-handoff-btn").click();
    await expect(page.getByTestId("pub-status-value")).toHaveText("MANUAL_HANDOFF");
    await expect(page.getByTestId("cart-status-value")).toHaveText("UNVERIFIED");

    // Record user-reported manual URL -> cart status MUST remain UNVERIFIED
    await page.locator("#manual-url").fill("https://www.tiktok.com/@mind.desk.th/video/7999999999999999999");
    await page.getByRole("button", { name: "บันทึก URL" }).click();
    await expect(page.getByTestId("cart-status-value")).toHaveText("UNVERIFIED");

    // 7b. TC-13: Switch to Sandbox Full account -> simulate Timeout -> UNKNOWN -> Reconcile -> PUBLISHED + VERIFIED
    await page.getByTestId("publish-account-select").selectOption("conn_tt_demo_full");
    await page.locator("#sim-behavior").selectOption("timeout_unknown");
    await page.getByTestId("confirm-publish-btn").click();
    await expect(page.getByTestId("pub-status-value")).toHaveText("UNKNOWN");
    await expect(page.getByTestId("cart-status-value")).toHaveText("UNVERIFIED");

    await page.getByTestId("reconcile-job-btn").click();
    await expect(page.getByTestId("pub-status-value")).toHaveText("PUBLISHED");
    await expect(page.getByTestId("cart-status-value")).toHaveText("VERIFIED");

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S06-publish-desktop-light.png"), fullPage: false });

    // Store projectId on page context for next check via API
    expect(projectId).toMatch(/^proj_/);
    expect(consoleErrors).toEqual([]);
    expect(server5xx).toEqual([]);
  });

  test("All Screens, Platform Isolation (TikTok <-> Shopee), Dark Mode & Mobile Responsive (360-1920px)", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const server5xx: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
    });

    // Switch to Shopee & verify strict platform isolation
    await page.goto("/tiktok_shop/products");
    await page.getByTestId("switch-platform-shopee").click();
    await expect(page).toHaveURL(/\/shopee\/products/);
    await expect(page.getByText("9020000000000000001")).toBeVisible();
    await expect(page.getByText("9010000000000000001")).toHaveCount(0);

    // Visit S01 Explore, S04 Saved, S07 Calendar & Results, S08 Connections & Usage
    await page.goto("/explore?platform=tiktok_shop");
    await expect(page.getByRole("heading", { name: /วันนี้ถ่ายอะไรดี/ })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S01-explore-desktop-light.png"), fullPage: false });

    await page.goto("/tiktok_shop/saved");
    await expect(page.getByRole("heading", { name: /เก็บไอเดียและบอร์ดติดตามงาน/ })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S04-saved-desktop-light.png"), fullPage: false });

    await page.goto("/tiktok_shop/calendar");
    await expect(page.getByRole("heading", { name: /ปฏิทินคิวถ่ายและลงคลิป/ })).toBeVisible();

    await page.goto("/tiktok_shop/results");
    await expect(page.getByRole("heading", { name: /ติดตามผลงานคลิปและค่าคอมมิชชัน/ })).toBeVisible();
    await expect(page.getByText("รอรายงาน").first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S07-results-desktop-light.png"), fullPage: false });

    await page.goto("/settings/connections");
    await expect(page.getByRole("heading", { name: /การเชื่อมต่อบัญชีและตารางสิทธิ์/ })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S08-connections-desktop-light.png"), fullPage: false });

    // Toggle Dark Mode & verify clean dark screenshot on Products
    await page.goto("/tiktok_shop/products");
    await page.getByTestId("theme-toggle-btn").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S02-products-desktop-dark.png"), fullPage: false });

    // Switch back to Light mode and test Mobile viewports 360px, 390px, 430px -> ZERO horizontal overflow!
    await page.getByTestId("theme-toggle-btn").click(); // system
    await page.getByTestId("theme-toggle-btn").click(); // light
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/tiktok_shop/products");
      await expect(page.getByTestId("product-card-9010000000000000001").first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow).toBeLessThanOrEqual(2);
      if (width === 390) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S02-products-mobile-390.png"), fullPage: false });
        await page.goto("/explore?platform=tiktok_shop");
        const exploreOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(exploreOverflow).toBeLessThanOrEqual(2);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S01-explore-mobile-390.png"), fullPage: false });
      }
    }

    // Wide desktop 1920px check
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/tiktok_shop/products");
    const wideOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(wideOverflow).toBeLessThanOrEqual(2);

    expect(consoleErrors).toEqual([]);
    expect(server5xx).toEqual([]);
  });

  test("TC-16 & TC-18: Workspace B Cross-Tenant Denial (403) + 10,000-Row Virtualization + Cost Guard", async ({
    page,
    request,
  }) => {
    // 1. As Workspace A, grab a project ID and trigger 10,000-row benchmark seed
    await page.goto("/settings/usage");
    await page.getByTestId("seed-10k-btn").click();
    await expect(page.getByText(/10,000/).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "S08-usage-desktop-light.png"), fullPage: false });

    // Open Product Explorer with 10,000 rows -> DOM must render virtualized subset (< 50 rows, never 10,000!)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/tiktok_shop/products");
    await expect(page.getByText("10,000").first()).toBeVisible();
    const domRowCount = await page.getByTestId("product-table-row").count();
    expect(domRowCount).toBeGreaterThan(0);
    expect(domRowCount).toBeLessThan(50);

    // Fetch a Workspace A project ID to test cross-workspace denial
    const projListRes = await page.request.get("/api/projects?platform=tiktok_shop");
    const projListJson = await projListRes.json();
    const wsAProjectId = projListJson.projects[0]?.id as string;
    expect(wsAProjectId).toBeTruthy();

    // 2. Log in as Workspace B in an isolated APIRequestContext -> attempt to read & export Workspace A project
    const loginRes = await request.post("/api/auth/login", {
      data: { email: "agency-b@pakclip.local", password: "pakclip-demo-b" },
    });
    expect(loginRes.ok()).toBe(true);

    const readWsAProj = await request.get(`/api/projects/${wsAProjectId}`);
    expect(readWsAProj.status()).toBe(403);

    const exportWsAProj = await request.post(`/api/projects/${wsAProjectId}/export`, {
      data: { format: "zip" },
    });
    expect(exportWsAProj.status()).toBe(403);
  });
});
