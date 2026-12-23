import { NextResponse } from "next/server";
import { z } from "zod";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent, type DbStatement } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import {
  checkShotTimingAndWarnings,
  generateThreeAngleBriefs,
  rewriteSingleShot,
  type ProductEvidenceItem,
  type ScriptDurationSec,
  type ScriptTone,
  type ShotItem,
} from "@/lib/domain/script-generator";
import type { PlatformId } from "@/lib/config";
import { isExternalAiAllowed } from "@/server/providers/capability";

const briefActionSchema = z.object({
  action: z.enum([
    "regenerate_template",
    "rewrite_shot",
    "save_snapshot_version",
    "rollback_version",
    "ai_assist_request",
  ]),
  sourceVersionId: z.string().optional(),
  shotId: z.string().optional(),
  styleHint: z.enum(["punchier", "clearer_proof", "shorter"]).optional(),
  durationSec: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).optional(),
  tone: z.enum(["honest", "demo", "review", "faceless"]).optional(),
  targetVersionId: z.string().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const project = await db.get<Record<string, unknown>>(
    `SELECT * FROM creative_projects WHERE id = ?`,
    id
  );

  if (!project) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบงานบรีฟนี้" }, { status: 404 });
  }
  const forbidden = assertWorkspaceOwnership(auth.session, String(project.workspace_id));
  if (forbidden) return forbidden;

  const body = await request.json();
  const parsed = briefActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "คำสั่งจัดการบรีฟไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const ts = nowIso();
  const snapshot = JSON.parse(String(project.product_snapshot_json || "{}"));
  const evidence = JSON.parse(String(project.selected_evidence_json || "[]")) as ProductEvidenceItem[];

  if (d.action === "ai_assist_request") {
    // Strictly block external AI in Free Local Mode even if env keys exist (Spec §01)
    if (!isExternalAiAllowed()) {
      return NextResponse.json(
        {
          error: "AI_DISABLED_IN_FREE_LOCAL_MODE",
          freeOfflineMode: true,
          messageTh:
            "โหมดใช้งานฟรีบนเครื่องปิดการส่งข้อมูลไปยัง AI ภายนอกเพื่อรักษาค่าใช้จ่าย 0 บาท (ไม่มีข้อมูลถูกส่งออก) กรุณาใช้เทมเพลตภาษาไทยในเครื่องของ Studio",
        },
        { status: 403 }
      );
    }

    const ws = await db.get<{ ai_enabled: number; ai_daily_budget_satang: number }>(
      `SELECT ai_enabled, ai_daily_budget_satang FROM workspaces WHERE id = ?`,
      auth.session.workspaceId
    );
    if (!ws || !ws.ai_enabled) {
      return NextResponse.json(
        {
          error: "AI_DISABLED_BY_POLICY",
          messageTh:
            "Workspace นี้ปิดการส่งข้อมูลไปยัง AI ภายนอกอยู่ (ไม่มีข้อมูลถูกส่งออก) กรุณาใช้โหมด Template ภาษาไทยฟรี",
        },
        { status: 403 }
      );
    }
    const aiProvider = process.env.PAKCLIP_AI_PROVIDER || "none";
    const hasKey = Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY);
    if (aiProvider === "none" || !hasKey) {
      return NextResponse.json(
        {
          error: "AI_KEY_NOT_CONFIGURED",
          messageTh:
            "ยังไม่ได้ตั้งค่า OPENAI_API_KEY หรือ GEMINI_API_KEY ใน Secrets (ระบบใช้โหมด Template ภาษาไทยแทนโดยไม่มีค่าใช้จ่าย)",
        },
        { status: 422 }
      );
    }
  }

  if (d.action === "rollback_version" && d.targetVersionId) {
    const target = await db.get<{ id: string; product_anchor_title: string }>(
      `SELECT id, product_anchor_title FROM script_versions WHERE id = ? AND project_id = ?`,
      d.targetVersionId,
      id
    );
    if (!target) {
      return NextResponse.json(
        { error: "NOT_FOUND", messageTh: "ไม่พบเวอร์ชันที่ต้องการย้อนกลับ" },
        { status: 404 }
      );
    }
    await db.run(
      `UPDATE creative_projects SET active_script_version_id = ?, product_anchor_title = ?, updated_at = ? WHERE id = ?`,
      target.id,
      target.product_anchor_title,
      ts,
      id
    );
    return NextResponse.json({ ok: true, activeScriptVersionId: target.id });
  }

  const maxVerRow = await db.get<{ max_v: number }>(
    `SELECT COALESCE(MAX(version_number), 0) AS max_v FROM script_versions WHERE project_id = ?`,
    id
  );
  const nextVerNum = (maxVerRow?.max_v ?? 0) + 1;

  if (d.action === "rewrite_shot" || d.action === "save_snapshot_version") {
    const srcId = d.sourceVersionId || String(project.active_script_version_id);
    const srcVer = await db.get<Record<string, unknown>>(
      `SELECT * FROM script_versions WHERE id = ? AND project_id = ?`,
      srcId,
      id
    );
    if (!srcVer) {
      return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบเวอร์ชันต้นทาง" }, { status: 404 });
    }

    const srcShotRows = await db.all<Record<string, unknown>>(
      `SELECT * FROM shots WHERE script_version_id = ? ORDER BY shot_order ASC`,
      srcId
    );
    const srcShots: ShotItem[] = srcShotRows.map((r) => ({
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

    const newShots = srcShots.map((s) =>
      d.action === "rewrite_shot" && s.id === d.shotId && !s.isLocked
        ? rewriteSingleShot(
            s,
            String(snapshot.title || project.title),
            String(snapshot.variantName || "มาตรฐาน"),
            d.styleHint ?? "punchier"
          )
        : s
    );

    const warnings = checkShotTimingAndWarnings(
      newShots,
      Number(project.duration_sec),
      String(project.platform) as PlatformId,
      String(srcVer.caption_long || ""),
      String(srcVer.product_anchor_title || ""),
      String(project.hands_on_notes || "")
    );

    const newSvId = `sv_${randomToken(8)}`;
    const voiceover = newShots.map((s) => `[${s.startSec}-${s.endSec}s] ${s.spokenLine}`).join("\n");
    const stmts: DbStatement[] = [
      {
        sql: `INSERT INTO script_versions (
          id, workspace_id, project_id, version_number, angle_key, angle_label,
          generation_mode, cover_titles_json, caption_short, caption_long,
          hashtags_json, voiceover_text, product_anchor_title,
          compliance_warnings_json, test_questions_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'manual_edit', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          newSvId,
          auth.session.workspaceId,
          id,
          nextVerNum,
          String(srcVer.angle_key),
          `${String(srcVer.angle_label)} (v${nextVerNum})`,
          String(srcVer.cover_titles_json),
          String(srcVer.caption_short),
          String(srcVer.caption_long),
          String(srcVer.hashtags_json),
          voiceover,
          String(srcVer.product_anchor_title),
          JSON.stringify(warnings),
          String(srcVer.test_questions_json),
          ts,
        ],
      },
      ...newShots.map((s) => ({
        sql: `INSERT INTO shots (
          id, workspace_id, script_version_id, shot_order, start_sec, end_sec,
          spoken_line, visual_direction, on_screen_text, proof_to_film,
          cta_text, evidence_ids_json, is_locked, price_flagged
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          `sh_${randomToken(6)}`,
          auth.session.workspaceId,
          newSvId,
          s.shotOrder,
          s.startSec,
          s.endSec,
          s.spokenLine,
          s.visualDirection,
          s.onScreenText,
          s.proofToFilm,
          s.ctaText,
          JSON.stringify(s.evidenceIds),
          s.isLocked ? 1 : 0,
          s.priceFlagged ? 1 : 0,
        ],
      })),
      {
        sql: `UPDATE creative_projects SET active_script_version_id = ?, updated_at = ? WHERE id = ?`,
        params: [newSvId, ts, id],
      },
    ];

    await db.batch(stmts);
    await recordUsage(auth.session.workspaceId, { rowsWritten: stmts.length });
    return NextResponse.json({
      ok: true,
      newVersionId: newSvId,
      versionNumber: nextVerNum,
      shots: newShots,
    });
  }

  const targetDuration = (d.durationSec ?? Number(project.duration_sec)) as ScriptDurationSec;
  const targetTone = (d.tone ?? String(project.tone)) as ScriptTone;

  const currentActiveId = String(project.active_script_version_id || "");
  const lockedByOrder = new Map<number, ShotItem>();
  if (currentActiveId) {
    const existingShots = await db.all<Record<string, unknown>>(
      `SELECT * FROM shots WHERE script_version_id = ? AND is_locked = 1`,
      currentActiveId
    );
    for (const r of existingShots) {
      lockedByOrder.set(Number(r.shot_order), {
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
        isLocked: true,
        priceFlagged: Boolean(r.price_flagged),
      });
    }
  }

  // Guard unconfirmed fields when regenerating from snapshot
  const safeEvidence = evidence.filter(
    (e) => e.kind !== "prohibited_claim" && !e.id.startsWith("ev-unconfirmed-")
  );
  const effectiveBudgetThb =
    project.fixed_cost_satang !== null && project.fixed_cost_satang !== undefined
      ? Math.round(Number(project.fixed_cost_satang) / 100)
      : Number(project.budget_thb);

  const angles = generateThreeAngleBriefs({
    platform: String(project.platform) as PlatformId,
    productTitle: String(snapshot.title || project.title),
    category: String(snapshot.categoryL1 || "ทั่วไป"),
    variantName: String(snapshot.variantName || "ระดับสินค้า"),
    skuId: String(snapshot.skuId || project.selected_sku_id || project.sku_id || "ระดับสินค้า"),
    shopName: String(snapshot.shopName || "ร้านค้า"),
    listPriceSatang: snapshot.listPriceSatang ?? null,
    eligibleBaseSatang: snapshot.eligibleBaseSatang ?? null,
    demoShotIdea: snapshot.demoShotIdea ?? null,
    tone: targetTone,
    durationSec: targetDuration,
    goal: String(project.goal),
    audience: String(project.audience),
    spokenStyle: String(project.spoken_style),
    budgetThb: effectiveBudgetThb,
    equipment: String(project.equipment),
    handsOnNotes: String(project.hands_on_notes || ""),
    evidence: safeEvidence,
  });

  const primaryAngle = angles[0];
  const mergedShots = primaryAngle.shots.map((s) => {
    const locked = lockedByOrder.get(s.shotOrder);
    return locked ? { ...locked, startSec: s.startSec, endSec: s.endSec } : s;
  });

  const newSvId = `sv_${randomToken(8)}`;
  const warnings = checkShotTimingAndWarnings(
    mergedShots,
    targetDuration,
    String(project.platform) as PlatformId,
    primaryAngle.captionLong,
    primaryAngle.productAnchorTitle,
    String(project.hands_on_notes || "")
  );

  const stmts: DbStatement[] = [
    {
      sql: `INSERT INTO script_versions (
        id, workspace_id, project_id, version_number, angle_key, angle_label,
        generation_mode, cover_titles_json, caption_short, caption_long,
        hashtags_json, voiceover_text, product_anchor_title,
        compliance_warnings_json, test_questions_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'template', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        newSvId,
        auth.session.workspaceId,
        id,
        nextVerNum,
        primaryAngle.angleKey,
        `${primaryAngle.angleLabel} (${targetDuration} วิ • v${nextVerNum})`,
        JSON.stringify(primaryAngle.coverTitles),
        primaryAngle.captionShort,
        primaryAngle.captionLong,
        JSON.stringify(primaryAngle.hashtags),
        mergedShots.map((s) => `[${s.startSec}-${s.endSec}s] ${s.spokenLine}`).join("\n"),
        primaryAngle.productAnchorTitle,
        JSON.stringify(warnings),
        JSON.stringify(primaryAngle.testQuestions),
        ts,
      ],
    },
    ...mergedShots.map((s) => ({
      sql: `INSERT INTO shots (
        id, workspace_id, script_version_id, shot_order, start_sec, end_sec,
        spoken_line, visual_direction, on_screen_text, proof_to_film,
        cta_text, evidence_ids_json, is_locked, price_flagged
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        `sh_${randomToken(6)}`,
        auth.session.workspaceId,
        newSvId,
        s.shotOrder,
        s.startSec,
        s.endSec,
        s.spokenLine,
        s.visualDirection,
        s.onScreenText,
        s.proofToFilm,
        s.ctaText,
        JSON.stringify(s.evidenceIds),
        s.isLocked ? 1 : 0,
        s.priceFlagged ? 1 : 0,
      ],
    })),
    {
      sql: `UPDATE creative_projects SET duration_sec = ?, tone = ?, active_script_version_id = ?, updated_at = ? WHERE id = ?`,
      params: [targetDuration, targetTone, newSvId, ts, id],
    },
  ];

  await db.batch(stmts);
  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "brief.regenerate",
    resourceType: "script_version",
    resourceId: newSvId,
    platform: String(project.platform),
    summaryTh: `สร้างบรีฟใหม่เวอร์ชัน v${nextVerNum} (${targetDuration} วิ) โดยรักษาช็อตที่ล็อกไว้ ${lockedByOrder.size} ช็อต`,
  });

  return NextResponse.json({
    ok: true,
    newVersionId: newSvId,
    versionNumber: nextVerNum,
    preservedLockedCount: lockedByOrder.size,
  });
}
