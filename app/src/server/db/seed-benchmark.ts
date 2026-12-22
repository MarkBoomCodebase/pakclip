import type { PlatformId } from "@/lib/config";
import { getDb, nowIso, type DbStatement } from "@/server/db/client";

/**
 * Cloudflare D1 caps bound parameters at 100 per query.
 * Products multi-row insert binds 19 params/row -> 5 rows = 95 params <= 95 cap.
 * Variants multi-row insert binds 12 params/row -> 5 rows = 60 params <= 95 cap.
 */
export const D1_MAX_INSERT_PARAMS = 95;
const PRODUCTS_PARAMS_PER_ROW = 19;
const ROWS_PER_MULTI_INSERT = Math.floor(D1_MAX_INSERT_PARAMS / PRODUCTS_PARAMS_PER_ROW);

const BENCHMARK_CATEGORIES = ["โต๊ะทำงาน", "อุปกรณ์ถ่ายคลิป", "ครัว", "เดินทาง", "จัดบ้าน"];
const BENCHMARK_ITEMS = [
  "โคมไฟตั้งโต๊ะไร้สาย",
  "ที่วางมือถืออะลูมิเนียม",
  "กล่องเก็บสายชาร์จ",
  "แผ่นรองเมาส์หนัง",
  "พัดลมตั้งโต๊ะมินิ",
  "ไมโครโฟนหนีบปก",
  "ขวดสเปรย์น้ำมันแก้ว",
  "ตะขอแขวนกระเป๋า",
  "กล่องจัดระเบียบตู้เย็น",
  "ชั้นวางมอนิเตอร์ไม้",
];

/**
 * Generates up to 10,000 synthetic DEMO rows using D1-safe batched multi-row INSERTs
 * (<= 95 bound params per query, no raw SQL BEGIN/COMMIT, zero node:fs).
 */
export async function seedBenchmarkRows(
  workspaceId: string,
  platform: PlatformId,
  targetTotal = 10_000
): Promise<{ inserted: number; totalNow: number; durationMs: number }> {
  const start = Date.now();
  const db = await getDb();
  const existing = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM products WHERE workspace_id = ? AND platform = ?`,
    workspaceId,
    platform
  );
  const currentCnt = existing?.cnt ?? 0;

  // On Cloudflare D1 Free Plan (100k rows_written/day), cap single web click to +1,000 rows per click
  const isD1 = db.driver === "d1";
  const maxPerCall = isD1
    ? Math.min(targetTotal - currentCnt, 1_000)
    : Math.max(0, targetTotal - currentCnt);
  const needed = Math.max(0, maxPerCall);
  if (needed === 0) {
    return { inserted: 0, totalNow: currentCnt, durationMs: Date.now() - start };
  }

  const accountId = platform === "tiktok_shop" ? "tt_creator_demo_01" : "sp_user_demo_01";
  const prefix = platform === "tiktok_shop" ? "911" : "922";
  const ts = nowIso();
  const stmts: DbStatement[] = [];

  for (let offset = 1; offset <= needed; offset += ROWS_PER_MULTI_INSERT) {
    const end = Math.min(offset + ROWS_PER_MULTI_INSERT - 1, needed);
    const prodPlaceholders: string[] = [];
    const prodParams: unknown[] = [];
    const varPlaceholders: string[] = [];
    const varParams: unknown[] = [];

    for (let i = offset; i <= end; i++) {
      const seq = currentCnt + i;
      const extId = `${prefix}${String(seq).padStart(16, "0")}`;
      const pk = `prod_${workspaceId}_${platform}_${extId}`;
      const cat = BENCHMARK_CATEGORIES[seq % BENCHMARK_CATEGORIES.length];
      const baseTitle = BENCHMARK_ITEMS[seq % BENCHMARK_ITEMS.length];
      const title = `${baseTitle} รุ่นทดสอบ #${seq}`;
      const priceSatang = (59 + (seq % 45) * 10) * 100;
      const baseSatang = priceSatang - 1000;
      const commBps = (6 + (seq % 15)) * 100;
      const estComm = Math.round((baseSatang * commBps) / 10_000);
      const stock = seq % 25 === 0 ? 0 : 5 + (seq % 60);
      const attach = stock === 0 ? "no" : seq % 19 === 0 ? "unknown" : "yes";

      prodPlaceholders.push(
        `(?, ?, ?, ?, 'DEMO', 'TH', ?, ?, ?, ?, ?, 'placeholder_only', ?, ?, ?, ?, ?, ?, ?, 'THB', ?, '2026-12-23', ?, ?)`
      );
      prodParams.push(
        pk,
        workspaceId,
        platform,
        accountId,
        extId,
        `DEMO-BENCH-${(seq % 20) + 1}`,
        `ร้านจำลอง Benchmark ${(seq % 20) + 1}`,
        title,
        cat,
        priceSatang,
        priceSatang,
        commBps,
        estComm,
        stock,
        attach,
        `สาธิตการใช้งาน ${baseTitle} ให้เห็นความต่างในช็อตเดียว`,
        ts,
        ts,
        ts
      );

      varPlaceholders.push(
        `(?, ?, ?, ?, ?, 'DEMO', ?, 'มาตรฐาน', 'THB', ?, ?, ?, 'none', NULL, ?, ?, 0, ?, '2026-12-23')`
      );
      varParams.push(
        `var_${pk}_STD`,
        workspaceId,
        pk,
        platform,
        accountId,
        `BM-${seq}`,
        priceSatang,
        baseSatang,
        commBps,
        stock,
        attach,
        ts
      );
    }

    stmts.push({
      sql: `INSERT OR IGNORE INTO products (
        id, workspace_id, platform, account_id, source, market, external_product_id,
        shop_id, shop_name, title, category_l1, image_rights,
        min_price_satang, max_price_satang, max_commission_bps, max_est_commission_satang,
        total_stock, attach_status, demo_shot_idea, currency, observed_at, data_as_of,
        created_at, updated_at
      ) VALUES ${prodPlaceholders.join(",")}`,
      params: prodParams,
    });

    stmts.push({
      sql: `INSERT OR IGNORE INTO variants (
        id, workspace_id, product_pk, platform, account_id, source, sku_id, variant_name,
        currency, list_price_satang, eligible_base_satang, commission_bps, cap_policy,
        cap_satang, stock, can_attach, is_auction_only, observed_at, data_as_of
      ) VALUES ${varPlaceholders.join(",")}`,
      params: varParams,
    });
  }

  await db.batch(stmts);

  const finalRow = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM products WHERE workspace_id = ? AND platform = ?`,
    workspaceId,
    platform
  );

  return {
    inserted: needed,
    totalNow: finalRow?.cnt ?? currentCnt,
    durationMs: Date.now() - start,
  };
}
