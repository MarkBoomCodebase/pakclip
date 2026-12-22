import { describe, it, expect, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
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
import { assertWorkspaceOwnership, type AuthSession } from "@/server/auth/session";
import { APP_CONFIG } from "@/lib/config";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pakclip-int-"));
const testDbFile = path.join(tmpDir, "test.sqlite");

beforeEach(async () => {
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
