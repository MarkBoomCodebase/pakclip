import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage, writeAuditEvent, type DbStatement } from "@/server/db/client";
import { previewCsvImport } from "@/lib/domain/csv-import";
import { calculateCommissionAndBreakEven } from "@/lib/domain/commission";
import { randomToken } from "@/server/crypto";

const commitSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  accountId: z.string().min(1).optional(),
  rawCsv: z.string().min(1).max(5 * 1024 * 1024),
  mapping: z.record(z.string(), z.string()).optional(),
  rightsAttested: z.literal(true, {
    error: "กรุณายืนยันว่าคุณมีสิทธิ์ใช้งานไฟล์ข้อมูลนี้ถูกต้องตามเงื่อนไขแพลตฟอร์ม",
  }),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = commitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: parsed.error.issues[0]?.message || "ข้อมูลนำเข้าไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const { platform, rawCsv, mapping } = parsed.data;
  const accountId =
    parsed.data.accountId || (platform === "tiktok_shop" ? "manual_tt_account" : "manual_sp_account");

  const existingRows = await db.all<{ external_product_id: string; sku_id: string }>(
    `SELECT p.external_product_id, v.sku_id
     FROM products p
     JOIN variants v ON v.product_pk = p.id
     WHERE p.workspace_id = ? AND p.platform = ? AND p.source = 'MANUAL_IMPORT'`,
    auth.session.workspaceId,
    platform
  );
  const existingKeys = new Set(existingRows.map((r) => `${r.external_product_id}::${r.sku_id}`));

  const preview = previewCsvImport({ rawCsv, targetPlatform: platform, mapping, existingKeys });

  if (preview.validRows.length === 0) {
    return NextResponse.json(
      {
        error: "NO_VALID_ROWS",
        messageTh:
          preview.duplicateRows.length > 0
            ? `ไม่พบแถวใหม่สำหรับบันทึก (พบรายการซ้ำ ${preview.duplicateRows.length} แถว)`
            : "ไม่พบแถวที่ผ่านการตรวจสอบสำหรับนำเข้า",
        duplicateCount: preview.duplicateRows.length,
        issues: preview.issues,
      },
      { status: 409 }
    );
  }

  const ts = nowIso();
  const todayTh = ts.slice(0, 10);
  const stmts: DbStatement[] = [
    {
      sql: `INSERT INTO consent_records (id, workspace_id, user_id, consent_type, granted, scope_detail, granted_at)
            VALUES (?, ?, ?, 'csv_rights_attestation', 1, ?, ?)`,
      params: [
        `con_${randomToken(8)}`,
        auth.session.workspaceId,
        auth.session.userId,
        `Manual CSV import for ${platform} (${preview.validRows.length} rows)`,
        ts,
      ],
    },
  ];

  const grouped = new Map<string, typeof preview.validRows>();
  for (const r of preview.validRows) {
    const arr = grouped.get(r.externalProductId) ?? [];
    arr.push(r);
    grouped.set(r.externalProductId, arr);
  }

  let productsCommitted = 0;
  let variantsCommitted = 0;

  for (const [extId, rows] of grouped.entries()) {
    const first = rows[0];
    const pk = `prod_${auth.session.workspaceId}_${platform}_manual_${extId}`;
    const prices = rows.map((r) => r.listPriceSatang).filter((v): v is number => v !== null);
    const minPrice = prices.length ? Math.min(...prices) : null;
    const maxPrice = prices.length ? Math.max(...prices) : null;
    const commBpsList = rows.map((r) => r.commissionBps).filter((v): v is number => v !== null);
    const maxCommBps = commBpsList.length ? Math.max(...commBpsList) : null;
    const estComms = rows
      .map((r) =>
        calculateCommissionAndBreakEven({
          listPriceSatang: r.listPriceSatang,
          eligibleBaseSatang: r.eligibleBaseSatang,
          commissionBps: r.commissionBps,
          capPolicy: r.capPolicy,
          capSatang: r.capSatang,
          fixedCostSatang: 0,
          variableCostPerOrderSatang: 0,
        }).effectiveCommissionSatang
      )
      .filter((v): v is number => v !== null);
    const maxEstComm = estComms.length ? Math.max(...estComms) : null;
    const stocks = rows.map((r) => r.stock).filter((v): v is number => v !== null);
    const totalStock = stocks.length ? stocks.reduce((a, b) => a + b, 0) : null;
    const attachStatus = rows.some((r) => r.canAttach === "yes")
      ? "yes"
      : rows.every((r) => r.canAttach === "no")
        ? "no"
        : "unknown";

    stmts.push({
      sql: `INSERT INTO products (
        id, workspace_id, platform, account_id, source, market, external_product_id,
        shop_id, shop_name, title, category_l1, image_rights,
        min_price_satang, max_price_satang, max_commission_bps, max_est_commission_satang,
        total_stock, attach_status, demo_shot_idea, currency, observed_at, data_as_of,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'MANUAL_IMPORT', 'TH', ?, ?, ?, ?, ?, 'display_only', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(workspace_id, platform, account_id, source, external_product_id) DO UPDATE SET
        title = excluded.title,
        min_price_satang = COALESCE(excluded.min_price_satang, products.min_price_satang),
        max_price_satang = COALESCE(excluded.max_price_satang, products.max_price_satang),
        max_commission_bps = COALESCE(excluded.max_commission_bps, products.max_commission_bps),
        max_est_commission_satang = COALESCE(excluded.max_est_commission_satang, products.max_est_commission_satang),
        total_stock = COALESCE(excluded.total_stock, products.total_stock),
        updated_at = excluded.updated_at`,
      params: [
        pk, auth.session.workspaceId, platform, accountId, extId,
        first.shopId, first.shopName, first.title, first.category,
        minPrice, maxPrice, maxCommBps, maxEstComm, totalStock, attachStatus,
        first.demoShotIdea, first.currency, ts, todayTh, ts, ts,
      ],
    });
    productsCommitted++;

    for (const r of rows) {
      stmts.push({
        sql: `INSERT OR IGNORE INTO variants (
          id, workspace_id, product_pk, platform, account_id, source, sku_id, variant_name,
          currency, list_price_satang, eligible_base_satang, commission_bps, cap_policy,
          cap_satang, stock, can_attach, is_auction_only, observed_at, data_as_of
        ) VALUES (?, ?, ?, ?, ?, 'MANUAL_IMPORT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        params: [
          `var_${pk}_${r.skuId}`, auth.session.workspaceId, pk, platform, accountId,
          r.skuId, r.variantName, r.currency, r.listPriceSatang, r.eligibleBaseSatang,
          r.commissionBps, r.capPolicy, r.capSatang, r.stock, r.canAttach, ts, todayTh,
        ],
      });
      variantsCommitted++;
    }
  }

  await db.batch(stmts);
  await recordUsage(auth.session.workspaceId, { rowsWritten: productsCommitted + variantsCommitted + 1 });
  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "imports.commit",
    resourceType: "product_import",
    platform,
    summaryTh: `นำเข้าไฟล์ CSV (MANUAL_IMPORT) สำหรับ ${platform}: ${productsCommitted} สินค้า / ${variantsCommitted} SKU (ข้ามซ้ำ ${preview.duplicateRows.length})`,
  });

  return NextResponse.json({
    ok: true,
    source: "MANUAL_IMPORT",
    productsCommitted,
    variantsCommitted,
    duplicateSkipped: preview.duplicateRows.length,
    issues: preview.issues,
    messageTh: `นำเข้าสำเร็จ ${productsCommitted} สินค้า (${variantsCommitted} SKU) โดยติดป้าย "ไฟล์ของฉัน (MANUAL_IMPORT)"`,
  });
}
