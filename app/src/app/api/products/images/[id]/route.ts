import { NextResponse } from "next/server";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import {
  getDb,
  nowIso,
  recordUsage,
  runInTransaction,
  writeAuditEvent,
  type DbStatement,
} from "@/server/db/client";
import { randomToken } from "@/server/crypto";

const SAFE_IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return new Uint8Array(raw as number[]);
  return new Uint8Array(0);
}

/**
 * Private authenticated local product image serving endpoint (zero node:fs — reads BLOB from D1/SQLite).
 * Strictly enforces Workspace A/B isolation (Workspace B receives HTTP 403).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const row = await db.get<{
    id: string;
    workspace_id: string;
    mime_type: string;
    size_bytes: number;
    data: unknown;
  }>(
    `SELECT id, workspace_id, mime_type, size_bytes, data
     FROM product_images
     WHERE id = ?`,
    id
  );

  if (!row) {
    return NextResponse.json(
      { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบรูปภาพสินค้านี้" },
      { status: 404 }
    );
  }

  const forbidden = assertWorkspaceOwnership(auth.session, row.workspace_id);
  if (forbidden) return forbidden;

  const bytes = toUint8Array(row.data);
  if (bytes.byteLength === 0) {
    return NextResponse.json(
      { ok: false, error: "FILE_MISSING", messageTh: "ไม่พบข้อมูลรูปภาพในฐานข้อมูล" },
      { status: 404 }
    );
  }

  const safeMime = SAFE_IMAGE_MIME_TYPES.has(row.mime_type)
    ? row.mime_type
    : "application/octet-stream";

  await recordUsage(auth.session.workspaceId, { rowsRead: 1 });

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": safeMime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Deletes a workspace-owned product image and clears any referencing products.image_media_id.
 * Strictly enforces Workspace A/B isolation (Workspace B receives HTTP 403).
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const row = await db.get<{
    id: string;
    workspace_id: string;
    product_pk: string | null;
  }>(
    `SELECT id, workspace_id, product_pk
     FROM product_images
     WHERE id = ?`,
    id
  );

  if (!row) {
    return NextResponse.json(
      { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบรูปภาพสินค้านี้" },
      { status: 404 }
    );
  }

  const forbidden = assertWorkspaceOwnership(auth.session, row.workspace_id);
  if (forbidden) return forbidden;

  const ts = nowIso();
  const stmts: DbStatement[] = [
    {
      sql: `UPDATE products
            SET image_media_id = NULL,
                image_rights_note = NULL,
                updated_at = ?
            WHERE workspace_id = ? AND image_media_id = ?`,
      params: [ts, auth.session.workspaceId, id],
    },
    {
      sql: `DELETE FROM product_images WHERE id = ? AND workspace_id = ?`,
      params: [id, auth.session.workspaceId],
    },
  ];

  await runInTransaction(db, stmts);
  await recordUsage(auth.session.workspaceId, { rowsWritten: 2 });

  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "product_image.delete",
    resourceType: "product_image",
    resourceId: id,
    summaryTh: `ลบรูปภาพสินค้า ${id} และล้างการเชื่อมโยงออกจากสินค้าเรียบร้อย`,
    metadata: { imageId: id, productPk: row.product_pk },
  });

  return NextResponse.json({ ok: true, deletedId: id });
}
