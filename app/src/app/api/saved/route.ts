import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent, type DbStatement } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import { isValidPlatform, type PlatformId } from "@/lib/config";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPlatform = searchParams.get("platform") || "tiktok_shop";
  const platform: PlatformId = isValidPlatform(rawPlatform) ? rawPlatform : "tiktok_shop";
  const db = await getDb();

  const collections = await db.all(
    `SELECT id, name, description, sort_order FROM collections
     WHERE workspace_id = ? AND platform = ? ORDER BY sort_order ASC, created_at ASC`,
    auth.session.workspaceId,
    platform
  );

  const items = await db.all<Record<string, unknown>>(
    `SELECT ci.id, ci.collection_id, ci.product_pk, ci.variant_id, ci.stage, ci.tags_json,
            ci.notes, ci.has_sample, ci.sort_order, ci.tracked_price_satang,
            ci.tracked_commission_bps, ci.tracked_stock, ci.tracked_attach_status,
            ci.last_change_alert_json, ci.updated_at,
            p.external_product_id, p.title, p.shop_name, p.category_l1, p.source,
            p.min_price_satang, p.max_commission_bps, p.max_est_commission_satang,
            p.total_stock, p.attach_status
     FROM collection_items ci
     JOIN products p ON p.id = ci.product_pk
     WHERE ci.workspace_id = ? AND ci.platform = ?
     ORDER BY ci.sort_order ASC, ci.updated_at DESC`,
    auth.session.workspaceId,
    platform
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: collections.length + items.length });

  return NextResponse.json({
    platform,
    collections,
    items: items.map((i) => ({
      id: String(i.id),
      collectionId: String(i.collection_id),
      productPk: String(i.product_pk),
      variantId: i.variant_id ? String(i.variant_id) : null,
      stage: String(i.stage),
      tags: JSON.parse(String(i.tags_json || "[]")),
      notes: String(i.notes || ""),
      hasSample: Boolean(i.has_sample),
      sortOrder: Number(i.sort_order),
      externalProductId: String(i.external_product_id),
      title: String(i.title),
      shopName: String(i.shop_name),
      categoryL1: String(i.category_l1),
      source: String(i.source),
      minPriceSatang: i.min_price_satang === null ? null : Number(i.min_price_satang),
      maxCommissionBps: i.max_commission_bps === null ? null : Number(i.max_commission_bps),
      maxEstCommissionSatang:
        i.max_est_commission_satang === null ? null : Number(i.max_est_commission_satang),
      totalStock: i.total_stock === null ? null : Number(i.total_stock),
      attachStatus: String(i.attach_status),
      lastChangeAlert: i.last_change_alert_json ? JSON.parse(String(i.last_change_alert_json)) : null,
      updatedAt: String(i.updated_at),
    })),
  });
}

const saveSchema = z.object({
  action: z.enum(["add_item", "create_collection", "bulk_move_stage"]),
  platform: z.enum(["tiktok_shop", "shopee"]),
  collectionId: z.string().optional(),
  productPk: z.string().optional(),
  productPks: z.array(z.string()).optional(),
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

  const body = await request.json();
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "ข้อมูลการบันทึกไม่ถูกต้อง" }, { status: 400 });
  }

  const db = await getDb();
  const ts = nowIso();
  const d = parsed.data;

  if (d.action === "create_collection") {
    if (!d.name?.trim()) {
      return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "กรุณาตั้งชื่อโฟลเดอร์" }, { status: 400 });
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

  const targetProducts = d.productPks?.length ? d.productPks : d.productPk ? [d.productPk] : [];
  if (targetProducts.length === 0) {
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "กรุณาเลือกสินค้าอย่างน้อย 1 รายการ" }, { status: 400 });
  }

  let colId = d.collectionId;
  if (!colId) {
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

  let added = 0;
  for (const pk of targetProducts) {
    const prod = await db.get<{
      id: string;
      min_price_satang: number | null;
      max_commission_bps: number | null;
      total_stock: number | null;
      attach_status: string;
    }>(
      `SELECT id, min_price_satang, max_commission_bps, total_stock, attach_status
       FROM products WHERE id = ? AND workspace_id = ? AND platform = ?`,
      pk,
      auth.session.workspaceId,
      d.platform
    );
    if (!prod) continue;

    await db.run(
      `INSERT INTO collection_items (
         id, workspace_id, collection_id, product_pk, platform, stage, tags_json, notes,
         has_sample, tracked_price_satang, tracked_commission_bps, tracked_stock, tracked_attach_status,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(collection_id, product_pk) DO UPDATE SET
         stage = excluded.stage,
         updated_at = excluded.updated_at`,
      `ci_${randomToken(6)}`,
      auth.session.workspaceId,
      colId,
      prod.id,
      d.platform,
      d.stage ?? "interested",
      JSON.stringify(d.tags ?? []),
      d.notes ?? "",
      d.hasSample ? 1 : 0,
      prod.min_price_satang,
      prod.max_commission_bps,
      prod.total_stock,
      prod.attach_status,
      ts,
      ts
    );
    added++;
  }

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
    return NextResponse.json({ error: "VALIDATION_ERROR", messageTh: "ข้อมูลอัปเดตรายการไม่ถูกต้อง" }, { status: 400 });
  }

  const db = await getDb();
  const existing = await db.get(
    `SELECT id FROM collection_items WHERE id = ? AND workspace_id = ?`,
    parsed.data.itemId,
    auth.session.workspaceId
  );
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND", messageTh: "ไม่พบรายการที่บันทึก" }, { status: 404 });
  }

  const ts = nowIso();
  const d = parsed.data;
  const stmts: DbStatement[] = [];
  if (d.stage) stmts.push({ sql: `UPDATE collection_items SET stage = ?, updated_at = ? WHERE id = ?`, params: [d.stage, ts, d.itemId] });
  if (d.notes !== undefined) stmts.push({ sql: `UPDATE collection_items SET notes = ?, updated_at = ? WHERE id = ?`, params: [d.notes, ts, d.itemId] });
  if (d.tags !== undefined) stmts.push({ sql: `UPDATE collection_items SET tags_json = ?, updated_at = ? WHERE id = ?`, params: [JSON.stringify(d.tags), ts, d.itemId] });
  if (d.hasSample !== undefined) stmts.push({ sql: `UPDATE collection_items SET has_sample = ?, updated_at = ? WHERE id = ?`, params: [d.hasSample ? 1 : 0, ts, d.itemId] });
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
  await db.run(`DELETE FROM collection_items WHERE id = ? AND workspace_id = ?`, itemId, auth.session.workspaceId);
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true });
}
