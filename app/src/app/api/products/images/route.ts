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
import { stripHtmlAndScripts } from "@/lib/domain/csv-import";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB max (D1 Free Plan safe)

const ALLOWED_RIGHTS_TYPES = new Set([
  "user_cropped",
  "user_owned",
  "brand_authorized",
] as const);

type ImageRightsType = "user_cropped" | "user_owned" | "brand_authorized";

const DEFAULT_RIGHTS_NOTES_TH: Record<ImageRightsType, string> = {
  user_cropped: "ครอปจากรูปแคปบนเครื่องโดยผู้ใช้ (ยืนยันสิทธิ์แล้ว)",
  user_owned: "รูปภาพที่ผู้ใช้ถ่ายเองหรือเป็นเจ้าของสิทธิ์ (ยืนยันสิทธิ์แล้ว)",
  brand_authorized: "รูปภาพที่ได้รับอนุญาตจากแบรนด์หรือร้านค้า (ยืนยันสิทธิ์แล้ว)",
};

function detectImageMimeFromMagicBytes(
  bytes: Uint8Array
): { mimeType: "image/png" | "image/jpeg" | "image/webp"; ext: string } | null {
  // PNG: 89 50 4E 47
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { mimeType: "image/png", ext: "png" };
  }
  // JPEG: FF D8 FF
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }
  return null;
}

function parseOptionalDimension(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 1 || n > 20_000) return null;
  return n;
}

function sanitizeFilename(rawName: unknown, fallbackExt: string): string {
  if (typeof rawName !== "string" || !rawName.trim()) {
    return `product-image.${fallbackExt}`;
  }
  const base = rawName.split(/[\\/]/).pop() ?? "";
  const cleaned = stripHtmlAndScripts(base)
    .replace(/[\x00-\x1f\x7f<>:"|?*]/g, "")
    .trim()
    .slice(0, 160);
  return cleaned || `product-image.${fallbackExt}`;
}

/**
 * Local on-device product image upload endpoint (zero external fetching/hotlinking).
 * Validates real image magic bytes (PNG/JPEG/WebP), <= 2 MB size cap, explicit rightsConfirmed === "true",
 * and optional workspace-owned productPk attachment.
 */
export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "INVALID_MULTIPART",
        messageTh: "รูปแบบคำขออัปโหลดไม่ถูกต้อง (ต้องส่งเป็น multipart/form-data)",
      },
      { status: 400 }
    );
  }

  const rightsConfirmedRaw = formData.get("rightsConfirmed");
  if (typeof rightsConfirmedRaw !== "string" || rightsConfirmedRaw.trim() !== "true") {
    return NextResponse.json(
      {
        ok: false,
        error: "RIGHTS_CONFIRMATION_REQUIRED",
        messageTh: "กรุณายืนยันสิทธิ์การใช้งานรูปภาพก่อนอัปโหลด",
      },
      { status: 400 }
    );
  }

  const rawRightsType = formData.get("rightsType");
  let rightsType: ImageRightsType = "user_cropped";
  if (typeof rawRightsType === "string" && rawRightsType.trim() !== "") {
    const candidate = rawRightsType.trim();
    if (!ALLOWED_RIGHTS_TYPES.has(candidate as ImageRightsType)) {
      return NextResponse.json(
        {
          ok: false,
          error: "INVALID_RIGHTS_TYPE",
          messageTh: "ประเภทสิทธิ์รูปภาพไม่ถูกต้อง (ต้องเป็น user_cropped, user_owned หรือ brand_authorized)",
        },
        { status: 400 }
      );
    }
    rightsType = candidate as ImageRightsType;
  }

  const rawFile = formData.get("file");
  if (!rawFile || typeof rawFile !== "object" || !("arrayBuffer" in rawFile)) {
    return NextResponse.json(
      {
        ok: false,
        error: "MISSING_FILE",
        messageTh: "กรุณาแนบไฟล์รูปภาพที่ต้องการอัปโหลด",
      },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await (rawFile as Blob).arrayBuffer());
  if (bytes.byteLength < 1) {
    return NextResponse.json(
      {
        ok: false,
        error: "EMPTY_FILE",
        messageTh: "ไฟล์รูปภาพว่างเปล่า กรุณาเลือกไฟล์ใหม่",
      },
      { status: 400 }
    );
  }
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        error: "FILE_TOO_LARGE",
        messageTh: "ขนาดไฟล์รูปภาพเกิน 2 MB กรุณาย่อหรือครอปขนาดก่อนอัปโหลด",
      },
      { status: 413 }
    );
  }

  const detected = detectImageMimeFromMagicBytes(bytes);
  if (!detected) {
    return NextResponse.json(
      {
        ok: false,
        error: "INVALID_IMAGE_FORMAT",
        messageTh: "รองรับเฉพาะไฟล์รูปภาพ PNG, JPEG หรือ WebP ที่ถูกต้องเท่านั้น (ตรวจจากเนื้อหาไฟล์จริง)",
      },
      { status: 400 }
    );
  }

  const width = parseOptionalDimension(formData.get("width"));
  const height = parseOptionalDimension(formData.get("height"));
  const filename = sanitizeFilename((rawFile as { name?: unknown }).name, detected.ext);

  const rawProductPk = formData.get("productPk");
  const productPk =
    typeof rawProductPk === "string" && rawProductPk.trim() ? rawProductPk.trim() : null;

  const rawRightsNote = formData.get("imageRightsNote") ?? formData.get("rightsNote");
  const customRightsNote =
    typeof rawRightsNote === "string" && rawRightsNote.trim()
      ? stripHtmlAndScripts(rawRightsNote).trim().slice(0, 300)
      : null;
  const effectiveRightsNote = customRightsNote || DEFAULT_RIGHTS_NOTES_TH[rightsType];

  const db = await getDb();

  if (productPk) {
    const prod = await db.get<{ id: string; workspace_id: string }>(
      `SELECT id, workspace_id FROM products WHERE id = ?`,
      productPk
    );
    if (!prod) {
      return NextResponse.json(
        {
          ok: false,
          error: "NOT_FOUND",
          messageTh: "ไม่พบสินค้าที่ต้องการแนบรูปภาพ",
        },
        { status: 404 }
      );
    }
    const forbidden = assertWorkspaceOwnership(auth.session, prod.workspace_id);
    if (forbidden) return forbidden;
  }

  const imageId = `img_${randomToken(12)}`;
  const ts = nowIso();

  const stmts: DbStatement[] = [
    {
      sql: `INSERT INTO product_images (
        id, workspace_id, product_pk, filename, mime_type, size_bytes,
        width, height, rights_confirmed, rights_type, data, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      params: [
        imageId,
        auth.session.workspaceId,
        productPk,
        filename,
        detected.mimeType,
        bytes.byteLength,
        width,
        height,
        rightsType,
        bytes,
        ts,
      ],
    },
  ];

  if (productPk) {
    stmts.push({
      sql: `UPDATE products
            SET image_media_id = ?,
                image_rights_note = ?,
                updated_at = ?
            WHERE id = ? AND workspace_id = ?`,
      params: [imageId, effectiveRightsNote, ts, productPk, auth.session.workspaceId],
    });
  }

  await runInTransaction(db, stmts);

  await recordUsage(auth.session.workspaceId, {
    rowsWritten: stmts.length,
    storageBytes: bytes.byteLength,
  });

  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "product_image.upload",
    resourceType: "product_image",
    resourceId: imageId,
    summaryTh: productPk
      ? `อัปโหลดและแนบรูปสินค้า (${detected.mimeType}, ${bytes.byteLength} ไบต์) ให้สินค้า ${productPk}`
      : `อัปโหลดรูปสินค้า (${detected.mimeType}, ${bytes.byteLength} ไบต์) เตรียมผูกกับร่างนำเข้า`,
    metadata: {
      imageId,
      productPk,
      mimeType: detected.mimeType,
      sizeBytes: bytes.byteLength,
      rightsType,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      imageId,
      imageUrl: `/api/products/images/${imageId}`,
      sizeBytes: bytes.byteLength,
      mimeType: detected.mimeType,
      width,
      height,
      rightsType,
      productPk,
    },
    { status: 201 }
  );
}
