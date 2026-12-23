import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { isValidPlatform, type PlatformId } from "@/lib/config";
import { stripHtmlAndScripts } from "@/lib/domain/csv-import";
import { randomToken } from "@/server/crypto";
import type { ImportMappingPresetDTO } from "@/server/providers/types";

function parseMappingSafe(raw: unknown): Record<string, string> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
    return {};
  } catch {
    return {};
  }
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform");

  const where: string[] = ["workspace_id = ?"];
  const args: unknown[] = [auth.session.workspaceId];
  if (rawPlatform && isValidPlatform(rawPlatform)) {
    where.push("platform = ?");
    args.push(rawPlatform);
  }

  const db = await getDb();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT id, workspace_id, platform, name, mapping_json, unit_mode, created_at, updated_at
     FROM import_mapping_presets
     WHERE ${where.join(" AND ")}
     ORDER BY updated_at DESC
     LIMIT 50`,
    ...args
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });

  const presets: ImportMappingPresetDTO[] = rows.map((r) => ({
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    platform: String(r.platform) as PlatformId,
    name: String(r.name),
    mapping: parseMappingSafe(r.mapping_json),
    unitMode: String(r.unit_mode || "percent"),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  return NextResponse.json({ ok: true, presets });
}

const presetSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  name: z.string().min(1).max(100),
  platform: z.enum(["tiktok_shop", "shopee"]),
  mapping: z.record(z.string(), z.string()),
  unitMode: z.enum(["percent", "ratio"]).default("percent"),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = presetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "VALIDATION_ERROR",
        messageTh: parsed.error.issues[0]?.message || "กรุณาระบุชื่อและชุดจับคู่คอลัมน์ให้ครบถ้วน",
      },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const cleanName = stripHtmlAndScripts(d.name).trim();
  if (!cleanName) {
    return NextResponse.json(
      { ok: false, error: "VALIDATION_ERROR", messageTh: "ชื่อชุดจับคู่คอลัมน์ต้องไม่ว่างเปล่า" },
      { status: 400 }
    );
  }

  const cleanMapping: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.mapping)) {
    const ck = k.trim().slice(0, 64);
    const cv = stripHtmlAndScripts(v).trim().slice(0, 120);
    if (ck && cv) cleanMapping[ck] = cv;
  }

  const db = await getDb();
  const ts = nowIso();

  if (d.id) {
    const existing = await db.get<{ id: string; created_at: string }>(
      `SELECT id, created_at FROM import_mapping_presets WHERE id = ? AND workspace_id = ?`,
      d.id,
      auth.session.workspaceId
    );
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบชุดจับคู่คอลัมน์นี้" },
        { status: 404 }
      );
    }

    await db.run(
      `UPDATE import_mapping_presets
       SET name = ?, platform = ?, mapping_json = ?, unit_mode = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
      cleanName,
      d.platform,
      JSON.stringify(cleanMapping),
      d.unitMode,
      ts,
      d.id,
      auth.session.workspaceId
    );
    await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });

    const preset: ImportMappingPresetDTO = {
      id: d.id,
      workspaceId: auth.session.workspaceId,
      platform: d.platform,
      name: cleanName,
      mapping: cleanMapping,
      unitMode: d.unitMode,
      createdAt: existing.created_at,
      updatedAt: ts,
    };
    return NextResponse.json({ ok: true, preset });
  }

  const id = `mp_${randomToken(8)}`;
  await db.run(
    `INSERT INTO import_mapping_presets (
      id, workspace_id, platform, name, mapping_json, unit_mode, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    auth.session.workspaceId,
    d.platform,
    cleanName,
    JSON.stringify(cleanMapping),
    d.unitMode,
    ts,
    ts
  );
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });

  const preset: ImportMappingPresetDTO = {
    id,
    workspaceId: auth.session.workspaceId,
    platform: d.platform,
    name: cleanName,
    mapping: cleanMapping,
    unitMode: d.unitMode,
    createdAt: ts,
    updatedAt: ts,
  };
  return NextResponse.json({ ok: true, preset }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "VALIDATION_ERROR", messageTh: "กรุณาระบุรหัสชุดจับคู่ (id)" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const res = await db.run(
    `DELETE FROM import_mapping_presets WHERE id = ? AND workspace_id = ?`,
    id,
    auth.session.workspaceId
  );
  if (res.changes === 0) {
    return NextResponse.json(
      { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบชุดจับคู่คอลัมน์ที่ต้องการลบ" },
      { status: 404 }
    );
  }
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true, deletedId: id });
}
