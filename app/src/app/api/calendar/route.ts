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

  const entries = await db.all<Record<string, unknown>>(
    `SELECT id, platform, project_id, title, scheduled_date, scheduled_time_th,
            entry_mode, status, notes, updated_at
     FROM calendar_entries
     WHERE workspace_id = ? AND platform = ?
     ORDER BY scheduled_date ASC, scheduled_time_th ASC`,
    auth.session.workspaceId,
    platform
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(entries.length, 1) });
  return NextResponse.json({
    platform,
    timezone: "Asia/Bangkok",
    apiSchedulePolicyTh:
      "โหมดตั้งเวลาโพสต์ผ่าน API จะเปิดเฉพาะเมื่อแพลตฟอร์มและสิทธิ์รองรับพร้อมยืนยันเวลาซ้ำ หากไม่รองรับจะบันทึกเป็น 'การแจ้งเตือนเท่านั้น (Reminder)'",
    entries,
  });
}

const createCalSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  projectId: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduledTimeTh: z.string().regex(/^\d{2}:\d{2}$/).default("18:00"),
  notes: z.string().max(500).default(""),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = createCalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "ข้อมูลตารางเวลาไม่ถูกต้อง" }, { status: 400 });
  }

  const d = parsed.data;
  const db = await getDb();
  const id = `cal_${randomToken(6)}`;
  const ts = nowIso();
  await db.run(
    `INSERT INTO calendar_entries (
       id, workspace_id, platform, project_id, title, scheduled_date, scheduled_time_th,
       entry_mode, status, notes, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'reminder_only', 'planned', ?, ?, ?)`,
    id,
    auth.session.workspaceId,
    d.platform,
    d.projectId ?? null,
    d.title,
    d.scheduledDate,
    d.scheduledTimeTh,
    d.notes,
    ts,
    ts
  );

  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true, id }, { status: 201 });
}

const patchCalSchema = z.object({
  id: z.string().min(1),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  scheduledTimeTh: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  status: z.enum(["planned", "reminded", "queued", "completed", "cancelled"]).optional(),
  notes: z.string().max(500).optional(),
});

export async function PATCH(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = patchCalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 });
  }
  const d = parsed.data;
  const db = await getDb();
  await db.run(
    `UPDATE calendar_entries SET
       scheduled_date = COALESCE(?, scheduled_date),
       scheduled_time_th = COALESCE(?, scheduled_time_th),
       status = COALESCE(?, status),
       notes = COALESCE(?, notes),
       updated_at = ?
     WHERE id = ? AND workspace_id = ?`,
    d.scheduledDate ?? null,
    d.scheduledTimeTh ?? null,
    d.status ?? null,
    d.notes ?? null,
    nowIso(),
    d.id,
    auth.session.workspaceId
  );

  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 });
  const db = await getDb();
  await db.run(
    `DELETE FROM calendar_entries WHERE id = ? AND workspace_id = ?`,
    id,
    auth.session.workspaceId
  );
  return NextResponse.json({ ok: true });
}
