import { NextResponse } from "next/server";
import { z } from "zod";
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
import { buildEvidenceListForProduct } from "@/lib/domain/script-generator";
import { validateProductExternalUrl } from "@/lib/domain/url-resolver";
import { isValidPlatform, type PlatformId } from "@/lib/config";
import { getLocalProductById } from "@/server/providers/catalog-query";
import type { CalculatorScenarioDTO, ProductPriceHistoryDTO } from "@/server/providers/types";

function parseJsonRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform");
  const platform: PlatformId | undefined =
    rawPlatform && isValidPlatform(rawPlatform) ? rawPlatform : undefined;
  const accountId = searchParams.get("accountId")?.trim() || undefined;
  const source = searchParams.get("source")?.trim() || undefined;
  const variantId = searchParams.get("variantId")?.trim() || undefined;
  const skuId = searchParams.get("skuId")?.trim() || undefined;

  const lookup = await getLocalProductById({
    workspaceId: auth.session.workspaceId,
    id,
    platform,
    accountId,
    source,
    variantId,
    skuId,
  });

  if (lookup.ambiguous) {
    return NextResponse.json(
      {
        error: "AMBIGUOUS_PRODUCT_ID",
        ambiguous: true,
        candidates: lookup.candidates ?? [],
        messageTh:
          lookup.messageTh ||
          "พบรหัสสินค้านี้มากกว่า 1 รายการในขอบเขตปัจจุบัน กรุณาเลือกด้วย productPk หรือระบุบัญชีให้ชัดเจน",
      },
      { status: 409 }
    );
  }

  if (!lookup.found || !lookup.product) {
    return NextResponse.json(
      {
        error: "NOT_FOUND",
        messageTh: lookup.messageTh || "ไม่พบสินค้านี้ในพื้นที่แพลตฟอร์มและบัญชีปัจจุบัน",
      },
      { status: 404 }
    );
  }

  const product = lookup.product;
  const variants = lookup.variants ?? [];
  const pk = product.id;
  const db = await getDb();

  const [snapshots, projects, savedEntry, historyRows, scenarioRows] = await Promise.all([
    db.all<Record<string, unknown>>(
      `SELECT snapshot_date, list_price_satang, eligible_base_satang, commission_bps, stock,
              video_sales_count, live_sales_count, other_sales_count, source, observed_at
       FROM permitted_snapshots
       WHERE product_pk = ? AND workspace_id = ?
       ORDER BY snapshot_date ASC`,
      pk,
      auth.session.workspaceId
    ),
    db.all<Record<string, unknown>>(
      `SELECT id, title, sku_id, selected_sku_id, stage, duration_sec, budget_thb,
              fixed_cost_satang, variable_cost_satang, target_orders,
              price_stale_flag, price_changed_notice, updated_at
       FROM creative_projects
       WHERE workspace_id = ? AND product_pk = ?
       ORDER BY updated_at DESC`,
      auth.session.workspaceId,
      pk
    ),
    db.get<Record<string, unknown>>(
      `SELECT ci.id, ci.collection_id, c.name AS collection_name, ci.variant_id,
              ci.stage, ci.has_sample, ci.notes, ci.last_change_alert_json
       FROM collection_items ci
       JOIN collections c ON c.id = ci.collection_id
       WHERE ci.workspace_id = ? AND ci.product_pk = ?
       LIMIT 1`,
      auth.session.workspaceId,
      pk
    ),
    db.all<Record<string, unknown>>(
      `SELECT id, workspace_id, product_pk, variant_pk, batch_id, field_name,
              old_value, new_value, import_method, observed_at, created_at
       FROM product_price_history
       WHERE workspace_id = ? AND product_pk = ?
       ORDER BY created_at DESC
       LIMIT 30`,
      auth.session.workspaceId,
      pk
    ),
    db.all<Record<string, unknown>>(
      `SELECT id, workspace_id, account_id, product_pk, variant_pk, name,
              inputs_json, assumptions_json, version, created_at, updated_at
       FROM calculator_scenarios
       WHERE workspace_id = ? AND product_pk = ?
       ORDER BY updated_at DESC
       LIMIT 30`,
      auth.session.workspaceId,
      pk
    ),
  ]);

  await recordUsage(auth.session.workspaceId, {
    rowsRead:
      1 +
      variants.length +
      snapshots.length +
      projects.length +
      historyRows.length +
      scenarioRows.length,
  });

  // Never blindly claim variants[0] when multiple SKUs exist and none was selected!
  const evidenceVariant = lookup.selectedVariant ?? (variants.length === 1 ? variants[0] : null);
  const evidence = buildEvidenceListForProduct({
    externalProductId: product.externalProductId,
    title: product.title,
    shopName: product.shopName,
    category: product.categoryL1,
    variantName: evidenceVariant
      ? evidenceVariant.variantName
      : variants.length > 1
        ? "หลายรุ่น (กรุณาเลือกรุ่นก่อนยืนยัน)"
        : "ระดับสินค้า",
    skuId: evidenceVariant ? evidenceVariant.skuId : "PRODUCT_LEVEL",
    listPriceSatang: evidenceVariant
      ? evidenceVariant.listPriceSatang
      : product.minPriceSatang === product.maxPriceSatang
        ? product.minPriceSatang
        : null,
    eligibleBaseSatang: evidenceVariant ? evidenceVariant.eligibleBaseSatang : null,
    stock: evidenceVariant ? evidenceVariant.stock : product.totalStock,
    demoShotIdea: product.demoShotIdea,
    source: product.source,
    observedAt: product.observedAt,
  });

  const priceHistory: ProductPriceHistoryDTO[] = historyRows.map((h) => ({
    id: String(h.id),
    workspaceId: String(h.workspace_id),
    productPk: String(h.product_pk),
    variantPk: h.variant_pk ? String(h.variant_pk) : null,
    batchId: h.batch_id ? String(h.batch_id) : null,
    fieldName: String(h.field_name),
    oldValue: h.old_value === null || h.old_value === undefined ? null : String(h.old_value),
    newValue: h.new_value === null || h.new_value === undefined ? null : String(h.new_value),
    importMethod: String(h.import_method),
    observedAt: h.observed_at ? String(h.observed_at) : null,
    createdAt: String(h.created_at),
  }));

  const scenarios: CalculatorScenarioDTO[] = scenarioRows.map((s) => ({
    id: String(s.id),
    workspaceId: String(s.workspace_id),
    accountId: String(s.account_id),
    productPk: String(s.product_pk),
    variantPk: s.variant_pk ? String(s.variant_pk) : null,
    name: String(s.name),
    inputs: parseJsonRecord(s.inputs_json),
    assumptions: parseJsonRecord(s.assumptions_json),
    version: Number(s.version ?? 1),
    createdAt: String(s.created_at),
    updatedAt: String(s.updated_at),
  }));

  return NextResponse.json({
    product,
    variants,
    matchedVariantId: lookup.matchedVariantId ?? null,
    selectedVariant: lookup.selectedVariant ?? null,
    snapshots: snapshots.map((s) => ({
      date: String(s.snapshot_date),
      listPriceSatang: s.list_price_satang === null ? null : Number(s.list_price_satang),
      eligibleBaseSatang: s.eligible_base_satang === null ? null : Number(s.eligible_base_satang),
      commissionBps: s.commission_bps === null ? null : Number(s.commission_bps),
      stock: s.stock === null ? null : Number(s.stock),
      videoSalesCount: s.video_sales_count === null ? null : Number(s.video_sales_count),
      liveSalesCount: s.live_sales_count === null ? null : Number(s.live_sales_count),
      otherSalesCount: s.other_sales_count === null ? null : Number(s.other_sales_count),
      source: String(s.source),
    })),
    evidence,
    projects: projects.map((p) => ({
      id: String(p.id),
      title: String(p.title),
      skuId: p.selected_sku_id
        ? String(p.selected_sku_id)
        : p.sku_id
          ? String(p.sku_id)
          : null,
      stage: String(p.stage),
      durationSec: Number(p.duration_sec),
      budgetThb: Number(p.budget_thb),
      fixedCostSatang:
        p.fixed_cost_satang !== null && p.fixed_cost_satang !== undefined
          ? Number(p.fixed_cost_satang)
          : Number(p.budget_thb) * 100,
      variableCostSatang:
        p.variable_cost_satang !== null && p.variable_cost_satang !== undefined
          ? Number(p.variable_cost_satang)
          : 0,
      targetOrders:
        p.target_orders !== null && p.target_orders !== undefined ? Number(p.target_orders) : null,
      priceStaleFlag: Boolean(p.price_stale_flag),
      priceChangedNotice: p.price_changed_notice ? String(p.price_changed_notice) : null,
      updatedAt: String(p.updated_at),
    })),
    savedEntry: savedEntry
      ? {
          id: String(savedEntry.id),
          collectionId: String(savedEntry.collection_id),
          collectionName: String(savedEntry.collection_name),
          variantId: savedEntry.variant_id ? String(savedEntry.variant_id) : null,
          stage: String(savedEntry.stage),
          hasSample: Boolean(savedEntry.has_sample),
          notes: String(savedEntry.notes),
          lastChangeAlert: savedEntry.last_change_alert_json
            ? JSON.parse(String(savedEntry.last_change_alert_json))
            : null,
        }
      : null,
    priceHistory,
    scenarios,
  });
}

const patchProductSchema = z.object({
  sourceUrl: z.string().nullable().optional(),
  affiliateUrl: z.string().nullable().optional(),
  imageMediaId: z.string().max(120).nullable().optional(),
  imageRightsNote: z.string().max(300).nullable().optional(),
});

const RIGHTS_TYPE_NOTES_TH: Record<string, string> = {
  user_cropped: "ครอปจากรูปแคปบนเครื่องโดยผู้ใช้ (ยืนยันสิทธิ์แล้ว)",
  user_owned: "รูปภาพที่ผู้ใช้ถ่ายเองหรือเป็นเจ้าของสิทธิ์ (ยืนยันสิทธิ์แล้ว)",
  brand_authorized: "รูปภาพที่ได้รับอนุญาตจากแบรนด์หรือร้านค้า (ยืนยันสิทธิ์แล้ว)",
};

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const productPk = id.trim();
  if (!productPk) {
    return NextResponse.json(
      { ok: false, error: "VALIDATION_ERROR", messageTh: "กรุณาระบุรหัสสินค้า (productPk)" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const existing = await db.get<{
    id: string;
    workspace_id: string;
    platform: PlatformId;
    image_rights_note: string | null;
  }>(
    `SELECT id, workspace_id, platform, image_rights_note
     FROM products
     WHERE id = ?`,
    productPk
  );

  if (!existing) {
    return NextResponse.json(
      { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบสินค้านี้ในระบบ" },
      { status: 404 }
    );
  }

  // Strict Workspace A/B isolation: Workspace B MUST receive HTTP 403!
  const forbidden = assertWorkspaceOwnership(auth.session, existing.workspace_id);
  if (forbidden) return forbidden;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลคำขอไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = patchProductSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "VALIDATION_ERROR",
        messageTh: parsed.error.issues[0]?.message || "ข้อมูลที่ส่งมาไม่ถูกต้อง",
      },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (
    d.sourceUrl === undefined &&
    d.affiliateUrl === undefined &&
    d.imageMediaId === undefined &&
    d.imageRightsNote === undefined
  ) {
    return NextResponse.json(
      { ok: false, error: "VALIDATION_ERROR", messageTh: "กรุณาระบุอย่างน้อย 1 ช่องที่ต้องการอัปเดต" },
      { status: 400 }
    );
  }

  const setClauses: string[] = [];
  const updateParams: unknown[] = [];
  const extraStmts: DbStatement[] = [];

  if (d.sourceUrl !== undefined) {
    const trimmed = d.sourceUrl === null ? "" : d.sourceUrl.trim();
    if (trimmed === "") {
      setClauses.push("source_url = NULL", "product_url = NULL");
    } else {
      const check = validateProductExternalUrl(trimmed, existing.platform);
      if (!check.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: check.kind === "wrong_platform" ? "WRONG_PLATFORM_URL" : "INVALID_SOURCE_URL",
            field: "sourceUrl",
            kind: check.kind,
            messageTh: check.messageTh,
          },
          { status: 422 }
        );
      }
      setClauses.push("source_url = ?", "product_url = ?");
      updateParams.push(check.url, check.url);
    }
  }

  if (d.affiliateUrl !== undefined) {
    const trimmed = d.affiliateUrl === null ? "" : d.affiliateUrl.trim();
    if (trimmed === "") {
      setClauses.push("affiliate_url = NULL");
    } else {
      const check = validateProductExternalUrl(trimmed, existing.platform);
      if (!check.ok) {
        return NextResponse.json(
          {
            ok: false,
            error:
              check.kind === "wrong_platform" ? "WRONG_PLATFORM_URL" : "INVALID_AFFILIATE_URL",
            field: "affiliateUrl",
            kind: check.kind,
            messageTh: check.messageTh,
          },
          { status: 422 }
        );
      }
      setClauses.push("affiliate_url = ?");
      updateParams.push(check.url);
    }
  }

  let derivedImageRightsNote: string | null | undefined;
  if (d.imageMediaId !== undefined) {
    const trimmed = d.imageMediaId === null ? "" : d.imageMediaId.trim();
    if (trimmed === "") {
      setClauses.push("image_media_id = NULL");
      if (d.imageRightsNote === undefined) {
        derivedImageRightsNote = null;
      }
      extraStmts.push({
        sql: `UPDATE product_images SET product_pk = NULL WHERE workspace_id = ? AND product_pk = ?`,
        params: [auth.session.workspaceId, existing.id],
      });
    } else {
      const imgRow = await db.get<{
        id: string;
        workspace_id: string;
        rights_type: string;
      }>(
        `SELECT id, workspace_id, rights_type FROM product_images WHERE id = ?`,
        trimmed
      );
      if (!imgRow) {
        return NextResponse.json(
          {
            ok: false,
            error: "IMAGE_NOT_FOUND",
            messageTh: "ไม่พบรูปภาพสินค้าที่ระบุในระบบ",
          },
          { status: 404 }
        );
      }
      const imgForbidden = assertWorkspaceOwnership(auth.session, imgRow.workspace_id);
      if (imgForbidden) return imgForbidden;

      setClauses.push("image_media_id = ?");
      updateParams.push(imgRow.id);
      if (d.imageRightsNote === undefined && !existing.image_rights_note) {
        derivedImageRightsNote = RIGHTS_TYPE_NOTES_TH[imgRow.rights_type] ?? RIGHTS_TYPE_NOTES_TH.user_cropped;
      }
      extraStmts.push({
        sql: `UPDATE product_images SET product_pk = ? WHERE id = ? AND workspace_id = ?`,
        params: [existing.id, imgRow.id, auth.session.workspaceId],
      });
    }
  }

  if (d.imageRightsNote !== undefined) {
    const cleaned =
      d.imageRightsNote === null ? "" : stripHtmlAndScripts(d.imageRightsNote).trim().slice(0, 300);
    setClauses.push("image_rights_note = ?");
    updateParams.push(cleaned || null);
  } else if (derivedImageRightsNote !== undefined) {
    setClauses.push("image_rights_note = ?");
    updateParams.push(derivedImageRightsNote);
  }

  const ts = nowIso();
  setClauses.push("updated_at = ?", "version = version + 1");
  updateParams.push(ts, existing.id, auth.session.workspaceId);

  const stmts: DbStatement[] = [
    {
      sql: `UPDATE products SET ${setClauses.join(", ")} WHERE id = ? AND workspace_id = ?`,
      params: updateParams,
    },
    ...extraStmts,
  ];

  await runInTransaction(db, stmts);

  const updated = await getLocalProductById({
    workspaceId: auth.session.workspaceId,
    id: existing.id,
  });

  await recordUsage(auth.session.workspaceId, { rowsRead: 2, rowsWritten: stmts.length });
  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "catalog.product.patch",
    resourceType: "product",
    resourceId: existing.id,
    platform: existing.platform,
    summaryTh: `อัปเดตลิงก์/รูปสินค้า ${existing.id}`,
    metadata: {
      updatedSourceUrl: d.sourceUrl !== undefined,
      updatedAffiliateUrl: d.affiliateUrl !== undefined,
      updatedImageMediaId: d.imageMediaId !== undefined,
    },
  });

  return NextResponse.json({
    ok: true,
    product: updated.product ?? null,
  });
}
