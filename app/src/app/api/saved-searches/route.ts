import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import { isValidPlatform, type PlatformId } from "@/lib/config";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform") || "tiktok_shop";
  const platform: PlatformId = isValidPlatform(rawPlatform) ? rawPlatform : "tiktok_shop";
  const db = await getDb();

  const rows = await db.all<Record<string, unknown>>(
    `SELECT id, name, filters_json, created_at
     FROM saved_searches WHERE workspace_id = ? AND platform = ?
     ORDER BY created_at DESC LIMIT 20`,
    auth.session.workspaceId,
    platform
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });
  return NextResponse.json({
    savedSearches: rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      filters: JSON.parse(String(r.filters_json)),
      createdAt: String(r.created_at),
    })),
  });
}

const createSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  name: z.string().min(1).max(80),
  filters: z.record(z.string(), z.unknown()),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "กรุณาตั้งชื่อตัวกรอง" }, { status: 400 });
  }
  const db = await getDb();
  const id = `ss_${randomToken(6)}`;
  await db.run(
    `INSERT INTO saved_searches (id, workspace_id, platform, name, filters_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    auth.session.workspaceId,
    parsed.data.platform,
    parsed.data.name.trim(),
    JSON.stringify(parsed.data.filters),
    nowIso()
  );
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 });
  const db = await getDb();
  await db.run(`DELETE FROM saved_searches WHERE id = ? AND workspace_id = ?`, id, auth.session.workspaceId);
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true });
}
