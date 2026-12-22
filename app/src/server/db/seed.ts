import { getDb, nowIso } from "@/server/db/client";
import {
  buildAllDemoSeedStatements,
  DEMO_OBSERVED_AT,
} from "@/server/db/seed-fixtures";

export { D1_MAX_INSERT_PARAMS, seedBenchmarkRows } from "@/server/db/seed-benchmark";

let seededInProcess = false;

export function resetSeedFlagForTests(): void {
  seededInProcess = false;
}

export async function ensureSeeded(): Promise<void> {
  const db = await getDb();
  if (seededInProcess) {
    const exists = await db.get(`SELECT 1 AS ok FROM workspaces WHERE id = 'ws_demo_a'`);
    if (exists) return;
  }

  const already = await db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM workspaces`);
  if ((already?.cnt ?? 0) > 0) {
    seededInProcess = true;
    return;
  }

  const ts = nowIso();
  const stmts = buildAllDemoSeedStatements(DEMO_OBSERVED_AT, ts);
  await db.batch(stmts);
  seededInProcess = true;
}
