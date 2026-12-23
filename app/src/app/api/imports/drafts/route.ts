import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { isValidPlatform, type PlatformId } from "@/lib/config";
import { computeDraftRevision } from "@/lib/domain/import-draft";
import { stripHtmlAndScripts } from "@/lib/domain/csv-import";
import { randomToken } from "@/server/crypto";
import type { ImportDraftDTO } from "@/server/providers/types";
import {
  resolveImportAccountId,
  sanitizeIncomingDraftRow,
} from "@/app/api/imports/_import-helpers";

function parseJsonSafe(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform");
  const accountId = searchParams.get("accountId")?.trim();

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
    `SELECT id, workspace_id, account_id, platform, title, revision, status,
            payload_json, created_at, updated_at
     FROM import_drafts
     WHERE ${where.join(" AND ")}
     ORDER BY updated_at DESC
     LIMIT 50`,
    ...args
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });

  const drafts: ImportDraftDTO[] = rows.map((r) => ({
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    accountId: String(r.account_id),
    platform: String(r.platform) as PlatformId,
    title: r.title ? String(r.title) : null,
    revision: String(r.revision),
    status: String(r.status),
    payload: parseJsonSafe(r.payload_json),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  return NextResponse.json({ ok: true, drafts });
}

const saveDraftSchema = z.object({
  draftId: z.string().min(1).max(120).optional(),
  platform: z.enum(["tiktok_shop", "shopee"]),
  accountId: z.string().min(1).max(120).optional(),
  title: z.string().max(200).nullable().optional(),
  status: z.enum(["draft", "archived"]).default("draft"),
  rows: z.array(z.record(z.string(), z.unknown())).max(1000),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลร่างไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = saveDraftSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "VALIDATION_ERROR",
        messageTh: parsed.error.issues[0]?.message || "ข้อมูลร่างไม่ถูกต้อง",
      },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = await getDb();
  const accountId = await resolveImportAccountId(auth.session.workspaceId, d.platform, d.accountId);
  const ts = nowIso();

  const sanitizedRows = d.rows.map((raw, idx) =>
    sanitizeIncomingDraftRow(raw, d.platform, idx, "manual", ts)
  );
  const revision = computeDraftRevision(sanitizedRows, {
    platform: d.platform,
    accountId,
  });

  const cleanTitle =
    d.title && d.title.trim()
      ? stripHtmlAndScripts(d.title).trim().slice(0, 200)
      : sanitizedRows[0]?.title ||
        sanitizedRows[0]?.externalProductId ||
        `ร่างนำเข้า (${sanitizedRows.length} รายการ)`;

  const payloadJson = JSON.stringify({ rows: sanitizedRows });

  if (d.draftId) {
    const existing = await db.get<{ id: string; created_at: string }>(
      `SELECT id, created_at FROM import_drafts WHERE id = ? AND workspace_id = ?`,
      d.draftId,
      auth.session.workspaceId
    );
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบร่างที่ต้องการอัปเดตใน Workspace นี้" },
        { status: 404 }
      );
    }

    await db.run(
      `UPDATE import_drafts
       SET account_id = ?, platform = ?, title = ?, revision = ?, status = ?,
           payload_json = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
      accountId,
      d.platform,
      cleanTitle,
      revision,
      d.status,
      payloadJson,
      ts,
      d.draftId,
      auth.session.workspaceId
    );
    await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });

    const draft: ImportDraftDTO = {
      id: d.draftId,
      workspaceId: auth.session.workspaceId,
      accountId,
      platform: d.platform,
      title: cleanTitle,
      revision,
      status: d.status,
      payload: { rows: sanitizedRows },
      createdAt: existing.created_at,
      updatedAt: ts,
    };
    return NextResponse.json({ ok: true, draft });
  }

  const id = `idraft_${randomToken(8)}`;
  await db.run(
    `INSERT INTO import_drafts (
      id, workspace_id, account_id, platform, title, revision, status,
      payload_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    auth.session.workspaceId,
    accountId,
    d.platform,
    cleanTitle,
    revision,
    d.status,
    payloadJson,
    ts,
    ts
  );
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });

  const draft: ImportDraftDTO = {
    id,
    workspaceId: auth.session.workspaceId,
    accountId,
    platform: d.platform,
    title: cleanTitle,
    revision,
    status: d.status,
    payload: { rows: sanitizedRows },
    createdAt: ts,
    updatedAt: ts,
  };

  return NextResponse.json({ ok: true, draft }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "VALIDATION_ERROR", messageTh: "กรุณาระบุรหัสร่าง (id)" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const res = await db.run(
    `DELETE FROM import_drafts WHERE id = ? AND workspace_id = ?`,
    id,
    auth.session.workspaceId
  );
  if (res.changes === 0) {
    return NextResponse.json(
      { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบร่างที่ต้องการลบ" },
      { status: 404 }
    );
  }
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true, deletedId: id });
}
