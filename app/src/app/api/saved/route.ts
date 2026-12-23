import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent, type DbStatement } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import { isValidPlatform, type PlatformId } from "@/lib/config";
import { buildCanonicalProductUrl } from "@/lib/domain/url-resolver";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform") || "tiktok_shop";
  const platform: PlatformId = isValidPlatform(rawPlatform) ? rawPlatform : "tiktok_shop";
  const accountId = searchParams.get("accountId")?.trim();
  const db = await getDb();

  const collections = await db.all(
    `SELECT id, name, description, sort_order FROM collections
     WHERE workspace_id = ? AND platform = ? ORDER BY sort_order ASC, created_at ASC`,
    auth.session.workspaceId,
    platform
  );

  const itemWhere: string[] = ["ci.workspace_id = ?", "ci.platform = ?"];
  const itemArgs: unknown[] = [auth.session.workspaceId, platform];
  if (accountId && accountId !== "all") {
    itemWhere.push("p.account_id = ?");
    itemArgs.push(accountId);
  }

  const items = await db.all<Record<string, unknown>>(
    `SELECT ci.id, ci.collection_id, ci.product_pk, ci.variant_id, ci.stage, ci.tags_json,
            ci.notes, ci.has_sample, ci.sort_order, ci.tracked_price_satang,
            ci.tracked_commission_bps, ci.tracked_stock, ci.tracked_attach_status,
            ci.last_change_alert_json, ci.updated_at,
            p.external_product_id, p.shop_id, p.account_id, p.title, p.shop_name, p.category_l1, p.source,
            p.import_method, p.min_price_satang, p.max_commission_bps,
            COALESCE(p.max_commission_satang, p.max_est_commission_satang) AS max_est_commission_satang,
            p.total_stock, p.attach_status,
            p.image_media_id, p.source_url, p.product_url, p.affiliate_url,
            v.sku_id AS variant_sku_id, v.variant_name AS variant_name
     FROM collection_items ci
     JOIN products p ON p.id = ci.product_pk
     LEFT JOIN variants v ON v.id = ci.variant_id AND v.product_pk = ci.product_pk
     WHERE ${itemWhere.join(" AND ")}
     ORDER BY ci.sort_order ASC, ci.updated_at DESC`,
    ...itemArgs
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: collections.length + items.length });

  return NextResponse.json({
    platform,
    collections,
    items: items.map((i) => {
      const imageMediaId = i.image_media_id ? String(i.image_media_id) : null;
      const source = String(i.source);
      const externalProductId = String(i.external_product_id);
      const shopId = i.shop_id ? String(i.shop_id) : null;
      return {
        id: String(i.id),
        collectionId: String(i.collection_id),
        productPk: String(i.product_pk),
        variantId: i.variant_id ? String(i.variant_id) : null,
        skuId: i.variant_sku_id ? String(i.variant_sku_id) : null,
        variantName: i.variant_name ? String(i.variant_name) : null,
        accountId: String(i.account_id),
        stage: String(i.stage),
        tags: JSON.parse(String(i.tags_json || "[]")),
        notes: String(i.notes || ""),
        hasSample: Boolean(i.has_sample),
        sortOrder: Number(i.sort_order),
        externalProductId,
        title: String(i.title),
        shopName: String(i.shop_name),
        categoryL1: String(i.category_l1),
        source,
        importMethod: i.import_method ? String(i.import_method) : null,
        minPriceSatang: i.min_price_satang === null ? null : Number(i.min_price_satang),
        maxCommissionBps: i.max_commission_bps === null ? null : Number(i.max_commission_bps),
        maxEstCommissionSatang:
          i.max_est_commission_satang === null ? null : Number(i.max_est_commission_satang),
        totalStock: i.total_stock === null ? null : Number(i.total_stock),
        attachStatus: String(i.attach_status),
        imageMediaId,
        imageUrl: imageMediaId ? `/api/products/images/${imageMediaId}` : null,
        sourceUrl: i.source_url ? String(i.source_url) : i.product_url ? String(i.product_url) : null,
        affiliateUrl: i.affiliate_url ? String(i.affiliate_url) : null,
        canonicalUrl:
          source !== "DEMO" ? buildCanonicalProductUrl(platform, externalProductId, shopId) : null,
        lastChangeAlert: i.last_change_alert_json ? JSON.parse(String(i.last_change_alert_json)) : null,
        updatedAt: String(i.updated_at),
      };
    }),
  });
}

const saveItemRefSchema = z.object({
  productPk: z.string().min(1),
  variantId: z.string().min(1).nullable().optional(),
  skuId: z.string().min(1).nullable().optional(),
});

const saveSchema = z.object({
  action: z.enum(["add_item", "create_collection", "bulk_move_stage"]),
  platform: z.enum(["tiktok_shop", "shopee"]),
  accountId: z.string().min(1).max(120).optional(),
  collectionId: z.string().optional(),
  productPk: z.string().optional(),
  variantId: z.string().min(1).nullable().optional(),
  skuId: z.string().min(1).nullable().optional(),
  productPks: z.array(z.string()).optional(),
  items: z.array(saveItemRefSchema).optional(),
  itemIds: z.array(z.string()).optional(),
  stage: z
    .enum(["interested", "waiting_sample", "ready_to_shoot", "editing", "pending_review", "published"])
    .optional(),
  name: z.string().max(100).optional(),
  description: z.string().max(300).optional(),
  tags: z.array(z.string()).optional(),
  notes: z.string().max(1000).optional(),
  hasSample: z.boolean().optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "ข้อมูลการบันทึกไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const ts = nowIso();
  const d = parsed.data;

  if (d.action === "create_collection") {
    if (!d.name?.trim()) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", messageTh: "กรุณาตั้งชื่อโฟลเดอร์" },
        { status: 400 }
      );
    }
    const id = `col_${randomToken(6)}`;
    await db.run(
      `INSERT INTO collections (id, workspace_id, platform, name, description, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 10, ?, ?)`,
      id,
      auth.session.workspaceId,
      d.platform,
      d.name.trim(),
      d.description?.trim() ?? "",
      ts,
      ts
    );
    await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
    return NextResponse.json({ ok: true, id });
  }

  if (d.action === "bulk_move_stage" && d.itemIds?.length && d.stage) {
    const stmts: DbStatement[] = d.itemIds.map((itemId) => ({
      sql: `UPDATE collection_items SET stage = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND platform = ?`,
      params: [d.stage, ts, itemId, auth.session.workspaceId, d.platform],
    }));
    await db.batch(stmts);
    await recordUsage(auth.session.workspaceId, { rowsWritten: d.itemIds.length });
    return NextResponse.json({ ok: true, moved: d.itemIds.length });
  }

  const targetRefs: Array<{ productPk: string; variantId?: string | null; skuId?: string | null }> =
    d.items && d.items.length > 0
      ? d.items
      : d.productPks && d.productPks.length > 0
        ? d.productPks.map((pk) => ({ productPk: pk, variantId: null, skuId: null }))
        : d.productPk
          ? [{ productPk: d.productPk, variantId: d.variantId ?? null, skuId: d.skuId ?? null }]
          : [];

  if (targetRefs.length === 0) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "กรุณาเลือกสินค้าอย่างน้อย 1 รายการ" },
      { status: 400 }
    );
  }

  let colId = d.collectionId;
  if (colId) {
    const colOwned = await db.get<{ id: string }>(
      `SELECT id FROM collections WHERE id = ? AND workspace_id = ? AND platform = ?`,
      colId,
      auth.session.workspaceId,
      d.platform
    );
    if (!colOwned) {
      return NextResponse.json(
        { error: "INVALID_COLLECTION", messageTh: "ไม่พบโฟลเดอร์ที่เลือกใน Workspace และแพลตฟอร์มนี้" },
        { status: 422 }
      );
    }
  } else {
    const firstCol = await db.get<{ id: string }>(
      `SELECT id FROM collections WHERE workspace_id = ? AND platform = ? ORDER BY sort_order ASC LIMIT 1`,
      auth.session.workspaceId,
      d.platform
    );
    if (firstCol) {
      colId = firstCol.id;
    } else {
      colId = `col_${randomToken(6)}`;
      await db.run(
        `INSERT INTO collections (id, workspace_id, platform, name, description, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, 'รายการที่บันทึก', '', 1, ?, ?)`,
        colId,
        auth.session.workspaceId,
        d.platform,
        ts,
        ts
      );
    }
  }

  // Strictly validate EVERY product + variantId/skuId ownership BEFORE writing (422 on mismatch!)
  const validatedEntries: Array<{
    productId: string;
    variantId: string | null;
    trackedPriceSatang: number | null;
    trackedCommissionBps: number | null;
    trackedStock: number | null;
    trackedAttachStatus: string;
  }> = [];

  for (const ref of targetRefs) {
    const prod = await db.get<{
      id: string;
      account_id: string;
      min_price_satang: number | null;
      max_commission_bps: number | null;
      total_stock: number | null;
      attach_status: string;
    }>(
      `SELECT id, account_id, min_price_satang, max_commission_bps, total_stock, attach_status
       FROM products WHERE id = ? AND workspace_id = ? AND platform = ?`,
      ref.productPk,
      auth.session.workspaceId,
      d.platform
    );

    if (!prod) {
      return NextResponse.json(
        {
          error: "INVALID_PRODUCT_SCOPE",
          messageTh: `ไม่พบสินค้า ${ref.productPk} ใน Workspace และแพลตฟอร์มปัจจุบัน`,
        },
        { status: 422 }
      );
    }

    if (d.accountId && d.accountId !== "all" && prod.account_id !== d.accountId) {
      return NextResponse.json(
        {
          error: "ACCOUNT_SCOPE_MISMATCH",
          messageTh: "สินค้าที่เลือกไม่ได้อยู่ในบัญชีที่ใช้งานอยู่ปัจจุบัน",
        },
        { status: 422 }
      );
    }

    let resolvedVariant:
      | {
          id: string;
          list_price_satang: number | null;
          commission_bps: number | null;
          stock: number | null;
          can_attach: string;
        }
      | undefined;

    if (ref.variantId) {
      resolvedVariant = await db.get(
        `SELECT id, list_price_satang, commission_bps, stock, can_attach
         FROM variants
         WHERE id = ? AND product_pk = ? AND workspace_id = ? AND account_id = ?`,
        ref.variantId,
        prod.id,
        auth.session.workspaceId,
        prod.account_id
      );
      if (!resolvedVariant) {
        return NextResponse.json(
          {
            error: "INVALID_VARIANT",
            messageTh: `รหัสรุ่น (${ref.variantId}) ไม่ตรงกับสินค้าและบัญชีที่เลือก`,
          },
          { status: 422 }
        );
      }
    } else if (ref.skuId) {
      resolvedVariant = await db.get(
        `SELECT id, list_price_satang, commission_bps, stock, can_attach
         FROM variants
         WHERE sku_id = ? AND product_pk = ? AND workspace_id = ? AND account_id = ?`,
        ref.skuId,
        prod.id,
        auth.session.workspaceId,
        prod.account_id
      );
      if (!resolvedVariant) {
        return NextResponse.json(
          {
            error: "INVALID_SKU",
            messageTh: `รหัส SKU (${ref.skuId}) ไม่ตรงกับสินค้าและบัญชีที่เลือก`,
          },
          { status: 422 }
        );
      }
    } else {
      // Only auto-pick when the product has exactly 1 variant (never blindly variants[0] for multi-SKU)
      const allVars = await db.all<{
        id: string;
        list_price_satang: number | null;
        commission_bps: number | null;
        stock: number | null;
        can_attach: string;
      }>(
        `SELECT id, list_price_satang, commission_bps, stock, can_attach
         FROM variants WHERE product_pk = ? AND workspace_id = ? LIMIT 2`,
        prod.id,
        auth.session.workspaceId
      );
      if (allVars.length === 1) {
        resolvedVariant = allVars[0];
      }
    }

    validatedEntries.push({
      productId: prod.id,
      variantId: resolvedVariant?.id ?? null,
      trackedPriceSatang: resolvedVariant ? resolvedVariant.list_price_satang : prod.min_price_satang,
      trackedCommissionBps: resolvedVariant
        ? resolvedVariant.commission_bps
        : prod.max_commission_bps,
      trackedStock: resolvedVariant ? resolvedVariant.stock : prod.total_stock,
      trackedAttachStatus: resolvedVariant ? resolvedVariant.can_attach : prod.attach_status,
    });
  }

  // Upsert WITHOUT resetting existing stage, notes, tags, or has_sample when re-saving!
  const stmts: DbStatement[] = validatedEntries.map((entry) => ({
    sql: `INSERT INTO collection_items (
            id, workspace_id, collection_id, product_pk, variant_id, platform, stage, tags_json, notes,
            has_sample, tracked_price_satang, tracked_commission_bps, tracked_stock, tracked_attach_status,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(collection_id, product_pk) DO UPDATE SET
            variant_id = COALESCE(excluded.variant_id, collection_items.variant_id),
            tracked_price_satang = COALESCE(excluded.tracked_price_satang, collection_items.tracked_price_satang),
            tracked_commission_bps = COALESCE(excluded.tracked_commission_bps, collection_items.tracked_commission_bps),
            tracked_stock = COALESCE(excluded.tracked_stock, collection_items.tracked_stock),
            tracked_attach_status = COALESCE(excluded.tracked_attach_status, collection_items.tracked_attach_status),
            updated_at = excluded.updated_at`,
    params: [
      `ci_${randomToken(6)}`,
      auth.session.workspaceId,
      colId,
      entry.productId,
      entry.variantId,
      d.platform,
      d.stage ?? "interested",
      JSON.stringify(d.tags ?? []),
      d.notes ?? "",
      d.hasSample ? 1 : 0,
      entry.trackedPriceSatang,
      entry.trackedCommissionBps,
      entry.trackedStock,
      entry.trackedAttachStatus,
      ts,
      ts,
    ],
  }));

  await db.batch(stmts);

  const added = validatedEntries.length;
  await recordUsage(auth.session.workspaceId, { rowsWritten: added });
  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "saved.add",
    resourceType: "collection_item",
    platform: d.platform,
    summaryTh: `บันทึกสินค้า ${added} รายการลงคลังเก็บไอเดีย (${d.platform})`,
  });

  return NextResponse.json({ ok: true, added, collectionId: colId });
}

const patchSchema = z.object({
  itemId: z.string().min(1),
  stage: z
    .enum(["interested", "waiting_sample", "ready_to_shoot", "editing", "pending_review", "published"])
    .optional(),
  notes: z.string().max(1000).optional(),
  tags: z.array(z.string()).optional(),
  hasSample: z.boolean().optional(),
  variantId: z.string().min(1).nullable().optional(),
  simulateAlert: z
    .object({
      field: z.string(),
      before: z.string(),
      after: z.string(),
      summaryTh: z.string(),
    })
    .optional(),
});

export async function PATCH(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "ข้อมูลอัปเดตรายการไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const existing = await db.get<{ id: string; product_pk: string }>(
    `SELECT id, product_pk FROM collection_items WHERE id = ? AND workspace_id = ?`,
    parsed.data.itemId,
    auth.session.workspaceId
  );
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบรายการที่บันทึก" }, { status: 404 });
  }

  const ts = nowIso();
  const d = parsed.data;

  if (d.variantId !== undefined && d.variantId !== null) {
    const validVar = await db.get<{ id: string }>(
      `SELECT id FROM variants WHERE id = ? AND product_pk = ? AND workspace_id = ?`,
      d.variantId,
      existing.product_pk,
      auth.session.workspaceId
    );
    if (!validVar) {
      return NextResponse.json(
        { error: "INVALID_VARIANT", messageTh: "รหัสรุ่นที่เลือกไม่ตรงกับสินค้านี้" },
        { status: 422 }
      );
    }
  }

  const stmts: DbStatement[] = [];
  if (d.stage)
    stmts.push({
      sql: `UPDATE collection_items SET stage = ?, updated_at = ? WHERE id = ?`,
      params: [d.stage, ts, d.itemId],
    });
  if (d.notes !== undefined)
    stmts.push({
      sql: `UPDATE collection_items SET notes = ?, updated_at = ? WHERE id = ?`,
      params: [d.notes, ts, d.itemId],
    });
  if (d.tags !== undefined)
    stmts.push({
      sql: `UPDATE collection_items SET tags_json = ?, updated_at = ? WHERE id = ?`,
      params: [JSON.stringify(d.tags), ts, d.itemId],
    });
  if (d.hasSample !== undefined)
    stmts.push({
      sql: `UPDATE collection_items SET has_sample = ?, updated_at = ? WHERE id = ?`,
      params: [d.hasSample ? 1 : 0, ts, d.itemId],
    });
  if (d.variantId !== undefined)
    stmts.push({
      sql: `UPDATE collection_items SET variant_id = ?, updated_at = ? WHERE id = ?`,
      params: [d.variantId, ts, d.itemId],
    });
  if (d.simulateAlert) {
    stmts.push({
      sql: `UPDATE collection_items SET last_change_alert_json = ?, updated_at = ? WHERE id = ?`,
      params: [JSON.stringify({ ...d.simulateAlert, changedAt: ts }), ts, d.itemId],
    });
  }
  await db.batch(stmts);
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const itemId = searchParams.get("itemId");
  if (!itemId) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "ระบุ itemId" }, { status: 400 });
  }
  const db = await getDb();
  await db.run(
    `DELETE FROM collection_items WHERE id = ? AND workspace_id = ?`,
    itemId,
    auth.session.workspaceId
  );
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true });
}
