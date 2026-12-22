import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent } from "@/server/db/client";
import { randomToken } from "@/server/crypto";

const completeSchema = z.object({
  assetId: z.string().min(1),
  expectedSha256: z.string().optional(),
  codec: z.string().max(60).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationSec: z.number().positive().optional(),
  coverTimeSec: z.number().min(0).optional(),
  subtitles: z
    .array(z.object({ startSec: z.number(), endSec: z.number(), text: z.string() }))
    .optional(),
  subtitlesBurnedIn: z.boolean().optional(),
  setAsActiveProjectMedia: z.boolean().default(true),
});

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return new Uint8Array(raw as number[]);
  return new Uint8Array(0);
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = completeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "ข้อมูลปิดการอัปโหลดไม่ถูกต้อง" }, { status: 400 });
  }

  const d = parsed.data;
  const db = await getDb();
  const asset = await db.get<Record<string, unknown>>(
    `SELECT * FROM media_assets WHERE id = ? AND workspace_id = ?`,
    d.assetId,
    auth.session.workspaceId
  );

  if (!asset) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบไฟล์ที่ต้องการปิดการอัปโหลด" }, { status: 404 });
  }

  const totalChunks = Number(asset.total_chunks);
  const chunks = await db.all<{ chunk_index: number; data: unknown }>(
    `SELECT chunk_index, data FROM media_chunks WHERE asset_id = ? ORDER BY chunk_index ASC`,
    d.assetId
  );

  const presentSet = new Set(chunks.map((c) => Number(c.chunk_index)));
  const missingChunks: number[] = [];
  for (let i = 0; i < totalChunks; i++) {
    if (!presentSet.has(i)) missingChunks.push(i);
  }
  if (missingChunks.length > 0) {
    return NextResponse.json(
      {
        error: "INCOMPLETE_CHUNKS",
        missingChunks,
        messageTh: `อัปโหลดยังไม่ครบ (ขาดชิ้นส่วนที่ ${missingChunks.join(", ")}) สามารถส่งเฉพาะชิ้นส่วนที่ขาดต่อได้`,
      },
      { status: 409 }
    );
  }

  const hash = crypto.createHash("sha256");
  let actualSize = 0;
  for (const c of chunks) {
    const u8 = toUint8Array(c.data);
    hash.update(u8);
    actualSize += u8.length;
  }

  const computedSha256 = hash.digest("hex");
  if (d.expectedSha256 && d.expectedSha256.toLowerCase() !== computedSha256.toLowerCase()) {
    await db.run(`DELETE FROM media_chunks WHERE asset_id = ?`, d.assetId);
    return NextResponse.json(
      {
        error: "CHECKSUM_MISMATCH",
        messageTh: "ค่าตรวจความถูกต้องของไฟล์ (SHA-256) ไม่ตรงกัน กรุณาอัปโหลดใหม่",
      },
      { status: 422 }
    );
  }

  const ts = nowIso();
  await db.run(
    `UPDATE media_assets SET
       size_bytes = ?, sha256_checksum = ?, codec = COALESCE(?, codec),
       width = COALESCE(?, width), height = COALESCE(?, height),
       duration_sec = COALESCE(?, duration_sec), cover_time_sec = COALESCE(?, cover_time_sec),
       subtitles_json = COALESCE(?, subtitles_json),
       subtitles_burned_in = COALESCE(?, subtitles_burned_in),
       upload_status = 'completed', uploaded_chunks = total_chunks, updated_at = ?
     WHERE id = ?`,
    actualSize,
    computedSha256,
    d.codec ?? null,
    d.width ?? null,
    d.height ?? null,
    d.durationSec ?? null,
    d.coverTimeSec ?? 0,
    d.subtitles ? JSON.stringify(d.subtitles) : null,
    d.subtitlesBurnedIn !== undefined ? (d.subtitlesBurnedIn ? 1 : 0) : 0,
    ts,
    d.assetId
  );

  if (d.setAsActiveProjectMedia && asset.project_id) {
    await db.batch([
      {
        sql: `UPDATE creative_projects SET active_media_asset_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`,
        params: [d.assetId, ts, String(asset.project_id), auth.session.workspaceId],
      },
      {
        sql: `UPDATE publication_jobs SET approval_invalidated = 1, updated_at = ?
              WHERE project_id = ? AND workspace_id = ? AND publication_status NOT IN ('PUBLISHED', 'MANUAL_HANDOFF')`,
        params: [ts, String(asset.project_id), auth.session.workspaceId],
      },
    ]);
  }

  await recordUsage(auth.session.workspaceId, { rowsWritten: 2, storageBytes: actualSize });
  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "media.complete",
    resourceType: "media_asset",
    resourceId: d.assetId,
    summaryTh: `อัปโหลดไฟล์ ${String(asset.filename)} (${(actualSize / (1024 * 1024)).toFixed(2)} MB) และตรวจ SHA-256 สำเร็จ`,
  });

  return NextResponse.json({
    ok: true,
    assetId: d.assetId,
    sizeBytes: actualSize,
    sha256Checksum: computedSha256,
    uploadStrategy: String(asset.upload_strategy),
    previewUrl: `/api/media/${d.assetId}`,
  });
}
