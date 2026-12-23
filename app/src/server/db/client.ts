import { getCloudflareContext } from "@opennextjs/cloudflare";
import { APP_CONFIG } from "@/lib/config";
import {
  EMBEDDED_0003_INDEXES_SQL,
  EMBEDDED_0003_TABLES_SQL,
  EMBEDDED_0004_INDEXES_SQL,
  EMBEDDED_0004_TABLES_SQL,
  EMBEDDED_SCHEMA_SQL,
} from "@/server/db/schema-sql";

/**
 * Cloudflare D1 Free Plan safety limits:
 * - <= 80 statements per d1.batch() call
 * - <= 95 bound parameters per SQL statement (D1 hard cap is 100)
 * - No raw SQL BEGIN/COMMIT on D1 (d1.batch() handles implicit transaction per chunk)
 */
export const D1_MAX_BATCH_STATEMENTS = 80;
export const D1_MAX_BOUND_PARAMS = 95;

export interface QueryPlanRow {
  id: number;
  parent: number;
  notused: number;
  detail: string;
}

export interface CostGuardStatus {
  dateTh: string;
  rowsRead: number;
  rowsWritten: number;
  apiRequests: number;
  aiRequests: number;
  aiCostSatang: number;
  storageBytes: number;
  rowsReadPct: number;
  rowsWrittenPct: number;
  apiRequestsPct: number;
  alertLevel: "ok" | "warning_70" | "paused_85";
  backgroundJobsPaused: boolean;
}

export interface DbStatement {
  sql: string;
  params?: unknown[];
}

export interface DbHandle {
  readonly driver: "d1" | "local_sqlite";
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
  batch(statements: DbStatement[]): Promise<void>;
}

interface MinimalD1Statement {
  bind(...values: unknown[]): MinimalD1Statement;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

interface MinimalD1Database {
  prepare(sql: string): MinimalD1Statement;
  batch(statements: MinimalD1Statement[]): Promise<unknown[]>;
}

interface MinimalSqliteStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): { changes?: number | bigint };
}

export interface MinimalSqliteSync {
  exec(sql: string): void;
  prepare(sql: string): MinimalSqliteStatement;
  close(): void;
}

export interface LocalSqliteUpgradeResult {
  addedColumns: string[];
  tablesEnsured: string[];
  indexesEnsured: boolean;
}

const REQUIRED_0003_COLUMNS: ReadonlyArray<{
  table: "products" | "variants" | "creative_projects";
  column: string;
  definition: string;
}> = [
  { table: "products", column: "import_method", definition: "TEXT" },
  { table: "products", column: "source_url", definition: "TEXT" },
  { table: "products", column: "affiliate_url", definition: "TEXT" },
  { table: "products", column: "provenance_json", definition: "TEXT" },
  { table: "products", column: "observed_at", definition: "TEXT" },
  { table: "products", column: "rating", definition: "REAL" },
  { table: "products", column: "review_count", definition: "INTEGER" },
  { table: "products", column: "sales_count_text", definition: "TEXT" },
  { table: "products", column: "min_commission_satang", definition: "INTEGER" },
  { table: "products", column: "max_commission_satang", definition: "INTEGER" },
  { table: "products", column: "max_commission_bps", definition: "INTEGER" },
  { table: "products", column: "image_media_id", definition: "TEXT" },
  { table: "products", column: "image_rights_note", definition: "TEXT" },
  { table: "variants", column: "provenance_json", definition: "TEXT" },
  { table: "variants", column: "observed_at", definition: "TEXT" },
  { table: "variants", column: "is_product_level", definition: "INTEGER NOT NULL DEFAULT 0" },
  { table: "creative_projects", column: "fixed_cost_satang", definition: "INTEGER" },
  { table: "creative_projects", column: "variable_cost_satang", definition: "INTEGER" },
  { table: "creative_projects", column: "target_orders", definition: "INTEGER" },
  { table: "creative_projects", column: "selected_sku_id", definition: "TEXT" },
  { table: "creative_projects", column: "price_changed_notice", definition: "TEXT" },
];

const REQUIRED_0003_TABLES = [
  "import_batches",
  "import_drafts",
  "import_mapping_presets",
  "product_price_history",
  "calculator_scenarios",
  "product_images",
] as const;

/**
 * Idempotently upgrades an existing pre-0003 or pre-0004 local SQLite database to the latest schema.
 * Inspects PRAGMA table_info(...) and adds only missing columns, tables, and indexes.
 * Never mutates, deletes, or duplicates existing user rows.
 */
export function ensureLocalSqliteUpgraded(db: MinimalSqliteSync): LocalSqliteUpgradeResult {
  db.exec(EMBEDDED_0003_TABLES_SQL);
  db.exec(EMBEDDED_0004_TABLES_SQL);

  const tableColumnSets = new Map<string, Set<string>>();
  for (const table of ["products", "variants", "creative_projects"] as const) {
    const infoRows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>;
    const cols = new Set<string>();
    for (const row of infoRows) {
      if (row.name) cols.add(String(row.name));
    }
    tableColumnSets.set(table, cols);
  }

  const addedColumns: string[] = [];
  for (const spec of REQUIRED_0003_COLUMNS) {
    const existingCols = tableColumnSets.get(spec.table);
    if (!existingCols || existingCols.size === 0) continue;
    if (!existingCols.has(spec.column)) {
      db.exec(`ALTER TABLE ${spec.table} ADD COLUMN ${spec.column} ${spec.definition};`);
      existingCols.add(spec.column);
      addedColumns.push(`${spec.table}.${spec.column}`);
    }
  }

  db.exec(EMBEDDED_0003_INDEXES_SQL);
  db.exec(EMBEDDED_0004_INDEXES_SQL);

  return {
    addedColumns,
    tablesEnsured: [...REQUIRED_0003_TABLES],
    indexesEnsured: true,
  };
}

export function chunkStatementsForD1(
  statements: DbStatement[],
  chunkSize = D1_MAX_BATCH_STATEMENTS
): DbStatement[][] {
  const safeSize = Math.min(Math.max(1, Math.floor(chunkSize)), D1_MAX_BATCH_STATEMENTS);
  const chunks: DbStatement[][] = [];
  for (let i = 0; i < statements.length; i += safeSize) {
    chunks.push(statements.slice(i, i + safeSize));
  }
  return chunks;
}

function assertD1ParamLimit(stmt: DbStatement): void {
  const count = stmt.params?.length ?? 0;
  if (count > D1_MAX_BOUND_PARAMS) {
    throw new Error(
      `D1_BOUND_PARAM_LIMIT_EXCEEDED: statement has ${count} params (max ${D1_MAX_BOUND_PARAMS})`
    );
  }
}

/**
 * Executes a statement batch safely on both local SQLite and Cloudflare D1:
 * - Local SQLite: atomic BEGIN IMMEDIATE / COMMIT with automatic ROLLBACK on error
 * - Cloudflare D1: chunked into <= 80 statements per d1.batch() (no raw BEGIN/COMMIT)
 */
export async function runInTransaction(db: DbHandle, statements: DbStatement[]): Promise<void> {
  if (statements.length === 0) return;
  await db.batch(statements);
}

function sanitizeParam(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

function createD1Handle(d1: MinimalD1Database): DbHandle {
  const prep = (sql: string, params: unknown[]) => {
    if (params.length > D1_MAX_BOUND_PARAMS) {
      throw new Error(
        `D1_BOUND_PARAM_LIMIT_EXCEEDED: query has ${params.length} params (max ${D1_MAX_BOUND_PARAMS})`
      );
    }
    const stmt = d1.prepare(sql);
    return params.length > 0 ? stmt.bind(...params.map(sanitizeParam)) : stmt;
  };
  return {
    driver: "d1",
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
      const res = await prep(sql, params).all<T>();
      return (res.results ?? []) as T[];
    },
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
      const row = await prep(sql, params).first<T>();
      return (row ?? undefined) as T | undefined;
    },
    async run(sql: string, ...params: unknown[]) {
      const res = await prep(sql, params).run();
      return { changes: Number(res.meta?.changes ?? 0) };
    },
    async batch(statements: DbStatement[]) {
      if (statements.length === 0) return;
      for (const s of statements) {
        assertD1ParamLimit(s);
      }
      // Chunk batches safely (<= 80 statements per d1.batch, zero raw BEGIN/COMMIT)
      for (const slice of chunkStatementsForD1(statements, D1_MAX_BATCH_STATEMENTS)) {
        await d1.batch(slice.map((s) => prep(s.sql, s.params ?? [])));
      }
    },
  };
}

declare global {
  var __pakclipLocalSqlite: MinimalSqliteSync | undefined;
  var __pakclipLocalSqlitePath: string | undefined;
}

async function getLocalSqliteHandle(): Promise<DbHandle> {
  const configured = process.env.PAKCLIP_LOCAL_DB_PATH || "./data/pakclip.sqlite";
  let targetPath = configured;
  if (configured !== ":memory:") {
    const pathMod = await import("node:path");
    const fsMod = await import("node:fs");
    targetPath = pathMod.isAbsolute(configured)
      ? configured
      : pathMod.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
    const dir = pathMod.dirname(targetPath);
    if (!fsMod.existsSync(dir)) {
      fsMod.mkdirSync(dir, { recursive: true });
    }
  }

  if (!globalThis.__pakclipLocalSqlite || globalThis.__pakclipLocalSqlitePath !== targetPath) {
    if (globalThis.__pakclipLocalSqlite) {
      try {
        globalThis.__pakclipLocalSqlite.close();
      } catch {
        // ignore close errors
      }
    }
    const sqliteSpec = ["node", "sqlite"].join(":");
    const sqliteMod = (await import(/* webpackIgnore: true */ sqliteSpec)) as {
      DatabaseSync: new (path: string) => MinimalSqliteSync;
    };
    const db = new sqliteMod.DatabaseSync(targetPath);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA busy_timeout = 5000;");
    db.exec(EMBEDDED_SCHEMA_SQL);
    ensureLocalSqliteUpgraded(db);
    globalThis.__pakclipLocalSqlite = db;
    globalThis.__pakclipLocalSqlitePath = targetPath;
  }

  const db = globalThis.__pakclipLocalSqlite;
  return {
    driver: "local_sqlite",
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
      return db.prepare(sql).all(...params.map(sanitizeParam)) as T[];
    },
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
      return db.prepare(sql).get(...params.map(sanitizeParam)) as T | undefined;
    },
    async run(sql: string, ...params: unknown[]) {
      const res = db.prepare(sql).run(...params.map(sanitizeParam));
      return { changes: Number(res.changes ?? 0) };
    },
    async batch(statements: DbStatement[]) {
      if (statements.length === 0) return;
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const s of statements) {
          db.prepare(s.sql).run(...(s.params ?? []).map(sanitizeParam));
        }
        db.exec("COMMIT");
      } catch (err) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // ignore rollback error when transaction already aborted
        }
        throw err;
      }
    },
  };
}

export async function getDb(): Promise<DbHandle> {
  // 1. Prefer Cloudflare D1 binding whenever running inside Cloudflare Workers / OpenNext
  //    (use sync getCloudflareContext() so local `next start` never lazily spawns wrangler/Miniflare,
  //    and always honor explicit PAKCLIP_LOCAL_DB_PATH or Vitest overrides).
  if (process.env.VITEST !== "true" && !process.env.PAKCLIP_LOCAL_DB_PATH) {
    try {
      const ctx = getCloudflareContext();
      const env = ctx?.env as { DB?: MinimalD1Database } | undefined;
      if (env?.DB) {
        return createD1Handle(env.DB);
      }
    } catch {
      // Not running inside OpenNext/Cloudflare context (e.g., local `next start`)
    }
  }
  // 2. Fallback to local Node 24 SQLite
  return getLocalSqliteHandle();
}

export function resetDbConnectionForTests(): void {
  if (globalThis.__pakclipLocalSqlite) {
    try {
      globalThis.__pakclipLocalSqlite.close();
    } catch {
      // ignore
    }
  }
  globalThis.__pakclipLocalSqlite = undefined;
  globalThis.__pakclipLocalSqlitePath = undefined;
}

export function getBangkokDateString(date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_CONFIG.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function recordUsage(
  workspaceId: string,
  delta: {
    rowsRead?: number;
    rowsWritten?: number;
    apiRequests?: number;
    aiRequests?: number;
    aiCostSatang?: number;
    storageBytes?: number;
  }
): Promise<void> {
  try {
    const db = await getDb();
    const dateTh = getBangkokDateString();
    const ts = nowIso();
    await db.run(
      `INSERT INTO usage_metrics (
         workspace_id, metric_date_th, rows_read, rows_written, api_requests,
         ai_requests, ai_cost_satang, storage_bytes, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, metric_date_th) DO UPDATE SET
         rows_read = rows_read + excluded.rows_read,
         rows_written = rows_written + excluded.rows_written,
         api_requests = api_requests + excluded.api_requests,
         ai_requests = ai_requests + excluded.ai_requests,
         ai_cost_satang = ai_cost_satang + excluded.ai_cost_satang,
         storage_bytes = MAX(storage_bytes, excluded.storage_bytes),
         updated_at = excluded.updated_at`,
      workspaceId,
      dateTh,
      delta.rowsRead ?? 0,
      delta.rowsWritten ?? 0,
      delta.apiRequests ?? 0,
      delta.aiRequests ?? 0,
      delta.aiCostSatang ?? 0,
      delta.storageBytes ?? 0,
      ts
    );

    const status = await getCostGuardStatus(workspaceId);
    if (status.alertLevel === "paused_85") {
      await db.run(
        `UPDATE workspaces SET background_jobs_paused = 1, updated_at = ?
         WHERE id = ? AND background_jobs_paused = 0`,
        ts,
        workspaceId
      );
    }
  } catch {
    // Metering must never block revoke/delete/core requests
  }
}

export async function getCostGuardStatus(workspaceId: string): Promise<CostGuardStatus> {
  const db = await getDb();
  const dateTh = getBangkokDateString();
  const row = await db.get<{
    rows_read: number;
    rows_written: number;
    api_requests: number;
    ai_requests: number;
    ai_cost_satang: number;
    storage_bytes: number;
  }>(
    `SELECT rows_read, rows_written, api_requests, ai_requests, ai_cost_satang, storage_bytes
     FROM usage_metrics WHERE workspace_id = ? AND metric_date_th = ?`,
    workspaceId,
    dateTh
  );

  const ws = await db.get<{ background_jobs_paused: number }>(
    `SELECT background_jobs_paused FROM workspaces WHERE id = ?`,
    workspaceId
  );

  const rowsRead = row?.rows_read ?? 0;
  const rowsWritten = row?.rows_written ?? 0;
  const apiRequests = row?.api_requests ?? 0;
  const aiRequests = row?.ai_requests ?? 0;
  const aiCostSatang = row?.ai_cost_satang ?? 0;
  const storageBytes = row?.storage_bytes ?? 0;

  const limits = APP_CONFIG.cloudflareFreeLimits;
  const rowsReadPct = Math.round((rowsRead / limits.d1RowsReadPerDay) * 10000) / 100;
  const rowsWrittenPct = Math.round((rowsWritten / limits.d1RowsWrittenPerDay) * 10000) / 100;
  const apiRequestsPct = Math.round((apiRequests / limits.workersRequestsPerDay) * 10000) / 100;
  const maxPct = Math.max(rowsReadPct, rowsWrittenPct, apiRequestsPct);

  const alertLevel: CostGuardStatus["alertLevel"] =
    maxPct >= limits.pauseThresholdPct
      ? "paused_85"
      : maxPct >= limits.warnThresholdPct
        ? "warning_70"
        : "ok";

  return {
    dateTh,
    rowsRead,
    rowsWritten,
    apiRequests,
    aiRequests,
    aiCostSatang,
    storageBytes,
    rowsReadPct,
    rowsWrittenPct,
    apiRequestsPct,
    alertLevel,
    backgroundJobsPaused: Boolean(ws?.background_jobs_paused) || alertLevel === "paused_85",
  };
}

export async function explainQueryPlan(sql: string, params: unknown[] = []): Promise<QueryPlanRow[]> {
  const db = await getDb();
  return db.all<QueryPlanRow>(`EXPLAIN QUERY PLAN ${sql}`, ...params);
}

export async function writeAuditEvent(input: {
  id: string;
  workspaceId: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  platform?: string | null;
  summaryTh: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO audit_events (
      id, workspace_id, actor_user_id, action, resource_type, resource_id,
      platform, summary_th, metadata_redacted_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.id,
    input.workspaceId,
    input.actorUserId,
    input.action,
    input.resourceType,
    input.resourceId ?? null,
    input.platform ?? null,
    input.summaryTh,
    JSON.stringify(input.metadata ?? {}),
    nowIso()
  );
  await recordUsage(input.workspaceId, { rowsWritten: 1 });
}
