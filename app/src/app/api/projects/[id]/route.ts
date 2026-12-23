import { NextResponse } from "next/server";
import { z } from "zod";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, type DbStatement } from "@/server/db/client";
import { checkShotTimingAndWarnings, type ShotItem } from "@/lib/domain/script-generator";
import type { PlatformId } from "@/lib/config";

export async function GET(
  _request: Request,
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

  const versions = await db.all<Record<string, unknown>>(
    `SELECT * FROM script_versions WHERE project_id = ? AND workspace_id = ? ORDER BY version_number ASC`,
    id,
    auth.session.workspaceId
  );

  const versionIds = versions.map((v) => String(v.id));
  const shotsByVersion = new Map<string, ShotItem[]>();
  if (versionIds.length > 0) {
    const placeholders = versionIds.map(() => "?").join(",");
    const shotRows = await db.all<Record<string, unknown>>(
      `SELECT * FROM shots WHERE script_version_id IN (${placeholders}) ORDER BY shot_order ASC`,
      ...versionIds
    );
    for (const r of shotRows) {
      const svId = String(r.script_version_id);
      const arr = shotsByVersion.get(svId) ?? [];
      arr.push({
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
      });
      shotsByVersion.set(svId, arr);
    }
  }

  const mediaAssets = await db.all<Record<string, unknown>>(
    `SELECT id, kind, rights_type, filename, mime_type, size_bytes, sha256_checksum,
            codec, width, height, duration_sec, cover_time_sec, subtitles_json,
            subtitles_burned_in, upload_status, uploaded_chunks, total_chunks, upload_strategy, created_at
     FROM media_assets
     WHERE workspace_id = ? AND project_id = ?
     ORDER BY created_at DESC`,
    auth.session.workspaceId,
    id
  );

  const publications = await db.all<Record<string, unknown>>(
    `SELECT * FROM publication_jobs WHERE workspace_id = ? AND project_id = ? ORDER BY updated_at DESC LIMIT 10`,
    auth.session.workspaceId,
    id
  );

  const liveVariant = project.variant_id
    ? await db.get<Record<string, unknown>>(
        `SELECT list_price_satang, eligible_base_satang, commission_bps, stock, can_attach, observed_at FROM variants WHERE id = ?`,
        String(project.variant_id)
      )
    : undefined;

  const snapshot = JSON.parse(String(project.product_snapshot_json || "{}"));
  const priceChanged =
    liveVariant &&
    (liveVariant.list_price_satang !== snapshot.listPriceSatang ||
      liveVariant.stock !== snapshot.stock ||
      liveVariant.commission_bps !== snapshot.commissionBps);

  // Preserve exact satang (0 and 50049) without corrupting legacy pre-0003 budget_thb rows!
  const fixedCostSatang =
    project.fixed_cost_satang !== null && project.fixed_cost_satang !== undefined
      ? Number(project.fixed_cost_satang)
      : Number(project.budget_thb) * 100;
  const variableCostSatang =
    project.variable_cost_satang !== null && project.variable_cost_satang !== undefined
      ? Number(project.variable_cost_satang)
      : 0;
  const targetOrders =
    project.target_orders !== null && project.target_orders !== undefined
      ? Number(project.target_orders)
      : null;
  const selectedSkuId = project.selected_sku_id
    ? String(project.selected_sku_id)
    : project.sku_id
      ? String(project.sku_id)
      : null;

  await recordUsage(auth.session.workspaceId, {
    rowsRead: 1 + versions.length + mediaAssets.length + publications.length,
  });

  return NextResponse.json({
    project: {
      id: String(project.id),
      workspaceId: String(project.workspace_id),
      platform: String(project.platform),
      accountId: String(project.account_id),
      productPk: String(project.product_pk),
      variantId: project.variant_id ? String(project.variant_id) : null,
      externalProductId: String(project.external_product_id),
      skuId: project.sku_id ? String(project.sku_id) : null,
      selectedSkuId,
      source: String(project.source),
      title: String(project.title),
      goal: String(project.goal),
      audience: String(project.audience),
      spokenStyle: String(project.spoken_style),
      tone: String(project.tone),
      durationSec: Number(project.duration_sec),
      budgetThb: Number(project.budget_thb),
      fixedCostSatang,
      variableCostSatang,
      targetOrders,
      priceChangedNotice: project.price_changed_notice ? String(project.price_changed_notice) : null,
      equipment: String(project.equipment),
      handsOnNotes: String(project.hands_on_notes),
      evidence: JSON.parse(String(project.selected_evidence_json || "[]")),
      productSnapshot: snapshot,
      liveVariant: liveVariant
        ? {
            listPriceSatang:
              liveVariant.list_price_satang === null ? null : Number(liveVariant.list_price_satang),
            eligibleBaseSatang:
              liveVariant.eligible_base_satang === null
                ? null
                : Number(liveVariant.eligible_base_satang),
            commissionBps:
              liveVariant.commission_bps === null ? null : Number(liveVariant.commission_bps),
            stock: liveVariant.stock === null ? null : Number(liveVariant.stock),
            canAttach: String(liveVariant.can_attach),
            observedAt: String(liveVariant.observed_at),
          }
        : null,
      priceChangedSinceDraft: Boolean(priceChanged) || Boolean(project.price_stale_flag),
      activeScriptVersionId: project.active_script_version_id
        ? String(project.active_script_version_id)
        : versions[0]
          ? String(versions[0].id)
          : null,
      activeMediaAssetId: project.active_media_asset_id ? String(project.active_media_asset_id) : null,
      stage: String(project.stage),
      aiAssisted: Boolean(project.ai_assisted),
      aiDisclosureNote: project.ai_disclosure_note ? String(project.ai_disclosure_note) : null,
      productAnchorTitle: String(project.product_anchor_title || ""),
      version: Number(project.version),
      updatedAt: String(project.updated_at),
    },
    versions: versions.map((v) => ({
      id: String(v.id),
      versionNumber: Number(v.version_number),
      angleKey: String(v.angle_key),
      angleLabel: String(v.angle_label),
      generationMode: String(v.generation_mode),
      coverTitles: JSON.parse(String(v.cover_titles_json || "[]")),
      captionShort: String(v.caption_short || ""),
      captionLong: String(v.caption_long || ""),
      hashtags: JSON.parse(String(v.hashtags_json || "[]")),
      voiceoverText: String(v.voiceover_text || ""),
      productAnchorTitle: String(v.product_anchor_title || ""),
      complianceWarnings: JSON.parse(String(v.compliance_warnings_json || "[]")),
      testQuestions: JSON.parse(String(v.test_questions_json || "[]")),
      createdAt: String(v.created_at),
      shots: shotsByVersion.get(String(v.id)) ?? [],
    })),
    mediaAssets: mediaAssets.map((m) => ({
      id: String(m.id),
      kind: String(m.kind),
      rightsType: String(m.rights_type),
      filename: String(m.filename),
      mimeType: String(m.mime_type),
      sizeBytes: Number(m.size_bytes),
      sha256Checksum: String(m.sha256_checksum),
      codec: m.codec ? String(m.codec) : null,
      width: m.width === null ? null : Number(m.width),
      height: m.height === null ? null : Number(m.height),
      durationSec: m.duration_sec === null ? null : Number(m.duration_sec),
      coverTimeSec: m.cover_time_sec === null ? 0 : Number(m.cover_time_sec),
      subtitles: JSON.parse(String(m.subtitles_json || "[]")),
      subtitlesBurnedIn: Boolean(m.subtitles_burned_in),
      uploadStatus: String(m.upload_status),
      uploadedChunks: Number(m.uploaded_chunks),
      totalChunks: Number(m.total_chunks),
      uploadStrategy: String(m.upload_strategy),
      previewUrl: `/api/media/${String(m.id)}`,
      createdAt: String(m.created_at),
    })),
    publications,
  });
}

const patchProjectSchema = z.object({
  title: z.string().max(200).optional(),
  goal: z.string().max(200).optional(),
  audience: z.string().max(200).optional(),
  spokenStyle: z.string().max(200).optional(),
  tone: z.enum(["honest", "demo", "review", "faceless"]).optional(),
  durationSec: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).optional(),
  budgetThb: z.number().finite().min(0).max(1_000_000).optional(),
  fixedCostSatang: z.number().finite().int().min(0).max(100_000_000).optional(),
  variableCostSatang: z.number().finite().int().min(0).max(100_000_000).optional(),
  targetOrders: z.number().finite().int().min(0).max(1_000_000).nullable().optional(),
  selectedSkuId: z.string().max(120).nullable().optional(),
  priceChangedNotice: z.string().max(500).nullable().optional(),
  equipment: z.string().max(200).optional(),
  handsOnNotes: z.string().max(2000).optional(),
  evidence: z.array(z.record(z.string(), z.unknown())).optional(),
  activeScriptVersionId: z.string().optional(),
  activeMediaAssetId: z.string().nullable().optional(),
  stage: z
    .enum(["scripting", "filming", "editing", "review", "ready", "published", "manual_handoff"])
    .optional(),
  productAnchorTitle: z.string().max(100).optional(),
  aiAssisted: z.boolean().optional(),
  aiDisclosureNote: z.string().max(300).optional(),
  scriptVersionId: z.string().optional(),
  captionShort: z.string().max(1000).optional(),
  captionLong: z.string().max(3000).optional(),
  hashtags: z.array(z.string()).optional(),
  shots: z
    .array(
      z.object({
        id: z.string(),
        shotOrder: z.number().int().min(1),
        startSec: z.number().int().min(0),
        endSec: z.number().int().min(1),
        spokenLine: z.string(),
        visualDirection: z.string(),
        onScreenText: z.string(),
        proofToFilm: z.string(),
        ctaText: z.string(),
        evidenceIds: z.array(z.string()),
        isLocked: z.boolean(),
        priceFlagged: z.boolean().optional(),
      })
    )
    .optional(),
  acknowledgePriceSync: z.boolean().optional(),
});

export async function PATCH(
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", messageTh: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  }

  const parsed = patchProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        messageTh: parsed.error.issues[0]?.message || "ข้อมูลอัปเดตงานไม่ถูกต้อง",
      },
      { status: 422 }
    );
  }

  const d = parsed.data;

  // Validate selectedSkuId if changed
  if (d.selectedSkuId !== undefined && d.selectedSkuId !== null) {
    const skuExists = await db.get<{ id: string }>(
      `SELECT id FROM variants WHERE product_pk = ? AND sku_id = ? AND workspace_id = ?`,
      String(project.product_pk),
      d.selectedSkuId,
      auth.session.workspaceId
    );
    if (!skuExists) {
      return NextResponse.json(
        { error: "INVALID_SKU", messageTh: "รหัส SKU ที่เลือกไม่ตรงกับสินค้าของงานบรีฟนี้" },
        { status: 422 }
      );
    }
  }

  // Resolve exact satang cost updates without corrupting 0 or existing legacy budget_thb
  const hasFixedCostUpdate = d.fixedCostSatang !== undefined || d.budgetThb !== undefined;
  const resolvedFixedCostSatang =
    d.fixedCostSatang !== undefined
      ? d.fixedCostSatang
      : d.budgetThb !== undefined
        ? Math.round(d.budgetThb * 100)
        : null;
  const resolvedBudgetThb =
    resolvedFixedCostSatang !== null ? Math.round(resolvedFixedCostSatang / 100) : null;

  const ts = nowIso();
  const nextVersion = Number(project.version) + 1;
  const stmts: DbStatement[] = [
    {
      sql: `UPDATE creative_projects SET
              title = COALESCE(?, title),
              goal = COALESCE(?, goal),
              audience = COALESCE(?, audience),
              spoken_style = COALESCE(?, spoken_style),
              tone = COALESCE(?, tone),
              duration_sec = COALESCE(?, duration_sec),
              budget_thb = CASE WHEN ? = 1 THEN ? ELSE budget_thb END,
              fixed_cost_satang = CASE WHEN ? = 1 THEN ? ELSE fixed_cost_satang END,
              variable_cost_satang = CASE WHEN ? = 1 THEN ? ELSE variable_cost_satang END,
              target_orders = CASE WHEN ? = 1 THEN ? ELSE target_orders END,
              selected_sku_id = CASE WHEN ? = 1 THEN ? ELSE selected_sku_id END,
              price_changed_notice = CASE WHEN ? = 1 THEN ? ELSE price_changed_notice END,
              equipment = COALESCE(?, equipment),
              hands_on_notes = COALESCE(?, hands_on_notes),
              selected_evidence_json = COALESCE(?, selected_evidence_json),
              active_script_version_id = COALESCE(?, active_script_version_id),
              active_media_asset_id = CASE WHEN ? = 1 THEN ? ELSE active_media_asset_id END,
              stage = COALESCE(?, stage),
              product_anchor_title = COALESCE(?, product_anchor_title),
              ai_assisted = COALESCE(?, ai_assisted),
              ai_disclosure_note = COALESCE(?, ai_disclosure_note),
              version = ?,
              updated_at = ?
            WHERE id = ?`,
      params: [
        d.title ?? null,
        d.goal ?? null,
        d.audience ?? null,
        d.spokenStyle ?? null,
        d.tone ?? null,
        d.durationSec ?? null,
        hasFixedCostUpdate ? 1 : 0,
        resolvedBudgetThb,
        hasFixedCostUpdate ? 1 : 0,
        resolvedFixedCostSatang,
        d.variableCostSatang !== undefined ? 1 : 0,
        d.variableCostSatang ?? null,
        d.targetOrders !== undefined ? 1 : 0,
        d.targetOrders ?? null,
        d.selectedSkuId !== undefined ? 1 : 0,
        d.selectedSkuId ?? null,
        d.priceChangedNotice !== undefined ? 1 : 0,
        d.priceChangedNotice ?? null,
        d.equipment ?? null,
        d.handsOnNotes ?? null,
        d.evidence ? JSON.stringify(d.evidence) : null,
        d.activeScriptVersionId ?? null,
        d.activeMediaAssetId !== undefined ? 1 : 0,
        d.activeMediaAssetId ?? null,
        d.stage ?? null,
        d.productAnchorTitle ?? null,
        d.aiAssisted !== undefined ? (d.aiAssisted ? 1 : 0) : null,
        d.aiDisclosureNote ?? null,
        nextVersion,
        ts,
        id,
      ],
    },
  ];

  if (
    d.captionLong !== undefined ||
    d.productAnchorTitle !== undefined ||
    d.activeMediaAssetId !== undefined ||
    d.shots !== undefined
  ) {
    stmts.push({
      sql: `UPDATE publication_jobs
            SET approval_invalidated = 1, updated_at = ?
            WHERE project_id = ? AND workspace_id = ? AND publication_status NOT IN ('PUBLISHED', 'MANUAL_HANDOFF')`,
      params: [ts, id, auth.session.workspaceId],
    });
  }

  if (d.acknowledgePriceSync && project.variant_id) {
    const liveVar = await db.get<Record<string, unknown>>(
      `SELECT list_price_satang, eligible_base_satang, commission_bps, stock, can_attach FROM variants WHERE id = ?`,
      String(project.variant_id)
    );
    if (liveVar) {
      const snap = JSON.parse(String(project.product_snapshot_json || "{}"));
      snap.listPriceSatang = liveVar.list_price_satang;
      snap.eligibleBaseSatang = liveVar.eligible_base_satang;
      snap.commissionBps = liveVar.commission_bps;
      snap.stock = liveVar.stock;
      snap.canAttach = liveVar.can_attach;
      snap.verifiedAt = ts;
      stmts.push({
        sql: `UPDATE creative_projects
              SET product_snapshot_json = ?, price_stale_flag = 0, price_changed_notice = NULL, updated_at = ?
              WHERE id = ?`,
        params: [JSON.stringify(snap), ts, id],
      });
    }
  }

  const targetVersionId = d.scriptVersionId || String(project.active_script_version_id || "");
  if (
    targetVersionId &&
    (d.shots ||
      d.captionShort !== undefined ||
      d.captionLong !== undefined ||
      d.productAnchorTitle !== undefined)
  ) {
    const existingSv = await db.get<{ caption_long: string; product_anchor_title: string }>(
      `SELECT caption_long, product_anchor_title FROM script_versions WHERE id = ? AND project_id = ?`,
      targetVersionId,
      id
    );
    if (existingSv) {
      const finalCaption = d.captionLong ?? existingSv.caption_long;
      const finalAnchor = d.productAnchorTitle ?? existingSv.product_anchor_title;

      if (d.shots) {
        for (const s of d.shots) {
          stmts.push({
            sql: `UPDATE shots SET
                    shot_order = ?, start_sec = ?, end_sec = ?, spoken_line = ?,
                    visual_direction = ?, on_screen_text = ?, proof_to_film = ?,
                    cta_text = ?, evidence_ids_json = ?, is_locked = ?, price_flagged = ?
                  WHERE id = ? AND script_version_id = ?`,
            params: [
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
              s.id,
              targetVersionId,
            ],
          });
        }
      }

      const currentShots = d.shots
        ? (d.shots as ShotItem[])
        : (
            await db.all<Record<string, unknown>>(
              `SELECT * FROM shots WHERE script_version_id = ? ORDER BY shot_order ASC`,
              targetVersionId
            )
          ).map((r) => ({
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

      const warnings = checkShotTimingAndWarnings(
        currentShots,
        d.durationSec ?? Number(project.duration_sec),
        String(project.platform) as PlatformId,
        finalCaption,
        finalAnchor,
        d.handsOnNotes ?? String(project.hands_on_notes || "")
      );
      const voiceover = currentShots
        .map((s) => `[${s.startSec}-${s.endSec}s] ${s.spokenLine}`)
        .join("\n");

      stmts.push({
        sql: `UPDATE script_versions SET
                caption_short = COALESCE(?, caption_short),
                caption_long = COALESCE(?, caption_long),
                hashtags_json = COALESCE(?, hashtags_json),
                product_anchor_title = ?,
                voiceover_text = ?,
                compliance_warnings_json = ?
              WHERE id = ?`,
        params: [
          d.captionShort ?? null,
          d.captionLong ?? null,
          d.hashtags ? JSON.stringify(d.hashtags) : null,
          finalAnchor,
          voiceover,
          JSON.stringify(warnings),
          targetVersionId,
        ],
      });
    }
  }

  await db.batch(stmts);
  await recordUsage(auth.session.workspaceId, { rowsWritten: stmts.length });
  return NextResponse.json({
    ok: true,
    version: nextVersion,
    savedAt: ts,
    fixedCostSatang:
      hasFixedCostUpdate
        ? resolvedFixedCostSatang
        : project.fixed_cost_satang !== null && project.fixed_cost_satang !== undefined
          ? Number(project.fixed_cost_satang)
          : Number(project.budget_thb) * 100,
  });
}
