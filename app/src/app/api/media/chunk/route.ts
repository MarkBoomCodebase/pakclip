import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso } from "@/server/db/client";

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const assetId = searchParams.get("assetId");
  const chunkIndex = parseInt(searchParams.get("chunkIndex") || "-1", 10);

  if (!assetId || Number.isNaN(chunkIndex) || chunkIndex < 0) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "ระบุ assetId และ chunkIndex ไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const asset = await db.get<{ id: string; workspace_id: string; total_chunks: number }>(
    `SELECT id, workspace_id, total_chunks FROM media_assets WHERE id = ? AND workspace_id = ?`,
    assetId,
    auth.session.workspaceId
  );

  if (!asset) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบเซสชันอัปโหลดนี้" }, { status: 404 });
  }
  if (chunkIndex >= asset.total_chunks) {
    return NextResponse.json({ error: "INVALID_CHUNK", messageTh: "ลำดับชิ้นส่วนเกินที่กำหนด" }, { status: 400 });
  }

  const rawBytes = new Uint8Array(await request.arrayBuffer());
  if (rawBytes.length === 0) {
    return NextResponse.json({ error: "EMPTY_CHUNK", messageTh: "ข้อมูลชิ้นส่วนว่างเปล่า" }, { status: 400 });
  }
  if (db.driver === "d1" && rawBytes.length > 2 * 1024 * 1024) {
    return NextResponse.json(
      { error: "CHUNK_TOO_LARGE", messageTh: "ขนาดชิ้นส่วนต่อรอบเกิน 2 MB สำหรับโหมด D1 Free" },
      { status: 413 }
    );
  }

  const ts = nowIso();
  await db.run(
    `INSERT OR REPLACE INTO media_chunks (asset_id, chunk_index, data, created_at) VALUES (?, ?, ?, ?)`,
    assetId,
    chunkIndex,
    rawBytes,
    ts
  );

  const countRow = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM media_chunks WHERE asset_id = ?`,
    assetId
  );
  const uploadedChunks = countRow?.cnt ?? 1;

  await db.run(
    `UPDATE media_assets SET uploaded_chunks = ?, upload_status = 'uploading', updated_at = ? WHERE id = ?`,
    uploadedChunks,
    ts,
    assetId
  );

  return NextResponse.json({
    ok: true,
    assetId,
    chunkIndex,
    uploadedChunks,
    totalChunks: asset.total_chunks,
  });
}
