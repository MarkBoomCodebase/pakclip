import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const mockCookieMap = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = mockCookieMap.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
  }),
}));

import {
  ensureLocalSqliteUpgraded,
  getCostGuardStatus,
  getDb,
  recordUsage,
  resetDbConnectionForTests,
} from "@/server/db/client";
import {
  ensureSeeded,
  resetSeedFlagForTests,
  seedBenchmarkRows,
} from "@/server/db/seed";
import {
  checkConnectionCapability,
  getPlatformAdapter,
  searchLocalCatalog,
} from "@/server/providers/adapters";
import {
  decryptSecret,
  encryptSecret,
  redactForLog,
  signWebhookBody,
  verifyWebhookSignature,
} from "@/server/crypto";
import {
  assertWorkspaceOwnership,
  createSessionForUser,
  SESSION_COOKIE_NAME,
  type AuthSession,
} from "@/server/auth/session";
import { APP_CONFIG } from "@/lib/config";
import {
  applyUserDraftEdit,
  createEmptyImportDraftRow,
  mergeDraftRows,
  type ImportDraftRow,
} from "@/lib/domain/import-draft";
import { buildCanonicalProductUrl } from "@/lib/domain/url-resolver";

import { POST as importPreviewPost } from "@/app/api/imports/preview/route";
import { POST as importCommitPost } from "@/app/api/imports/commit/route";
import { GET as importHistoryGet } from "@/app/api/imports/history/route";
import {
  GET as importDraftsGet,
  POST as importDraftsPost,
  DELETE as importDraftsDelete,
} from "@/app/api/imports/drafts/route";
import {
  GET as importPresetsGet,
  POST as importPresetsPost,
  DELETE as importPresetsDelete,
} from "@/app/api/imports/presets/route";
import {
  GET as scenariosGet,
  POST as scenariosPost,
  DELETE as scenariosDelete,
} from "@/app/api/scenarios/route";
import { POST as catalogSearchPost } from "@/app/api/catalog/search/route";
import { POST as catalogResolvePost } from "@/app/api/catalog/resolve/route";
import {
  GET as catalogProductGet,
  PATCH as catalogProductPatch,
} from "@/app/api/catalog/products/[id]/route";
import { GET as exploreGet } from "@/app/api/explore/route";
import { POST as productImagesPost } from "@/app/api/products/images/route";
import {
  GET as productImageGet,
  DELETE as productImageDelete,
} from "@/app/api/products/images/[id]/route";
import { GET as savedGet, POST as savedPost, PATCH as savedPatch } from "@/app/api/saved/route";
import { POST as projectsPost } from "@/app/api/projects/route";
import { GET as projectGet, PATCH as projectPatch } from "@/app/api/projects/[id]/route";
import { POST as projectBriefsPost } from "@/app/api/projects/[id]/briefs/route";
import { GET as connectionsGet } from "@/app/api/connections/route";
import { POST as connectionStartPost } from "@/app/api/connections/[provider]/start/route";
import { GET as usageGet, POST as usagePost } from "@/app/api/usage/route";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pakclip-int-"));
const testDbFile = path.join(tmpDir, "test.sqlite");

function makeJsonReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function loginAs(userId: string, workspaceId: string): Promise<void> {
  const { rawToken } = await createSessionForUser(userId, workspaceId);
  mockCookieMap.set(SESSION_COOKIE_NAME, rawToken);
}

function makeDraftRow(overrides: Partial<ImportDraftRow> & { platform: "tiktok_shop" | "shopee" }): ImportDraftRow {
  const base = createEmptyImportDraftRow({
    platform: overrides.platform,
    importMethod: overrides.importMethod ?? "file",
    observedAt: overrides.observedAt ?? "2026-12-23T04:00:00.000Z",
    rowId: overrides.rowId,
  });
  const merged: ImportDraftRow = {
    ...base,
    ...overrides,
    source: "MANUAL_IMPORT",
  };
  merged.isProductLevel = merged.skuId === null;
  return merged;
}

beforeEach(async () => {
  mockCookieMap.clear();
  resetDbConnectionForTests();
  resetSeedFlagForTests();
  if (fs.existsSync(testDbFile)) fs.rmSync(testDbFile, { force: true });
  process.env.PAKCLIP_LOCAL_DB_PATH = testDbFile;
  await ensureSeeded();
});

afterAll(() => {
  resetDbConnectionForTests();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Integration: SQLite Persistence, Seed, Isolation, Crypto, Providers & 10k Benchmark", () => {
  it("TC-01 & TC-02: seeds 30 products / 34 SKUs per platform separately and survives DB restart", async () => {
    const tt = await searchLocalCatalog({ workspaceId: "ws_demo_a", platform: "tiktok_shop", limit: 100 });
    const sp = await searchLocalCatalog({ workspaceId: "ws_demo_a", platform: "shopee", limit: 100 });

    expect(tt.totalCount).toBe(30);
    expect(sp.totalCount).toBe(30);

    const ttVariants = tt.items.reduce((sum, i) => sum + i.variants.length, 0);
    const spVariants = sp.items.reduce((sum, i) => sum + i.variants.length, 0);
    expect(ttVariants).toBe(34);
    expect(spVariants).toBe(34);

    // Ensure 19-digit IDs are exact strings and platforms never mix
    expect(tt.items.some((i) => i.externalProductId === "9010000000000000001")).toBe(true);
    expect(tt.items.some((i) => i.externalProductId === "9020000000000000001")).toBe(false);
    expect(sp.items.some((i) => i.externalProductId === "9020000000000000001")).toBe(true);

    // Simulate server restart by closing and reopening the SQLite file
    resetDbConnectionForTests();
    const afterRestart = await searchLocalCatalog({
      workspaceId: "ws_demo_a",
      platform: "tiktok_shop",
      query: "พัดลม",
    });
    expect(afterRestart.totalCount).toBe(1);
    expect(afterRestart.items[0].variants.map((v) => v.skuId).sort()).toEqual(["FAN-B", "FAN-W"]);
  });

  it("TC-09: TikTok >10MB uses chunked_large upload strategy and never silently truncates", async () => {
    const ttAdapter = getPlatformAdapter("tiktok_shop");
    const small = await ttAdapter.uploadVideo({
      sizeBytes: 5 * 1024 * 1024,
      sha256: "a".repeat(64),
      filename: "small.mp4",
      mode: "SANDBOX",
    });
    expect(small.uploadStrategy).toBe("direct");

    const large = await ttAdapter.uploadVideo({
      sizeBytes: 15 * 1024 * 1024,
      sha256: "b".repeat(64),
      filename: "large.mp4",
      mode: "SANDBOX",
    });
    expect(large.uploadStrategy).toBe("chunked_large");
  });

  it("TC-10: Search-only connection allows catalog_search & export_pack but denies video_publish & product_attach", async () => {
    expect((await checkConnectionCapability("ws_demo_a", "conn_tt_search_only", "catalog_search")).allowed).toBe(true);
    expect((await checkConnectionCapability("ws_demo_a", "conn_tt_search_only", "export_pack")).allowed).toBe(true);
    expect((await checkConnectionCapability("ws_demo_a", "conn_tt_search_only", "video_publish")).allowed).toBe(false);
    expect((await checkConnectionCapability("ws_demo_a", "conn_tt_search_only", "product_attach")).allowed).toBe(false);
  });

  it("TC-14 & TC-16: AES-256-GCM token encryption, HMAC webhook verification, log redaction & Workspace B denial", () => {
    const encrypted = encryptSecret("super-secret-oauth-token-123");
    expect(encrypted).not.toContain("super-secret");
    expect(decryptSecret(encrypted)).toBe("super-secret-oauth-token-123");

    const redacted = redactForLog({ access_token: "abc", password: "123", safeField: "ok" }) as Record<string, unknown>;
    expect(redacted.access_token).toBe("[REDACTED]");
    expect(redacted.password).toBe("[REDACTED]");
    expect(redacted.safeField).toBe("ok");

    const raw = JSON.stringify({ eventId: "evt_1", status: "PUBLISHED" });
    const sig = signWebhookBody(raw, "my-secret");
    expect(verifyWebhookSignature(raw, sig, "my-secret")).toBe(true);
    expect(verifyWebhookSignature(raw, "deadbeef", "my-secret")).toBe(false);

    const sessionB: AuthSession = {
      sessionId: "s_b",
      userId: "user_agency_b",
      email: "agency-b@pakclip.local",
      displayName: "B",
      workspaceId: "ws_demo_b",
      workspaceName: "Workspace B",
      role: "owner",
    };
    const denied = assertWorkspaceOwnership(sessionB, "ws_demo_a");
    expect(denied).not.toBeNull();
    expect(denied?.status).toBe(403);
  });

  it("TC-18: handles 10,000 rows with indexed pagination and triggers Cost Guard at 70% / 85%", async () => {
    const bench = await seedBenchmarkRows("ws_demo_a", "tiktok_shop", 10_000);
    expect(bench.totalNow).toBe(10_000);

    const t0 = Date.now();
    const page1 = await searchLocalCatalog({
      workspaceId: "ws_demo_a",
      platform: "tiktok_shop",
      limit: 100,
    });
    const elapsedMs = Date.now() - t0;

    expect(page1.totalCount).toBe(10_000);
    expect(page1.items).toHaveLength(100);
    expect(page1.nextCursor).toBe("100");
    expect(page1.queryPlanSummary).toContain("INDEX");
    expect(elapsedMs).toBeLessThan(500);

    // Cost Guard thresholds
    const limits = APP_CONFIG.cloudflareFreeLimits;
    await recordUsage("ws_demo_a", { rowsRead: Math.round(limits.d1RowsReadPerDay * 0.72) });
    expect((await getCostGuardStatus("ws_demo_a")).alertLevel).toBe("warning_70");

    await recordUsage("ws_demo_a", { rowsRead: Math.round(limits.d1RowsReadPerDay * 0.2) });
    const pausedStatus = await getCostGuardStatus("ws_demo_a");
    expect(pausedStatus.alertLevel).toBe("paused_85");
    expect(pausedStatus.backgroundJobsPaused).toBe(true);

    // Verify DB workspace flag was persisted
    const db = await getDb();
    const wsRow = await db.get<{ background_jobs_paused: number }>(
      `SELECT background_jobs_paused FROM workspaces WHERE id = 'ws_demo_a'`
    );
    expect(wsRow?.background_jobs_paused).toBe(1);
  });
});

describe("Integration: Free 4-Systems API Routes (T05, T07, T08, T14, T15, T16, T17)", () => {
  it("T05: persists exact 0 satang & 50,049 satang (500.49 THB) on projects and validates scenario numbers strictly (422)", async () => {
    await loginAs("user_creator_a", "ws_demo_a");
    const productPk = "prod_ws_demo_a_tiktok_shop_9010000000000000001";
    const variantId = `var_${productPk}_FAN-W`;

    // 1. Create project with fixedCostSatang = 0 (must stay 0, NEVER coerced to 500!)
    const resZero = await projectsPost(
      makeJsonReq("http://localhost/api/projects", "POST", {
        platform: "tiktok_shop",
        productPk,
        variantId,
        skuId: "FAN-W",
        fixedCostSatang: 0,
        variableCostSatang: 0,
        targetOrders: 30,
      })
    );
    expect(resZero.status).toBe(201);
    const jsonZero = (await resZero.json()) as { projectId: string; fixedCostSatang: number };
    expect(jsonZero.fixedCostSatang).toBe(0);

    const loadZero = await projectGet(new Request(`http://localhost/api/projects/${jsonZero.projectId}`), {
      params: Promise.resolve({ id: jsonZero.projectId }),
    });
    const loadZeroJson = (await loadZero.json()) as {
      project: { fixedCostSatang: number; variableCostSatang: number; targetOrders: number; selectedSkuId: string };
    };
    expect(loadZeroJson.project.fixedCostSatang).toBe(0);
    expect(loadZeroJson.project.variableCostSatang).toBe(0);
    expect(loadZeroJson.project.targetOrders).toBe(30);
    expect(loadZeroJson.project.selectedSkuId).toBe("FAN-W");

    // 2. Create project with 500.49 THB -> 50,049 satang exact
    const resDecimal = await projectsPost(
      makeJsonReq("http://localhost/api/projects", "POST", {
        platform: "tiktok_shop",
        productPk,
        variantId,
        skuId: "FAN-W",
        fixedCostSatang: 50049,
        variableCostSatang: 500,
        targetOrders: 12,
      })
    );
    expect(resDecimal.status).toBe(201);
    const jsonDec = (await resDecimal.json()) as { projectId: string };
    const loadDec = await projectGet(new Request(`http://localhost/api/projects/${jsonDec.projectId}`), {
      params: Promise.resolve({ id: jsonDec.projectId }),
    });
    const loadDecJson = (await loadDec.json()) as {
      project: { fixedCostSatang: number; variableCostSatang: number; targetOrders: number };
    };
    expect(loadDecJson.project.fixedCostSatang).toBe(50049);
    expect(loadDecJson.project.variableCostSatang).toBe(500);
    expect(loadDecJson.project.targetOrders).toBe(12);

    // 3. Reject negative fixedCostSatang & mismatched variantId (422)
    const resNeg = await projectsPost(
      makeJsonReq("http://localhost/api/projects", "POST", {
        platform: "tiktok_shop",
        productPk,
        variantId,
        fixedCostSatang: -100,
      })
    );
    expect(resNeg.status).toBe(422);

    const resWrongVar = await projectsPost(
      makeJsonReq("http://localhost/api/projects", "POST", {
        platform: "tiktok_shop",
        productPk,
        variantId: "var_nonexistent_sku",
        fixedCostSatang: 50000,
      })
    );
    expect(resWrongVar.status).toBe(422);

    // 4. Scenarios API: reject >100% rate & negative cost (422), allow valid 0 & decimal satang
    const badScen = await scenariosPost(
      makeJsonReq("http://localhost/api/scenarios", "POST", {
        productPk,
        variantPk: variantId,
        name: "Invalid Rate",
        inputs: { commissionPct: 120, fixedCostSatang: 0 },
        assumptions: {},
      })
    );
    expect(badScen.status).toBe(422);

    const goodScen = await scenariosPost(
      makeJsonReq("http://localhost/api/scenarios", "POST", {
        productPk,
        variantPk: variantId,
        name: "T05 Exact Scenario",
        inputs: { fixedCostSatang: 50049, variableCostSatang: 0, commissionBps: 1200, targetOrders: 30 },
        assumptions: { capPolicy: "none" },
      })
    );
    expect(goodScen.status).toBe(201);
    const scenJson = (await goodScen.json()) as { scenario: { id: string; version: number } };
    expect(scenJson.scenario.version).toBe(1);

    const listScen = await scenariosGet(
      new Request(`http://localhost/api/scenarios?productPk=${encodeURIComponent(productPk)}`)
    );
    const listScenJson = (await listScen.json()) as { scenarios: Array<{ id: string }> };
    expect(listScenJson.scenarios.some((s) => s.id === scenJson.scenario.id)).toBe(true);

    const delScen = await scenariosDelete(
      new Request(`http://localhost/api/scenarios?id=${encodeURIComponent(scenJson.scenario.id)}`, {
        method: "DELETE",
      })
    );
    expect(delScen.status).toBe(200);
  });

  it("T07: same-SKU EXISTS search prevents cross-SKU false matches and passes matchedVariantId to save & brief", async () => {
    await loginAs("user_creator_a", "ws_demo_a");
    const accountId = "acct_t07_shopee";

    const rows = [
      makeDraftRow({
        rowId: "r_t07_a",
        platform: "shopee",
        externalProductId: "9977000000000000007",
        shopId: "SHOP-T07",
        shopName: "ร้านทดสอบ T07",
        title: "โคมไฟสองรุ่น T07",
        category: "โต๊ะทำงาน",
        skuId: "SKU-A",
        variantName: "รุ่นถูกหมดสต๊อก",
        listPriceSatang: 9900,
        eligibleBaseSatang: 9900,
        commissionBps: 100, // 1%
        capPolicy: "none",
        stock: 0,
        canAttach: "no",
      }),
      makeDraftRow({
        rowId: "r_t07_b",
        platform: "shopee",
        externalProductId: "9977000000000000007",
        shopId: "SHOP-T07",
        shopName: "ร้านทดสอบ T07",
        title: "โคมไฟสองรุ่น T07",
        category: "โต๊ะทำงาน",
        skuId: "SKU-B",
        variantName: "รุ่นแพงมีของ",
        listPriceSatang: 49900,
        eligibleBaseSatang: 49900,
        commissionBps: 2000, // 20%
        capPolicy: "none",
        stock: 10,
        canAttach: "yes",
      }),
    ];

    const prevRes = await importPreviewPost(
      makeJsonReq("http://localhost/api/imports/preview", "POST", {
        platform: "shopee",
        accountId,
        draftRows: rows,
      })
    );
    const prevJson = (await prevRes.json()) as { revisionHash: string };

    const commitRes = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId,
        revisionHash: prevJson.revisionHash,
        rightsConfirmed: true,
        draftRows: rows,
      })
    );
    expect(commitRes.status).toBe(200);

    // Filter <= 100 THB & >= 10% & inStockOnly -> MUST return 0 (never mix A's price with B's comm/stock!)
    const missRes = await catalogSearchPost(
      makeJsonReq("http://localhost/api/catalog/search", "POST", {
        platform: "shopee",
        accountId,
        maxPriceBaht: 100,
        minCommissionPct: 10,
        inStockOnly: true,
      })
    );
    const missJson = (await missRes.json()) as { totalCount: number };
    expect(missJson.totalCount).toBe(0);

    // Filter <= 500 THB & >= 10% & inStockOnly -> MUST return 1 with matchedVariantId = SKU-B
    const hitRes = await catalogSearchPost(
      makeJsonReq("http://localhost/api/catalog/search", "POST", {
        platform: "shopee",
        accountId,
        maxPriceBaht: 500,
        minCommissionPct: 10,
        inStockOnly: true,
      })
    );
    const hitJson = (await hitRes.json()) as {
      totalCount: number;
      items: Array<{
        id: string;
        matchedVariantId: string | null;
        hasMultipleSkus: boolean;
        variants: Array<{ id: string; skuId: string }>;
      }>;
    };
    expect(hitJson.totalCount).toBe(1);
    const item = hitJson.items[0];
    const skuB = item.variants.find((v) => v.skuId === "SKU-B")!;
    expect(item.matchedVariantId).toBe(skuB.id);
    expect(item.hasMultipleSkus).toBe(true);

    // Save with exact matchedVariantId & create brief with SKU-B
    const saveRes = await savedPost(
      makeJsonReq("http://localhost/api/saved", "POST", {
        action: "add_item",
        platform: "shopee",
        accountId,
        productPk: item.id,
        variantId: skuB.id,
      })
    );
    expect(saveRes.status).toBe(200);

    const briefRes = await projectsPost(
      makeJsonReq("http://localhost/api/projects", "POST", {
        platform: "shopee",
        accountId,
        productPk: item.id,
        variantId: skuB.id,
        skuId: "SKU-B",
        fixedCostSatang: 50000,
      })
    );
    expect(briefRes.status).toBe(201);
    const briefJson = (await briefRes.json()) as { selectedSkuId: string; variantId: string };
    expect(briefJson.selectedSkuId).toBe("SKU-B");
    expect(briefJson.variantId).toBe(skuB.id);
  });

  it("T08: upsert distinguishes identical vs update, preserves blank/unlisted SKU/saved stage/notes/locked scripts, and logs price history", async () => {
    await loginAs("user_creator_a", "ws_demo_a");
    const accountId = "acct_t08_shopee";

    const sampleCsv = [
      "platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
      'shopee,9912345678901234567,777777,ร้านตัวอย่าง,"พัดลม, พกพา",FAN-W,ขาว,399,349,12,none,8',
      'shopee,9912345678901234567,777777,ร้านตัวอย่าง,"พัดลม, พกพา",FAN-B,ดำ,459,400,8,none,5',
    ].join("\n");

    // 1. Initial import
    const p1 = await importPreviewPost(
      makeJsonReq("http://localhost/api/imports/preview", "POST", {
        platform: "shopee",
        accountId,
        rawCsv: sampleCsv,
      })
    );
    const p1Json = (await p1.json()) as { revisionHash: string; summary: { newCount: number } };
    expect(p1Json.summary.newCount).toBe(2);

    const c1 = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId,
        rawCsv: sampleCsv,
        revisionHash: p1Json.revisionHash,
        rightsConfirmed: true,
      })
    );
    const c1Json = (await c1.json()) as {
      insertedProducts: number;
      insertedVariants: number;
      importedProductPks: string[];
    };
    expect(c1Json.insertedProducts).toBe(1);
    expect(c1Json.insertedVariants).toBe(2);
    const prodPk = c1Json.importedProductPks[0];

    // 2. Re-import identical -> skippedIdentical = 2, 0 updates
    const cIdent = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId,
        rawCsv: sampleCsv,
        rightsConfirmed: true,
      })
    );
    const cIdentJson = (await cIdent.json()) as {
      skippedIdentical: number;
      updatedVariants: number;
      insertedProducts: number;
    };
    expect(cIdentJson.skippedIdentical).toBe(2);
    expect(cIdentJson.updatedVariants).toBe(0);
    expect(cIdentJson.insertedProducts).toBe(0);

    // 3. Save product with stage="ready_to_shoot" & notes, then re-save -> stage & notes MUST NOT reset!
    await savedPost(
      makeJsonReq("http://localhost/api/saved", "POST", {
        action: "add_item",
        platform: "shopee",
        accountId,
        productPk: prodPk,
        skuId: "FAN-W",
        stage: "ready_to_shoot",
        notes: "โน้ตสำคัญห้ามหาย",
      })
    );
    // Re-save with default stage -> must keep "ready_to_shoot" and "โน้ตสำคัญห้ามหาย"!
    await savedPost(
      makeJsonReq("http://localhost/api/saved", "POST", {
        action: "add_item",
        platform: "shopee",
        accountId,
        productPk: prodPk,
        skuId: "FAN-W",
      })
    );
    const savedList = (await (
      await savedGet(new Request(`http://localhost/api/saved?platform=shopee&accountId=${accountId}`))
    ).json()) as { items: Array<{ id: string; productPk: string; stage: string; notes: string }> };
    const savedRow = savedList.items.find((it) => it.productPk === prodPk)!;
    expect(savedRow.stage).toBe("ready_to_shoot");
    expect(savedRow.notes).toBe("โน้ตสำคัญห้ามหาย");
    // Patch note just to be doubly sure
    await savedPatch(makeJsonReq("http://localhost/api/saved", "PATCH", { itemId: savedRow.id, notes: "โน้ตสำคัญห้ามหาย" }));

    // 4. Create creative project & lock shot 1 with custom spoken line
    const projRes = await projectsPost(
      makeJsonReq("http://localhost/api/projects", "POST", {
        platform: "shopee",
        accountId,
        productPk: prodPk,
        skuId: "FAN-W",
        fixedCostSatang: 50000,
      })
    );
    const projJson = (await projRes.json()) as { projectId: string };
    const projBefore = (await (
      await projectGet(new Request(`http://localhost/api/projects/${projJson.projectId}`), {
        params: Promise.resolve({ id: projJson.projectId }),
      })
    ).json()) as {
      versions: Array<{ id: string; shots: Array<Record<string, unknown>> }>;
    };
    const v0 = projBefore.versions[0];
    const lockedSpoken = "สคริปต์ที่ผู้ใช้ล็อกไว้เองห้ามแก้";
    const updatedShots = v0.shots.map((s, i) =>
      i === 0 ? { ...s, spokenLine: lockedSpoken, isLocked: true } : s
    );
    await projectPatch(
      makeJsonReq(`http://localhost/api/projects/${projJson.projectId}`, "PATCH", {
        scriptVersionId: v0.id,
        shots: updatedShots,
      }),
      { params: Promise.resolve({ id: projJson.projectId }) }
    );

    // 5. Update ONLY FAN-W: blank shop_name (must NOT overwrite!), explicit stock = 0 (MUST update!), base 349 -> 360
    const updateOnlyFanW = [
      makeDraftRow({
        rowId: "upd_fan_w",
        platform: "shopee",
        externalProductId: "9912345678901234567",
        shopId: "777777",
        shopName: null, // blank must NOT overwrite "ร้านตัวอย่าง"!
        title: "พัดลม, พกพา",
        skuId: "FAN-W",
        variantName: "ขาว",
        listPriceSatang: 39900,
        eligibleBaseSatang: 36000, // changed 34900 -> 36000
        commissionBps: 1200,
        capPolicy: "none",
        stock: 0, // explicit 0 MUST update 8 -> 0!
      }),
    ];
    const p2 = await importPreviewPost(
      makeJsonReq("http://localhost/api/imports/preview", "POST", {
        platform: "shopee",
        accountId,
        draftRows: updateOnlyFanW,
      })
    );
    const p2Json = (await p2.json()) as { revisionHash: string; summary: { updateCount: number } };
    expect(p2Json.summary.updateCount).toBe(1);

    const c2 = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId,
        revisionHash: p2Json.revisionHash,
        rightsConfirmed: true,
        draftRows: updateOnlyFanW,
      })
    );
    const c2Json = (await c2.json()) as { updatedProducts: number; updatedVariants: number };
    expect(c2Json.updatedProducts).toBe(1);
    expect(c2Json.updatedVariants).toBe(1);

    // Verify product detail: shopName kept, FAN-W updated (stock=0, base=36000), FAN-B preserved (stock=5), totalStock=5, priceHistory logged!
    const detRes = await catalogProductGet(
      new Request(`http://localhost/api/catalog/products/${encodeURIComponent(prodPk)}?platform=shopee&accountId=${accountId}`),
      { params: Promise.resolve({ id: prodPk }) }
    );
    const detJson = (await detRes.json()) as {
      product: { shopName: string; totalStock: number; minCommissionSatang: number; maxCommissionSatang: number };
      variants: Array<{ skuId: string; stock: number; eligibleBaseSatang: number }>;
      priceHistory: Array<{ fieldName: string; oldValue: string | null; newValue: string | null }>;
    };
    expect(detJson.product.shopName).toBe("ร้านตัวอย่าง");
    expect(detJson.variants).toHaveLength(2);
    expect(detJson.variants.find((v) => v.skuId === "FAN-W")?.stock).toBe(0);
    expect(detJson.variants.find((v) => v.skuId === "FAN-W")?.eligibleBaseSatang).toBe(36000);
    expect(detJson.variants.find((v) => v.skuId === "FAN-B")?.stock).toBe(5);
    expect(detJson.product.totalStock).toBe(5); // 0 + 5 = 5
    // Per-SKU commissions: FAN-W = 36000*12% = 4320, FAN-B = 40000*8% = 3200
    expect(detJson.product.minCommissionSatang).toBe(3200);
    expect(detJson.product.maxCommissionSatang).toBe(4320);
    expect(detJson.priceHistory.some((h) => h.fieldName === "eligible_base_satang" && h.oldValue === "34900" && h.newValue === "36000")).toBe(true);
    expect(detJson.priceHistory.some((h) => h.fieldName === "stock" && h.oldValue === "8" && h.newValue === "0")).toBe(true);

    // Verify creative_project got price_changed_notice while locked shot 1 stayed 100% untouched!
    const projAfter = (await (
      await projectGet(new Request(`http://localhost/api/projects/${projJson.projectId}`), {
        params: Promise.resolve({ id: projJson.projectId }),
      })
    ).json()) as {
      project: { priceChangedNotice: string | null; priceChangedSinceDraft: boolean };
      versions: Array<{ shots: Array<{ spokenLine: string; isLocked: boolean }> }>;
    };
    expect(projAfter.project.priceChangedSinceDraft).toBe(true);
    expect(projAfter.project.priceChangedNotice).toContain("eligible_base_satang");
    expect(projAfter.versions[0].shots[0].spokenLine).toBe(lockedSpoken);
    expect(projAfter.versions[0].shots[0].isLocked).toBe(true);

    // Verify drafts API stays strictly separate from catalog + presets & history APIs work
    const draftSave = await importDraftsPost(
      makeJsonReq("http://localhost/api/imports/drafts", "POST", {
        platform: "shopee",
        accountId,
        title: "ร่างยังไม่ครบไม่มีรหัส",
        rows: [makeDraftRow({ platform: "shopee", externalProductId: null, title: "ยังไม่กรอกรหัส" })],
      })
    );
    expect(draftSave.status).toBe(201);
    const draftJson = (await draftSave.json()) as { draft: { id: string } };
    const draftList = (await (
      await importDraftsGet(new Request(`http://localhost/api/imports/drafts?platform=shopee&accountId=${accountId}`))
    ).json()) as { drafts: Array<{ id: string }> };
    expect(draftList.drafts.some((dr) => dr.id === draftJson.draft.id)).toBe(true);
    expect((await importDraftsDelete(new Request(`http://localhost/api/imports/drafts?id=${draftJson.draft.id}`, { method: "DELETE" }))).status).toBe(200);

    const presetSave = await importPresetsPost(
      makeJsonReq("http://localhost/api/imports/presets", "POST", {
        name: "My Shopee Preset",
        platform: "shopee",
        mapping: { product_id: "Item ID", title: "Product Name" },
        unitMode: "ratio",
      })
    );
    expect(presetSave.status).toBe(201);
    const presetJson = (await presetSave.json()) as { preset: { id: string } };
    const presetsList = (await (
      await importPresetsGet(new Request("http://localhost/api/imports/presets?platform=shopee"))
    ).json()) as { presets: Array<{ id: string }> };
    expect(presetsList.presets.some((p) => p.id === presetJson.preset.id)).toBe(true);
    expect((await importPresetsDelete(new Request(`http://localhost/api/imports/presets?id=${presetJson.preset.id}`, { method: "DELETE" }))).status).toBe(200);

    const histJson = (await (
      await importHistoryGet(new Request(`http://localhost/api/imports/history?platform=shopee&accountId=${accountId}`))
    ).json()) as { batches: Array<{ id: string }> };
    expect(histJson.batches.length).toBeGreaterThanOrEqual(3);
  });

  it("T14: rejects stale revision (409 STALE_REVISION), enforces rightsConfirmed (400), and deduplicates retried batchId", async () => {
    await loginAs("user_creator_a", "ws_demo_a");
    const accountId = "acct_t14";
    const row1 = makeDraftRow({
      rowId: "r_t14_1",
      platform: "tiktok_shop",
      externalProductId: "9914000000000000014",
      title: "สินค้าทดสอบ T14",
      skuId: "T14-A",
      listPriceSatang: 25000,
      eligibleBaseSatang: 24000,
      commissionBps: 1000,
      capPolicy: "none",
      stock: 5,
    });

    const prevRes = await importPreviewPost(
      makeJsonReq("http://localhost/api/imports/preview", "POST", {
        platform: "tiktok_shop",
        accountId,
        draftRows: [row1],
      })
    );
    const { revisionHash } = (await prevRes.json()) as { revisionHash: string };

    // Missing rightsConfirmed -> 400
    const noRights = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "tiktok_shop",
        accountId,
        revisionHash,
        rightsConfirmed: false,
        draftRows: [row1],
      })
    );
    expect(noRights.status).toBe(400);

    // Mutate row AFTER preview -> 409 STALE_REVISION
    const mutated = { ...row1, listPriceSatang: 29900 };
    const staleRes = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "tiktok_shop",
        accountId,
        revisionHash,
        rightsConfirmed: true,
        draftRows: [mutated],
      })
    );
    expect(staleRes.status).toBe(409);
    const staleJson = (await staleRes.json()) as { code: string };
    expect(staleJson.code).toBe("STALE_REVISION");

    // Stale revisionHash with rawCsv MUST also return 409 STALE_REVISION
    const staleRawCsvRes = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId,
        batchId: "batch_t14_rawcsv_stale",
        revisionHash: "stale_hash_invalid_t14",
        rightsConfirmed: true,
        rawCsv:
          "platform,product_id,title,sku_id,list_price_thb\nshopee,9914000000000000099,สินค้าทดสอบ T14 CSV,SKU-1,199",
      })
    );
    expect(staleRawCsvRes.status).toBe(409);
    expect(((await staleRawCsvRes.json()) as { code: string }).code).toBe("STALE_REVISION");

    // Valid commit with explicit batchId -> succeeds, retry with same batchId deduplicates!
    const batchId = "batch_t14_idempotent_01";
    const firstCommit = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "tiktok_shop",
        accountId,
        batchId,
        revisionHash,
        rightsConfirmed: true,
        draftRows: [row1],
      })
    );
    expect(firstCommit.status).toBe(200);
    const firstJson = (await firstCommit.json()) as { deduplicated: boolean; insertedProducts: number };
    expect(firstJson.deduplicated).toBe(false);
    expect(firstJson.insertedProducts).toBe(1);

    const retryCommit = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "tiktok_shop",
        accountId,
        batchId,
        revisionHash,
        rightsConfirmed: true,
        draftRows: [row1],
      })
    );
    expect(retryCommit.status).toBe(200);
    const retryJson = (await retryCommit.json()) as { deduplicated: boolean };
    expect(retryJson.deduplicated).toBe(true);
  });

  it("T15: enforces strict workspace + platform + account isolation when same external_product_id exists across accounts & workspaces", async () => {
    const sharedExtId = "9915000000000000015";

    // Workspace A, Account A
    await loginAs("user_creator_a", "ws_demo_a");
    const rowWsAA = makeDraftRow({
      rowId: "r_wsA_a",
      platform: "shopee",
      externalProductId: sharedExtId,
      title: "สินค้า WS-A บัญชี A",
      skuId: "S-A",
      listPriceSatang: 10000,
    });
    const commitA = (await (
      await importCommitPost(
        makeJsonReq("http://localhost/api/imports/commit", "POST", {
          platform: "shopee",
          accountId: "acct_a",
          rightsConfirmed: true,
          draftRows: [rowWsAA],
        })
      )
    ).json()) as { importedProductPks: string[] };
    const pkA = commitA.importedProductPks[0];

    // Workspace A, Account B
    const rowWsAB = makeDraftRow({
      rowId: "r_wsA_b",
      platform: "shopee",
      externalProductId: sharedExtId,
      title: "สินค้า WS-A บัญชี B",
      skuId: "S-B",
      listPriceSatang: 20000,
    });
    const commitB = (await (
      await importCommitPost(
        makeJsonReq("http://localhost/api/imports/commit", "POST", {
          platform: "shopee",
          accountId: "acct_b",
          rightsConfirmed: true,
          draftRows: [rowWsAB],
        })
      )
    ).json()) as { importedProductPks: string[] };
    const pkB = commitB.importedProductPks[0];
    expect(pkA).not.toBe(pkB);

    // Workspace B, Account A
    await loginAs("user_agency_b", "ws_demo_b");
    const rowWsBA = makeDraftRow({
      rowId: "r_wsB_a",
      platform: "shopee",
      externalProductId: sharedExtId,
      title: "สินค้า WS-B บัญชี A",
      skuId: "S-WSB",
      listPriceSatang: 30000,
    });
    const commitWsB = (await (
      await importCommitPost(
        makeJsonReq("http://localhost/api/imports/commit", "POST", {
          platform: "shopee",
          accountId: "acct_a",
          rightsConfirmed: true,
          draftRows: [rowWsBA],
        })
      )
    ).json()) as { importedProductPks: string[] };
    const pkWsB = commitWsB.importedProductPks[0];

    // As Workspace B: trying to open Workspace A's productPk -> 404!
    const crossWs = await catalogProductGet(
      new Request(`http://localhost/api/catalog/products/${encodeURIComponent(pkA)}?platform=shopee`),
      { params: Promise.resolve({ id: pkA }) }
    );
    expect(crossWs.status).toBe(404);

    // As Workspace B: resolve returns ONLY Workspace B's match
    const resWsB = (await (
      await catalogResolvePost(
        makeJsonReq("http://localhost/api/catalog/resolve", "POST", {
          platform: "shopee",
          accountId: "acct_a",
          input: `https://shopee.co.th/product/12345/${sharedExtId}`,
        })
      )
    ).json()) as { localMatches: Array<{ productPk: string }> };
    expect(resWsB.localMatches).toHaveLength(1);
    expect(resWsB.localMatches[0].productPk).toBe(pkWsB);

    // Switch back to Workspace A:
    await loginAs("user_creator_a", "ws_demo_a");

    // External ID lookup WITHOUT accountId -> 409 AMBIGUOUS (never LIMIT 1!)
    const ambigRes = await catalogProductGet(
      new Request(`http://localhost/api/catalog/products/${sharedExtId}?platform=shopee`),
      { params: Promise.resolve({ id: sharedExtId }) }
    );
    expect(ambigRes.status).toBe(409);
    const ambigJson = (await ambigRes.json()) as { ambiguous: boolean; candidates: unknown[] };
    expect(ambigJson.ambiguous).toBe(true);
    expect(ambigJson.candidates).toHaveLength(2);

    // Cross-account PK lookup (pkA while scoped to acct_b) -> 404!
    const crossAcct = await catalogProductGet(
      new Request(`http://localhost/api/catalog/products/${encodeURIComponent(pkA)}?platform=shopee&accountId=acct_b`),
      { params: Promise.resolve({ id: pkA }) }
    );
    expect(crossAcct.status).toBe(404);

    // Search scoped to acct_a returns ONLY acct_a
    const searchA = (await (
      await catalogSearchPost(
        makeJsonReq("http://localhost/api/catalog/search", "POST", {
          platform: "shopee",
          accountId: "acct_a",
        })
      )
    ).json()) as { items: Array<{ id: string; accountId: string }> };
    expect(searchA.items.every((it) => it.accountId === "acct_a")).toBe(true);
    expect(searchA.items.some((it) => it.id === pkA)).toBe(true);
    expect(searchA.items.some((it) => it.id === pkB)).toBe(false);
  });

  it("T16: verifies idempotent SQLite migration on empty & pre-0003 DBs and Free Local Mode blocks external OAuth/AI without deleting tokens", async () => {
    // 1. Pre-0003 DB built from 0001_init.sql + 0002_media_chunks.sql with existing data
    const preDbPath = path.join(tmpDir, "pre-0003-test.sqlite");
    if (fs.existsSync(preDbPath)) fs.rmSync(preDbPath, { force: true });
    const mig0001 = fs.readFileSync(path.resolve(process.cwd(), "src/server/db/migrations/0001_init.sql"), "utf8");
    const mig0002 = fs.readFileSync(path.resolve(process.cwd(), "src/server/db/migrations/0002_media_chunks.sql"), "utf8");

    const preDb = new DatabaseSync(preDbPath);
    preDb.exec(mig0001);
    preDb.exec(mig0002);
    preDb.exec(`
      INSERT INTO workspaces (id, name, slug, created_at, updated_at) VALUES ('ws_pre', 'Pre WS', 'pre-ws', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO products (id, workspace_id, platform, account_id, source, external_product_id, shop_id, shop_name, title, category_l1, observed_at, data_as_of, created_at, updated_at)
        VALUES ('p_pre_1', 'ws_pre', 'shopee', 'acc_pre', 'MANUAL_IMPORT', '8800000001', 'S1', 'Shop', 'Pre Product', 'ครัว', '2026-01-01T00:00:00Z', '2026-01-01', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO creative_projects (id, workspace_id, platform, account_id, product_pk, external_product_id, source, title, budget_thb, product_snapshot_json, created_at, updated_at)
        VALUES ('proj_pre_1', 'ws_pre', 'shopee', 'acc_pre', 'p_pre_1', '8800000001', 'MANUAL_IMPORT', 'Pre Project', 500, '{}', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    `);

    const pass1 = ensureLocalSqliteUpgraded(preDb);
    expect(pass1.addedColumns).toHaveLength(16);
    const pass2 = ensureLocalSqliteUpgraded(preDb);
    expect(pass2.addedColumns).toHaveLength(0);

    // Existing row survived untouched
    const survived = preDb.prepare("SELECT title, budget_thb FROM creative_projects WHERE id = 'proj_pre_1'").get() as {
      title: string;
      budget_thb: number;
    };
    expect(survived.title).toBe("Pre Project");
    expect(survived.budget_thb).toBe(500);
    preDb.close();
    fs.rmSync(preDbPath, { force: true });

    // 2. Free Local Mode blocks outbound OAuth & external AI while preserving DB tokens intact
    await loginAs("user_creator_a", "ws_demo_a");
    const oauthRes = await connectionStartPost(
      makeJsonReq("http://localhost/api/connections/tiktok_shop_creator/start", "POST"),
      { params: Promise.resolve({ provider: "tiktok_shop_creator" }) }
    );
    expect(oauthRes.status).toBe(403);

    const aiToggleRes = await usagePost(
      makeJsonReq("http://localhost/api/usage", "POST", {
        action: "update_ai_settings",
        aiEnabled: true,
        aiDailyBudgetBaht: 100,
      })
    );
    expect(aiToggleRes.status).toBe(403);

    const connJson = (await (await connectionsGet(new Request("http://localhost/api/connections"))).json()) as {
      freeOfflineMode: boolean;
      connections: Array<{ id: string }>;
    };
    expect(connJson.freeOfflineMode).toBe(true);
    expect(connJson.connections.length).toBeGreaterThanOrEqual(5);

    const usageJson = (await (await usageGet(new Request("http://localhost/api/usage"))).json()) as {
      freeOfflineMode: boolean;
      workspaceSettings: { aiEnabled: boolean };
    };
    expect(usageJson.freeOfflineMode).toBe(true);
    expect(usageJson.workspaceSettings.aiEnabled).toBe(false);

    // External AI assist on briefs is blocked with 403 in Free Local Mode
    const projRes = await projectsPost(
      makeJsonReq("http://localhost/api/projects", "POST", {
        platform: "tiktok_shop",
        productPk: "prod_ws_demo_a_tiktok_shop_9010000000000000001",
        skuId: "FAN-W",
        fixedCostSatang: 50000,
      })
    );
    const { projectId } = (await projRes.json()) as { projectId: string };
    const aiBriefRes = await projectBriefsPost(
      makeJsonReq(`http://localhost/api/projects/${projectId}/briefs`, "POST", {
        action: "ai_assist_request",
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(aiBriefRes.status).toBe(403);
  });

  it("T17: commits 10,000 rows via chunked /api/imports/commit (20x500), verifies indexed search timing & EXPLAIN QUERY PLAN", async () => {
    await loginAs("user_creator_a", "ws_demo_a");
    const accountId = "acct_t17_bench";
    const batchId = "batch_t17_10k";
    const revisionHash = "rev_t17_10000_parent";
    const totalRows = 10_000;
    const chunkSize = 500;
    const totalChunks = totalRows / chunkSize;

    const tImportStart = Date.now();
    let totalInserted = 0;

    for (let c = 0; c < totalChunks; c++) {
      const chunkRows: ImportDraftRow[] = [];
      for (let j = 0; j < chunkSize; j++) {
        const seq = c * chunkSize + j + 1;
        const extId = `9817${String(seq).padStart(15, "0")}`;
        const price = (99 + (seq % 40) * 10) * 100;
        chunkRows.push(
          makeDraftRow({
            rowId: `t17_${seq}`,
            lineNumber: seq,
            platform: "shopee",
            externalProductId: extId,
            shopId: `SHOP-${(seq % 20) + 1}`,
            shopName: `ร้านทดสอบ #${(seq % 20) + 1}`,
            title: `สินค้าทดสอบความเร็ว T17 #${seq}`,
            category: seq % 2 === 0 ? "โต๊ะทำงาน" : "ครัว",
            skuId: `SKU-${seq}`,
            variantName: "มาตรฐาน",
            listPriceSatang: price,
            eligibleBaseSatang: price - 500,
            commissionBps: (8 + (seq % 12)) * 100,
            capPolicy: "none",
            stock: seq % 10 === 0 ? 0 : 12,
            canAttach: seq % 10 === 0 ? "no" : "yes",
          })
        );
      }

      const res = await importCommitPost(
        makeJsonReq("http://localhost/api/imports/commit", "POST", {
          platform: "shopee",
          accountId,
          batchId,
          revisionHash,
          rightsConfirmed: true,
          importMethod: "file",
          fileName: "t17-10k.csv",
          chunkIndex: c,
          totalChunks,
          draftRows: chunkRows,
        })
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as { insertedProducts: number };
      totalInserted += json.insertedProducts;
    }

    const importElapsedMs = Date.now() - tImportStart;
    expect(totalInserted).toBe(totalRows);

    // Search with T07 multi-SKU filters & measure timing + EXPLAIN QUERY PLAN
    const tSearchStart = Date.now();
    const searchRes = await catalogSearchPost(
      makeJsonReq("http://localhost/api/catalog/search", "POST", {
        platform: "shopee",
        accountId,
        maxPriceBaht: 300,
        minCommissionPct: 12,
        inStockOnly: true,
        limit: 50,
      })
    );
    const searchElapsedMs = Date.now() - tSearchStart;
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as {
      totalCount: number;
      items: unknown[];
      queryPlanSummary?: string;
    };
    expect(searchJson.totalCount).toBeGreaterThan(0);
    expect(searchJson.items).toHaveLength(50);
    expect(searchJson.queryPlanSummary).toContain("INDEX");
    expect(searchElapsedMs).toBeLessThan(1500);

    // Confirm full 10,000 count in account scope & import_batches record
    const allRes = (await (
      await catalogSearchPost(
        makeJsonReq("http://localhost/api/catalog/search", "POST", {
          platform: "shopee",
          accountId,
          limit: 50,
        })
      )
    ).json()) as { totalCount: number; queryPlanSummary?: string };
    expect(allRes.totalCount).toBe(10_000);
    expect(allRes.queryPlanSummary).toContain("INDEX");

    const histJson = (await (
      await importHistoryGet(new Request(`http://localhost/api/imports/history?platform=shopee&accountId=${accountId}`))
    ).json()) as { batches: Array<{ id: string; addedProducts: number; addedSkus: number; status: string }> };
    const batchRow = histJson.batches.find((b) => b.id === batchId);
    expect(batchRow).toBeDefined();
    expect(batchRow?.addedProducts).toBe(10_000);
    expect(batchRow?.addedSkus).toBe(10_000);
    expect(batchRow?.status).toBe("committed");

    console.log(
      `[T17 10k Benchmark] chunkedImportMs=${importElapsedMs}ms (20x500), filteredSearchMs=${searchElapsedMs}ms, plan="${searchJson.queryPlanSummary}"`
    );
  }, 30_000);

  it("0004 Migration, Local Product Images (POST/GET/DELETE), PATCH Links & Import Commit Image Preservation", async () => {
    // 1. Pre-0004 DB (0001 + 0002 + 0003) upgrades idempotently without losing existing rows
    const pre0004Path = path.join(tmpDir, "pre-0004-test.sqlite");
    if (fs.existsSync(pre0004Path)) fs.rmSync(pre0004Path, { force: true });
    const mig0001 = fs.readFileSync(path.resolve(process.cwd(), "src/server/db/migrations/0001_init.sql"), "utf8");
    const mig0002 = fs.readFileSync(path.resolve(process.cwd(), "src/server/db/migrations/0002_media_chunks.sql"), "utf8");
    const mig0003 = fs.readFileSync(path.resolve(process.cwd(), "src/server/db/migrations/0003_free_4_systems.sql"), "utf8");

    const pre0004Db = new DatabaseSync(pre0004Path);
    pre0004Db.exec(mig0001);
    pre0004Db.exec(mig0002);
    pre0004Db.exec(mig0003);
    pre0004Db.exec(`
      INSERT INTO workspaces (id, name, slug, created_at, updated_at)
        VALUES ('ws_pre4', 'Pre0004 WS', 'pre4-ws', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO products (id, workspace_id, platform, account_id, source, external_product_id, shop_id, shop_name, title, category_l1, observed_at, data_as_of, created_at, updated_at)
        VALUES ('p_pre4_1', 'ws_pre4', 'shopee', 'acc_pre4', 'MANUAL_IMPORT', '8800000004', '777777', 'Shop4', 'Pre0004 Product', 'ครัว', '2026-01-01T00:00:00Z', '2026-01-01', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    `);

    const upg1 = ensureLocalSqliteUpgraded(pre0004Db);
    expect(upg1.addedColumns).toEqual(["products.image_media_id", "products.image_rights_note"]);
    expect(upg1.tablesEnsured).toContain("product_images");
    const upg2 = ensureLocalSqliteUpgraded(pre0004Db);
    expect(upg2.addedColumns).toHaveLength(0);

    const survivedPre4 = pre0004Db
      .prepare("SELECT title, image_media_id FROM products WHERE id = 'p_pre4_1'")
      .get() as { title: string; image_media_id: string | null };
    expect(survivedPre4.title).toBe("Pre0004 Product");
    expect(survivedPre4.image_media_id).toBeNull();
    pre0004Db.close();
    fs.rmSync(pre0004Path, { force: true });

    // 2. Pure helpers: buildCanonicalProductUrl & mergeDraftRows image safety
    expect(buildCanonicalProductUrl("shopee", "9912345678901234567", "777777")).toBe(
      "https://shopee.co.th/product/777777/9912345678901234567"
    );
    expect(buildCanonicalProductUrl("shopee", "9912345678901234567", null)).toBeNull();
    expect(buildCanonicalProductUrl("shopee", "9912345678901234567", "DEMO-S-1")).toBeNull();
    expect(buildCanonicalProductUrl("tiktok_shop", "9010000000000000001", null)).toBe(
      "https://shop.tiktok.com/view/product/9010000000000000001"
    );
    expect(buildCanonicalProductUrl("tiktok_shop", "12345", null)).toBeNull();
    expect(buildCanonicalProductUrl("tiktok_shop", "1".repeat(26), null)).toBeNull();

    const imgDraftBase = applyUserDraftEdit(
      makeDraftRow({
        platform: "shopee",
        externalProductId: "9912345678901234567",
        imagePreviewUrl: "/api/products/images/img_keep",
      }),
      "imageMediaId",
      "img_keep"
    );
    const sameProdMerge = mergeDraftRows(
      imgDraftBase,
      {
        externalProductId: "9912345678901234567",
        imageMediaId: "img_incoming_overwrite_attempt",
        imagePreviewUrl: "/api/products/images/img_incoming_overwrite_attempt",
      },
      "screenshot"
    );
    expect(sameProdMerge.merged.imageMediaId).toBe("img_keep");
    expect(sameProdMerge.merged.imagePreviewUrl).toBe("/api/products/images/img_keep");
    expect(sameProdMerge.conflictsAdded.some((c) => c.field === "imageMediaId")).toBe(true);

    const diffProdReset = mergeDraftRows(
      imgDraftBase,
      { externalProductId: "9912345678901239999" },
      "link"
    );
    expect(diffProdReset.action).toBe("product_changed_reset");
    expect(diffProdReset.merged.imageMediaId).toBeNull();
    expect(diffProdReset.merged.imagePreviewUrl).toBeNull();
    expect(diffProdReset.resetFields).toContain("imageMediaId");

    // 3. POST /api/products/images: rightsConfirmed, magic bytes, size limit, PNG/JPEG/WebP, Workspace B 403
    await loginAs("user_creator_a", "ws_demo_a");

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
    ]);

    const makeImageUploadReq = (opts: {
      bytes: Uint8Array;
      filename?: string;
      contentType?: string;
      rightsConfirmed?: string;
      rightsType?: string;
      productPk?: string;
      width?: string;
      height?: string;
    }) => {
      const fd = new FormData();
      const copy = new Uint8Array(opts.bytes.byteLength);
      copy.set(opts.bytes);
      fd.append(
        "file",
        new File([copy.buffer], opts.filename ?? "crop.png", {
          type: opts.contentType ?? "application/octet-stream",
        })
      );
      if (opts.rightsConfirmed !== undefined) fd.append("rightsConfirmed", opts.rightsConfirmed);
      if (opts.rightsType !== undefined) fd.append("rightsType", opts.rightsType);
      if (opts.productPk !== undefined) fd.append("productPk", opts.productPk);
      if (opts.width !== undefined) fd.append("width", opts.width);
      if (opts.height !== undefined) fd.append("height", opts.height);
      return new Request("http://localhost/api/products/images", { method: "POST", body: fd });
    };

    // Missing/false rightsConfirmed -> 400
    const noRightsImg = await productImagesPost(
      makeImageUploadReq({ bytes: pngBytes, rightsConfirmed: "false" })
    );
    expect(noRightsImg.status).toBe(400);

    // Spoofed text/SVG bytes pretending to be PNG -> 400
    const spoofBytes = new TextEncoder().encode("<svg><script>alert(1)</script></svg>");
    const spoofRes = await productImagesPost(
      makeImageUploadReq({
        bytes: spoofBytes,
        filename: "fake.png",
        contentType: "image/png",
        rightsConfirmed: "true",
      })
    );
    expect(spoofRes.status).toBe(400);

    // > 2 MB image -> 413
    const tooBig = new Uint8Array(2 * 1024 * 1024 + 16);
    tooBig.set(pngBytes, 0);
    const tooBigRes = await productImagesPost(
      makeImageUploadReq({ bytes: tooBig, rightsConfirmed: "true" })
    );
    expect(tooBigRes.status).toBe(413);

    // Valid PNG upload (standalone for import commit)
    const upPngRes = await productImagesPost(
      makeImageUploadReq({
        bytes: pngBytes,
        filename: "crop-a.png",
        rightsConfirmed: "true",
        rightsType: "user_cropped",
        width: "400",
        height: "400",
      })
    );
    expect(upPngRes.status).toBe(201);
    const upPngJson = (await upPngRes.json()) as {
      ok: boolean;
      imageId: string;
      imageUrl: string;
      sizeBytes: number;
      mimeType: string;
    };
    expect(upPngJson.ok).toBe(true);
    expect(upPngJson.imageUrl).toBe(`/api/products/images/${upPngJson.imageId}`);
    expect(upPngJson.sizeBytes).toBe(pngBytes.byteLength);
    expect(upPngJson.mimeType).toBe("image/png");

    // Valid JPEG & WebP magic-byte detection
    const upJpegRes = await productImagesPost(
      makeImageUploadReq({ bytes: jpegBytes, filename: "photo.jpg", rightsConfirmed: "true", rightsType: "user_owned" })
    );
    expect(upJpegRes.status).toBe(201);
    const upJpegJson = (await upJpegRes.json()) as { imageId: string; mimeType: string };
    expect(upJpegJson.mimeType).toBe("image/jpeg");

    const upWebpRes = await productImagesPost(
      makeImageUploadReq({ bytes: webpBytes, filename: "crop.webp", rightsConfirmed: "true", rightsType: "brand_authorized" })
    );
    expect(upWebpRes.status).toBe(201);
    const upWebpJson = (await upWebpRes.json()) as { imageId: string; mimeType: string };
    expect(upWebpJson.mimeType).toBe("image/webp");

    // GET as Workspace A returns exact binary + security headers
    const getImgA = await productImageGet(
      new Request(`http://localhost/api/products/images/${upPngJson.imageId}`),
      { params: Promise.resolve({ id: upPngJson.imageId }) }
    );
    expect(getImgA.status).toBe(200);
    expect(getImgA.headers.get("Content-Type")).toBe("image/png");
    expect(getImgA.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(getImgA.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await getImgA.arrayBuffer())).toEqual(pngBytes);

    // 4. POST /api/imports/commit preserves imageMediaId & never overwrites with null on subsequent update
    const shopeeAccount = "acct_img_shopee";
    const draftWithImg = makeDraftRow({
      rowId: "r_img_1",
      platform: "shopee",
      externalProductId: "9944000000000000004",
      shopId: "777777",
      shopName: "ร้านรูปจริง",
      title: "พัดลมมีรูปจริงในเครื่อง",
      category: "โต๊ะทำงาน",
      skuId: "IMG-SKU-1",
      variantName: "ขาว",
      listPriceSatang: 39900,
      eligibleBaseSatang: 34900,
      commissionBps: 1200,
      capPolicy: "none",
      stock: 15,
      canAttach: "yes",
      imageMediaId: upPngJson.imageId,
      imagePreviewUrl: upPngJson.imageUrl,
    });

    const prevImgRes = await importPreviewPost(
      makeJsonReq("http://localhost/api/imports/preview", "POST", {
        platform: "shopee",
        accountId: shopeeAccount,
        draftRows: [draftWithImg],
      })
    );
    const prevImgJson = (await prevImgRes.json()) as { revisionHash: string };

    const commitImgRes = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId: shopeeAccount,
        revisionHash: prevImgJson.revisionHash,
        rightsConfirmed: true,
        draftRows: [draftWithImg],
      })
    );
    expect(commitImgRes.status).toBe(200);
    const commitImgJson = (await commitImgRes.json()) as { importedProductPks: string[] };
    const productPkA = commitImgJson.importedProductPks[0];

    // Verify product detail & product_images.product_pk link
    const detAfterCommit = (await (
      await catalogProductGet(
        new Request(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`),
        { params: Promise.resolve({ id: productPkA }) }
      )
    ).json()) as {
      product: {
        imageMediaId: string | null;
        imageUrl: string | null;
        canonicalUrl: string | null;
      };
    };
    expect(detAfterCommit.product.imageMediaId).toBe(upPngJson.imageId);
    expect(detAfterCommit.product.imageUrl).toBe(upPngJson.imageUrl);
    expect(detAfterCommit.product.canonicalUrl).toBe(
      "https://shopee.co.th/product/777777/9944000000000000004"
    );

    const db = await getDb();
    const linkedImgRow = await db.get<{ product_pk: string | null }>(
      `SELECT product_pk FROM product_images WHERE id = ?`,
      upPngJson.imageId
    );
    expect(linkedImgRow?.product_pk).toBe(productPkA);

    // Re-import updating stock ONLY with imageMediaId: null -> MUST preserve existing image_media_id!
    const reimportWithoutImg = makeDraftRow({
      rowId: "r_img_1_upd",
      platform: "shopee",
      externalProductId: "9944000000000000004",
      shopId: "777777",
      title: "พัดลมมีรูปจริงในเครื่อง",
      skuId: "IMG-SKU-1",
      stock: 9,
      imageMediaId: null,
    });
    const commitNoImgRes = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId: shopeeAccount,
        rightsConfirmed: true,
        draftRows: [reimportWithoutImg],
      })
    );
    expect(commitNoImgRes.status).toBe(200);
    const detAfterReimport = (await (
      await catalogProductGet(
        new Request(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`),
        { params: Promise.resolve({ id: productPkA }) }
      )
    ).json()) as { product: { imageMediaId: string | null; totalStock: number } };
    expect(detAfterReimport.product.imageMediaId).toBe(upPngJson.imageId);
    expect(detAfterReimport.product.totalStock).toBe(9);

    // 5. PATCH /api/catalog/products/[id]: valid links, separate clearing, spoofed/wrong-platform 422, image attach
    const badPatchCases = [
      { sourceUrl: "https://shopee.co.th.evil.com/product/777777/9944000000000000004" },
      { sourceUrl: "https://user:pass@shopee.co.th/product/777777/9944000000000000004" },
      { sourceUrl: "https://shop.tiktok.com/view/product/9010000000000000001" }, // wrong platform!
      { affiliateUrl: "javascript:alert(1)" },
      { affiliateUrl: "https://vt.tiktok.com/ZSN123456/" }, // wrong platform!
      { sourceUrl: "9944000000000000004" }, // bare ID is not a URL!
    ];
    for (const payload of badPatchCases) {
      const badRes = await catalogProductPatch(
        makeJsonReq(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`, "PATCH", payload),
        { params: Promise.resolve({ id: productPkA }) }
      );
      expect(badRes.status).toBe(422);
    }

    const validSourceUrl = "https://shopee.co.th/product/777777/9944000000000000004";
    const validAffiliateUrl = "https://s.shopee.co.th/affTest123";
    const goodPatch = await catalogProductPatch(
      makeJsonReq(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`, "PATCH", {
        sourceUrl: validSourceUrl,
        affiliateUrl: validAffiliateUrl,
        imageMediaId: upJpegJson.imageId,
        imageRightsNote: "ถ่ายจากสินค้าจริงบนโต๊ะ",
      }),
      { params: Promise.resolve({ id: productPkA }) }
    );
    expect(goodPatch.status).toBe(200);
    const goodPatchJson = (await goodPatch.json()) as {
      ok: boolean;
      product: {
        sourceUrl: string | null;
        affiliateUrl: string | null;
        canonicalUrl: string | null;
        imageMediaId: string | null;
        imageUrl: string | null;
        imageRightsNote: string | null;
      };
    };
    expect(goodPatchJson.ok).toBe(true);
    expect(goodPatchJson.product.sourceUrl).toBe(validSourceUrl);
    expect(goodPatchJson.product.affiliateUrl).toBe(validAffiliateUrl);
    expect(goodPatchJson.product.canonicalUrl).toBe(validSourceUrl);
    expect(goodPatchJson.product.imageMediaId).toBe(upJpegJson.imageId);
    expect(goodPatchJson.product.imageUrl).toBe(`/api/products/images/${upJpegJson.imageId}`);
    expect(goodPatchJson.product.imageRightsNote).toBe("ถ่ายจากสินค้าจริงบนโต๊ะ");

    // Verify returned in /api/catalog/search, /api/saved, and /api/explore (+ DEMO canonicalUrl === null)
    const searchRes = (await (
      await catalogSearchPost(
        makeJsonReq("http://localhost/api/catalog/search", "POST", {
          platform: "shopee",
          accountId: shopeeAccount,
        })
      )
    ).json()) as {
      items: Array<{
        id: string;
        imageMediaId: string | null;
        imageUrl: string | null;
        sourceUrl: string | null;
        affiliateUrl: string | null;
        canonicalUrl: string | null;
      }>;
    };
    const foundInSearch = searchRes.items.find((it) => it.id === productPkA)!;
    expect(foundInSearch.imageMediaId).toBe(upJpegJson.imageId);
    expect(foundInSearch.imageUrl).toBe(`/api/products/images/${upJpegJson.imageId}`);
    expect(foundInSearch.sourceUrl).toBe(validSourceUrl);
    expect(foundInSearch.affiliateUrl).toBe(validAffiliateUrl);
    expect(foundInSearch.canonicalUrl).toBe(validSourceUrl);

    // DEMO products MUST keep canonicalUrl === null
    const demoSearchRes = (await (
      await catalogSearchPost(
        makeJsonReq("http://localhost/api/catalog/search", "POST", {
          platform: "tiktok_shop",
          source: "DEMO",
          limit: 5,
        })
      )
    ).json()) as { items: Array<{ source: string; canonicalUrl: string | null }> };
    expect(demoSearchRes.items.length).toBeGreaterThan(0);
    expect(demoSearchRes.items.every((it) => it.canonicalUrl === null)).toBe(true);

    // Save item & check /api/saved returns imageUrl, sourceUrl, affiliateUrl, canonicalUrl
    await savedPost(
      makeJsonReq("http://localhost/api/saved", "POST", {
        action: "add_item",
        platform: "shopee",
        accountId: shopeeAccount,
        productPk: productPkA,
      })
    );
    const savedJson = (await (
      await savedGet(new Request(`http://localhost/api/saved?platform=shopee&accountId=${shopeeAccount}`))
    ).json()) as {
      items: Array<{
        productPk: string;
        imageUrl: string | null;
        sourceUrl: string | null;
        affiliateUrl: string | null;
        canonicalUrl: string | null;
      }>;
    };
    const savedItem = savedJson.items.find((it) => it.productPk === productPkA)!;
    expect(savedItem.imageUrl).toBe(`/api/products/images/${upJpegJson.imageId}`);
    expect(savedItem.sourceUrl).toBe(validSourceUrl);
    expect(savedItem.affiliateUrl).toBe(validAffiliateUrl);
    expect(savedItem.canonicalUrl).toBe(validSourceUrl);

    // Check /api/explore returns imageUrl, sourceUrl, affiliateUrl, canonicalUrl on topProducts
    const exploreJson = (await (
      await exploreGet(new Request("http://localhost/api/explore?platform=shopee"))
    ).json()) as {
      topProducts: Array<{
        id: string;
        source: string;
        imageUrl: string | null;
        sourceUrl: string | null;
        affiliateUrl: string | null;
        canonicalUrl: string | null;
      }>;
    };
    expect(exploreJson.topProducts.length).toBeGreaterThan(0);
    for (const tp of exploreJson.topProducts) {
      expect(tp).toHaveProperty("imageUrl");
      expect(tp).toHaveProperty("sourceUrl");
      expect(tp).toHaveProperty("affiliateUrl");
      expect(tp).toHaveProperty("canonicalUrl");
      if (tp.source === "DEMO") {
        expect(tp.canonicalUrl).toBeNull();
      }
    }

    // Clearing affiliateUrl with empty string clears ONLY affiliateUrl (keeps sourceUrl separate!)
    const clearAffRes = await catalogProductPatch(
      makeJsonReq(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`, "PATCH", {
        affiliateUrl: "",
      }),
      { params: Promise.resolve({ id: productPkA }) }
    );
    expect(clearAffRes.status).toBe(200);
    const clearAffJson = (await clearAffRes.json()) as {
      product: { sourceUrl: string | null; affiliateUrl: string | null };
    };
    expect(clearAffJson.product.sourceUrl).toBe(validSourceUrl);
    expect(clearAffJson.product.affiliateUrl).toBeNull();

    // 6. Strict Workspace B isolation (HTTP 403 on Workspace A's image GET/DELETE, image POST productPk, PATCH product, and commit imageMediaId!)
    await loginAs("user_agency_b", "ws_demo_b");

    const wsBGetImg = await productImageGet(
      new Request(`http://localhost/api/products/images/${upJpegJson.imageId}`),
      { params: Promise.resolve({ id: upJpegJson.imageId }) }
    );
    expect(wsBGetImg.status).toBe(403);

    const wsBDelImg = await productImageDelete(
      new Request(`http://localhost/api/products/images/${upJpegJson.imageId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: upJpegJson.imageId }) }
    );
    expect(wsBDelImg.status).toBe(403);

    const wsBUploadToAProd = await productImagesPost(
      makeImageUploadReq({
        bytes: pngBytes,
        rightsConfirmed: "true",
        productPk: productPkA,
      })
    );
    expect(wsBUploadToAProd.status).toBe(403);

    const wsBPatchAProd = await catalogProductPatch(
      makeJsonReq(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`, "PATCH", {
        sourceUrl: validSourceUrl,
      }),
      { params: Promise.resolve({ id: productPkA }) }
    );
    expect(wsBPatchAProd.status).toBe(403);

    // Workspace B attempting to commit using Workspace A's imageMediaId -> 403!
    const wsBCommitStealImg = await importCommitPost(
      makeJsonReq("http://localhost/api/imports/commit", "POST", {
        platform: "shopee",
        accountId: "acct_wsb",
        rightsConfirmed: true,
        draftRows: [
          makeDraftRow({
            platform: "shopee",
            externalProductId: "9944000000000000088",
            title: "พยายามแอบใช้รูป WS-A",
            imageMediaId: upJpegJson.imageId,
          }),
        ],
      })
    );
    expect(wsBCommitStealImg.status).toBe(403);

    // 7. Workspace A: POST with productPk attaches directly, and DELETE clears products.image_media_id
    await loginAs("user_creator_a", "ws_demo_a");

    const attachDirectRes = await productImagesPost(
      makeImageUploadReq({
        bytes: webpBytes,
        filename: "direct.webp",
        rightsConfirmed: "true",
        rightsType: "user_cropped",
        productPk: productPkA,
      })
    );
    expect(attachDirectRes.status).toBe(201);
    const attachDirectJson = (await attachDirectRes.json()) as { imageId: string; imageUrl: string };
    expect(attachDirectJson.imageUrl).toBe(`/api/products/images/${attachDirectJson.imageId}`);

    const detAfterDirect = (await (
      await catalogProductGet(
        new Request(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`),
        { params: Promise.resolve({ id: productPkA }) }
      )
    ).json()) as { product: { imageMediaId: string | null } };
    expect(detAfterDirect.product.imageMediaId).toBe(attachDirectJson.imageId);

    const delDirect = await productImageDelete(
      new Request(`http://localhost/api/products/images/${attachDirectJson.imageId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: attachDirectJson.imageId }) }
    );
    expect(delDirect.status).toBe(200);

    const getAfterDel = await productImageGet(
      new Request(`http://localhost/api/products/images/${attachDirectJson.imageId}`),
      { params: Promise.resolve({ id: attachDirectJson.imageId }) }
    );
    expect(getAfterDel.status).toBe(404);

    const detAfterDel = (await (
      await catalogProductGet(
        new Request(`http://localhost/api/catalog/products/${encodeURIComponent(productPkA)}`),
        { params: Promise.resolve({ id: productPkA }) }
      )
    ).json()) as { product: { imageMediaId: string | null; imageUrl: string | null } };
    expect(detAfterDel.product.imageMediaId).toBeNull();
    expect(detAfterDel.product.imageUrl).toBeNull();

    // Clean up extra unused WebP image
    expect(
      (
        await productImageDelete(
          new Request(`http://localhost/api/products/images/${upWebpJson.imageId}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: upWebpJson.imageId }) }
        )
      ).status
    ).toBe(200);
  });
});
