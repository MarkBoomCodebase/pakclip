import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";
import { isValidPlatform, type PlatformId } from "@/lib/config";
import type { ImportBatchDTO } from "@/server/providers/types";

function parseJsonSafe(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform");
  const accountId = searchParams.get("accountId")?.trim();
  const limitParam = Number(searchParams.get("limit") || 30);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 100) : 30;

  const where: string[] = ["workspace_id = ?"];
  const args: unknown[] = [auth.session.workspaceId];

  if (rawPlatform && isValidPlatform(rawPlatform)) {
    where.push("platform = ?");
    args.push(rawPlatform);
  }
  if (accountId && accountId !== "all") {
    where.push("account_id = ?");
    args.push(accountId);
  }

  const db = await getDb();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT id, workspace_id, account_id, platform, import_method, file_name, revision_hash,
            total_rows, added_products, updated_products, added_skus, updated_skus,
            skipped_identical, failed_rows, status, error_summary_json, observed_at, created_at
     FROM import_batches
     WHERE ${where.join(" AND ")}
     ORDER BY created_at DESC
     LIMIT ?`,
    ...args,
    limit
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });

  const batches: ImportBatchDTO[] = rows.map((r) => ({
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    accountId: String(r.account_id),
    platform: String(r.platform) as PlatformId,
    importMethod: String(r.import_method),
    fileName: r.file_name ? String(r.file_name) : null,
    revisionHash: String(r.revision_hash),
    totalRows: Number(r.total_rows ?? 0),
    addedProducts: Number(r.added_products ?? 0),
    updatedProducts: Number(r.updated_products ?? 0),
    addedSkus: Number(r.added_skus ?? 0),
    updatedSkus: Number(r.updated_skus ?? 0),
    skippedIdentical: Number(r.skipped_identical ?? 0),
    failedRows: Number(r.failed_rows ?? 0),
    status: String(r.status),
    errorSummary: parseJsonSafe(r.error_summary_json),
    observedAt: r.observed_at ? String(r.observed_at) : null,
    createdAt: String(r.created_at),
  }));

  return NextResponse.json({ ok: true, batches });
}
