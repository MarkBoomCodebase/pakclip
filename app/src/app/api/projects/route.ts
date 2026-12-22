import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent, type DbStatement } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import {
  buildEvidenceListForProduct,
  generateThreeAngleBriefs,
  type ScriptDurationSec,
  type ScriptTone,
} from "@/lib/domain/script-generator";
import { isValidPlatform, type PlatformId } from "@/lib/config";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform");
  const db = await getDb();

  const rows =
    platform && isValidPlatform(platform)
      ? await db.all<Record<string, unknown>>(
          `SELECT cp.id, cp.platform, cp.account_id, cp.product_pk, cp.variant_id, cp.external_product_id,
                  cp.sku_id, cp.source, cp.title, cp.tone, cp.duration_sec, cp.stage,
                  cp.price_stale_flag, cp.active_media_asset_id, cp.updated_at
           FROM creative_projects cp
           WHERE cp.workspace_id = ? AND cp.platform = ?
           ORDER BY cp.updated_at DESC LIMIT 50`,
          auth.session.workspaceId,
          platform
        )
      : await db.all<Record<string, unknown>>(
          `SELECT cp.id, cp.platform, cp.account_id, cp.product_pk, cp.variant_id, cp.external_product_id,
                  cp.sku_id, cp.source, cp.title, cp.tone, cp.duration_sec, cp.stage,
                  cp.price_stale_flag, cp.active_media_asset_id, cp.updated_at
           FROM creative_projects cp
           WHERE cp.workspace_id = ?
           ORDER BY cp.updated_at DESC LIMIT 50`,
          auth.session.workspaceId
        );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });
  return NextResponse.json({ projects: rows });
}

const createProjectSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  productPk: z.string().min(1),
  variantId: z.string().optional(),
  skuId: z.string().optional(),
  accountId: z.string().optional(),
  tone: z.enum(["honest", "demo", "review", "faceless"]).default("demo"),
  durationSec: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).default(30),
  budgetThb: z.number().int().min(0).max(1_000_000).default(500),
  equipment: z.string().max(200).default("มือถือ 1 เครื่อง + ขาตั้งโต๊ะ"),
  handsOnNotes: z.string().max(1000).default(""),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "ข้อมูลสำหรับสร้างงานบรีฟไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = await getDb();

  const product = await db.get<Record<string, unknown>>(
    `SELECT * FROM products
     WHERE workspace_id = ? AND platform = ? AND (id = ? OR external_product_id = ?)
     LIMIT 1`,
    auth.session.workspaceId,
    d.platform,
    d.productPk,
    d.productPk
  );

  if (!product) {
    return NextResponse.json(
      { error: "PRODUCT_NOT_FOUND", messageTh: "ไม่พบสินค้าที่เลือกในแพลตฟอร์มนี้" },
      { status: 404 }
    );
  }

  const productIdPk = String(product.id);
  const variant = d.variantId
    ? await db.get<Record<string, unknown>>(
        `SELECT * FROM variants WHERE id = ? AND product_pk = ? LIMIT 1`,
        d.variantId,
        productIdPk
      )
    : d.skuId
      ? await db.get<Record<string, unknown>>(
          `SELECT * FROM variants WHERE sku_id = ? AND product_pk = ? LIMIT 1`,
          d.skuId,
          productIdPk
        )
      : await db.get<Record<string, unknown>>(
          `SELECT * FROM variants WHERE product_pk = ? ORDER BY sku_id ASC LIMIT 1`,
          productIdPk
        );

  const skuId = variant ? String(variant.sku_id) : "DEFAULT";
  const variantName = variant ? String(variant.variant_name) : "มาตรฐาน";
  const listPriceSatang =
    variant && variant.list_price_satang !== null
      ? Number(variant.list_price_satang)
      : product.min_price_satang !== null
        ? Number(product.min_price_satang)
        : null;
  const eligibleBaseSatang =
    variant && variant.eligible_base_satang !== null ? Number(variant.eligible_base_satang) : null;
  const commissionBps =
    variant && variant.commission_bps !== null ? Number(variant.commission_bps) : null;
  const stock = variant && variant.stock !== null ? Number(variant.stock) : null;

  const evidence = buildEvidenceListForProduct({
    externalProductId: String(product.external_product_id),
    title: String(product.title),
    shopName: String(product.shop_name),
    category: String(product.category_l1),
    variantName,
    skuId,
    listPriceSatang,
    eligibleBaseSatang,
    stock,
    demoShotIdea: product.demo_shot_idea ? String(product.demo_shot_idea) : null,
    source: String(product.source),
    observedAt: String(product.observed_at),
  });

  const angles = generateThreeAngleBriefs({
    platform: d.platform as PlatformId,
    productTitle: String(product.title),
    category: String(product.category_l1),
    variantName,
    skuId,
    shopName: String(product.shop_name),
    listPriceSatang,
    eligibleBaseSatang,
    demoShotIdea: product.demo_shot_idea ? String(product.demo_shot_idea) : null,
    tone: d.tone as ScriptTone,
    durationSec: d.durationSec as ScriptDurationSec,
    goal: "สร้างยอดคลิกตะกร้าอย่างตรงไปตรงมา",
    audience: "ผู้ซื้อสินค้าในไทยที่ต้องการเห็นการใช้งานจริง",
    spokenStyle: "ภาษาพูดครีเอเตอร์ไทยเป็นธรรมชาติ",
    budgetThb: d.budgetThb,
    equipment: d.equipment,
    handsOnNotes: d.handsOnNotes,
    evidence,
  });

  const projectId = `proj_${randomToken(8)}`;
  const ts = nowIso();
  const snapshot = {
    externalProductId: String(product.external_product_id),
    title: String(product.title),
    shopId: String(product.shop_id),
    shopName: String(product.shop_name),
    categoryL1: String(product.category_l1),
    skuId,
    variantName,
    listPriceSatang,
    eligibleBaseSatang,
    commissionBps,
    capPolicy: variant ? String(variant.cap_policy) : "unknown",
    capSatang: variant && variant.cap_satang !== null ? Number(variant.cap_satang) : null,
    stock,
    canAttach: variant ? String(variant.can_attach) : String(product.attach_status),
    demoShotIdea: product.demo_shot_idea ? String(product.demo_shot_idea) : null,
    imageRights: String(product.image_rights),
    source: String(product.source),
    verifiedAt: ts,
  };

  const firstVersionId = `sv_${randomToken(8)}`;
  const stmts: DbStatement[] = [
    {
      sql: `INSERT INTO creative_projects (
        id, workspace_id, platform, account_id, product_pk, variant_id,
        external_product_id, sku_id, source, title, tone, duration_sec,
        budget_thb, equipment, hands_on_notes, selected_evidence_json,
        product_snapshot_json, active_angle_index, active_script_version_id,
        stage, ai_assisted, product_anchor_title, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'scripting', 0, ?, ?, ?)`,
      params: [
        projectId,
        auth.session.workspaceId,
        d.platform,
        d.accountId || String(product.account_id),
        productIdPk,
        variant ? String(variant.id) : null,
        String(product.external_product_id),
        skuId,
        String(product.source),
        `${String(product.title)} (${variantName}) — ${d.durationSec} วิ`,
        d.tone,
        d.durationSec,
        d.budgetThb,
        d.equipment,
        d.handsOnNotes,
        JSON.stringify(evidence),
        JSON.stringify(snapshot),
        firstVersionId,
        angles[0].productAnchorTitle,
        ts,
        ts,
      ],
    },
  ];

  angles.forEach((angle, idx) => {
    const svId = idx === 0 ? firstVersionId : `sv_${randomToken(8)}`;
    stmts.push({
      sql: `INSERT INTO script_versions (
        id, workspace_id, project_id, version_number, angle_key, angle_label,
        generation_mode, cover_titles_json, caption_short, caption_long,
        hashtags_json, voiceover_text, product_anchor_title,
        compliance_warnings_json, test_questions_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'template', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        svId,
        auth.session.workspaceId,
        projectId,
        idx + 1,
        angle.angleKey,
        angle.angleLabel,
        JSON.stringify(angle.coverTitles),
        angle.captionShort,
        angle.captionLong,
        JSON.stringify(angle.hashtags),
        angle.voiceoverText,
        angle.productAnchorTitle,
        JSON.stringify(angle.complianceWarnings),
        JSON.stringify(angle.testQuestions),
        ts,
      ],
    });

    for (const shot of angle.shots) {
      stmts.push({
        sql: `INSERT INTO shots (
          id, workspace_id, script_version_id, shot_order, start_sec, end_sec,
          spoken_line, visual_direction, on_screen_text, proof_to_film,
          cta_text, evidence_ids_json, is_locked, price_flagged
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          `sh_${randomToken(6)}`,
          auth.session.workspaceId,
          svId,
          shot.shotOrder,
          shot.startSec,
          shot.endSec,
          shot.spokenLine,
          shot.visualDirection,
          shot.onScreenText,
          shot.proofToFilm,
          shot.ctaText,
          JSON.stringify(shot.evidenceIds),
          shot.isLocked ? 1 : 0,
          shot.priceFlagged ? 1 : 0,
        ],
      });
    }
  });

  await db.batch(stmts);
  await recordUsage(auth.session.workspaceId, { rowsWritten: stmts.length });
  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "project.create",
    resourceType: "creative_project",
    resourceId: projectId,
    platform: d.platform,
    summaryTh: `สร้างบรีฟคลิป ${d.durationSec} วิ สำหรับ ${String(product.title)} (${skuId}) ด้วย Template ภาษาไทย`,
  });

  return NextResponse.json(
    {
      ok: true,
      projectId,
      platform: d.platform,
      activeScriptVersionId: firstVersionId,
      studioUrl: `/${d.platform}/studio/${projectId}`,
    },
    { status: 201 }
  );
}
