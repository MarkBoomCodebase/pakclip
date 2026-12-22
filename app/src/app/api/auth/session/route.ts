import { NextResponse } from "next/server";
import { getCurrentSession } from "@/server/auth/session";
import { ensureSeeded } from "@/server/db/seed";
import { getDb } from "@/server/db/client";

export async function GET() {
  await ensureSeeded();
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ authenticated: false, session: null });
  }
  const db = await getDb();
  const ws = await db.get<{
    ai_enabled: number;
    ai_daily_budget_satang: number;
    background_jobs_paused: number;
    retention_days: number;
  }>(
    `SELECT ai_enabled, ai_daily_budget_satang, background_jobs_paused, retention_days FROM workspaces WHERE id = ?`,
    session.workspaceId
  );

  return NextResponse.json({
    authenticated: true,
    session,
    workspaceSettings: {
      aiEnabled: Boolean(ws?.ai_enabled),
      aiDailyBudgetSatang: ws?.ai_daily_budget_satang ?? 5000,
      backgroundJobsPaused: Boolean(ws?.background_jobs_paused),
      retentionDays: ws?.retention_days ?? 30,
    },
  });
}
