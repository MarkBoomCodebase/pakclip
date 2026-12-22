import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { randomToken } from "@/server/crypto";

const initSchema = z.object({
  projectId: z.string().min(1),
  filename: z.string().min(1).max(200),
  mimeType: z.string().refine(
    (m) =>
      m.startsWith("video/") ||
      m === "image/jpeg" ||
      m === "image/png" ||
      m === "image/webp",
    "รองรับเฉพาะไฟล์วิดีโอ (MP4/MOV/WebM) หรือภาพปก (JPG/PNG/WebP)"
  ),
  sizeBytes: z.number().int().min(1).max(250 * 1024 * 1024),
  totalChunks: z.number().int().min(1).max(500).default(1),
  rightsType: z.enum(["user_owned", "licensed_stock", "brand_authorized"]).default("user_owned"),
  kind: z.enum(["video_raw", "video_rendered", "cover_image"]).default("video_raw"),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = initSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: parsed.error.issues[0]?.message || "ข้อมูลไฟล์ไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = await getDb();

  // On Cloudflare Workers Free Plan without R2 attached, protect D1 Free (500MB limit) from huge video binaries
  if (db.driver === "d1" && d.sizeBytes > 4 * 1024 * 1024) {
    return NextResponse.json(
      {
        error: "R2_REQUIRED_FOR_LARGE_VIDEO",
        messageTh:
          "โหมด Cloudflare Free Plan (ยังไม่เปิด R2) รองรับการอัปโหลดคลิปทดสอบไม่เกิน 4 MB ต่อไฟล์เพื่อไม่ให้เกินโควตา D1 Free — สำหรับคลิปขนาดใหญ่ >4 MB กรุณาเปิดใช้ R2 Object Storage ในภายหลัง หรือรันโหมด Local บนเครื่อง",
      },
      { status: 413 }
    );
  }

  const project = await db.get<{ id: string; platform: string }>(
    `SELECT id, platform FROM creative_projects WHERE id = ? AND workspace_id = ?`,
    d.projectId,
    auth.session.workspaceId
  );

  if (!project) {
    return NextResponse.json(
      { error: "FORBIDDEN_OR_NOT_FOUND", messageTh: "ไม่พบงานบรีฟใน Workspace ของคุณ" },
      { status: 404 }
    );
  }

  const assetId = `med_${randomToken(8)}`;
  const extMatch = d.filename.match(/(\.[a-zA-Z0-9]{1,8})$/);
  const ext = extMatch ? extMatch[1] : ".mp4";
  const storageKey = `${auth.session.workspaceId}/${assetId}${ext}`;
  const uploadStrategy = d.sizeBytes > 10 * 1024 * 1024 || d.totalChunks > 1 ? "chunked_large" : "direct";
  const ts = nowIso();

  await db.run(
    `INSERT INTO media_assets (
       id, workspace_id, project_id, owner_user_id, kind, rights_type,
       filename, mime_type, size_bytes, storage_key, sha256_checksum,
       upload_status, uploaded_chunks, total_chunks, upload_strategy, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'uploading', 0, ?, ?, ?, ?)`,
    assetId,
    auth.session.workspaceId,
    d.projectId,
    auth.session.userId,
    d.kind,
    d.rightsType,
    d.filename,
    d.mimeType,
    d.sizeBytes,
    storageKey,
    d.totalChunks,
    uploadStrategy,
    ts,
    ts
  );

  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });

  return NextResponse.json({
    ok: true,
    assetId,
    uploadStrategy,
    totalChunks: d.totalChunks,
    messageTh:
      uploadStrategy === "chunked_large"
        ? "เปิดเซสชันอัปโหลดแบบแบ่งส่วน (Chunked / Large File Upload) รองรับการทำต่อหากเครือข่ายหลุด"
        : "เปิดเซสชันอัปโหลดไฟล์ตรงเรียบร้อย",
  });
}
