import { NextResponse } from "next/server";
import { zipSync, strToU8 } from "fflate";
import { z } from "zod";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import { getDb, recordUsage, writeAuditEvent } from "@/server/db/client";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  buildBriefTxt,
  buildShotListCsv,
  buildSrtFromShots,
  buildVttFromShots,
  type ShotItem,
} from "@/lib/domain/script-generator";
import { randomToken } from "@/server/crypto";

const exportSchema = z.object({
  format: z.enum(["txt", "csv", "srt", "vtt", "zip"]).default("zip"),
  includeVideo: z.boolean().default(true),
  coverImageBase64: z.string().optional(),
});

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return new Uint8Array(raw as number[]);
  return new Uint8Array(0);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();

  const project = await db.get<Record<string, unknown>>(`SELECT * FROM creative_projects WHERE id = ?`, id);
  if (!project) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบงานบรีฟนี้" }, { status: 404 });
  }
  const forbidden = assertWorkspaceOwnership(auth.session, String(project.workspace_id));
  if (forbidden) return forbidden;

  const body = await request.json().catch(() => ({}));
  const parsed = exportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "รูปแบบส่งออกไม่ถูกต้อง" }, { status: 400 });
  }

  const svId = String(project.active_script_version_id || "");
  const version = svId
    ? await db.get<Record<string, unknown>>(`SELECT * FROM script_versions WHERE id = ? AND project_id = ?`, svId, id)
    : await db.get<Record<string, unknown>>(
        `SELECT * FROM script_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1`,
        id
      );

  if (!version) {
    return NextResponse.json({ error: "NO_SCRIPT", messageTh: "ยังไม่มีบรีฟสำหรับส่งออก" }, { status: 404 });
  }

  const shotRows = await db.all<Record<string, unknown>>(
    `SELECT * FROM shots WHERE script_version_id = ? ORDER BY shot_order ASC`,
    String(version.id)
  );
  const shots: ShotItem[] = shotRows.map((r) => ({
    id: String(r.id),
    shotOrder: Number(r.shot_order),
    startSec: Number(r.start_sec),
    endSec: Number(r.end_sec),
    spokenLine: String(r.spoken_line),
    visualDirection: String(r.visual_direction),
    onScreenText: String(r.on_screen_text),
    proofToFilm: String(r.proof_to_film),
    ctaText: String(r.cta_text || ""),
    evidenceIds: JSON.parse(String(r.evidence_ids_json || "[]")),
    isLocked: Boolean(r.is_locked),
    priceFlagged: Boolean(r.price_flagged),
  }));

  const platform = String(project.platform) as PlatformId;
  const platformMeta = PLATFORM_META[platform];
  const snapshot = JSON.parse(String(project.product_snapshot_json || "{}"));

  const briefTxt = buildBriefTxt({
    projectTitle: String(project.title),
    platformLabel: platformMeta.label,
    accountName: String(project.account_id),
    externalProductId: String(project.external_product_id),
    skuId: String(project.sku_id || "DEFAULT"),
    shopName: String(snapshot.shopName || "-"),
    source: String(project.source),
    anchorTitle: String(project.product_anchor_title || version.product_anchor_title || ""),
    coverTitles: JSON.parse(String(version.cover_titles_json || "[]")),
    captionShort: String(version.caption_short || ""),
    captionLong: String(version.caption_long || ""),
    hashtags: JSON.parse(String(version.hashtags_json || "[]")),
    shots,
    manualSteps: platformMeta.manualAttachSteps,
  });

  const shotCsv = buildShotListCsv(shots);
  const srt = buildSrtFromShots(shots);
  const vtt = buildVttFromShots(shots);
  const safeBaseName = `pakclip-${platform}-${String(project.external_product_id)}`;

  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "project.export",
    resourceType: "creative_project",
    resourceId: id,
    platform,
    summaryTh: `ส่งออกชุดงานรูปแบบ .${parsed.data.format} สำหรับสินค้า ${String(project.external_product_id)}`,
  });
  await recordUsage(auth.session.workspaceId, { rowsRead: shots.length + 2 });

  if (parsed.data.format === "txt") {
    return new NextResponse(briefTxt, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeBaseName}-brief.txt"`,
      },
    });
  }
  if (parsed.data.format === "csv") {
    return new NextResponse(shotCsv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeBaseName}-shotlist.csv"`,
      },
    });
  }
  if (parsed.data.format === "srt") {
    return new NextResponse(srt, {
      headers: {
        "Content-Type": "application/x-subrip; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeBaseName}-subtitles.srt"`,
      },
    });
  }
  if (parsed.data.format === "vtt") {
    return new NextResponse(vtt, {
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeBaseName}-subtitles.vtt"`,
      },
    });
  }

  const files: Record<string, Uint8Array> = {
    "01-brief-and-manual-guide.txt": strToU8(briefTxt),
    "02-shot-list.csv": strToU8(shotCsv),
    "03-subtitles.srt": strToU8(srt),
    "04-subtitles.vtt": strToU8(vtt),
    "05-product-attach-card.json": strToU8(
      JSON.stringify(
        {
          brand: "ปักคลิป (PakClip)",
          platform: platformMeta.label,
          source: String(project.source),
          externalProductId: String(project.external_product_id),
          skuId: String(project.sku_id || "DEFAULT"),
          variantName: String(snapshot.variantName || ""),
          shopName: String(snapshot.shopName || ""),
          productAnchorTitle: String(project.product_anchor_title || version.product_anchor_title || ""),
          captionLong: String(version.caption_long || ""),
          hashtags: JSON.parse(String(version.hashtags_json || "[]")),
          manualAttachSteps: platformMeta.manualAttachSteps,
          complianceNote: platformMeta.ctaConstraintTh,
          exportedAt: new Date().toISOString(),
        },
        null,
        2
      )
    ),
  };

  if (parsed.data.coverImageBase64?.startsWith("data:image/jpeg;base64,")) {
    const rawB64 = parsed.data.coverImageBase64.replace(/^data:image\/jpeg;base64,/, "");
    files["06-cover-frame.jpg"] = new Uint8Array(Buffer.from(rawB64, "base64"));
  }

  if (parsed.data.includeVideo && project.active_media_asset_id) {
    const asset = await db.get<{ id: string; filename: string; size_bytes: number }>(
      `SELECT id, filename, size_bytes
       FROM media_assets
       WHERE id = ? AND workspace_id = ? AND upload_status = 'completed'`,
      String(project.active_media_asset_id),
      auth.session.workspaceId
    );
    if (asset && asset.size_bytes <= 4 * 1024 * 1024) {
      const chunks = await db.all<{ data: unknown }>(
        `SELECT data FROM media_chunks WHERE asset_id = ? ORDER BY chunk_index ASC`,
        asset.id
      );
      if (chunks.length > 0) {
        const bufs = chunks.map((c) => toUint8Array(c.data));
        const totalLen = bufs.reduce((sum, b) => sum + b.length, 0);
        const combined = new Uint8Array(totalLen);
        let offset = 0;
        for (const b of bufs) {
          combined.set(b, offset);
          offset += b.length;
        }
        const safeVideoName = asset.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
        files[`07-video-${safeVideoName}`] = combined;
      }
    }
  }

  const zipped = zipSync(files, { level: 6 });
  return new NextResponse(Buffer.from(zipped), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${safeBaseName}-handoff-pack.zip"`,
    },
  });
}
