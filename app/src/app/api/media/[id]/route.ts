import { NextResponse } from "next/server";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return new Uint8Array(raw as number[]);
  return new Uint8Array(0);
}

/**
 * Private authenticated media serving endpoint (zero fs — reads from D1/SQLite media_chunks).
 * Strictly enforces workspace ownership (Workspace B gets 403 on Workspace A media).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const asset = await db.get<Record<string, unknown>>(`SELECT * FROM media_assets WHERE id = ?`, id);

  if (!asset) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบไฟล์สื่อนี้" }, { status: 404 });
  }
  const forbidden = assertWorkspaceOwnership(auth.session, String(asset.workspace_id));
  if (forbidden) return forbidden;

  const chunks = await db.all<{ data: unknown }>(
    `SELECT data FROM media_chunks WHERE asset_id = ? ORDER BY chunk_index ASC`,
    id
  );
  if (chunks.length === 0) {
    return NextResponse.json({ error: "FILE_MISSING", messageTh: "ไม่พบไฟล์ในพื้นที่จัดเก็บ" }, { status: 404 });
  }

  const bufs = chunks.map((c) => toUint8Array(c.data));
  const totalLen = bufs.reduce((sum, b) => sum + b.length, 0);
  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const b of bufs) {
    combined.set(b, offset);
    offset += b.length;
  }

  return new NextResponse(Buffer.from(combined), {
    headers: {
      "Content-Type": String(asset.mime_type || "application/octet-stream"),
      "Content-Length": String(combined.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
