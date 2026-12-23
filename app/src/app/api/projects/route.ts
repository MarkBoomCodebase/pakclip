import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent, type DbStatement } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import {
  buildEvidenceListForProduct,
  generateThreeAngleBriefs,
  type ProductEvidenceItem,
  type ScriptDurationSec,
  type ScriptTone,
} from "@/lib/domain/script-generator";
import { isValidPlatform, type PlatformId } from "@/lib/config";
import { getLocalProductById } from "@/server/providers/catalog-query";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform");
  const accountId = searchParams.get("accountId")?.trim();
  const db = await getDb();

  const where: string[] = ["cp.workspace_id = ?"];
  const args: unknown[] = [auth.session.workspaceId];
  if (platform && isValidPlatform(platform)) {
    where.push("cp.platform = ?");
    args.push(platform);
  }
  if (accountId && accountId !== "all") {
    where.push("cp.account_id = ?");
    args.push(accountId);
  }

  const rows = await db.all<Record<string, unknown>>(
    `SELECT cp.id, cp.platform, cp.account_id, cp.product_pk, cp.variant_id, cp.external_product_id,
            cp.sku_id, cp.selected_sku_id, cp.source, cp.title, cp.tone, cp.duration_sec,
            cp.budget_thb, cp.fixed_cost_satang, cp.variable_cost_satang, cp.target_orders,
            cp.stage, cp.price_stale_flag, cp.price_changed_notice, cp.active_media_asset_id, cp.updated_at
     FROM creative_projects cp
     WHERE ${where.join(" AND ")}
     ORDER BY cp.updated_at DESC LIMIT 50`,
    ...args
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });
  return NextResponse.json({ projects: rows });
}

const createProjectSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  productPk: z.string().min(1),
  variantId: z.string().min(1).nullable().optional(),
  skuId: z.string().min(1).nullable().optional(),
  selectedSkuId: z.string().min(1).nullable().optional(),
  accountId: z.string().min(1).max(120).optional(),
  tone: z.enum(["honest", "demo", "review", "faceless"]).default("demo"),
  durationSec: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).default(30),
  budgetThb: z.number().finite().min(0).max(1_000_000).optional(),
  fixedCostSatang: z.number().finite().int().min(0).max(100_000_000).optional(),
  variableCostSatang: z.number().finite().int().min(0).max(100_000_000).optional(),
  targetOrders: z.number().finite().int().min(0).max(1_000_000).nullable().optional(),
  equipment: z.string().max(200).default("มือถือ 1 เครื่อง + ขาตั้งโต๊ะ"),
  handsOnNotes: z.string().max(1000).default(""),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลสำหรับสร้างงานบรีฟไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        messageTh:
          parsed.error.issues[0]?.message ||
          "ข้อมูลต้นทุนหรือพารามิเตอร์สร้างงานบรีฟไม่ถูกต้อง (ต้องไม่ติดลบหรือไม่ใช่ NaN/Infinity)",
      },
      { status: 422 }
    );
  }

  const d = parsed.data;
  const db = await getDb();

  // Strict scoped product lookup (PK-first, unambiguous external ID fallback — T15)
  const lookup = await getLocalProductById({
    workspaceId: auth.session.workspaceId,
    id: d.productPk,
    platform: d.platform,
    accountId: d.accountId,
  });

  if (lookup.ambiguous) {
    return NextResponse.json(
      {
        error: "AMBIGUOUS_PRODUCT_ID",
        candidates: lookup.candidates ?? [],
        messageTh:
          lookup.messageTh || "พบรหัสสินค้ามากกว่า 1 รายการ กรุณาระบุรหัสภายใน (productPk) และบัญชีให้ชัดเจน",
      },
      { status: 409 }
    );
  }

  if (!lookup.found || !lookup.product) {
    return NextResponse.json(
      { error: "PRODUCT_NOT_FOUND", messageTh: "ไม่พบสินค้าที่เลือกในแพลตฟอร์มและบัญชีนี้" },
      { status: 404 }
    );
  }

  const product = lookup.product;
  const allVariants = lookup.variants ?? [];
  const productIdPk = product.id;

  // Strictly validate variantId / skuId / selectedSkuId against product + workspace + account (422 on mismatch!)
  const requestedSku = d.selectedSkuId ?? d.skuId ?? null;
  let chosenVariant = null;

  if (d.variantId) {
    chosenVariant = allVariants.find((v) => v.id === d.variantId) ?? null;
    if (!chosenVariant) {
      return NextResponse.json(
        {
          error: "INVALID_VARIANT",
          messageTh: `รหัสรุ่น (${d.variantId}) ไม่ตรงกับสินค้าและบัญชีที่เลือก`,
        },
        { status: 422 }
      );
    }
    if (requestedSku && chosenVariant.skuId !== requestedSku) {
      return NextResponse.json(
        {
          error: "VARIANT_SKU_MISMATCH",
          messageTh: `รหัส SKU (${requestedSku}) ไม่ตรงกับ variantId (${d.variantId}) ที่เลือก`,
        },
        { status: 422 }
      );
    }
  } else if (requestedSku) {
    chosenVariant = allVariants.find((v) => v.skuId === requestedSku) ?? null;
    if (!chosenVariant) {
      return NextResponse.json(
        {
          error: "INVALID_SKU",
          messageTh: `รหัส SKU (${requestedSku}) ไม่ตรงกับสินค้าและบัญชีที่เลือก`,
        },
        { status: 422 }
      );
    }
  } else if (allVariants.length === 1) {
    chosenVariant = allVariants[0];
  } else if (allVariants.length > 1) {
    // Reject ambiguous brief creation when multiple SKUs exist and caller didn't pick one?
    // Keep product-level null SKU without blindly fabricating DEFAULT or guessing variants[0]!
    chosenVariant = null;
  }

  // Exact satang cost persistence (T05): preserves 0 (0 satang) and 500.49 (50049 satang)!
  const fixedCostSatang =
    d.fixedCostSatang !== undefined
      ? d.fixedCostSatang
      : d.budgetThb !== undefined
        ? Math.round(d.budgetThb * 100)
        : 50_000;
  const variableCostSatang = d.variableCostSatang ?? 0;
  const targetOrders = d.targetOrders ?? null;
  const legacyBudgetThb = Math.round(fixedCostSatang / 100);

  const skuId = chosenVariant
    ? chosenVariant.isProductLevel || chosenVariant.skuId === "__PRODUCT__"
      ? null
      : chosenVariant.skuId
    : null;
  const displaySkuLabel = skuId ?? "ระดับสินค้า";
  const variantName = chosenVariant ? chosenVariant.variantName : "ระดับสินค้า";

  const rawListPrice = chosenVariant
    ? chosenVariant.listPriceSatang
    : product.minPriceSatang === product.maxPriceSatang
      ? product.minPriceSatang
      : null;
  const eligibleBaseSatang = chosenVariant ? chosenVariant.eligibleBaseSatang : null;
  const commissionBps = chosenVariant ? chosenVariant.commissionBps : null;
  const capPolicy = chosenVariant ? chosenVariant.capPolicy : "unknown";
  const capSatang = chosenVariant ? chosenVariant.capSatang : null;
  const stock = chosenVariant ? chosenVariant.stock : product.totalStock;
  const canAttach = chosenVariant ? chosenVariant.canAttach : product.attachStatus;

  // Guard unconfirmed fields so unconfirmed values NEVER become factual product claims in scripts!
  const priceConfirmed =
    rawListPrice !== null &&
    chosenVariant?.provenance?.listPriceSatang?.confirmed !== false &&
    product.provenance?.listPriceSatang?.confirmed !== false;
  const safeScriptListPrice = priceConfirmed ? rawListPrice : null;
  const safeScriptEligibleBase =
    eligibleBaseSatang !== null && chosenVariant?.provenance?.eligibleBaseSatang?.confirmed !== false
      ? eligibleBaseSatang
      : null;

  const evidence: ProductEvidenceItem[] = buildEvidenceListForProduct({
    externalProductId: product.externalProductId,
    title: product.title,
    shopName: product.shopName,
    category: product.categoryL1,
    variantName,
    skuId: displaySkuLabel,
    listPriceSatang: safeScriptListPrice,
    eligibleBaseSatang: safeScriptEligibleBase,
    stock,
    demoShotIdea: product.demoShotIdea,
    source: product.source,
    observedAt: product.observedAt,
  });

  const unconfirmedNotes: string[] = [];
  if (safeScriptEligibleBase === null) {
    unconfirmedNotes.push("ยังไม่มีฐานคิดค่าคอมมิชชันสุทธิที่ยืนยัน — ห้ามอ้างตัวเลขส่วนลดหรือค่าคอมฯ ในคลิป");
  }
  if (capPolicy === "unknown") {
    unconfirmedNotes.push("ยังไม่ทราบเพดานค่าคอมมิชชัน — ตัวเลขคำนวณเป็นสมมติฐานก่อนจำกัดเพดาน");
  }
  if (canAttach === "unknown") {
    unconfirmedNotes.push("สถานะปักตะกร้าเป็น 'รอตรวจในแอป' — ต้องตรวจสิทธิ์ปักจริงในแอปปลายทางก่อนลงคลิป");
  }
  if (unconfirmedNotes.length > 0) {
    evidence.push({
      id: `ev-unconfirmed-${displaySkuLabel}`,
      kind: "needs_test",
      label: "ข้อมูลที่ยังไม่ยืนยัน (ห้ามนำมาเคลมเป็นข้อเท็จจริง)",
      detail: unconfirmedNotes.join(" • "),
      sourceRef: "ระบบตรวจสอบความน่าเชื่อถือของข้อมูล",
      selected: false,
    });
  }

  const angles = generateThreeAngleBriefs({
    platform: d.platform as PlatformId,
    productTitle: product.title,
    category: product.categoryL1,
    variantName,
    skuId: displaySkuLabel,
    shopName: product.shopName,
    listPriceSatang: safeScriptListPrice,
    eligibleBaseSatang: safeScriptEligibleBase,
    demoShotIdea: product.demoShotIdea,
    tone: d.tone as ScriptTone,
    durationSec: d.durationSec as ScriptDurationSec,
    goal: "สร้างยอดคลิกตะกร้าอย่างตรงไปตรงมา",
    audience: "ผู้ซื้อสินค้าในไทยที่ต้องการเห็นการใช้งานจริง",
    spokenStyle: "ภาษาพูดครีเอเตอร์ไทยเป็นธรรมชาติ",
    budgetThb: legacyBudgetThb,
    equipment: d.equipment,
    handsOnNotes: d.handsOnNotes,
    evidence,
  });

  const projectId = `proj_${randomToken(8)}`;
  const ts = nowIso();
  const snapshot = {
    externalProductId: product.externalProductId,
    title: product.title,
    shopId: product.shopId,
    shopName: product.shopName,
    categoryL1: product.categoryL1,
    skuId,
    variantName,
    listPriceSatang: rawListPrice,
    eligibleBaseSatang,
    commissionBps,
    capPolicy,
    capSatang,
    stock,
    canAttach,
    demoShotIdea: product.demoShotIdea,
    imageRights: product.imageRights,
    source: product.source,
    importMethod: product.importMethod ?? null,
    fixedCostSatang,
    variableCostSatang,
    targetOrders,
    unconfirmedFields: unconfirmedNotes,
    verifiedAt: ts,
  };

  const firstVersionId = `sv_${randomToken(8)}`;
  const stmts: DbStatement[] = [
    {
      sql: `INSERT INTO creative_projects (
        id, workspace_id, platform, account_id, product_pk, variant_id,
        external_product_id, sku_id, selected_sku_id, source, title, tone, duration_sec,
        budget_thb, fixed_cost_satang, variable_cost_satang, target_orders,
        equipment, hands_on_notes, selected_evidence_json,
        product_snapshot_json, active_angle_index, active_script_version_id,
        stage, ai_assisted, product_anchor_title, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'scripting', 0, ?, ?, ?)`,
      params: [
        projectId,
        auth.session.workspaceId,
        d.platform,
        product.accountId,
        productIdPk,
        chosenVariant ? chosenVariant.id : null,
        product.externalProductId,
        skuId,
        skuId,
        product.source,
        `${product.title} (${variantName}) — ${d.durationSec} วิ`,
        d.tone,
        d.durationSec,
        legacyBudgetThb,
        fixedCostSatang,
        variableCostSatang,
        targetOrders,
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
    summaryTh: `สร้างบรีฟคลิป ${d.durationSec} วิ สำหรับ ${product.title} (${displaySkuLabel}) ด้วย Template ภาษาไทย`,
  });

  return NextResponse.json(
    {
      ok: true,
      projectId,
      platform: d.platform,
      accountId: product.accountId,
      variantId: chosenVariant ? chosenVariant.id : null,
      selectedSkuId: skuId,
      fixedCostSatang,
      variableCostSatang,
      targetOrders,
      activeScriptVersionId: firstVersionId,
      studioUrl: `/${d.platform}/studio/${projectId}`,
    },
    { status: 201 }
  );
}
