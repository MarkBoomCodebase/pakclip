import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import {
  getCostGuardStatus,
  getDb,
  nowIso,
  recordUsage,
  writeAuditEvent,
} from "@/server/db/client";
import { seedBenchmarkRows } from "@/server/db/seed";
import { APP_CONFIG } from "@/lib/config";
import { randomToken } from "@/server/crypto";
import {
  getFreeLocalModeSummary,
  isExternalAiAllowed,
  isFreeLocalMode,
} from "@/server/providers/capability";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const downloadBackup = searchParams.get("download") === "backup";

  const db = await getDb();
  const runtimeMode: "d1" | "sqlite" = db.driver === "d1" ? "d1" : "sqlite";
  const freeOfflineMode = isFreeLocalMode();
  const localMode = getFreeLocalModeSummary();

  if (downloadBackup) {
    // Safe snapshot dump via workspace-scoped JSON backup (never touches disk, never leaks other workspaces' rows or encrypted tokens!)
    const tables = [
      "products",
      "variants",
      "collections",
      "collection_items",
      "creative_projects",
      "script_versions",
      "shots",
      "calendar_entries",
      "performance_reports",
      "import_batches",
      "import_drafts",
      "import_mapping_presets",
      "product_price_history",
      "calculator_scenarios",
    ] as const;
    const backupTables: Record<string, unknown[]> = {};
    for (const tbl of tables) {
      backupTables[tbl] = await db.all<Record<string, unknown>>(
        `SELECT * FROM ${tbl} WHERE workspace_id = ?`,
        auth.session.workspaceId
      );
    }
    const backup = {
      exportedAt: nowIso(),
      workspaceId: auth.session.workspaceId,
      runtimeMode,
      freeOfflineMode,
      format: "pakclip-workspace-backup-v2",
      noteTh: "ไม่รวม OAuth token หรือข้อมูลลับ และแยกเฉพาะข้อมูลของ Workspace นี้เท่านั้น",
      tables: backupTables,
    };
    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: "backup.download",
      resourceType: "workspace_backup",
      summaryTh: "ดาวน์โหลดไฟล์สำรองฐานข้อมูลเฉพาะ Workspace (ปลอดข้อมูลลับ)",
    });

    return new NextResponse(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="pakclip-backup-${auth.session.workspaceId}-${nowIso().slice(0, 10)}.json"`,
      },
    });
  }

  const [costGuard, ws, auditLogs, ttCnt, spCnt, projCnt, pubCnt] = await Promise.all([
    getCostGuardStatus(auth.session.workspaceId),
    db.get<{
      ai_enabled: number;
      ai_daily_budget_satang: number;
      background_jobs_paused: number;
      retention_days: number;
    }>(
      `SELECT ai_enabled, ai_daily_budget_satang, background_jobs_paused, retention_days FROM workspaces WHERE id = ?`,
      auth.session.workspaceId
    ),
    db.all<Record<string, unknown>>(
      `SELECT id, action, resource_type, resource_id, platform, summary_th, created_at
       FROM audit_events WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 30`,
      auth.session.workspaceId
    ),
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM products WHERE workspace_id = ? AND platform = 'tiktok_shop'`,
      auth.session.workspaceId
    ),
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM products WHERE workspace_id = ? AND platform = 'shopee'`,
      auth.session.workspaceId
    ),
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM creative_projects WHERE workspace_id = ?`,
      auth.session.workspaceId
    ),
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM publication_jobs WHERE workspace_id = ?`,
      auth.session.workspaceId
    ),
  ]);

  const counts = {
    tiktokProducts: ttCnt?.cnt ?? 0,
    shopeeProducts: spCnt?.cnt ?? 0,
    projects: projCnt?.cnt ?? 0,
    publications: pubCnt?.cnt ?? 0,
  };

  return NextResponse.json({
    runtimeMode,
    freeOfflineMode,
    localMode,
    costGuard,
    freePlanLimits: APP_CONFIG.cloudflareFreeLimits,
    workspaceSettings: {
      aiEnabled: freeOfflineMode ? false : Boolean(ws?.ai_enabled),
      aiDailyBudgetSatang: freeOfflineMode ? 0 : ws?.ai_daily_budget_satang ?? 5000,
      aiBlockedByFreeMode: freeOfflineMode,
      backgroundJobsPaused: Boolean(ws?.background_jobs_paused),
      retentionDays: ws?.retention_days ?? 30,
    },
    counts,
    auditLogs,
  });
}

const usageActionSchema = z.object({
  action: z.enum([
    "toggle_pause_jobs",
    "update_ai_settings",
    "seed_10k_benchmark",
    "simulate_quota_pressure",
  ]),
  paused: z.boolean().optional(),
  aiEnabled: z.boolean().optional(),
  aiDailyBudgetBaht: z.number().min(0).max(10_000).optional(),
  platform: z.enum(["tiktok_shop", "shopee"]).optional(),
  simulateLevel: z.enum(["ok", "warn_70", "pause_85"]).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = usageActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 });
  }

  const d = parsed.data;
  const db = await getDb();
  const runtimeMode: "d1" | "sqlite" = db.driver === "d1" ? "d1" : "sqlite";
  const freeOfflineMode = isFreeLocalMode();
  const ts = nowIso();

  if (d.action === "toggle_pause_jobs") {
    const paused = d.paused ? 1 : 0;
    await db.run(
      `UPDATE workspaces SET background_jobs_paused = ?, updated_at = ? WHERE id = ?`,
      paused,
      ts,
      auth.session.workspaceId
    );
    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: paused ? "costguard.pause_jobs" : "costguard.resume_jobs",
      resourceType: "workspace",
      resourceId: auth.session.workspaceId,
      summaryTh: paused
        ? "หยุดงานพื้นหลังที่ไม่จำเป็นเฉพาะ Workspace นี้แล้ว (ยังคงถอนสิทธิ์และลบข้อมูลได้ตลอด)"
        : "เปิดการทำงานของงานพื้นหลังอีกครั้ง",
    });
    return NextResponse.json({
      ok: true,
      runtimeMode,
      freeOfflineMode,
      backgroundJobsPaused: Boolean(paused),
    });
  }

  if (d.action === "update_ai_settings") {
    if (d.aiEnabled && !isExternalAiAllowed()) {
      return NextResponse.json(
        {
          ok: false,
          error: "EXTERNAL_AI_DISABLED_IN_FREE_MODE",
          freeOfflineMode: true,
          messageTh:
            "โหมดใช้งานฟรีบนเครื่องปิดการส่งข้อมูลไปยัง AI ภายนอกเพื่อรักษาค่าใช้จ่าย 0 บาท (ใช้เทมเพลตภาษาไทยในเครื่องของ Studio ได้เต็มรูปแบบ)",
        },
        { status: 403 }
      );
    }

    const aiEnabled = d.aiEnabled ? 1 : 0;
    const budgetSatang =
      d.aiDailyBudgetBaht !== undefined ? Math.round(d.aiDailyBudgetBaht * 100) : 5000;
    await db.batch([
      {
        sql: `UPDATE workspaces SET ai_enabled = ?, ai_daily_budget_satang = ?, updated_at = ? WHERE id = ?`,
        params: [aiEnabled, budgetSatang, ts, auth.session.workspaceId],
      },
      {
        sql: `INSERT INTO consent_records (id, workspace_id, user_id, consent_type, granted, scope_detail, granted_at)
              VALUES (?, ?, ?, 'ai_data_send', ?, ?, ?)`,
        params: [
          `con_${randomToken(6)}`,
          auth.session.workspaceId,
          auth.session.userId,
          aiEnabled,
          `AI external send ${aiEnabled ? "enabled" : "disabled"} with daily cap ${budgetSatang / 100} THB`,
          ts,
        ],
      },
    ]);

    return NextResponse.json({
      ok: true,
      runtimeMode,
      freeOfflineMode,
      aiEnabled: Boolean(aiEnabled),
      aiDailyBudgetSatang: budgetSatang,
    });
  }

  if (d.action === "seed_10k_benchmark") {
    const targetPlatform = d.platform ?? "tiktok_shop";
    const result = await seedBenchmarkRows(auth.session.workspaceId, targetPlatform, 10_000);
    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: "benchmark.seed_10k",
      resourceType: "products",
      platform: targetPlatform,
      summaryTh: `สร้างชุดทดสอบ Demo 10,000 แถว (${targetPlatform}) สำเร็จใน ${result.durationMs} ms`,
    });
    return NextResponse.json({ ok: true, runtimeMode, freeOfflineMode, ...result });
  }

  // simulate_quota_pressure (for Test Case #18 verification without consuming actual Cloudflare billing!)
  const limits = APP_CONFIG.cloudflareFreeLimits;
  if (d.simulateLevel === "pause_85") {
    await recordUsage(auth.session.workspaceId, {
      rowsRead: Math.round(limits.d1RowsReadPerDay * 0.88),
      rowsWritten: Math.round(limits.d1RowsWrittenPerDay * 0.86),
    });
  } else if (d.simulateLevel === "warn_70") {
    await recordUsage(auth.session.workspaceId, {
      rowsRead: Math.round(limits.d1RowsReadPerDay * 0.72),
    });
  } else {
    await db.batch([
      {
        sql: `DELETE FROM usage_metrics WHERE workspace_id = ?`,
        params: [auth.session.workspaceId],
      },
      {
        sql: `UPDATE workspaces SET background_jobs_paused = 0, updated_at = ? WHERE id = ?`,
        params: [ts, auth.session.workspaceId],
      },
    ]);
  }

  return NextResponse.json({
    ok: true,
    runtimeMode,
    freeOfflineMode,
    costGuard: await getCostGuardStatus(auth.session.workspaceId),
  });
}
