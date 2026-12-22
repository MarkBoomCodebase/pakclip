import type { PlatformId } from "@/lib/config";
import type { DbStatement } from "@/server/db/client";
import { encryptSecret, hashPassword } from "@/server/crypto";
import { previewCsvImport } from "@/lib/domain/csv-import";
import { calculateCommissionAndBreakEven } from "@/lib/domain/commission";
import { SHOPEE_DEMO_CSV, TIKTOK_DEMO_CSV } from "@/server/db/demo-data";
import type { CapabilityName } from "@/server/providers/types";

export const DEMO_OBSERVED_AT = "2026-12-23T02:00:00.000Z";

const ALL_CAPABILITIES: CapabilityName[] = [
  "catalog_search",
  "showcase_read",
  "media_upload",
  "product_attach",
  "video_publish",
  "status_read",
  "performance_read",
  "ai_assist",
  "export_pack",
];

type GrantOverrideMap = Partial<
  Record<CapabilityName, { status: string; reason: string; fix: string }>
>;

export function buildUserWorkspaceStatements(ts: string): DbStatement[] {
  const userSql = `INSERT OR IGNORE INTO users (id, email, display_name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`;
  const wsSql = `INSERT OR IGNORE INTO workspaces (id, name, slug, currency, timezone, ai_enabled, ai_daily_budget_satang, background_jobs_paused, retention_days, created_at, updated_at) VALUES (?, ?, ?, 'THB', 'Asia/Bangkok', 0, 5000, 0, 30, ?, ?)`;
  const memSql = `INSERT OR IGNORE INTO memberships (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`;

  return [
    {
      sql: userSql,
      params: [
        "user_creator_a",
        "creator@pakclip.local",
        "มายด์ ครีเอเตอร์ (Workspace A)",
        hashPassword("pakclip-demo-2026"),
        ts,
        ts,
      ],
    },
    {
      sql: userSql,
      params: [
        "user_agency_b",
        "agency-b@pakclip.local",
        "ต้น เอเจนซี่ทดสอบ (Workspace B)",
        hashPassword("pakclip-demo-b"),
        ts,
        ts,
      ],
    },
    {
      sql: wsSql,
      params: ["ws_demo_a", "สตูดิโอปักคลิป (Workspace A)", "studio-a", ts, ts],
    },
    {
      sql: wsSql,
      params: ["ws_demo_b", "ทีมทดสอบแยกสิทธิ์ (Workspace B)", "agency-b", ts, ts],
    },
    { sql: memSql, params: ["mem_a", "ws_demo_a", "user_creator_a", "owner", ts] },
    { sql: memSql, params: ["mem_b", "ws_demo_b", "user_agency_b", "owner", ts] },
  ];
}

export function buildConnectionAndGrantStatements(
  observedAt: string,
  ts: string
): DbStatement[] {
  const stmts: DbStatement[] = [];
  const connSql = `INSERT OR IGNORE INTO connections (
    id, workspace_id, platform, provider_key, market, app_type, account_role,
    external_account_id, account_display_name, mode, status, status_reason_th,
    encrypted_access_token, last_synced_at, created_at, updated_at
  ) VALUES (?, ?, ?, ?, 'TH', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const connections: unknown[][] = [
    [
      "conn_tt_demo_full",
      "ws_demo_a",
      "tiktok_shop",
      "tiktok_shop_creator",
      "Creator Affiliate + Shoppable Video (Sandbox)",
      "creator",
      "tt_creator_demo_01",
      "@mind.desk.th (Demo Sandbox)",
      "DEMO",
      "active",
      "โหมดทดสอบ Sandbox/Demo ใช้งานค้นหา สร้างบรีฟ และจำลองโพสต์ได้โดยไม่กระทบ TikTok จริง",
      encryptSecret("demo-sandbox-token-never-used-live"),
      observedAt,
      ts,
      ts,
    ],
    [
      "conn_tt_search_only",
      "ws_demo_a",
      "tiktok_shop",
      "tiktok_shop_creator",
      "Creator Affiliate Search Only",
      "creator",
      "tt_creator_search_only",
      "@mind.searchonly.th (ค้นหาอย่างเดียว)",
      "DEMO",
      "partial",
      "เปิดสิทธิ์ค้นหาสินค้าแล้ว แต่ยังไม่ได้รับสิทธิ์ creator.video.write (ส่งออกชุดโพสต์เองได้)",
      null,
      observedAt,
      ts,
      ts,
    ],
    [
      "conn_sp_demo_full",
      "ws_demo_a",
      "shopee",
      "shopee_video",
      "Shopee Affiliate KOL + Video Management (Sandbox)",
      "affiliate_user",
      "sp_user_demo_01",
      "MindShopeeTH (user_id Demo)",
      "DEMO",
      "active",
      "โหมดทดสอบ Sandbox/Demo แยกสิทธิ์ user_id ชัดเจนจาก shop_id",
      encryptSecret("demo-shopee-user-token-never-used-live"),
      observedAt,
      ts,
      ts,
    ],
    [
      "conn_tt_live_pending",
      "ws_demo_a",
      "tiktok_shop",
      "tiktok_shop_creator",
      "TikTok Shop Partner Center (Live TH)",
      "creator",
      "UNBOUND_LIVE_TT",
      "TikTok Shop บัญชีจริง (รอ API Key & อนุมัติแอป)",
      "LIVE",
      "pending_approval",
      "ยังไม่ได้ตั้งค่า TIKTOK_SHOP_APP_KEY / APP_SECRET และรอการอนุมัติสิทธิ์ Creator API",
      null,
      null,
      ts,
      ts,
    ],
    [
      "conn_sp_live_pending",
      "ws_demo_a",
      "shopee",
      "shopee_affiliate",
      "Shopee Affiliate + Video Management (Live TH)",
      "affiliate_user",
      "UNBOUND_LIVE_SP",
      "Shopee ประเทศไทย บัญชีจริง (รอ API Key & อนุมัติแอป)",
      "LIVE",
      "pending_approval",
      "ยังไม่ได้ตั้งค่า SHOPEE_AFFILIATE_APP_ID / SHOPEE_VIDEO_PARTNER_ID",
      null,
      null,
      ts,
      ts,
    ],
    [
      "conn_b_tt_demo",
      "ws_demo_b",
      "tiktok_shop",
      "demo",
      "Demo Isolated B",
      "creator",
      "tt_agency_b_01",
      "@agency.b.th (Workspace B)",
      "DEMO",
      "active",
      "บัญชีทดสอบแยก Workspace B",
      null,
      observedAt,
      ts,
      ts,
    ],
  ];

  for (const params of connections) {
    stmts.push({ sql: connSql, params });
  }

  const grantSql = `INSERT OR IGNORE INTO capability_grants (
    id, workspace_id, connection_id, platform, market, app_type, account_role,
    capability, status, reason_th, remediation_th, verified_at, updated_at
  ) VALUES (?, ?, ?, ?, 'TH', ?, ?, ?, ?, ?, ?, ?, ?)`;

  const pushGrants = (
    wsId: string,
    connId: string,
    platform: PlatformId,
    appType: string,
    role: string,
    statusMap: GrantOverrideMap
  ) => {
    for (const cap of ALL_CAPABILITIES) {
      const cfg = statusMap[cap] ?? { status: "active", reason: "พร้อมใช้งานในโหมดนี้", fix: "" };
      stmts.push({
        sql: grantSql,
        params: [
          `grant_${connId}_${cap}`,
          wsId,
          connId,
          platform,
          appType,
          role,
          cap,
          cfg.status,
          cfg.reason,
          cfg.fix,
          cfg.status === "active" ? observedAt : null,
          ts,
        ],
      });
    }
  };

  pushGrants("ws_demo_a", "conn_tt_demo_full", "tiktok_shop", "Creator Sandbox", "creator", {
    ai_assist: {
      status: "disconnected",
      reason: "ปิดการส่งข้อมูลไปยัง AI ภายนอกเป็นค่าเริ่มต้น (ใช้ Template ฟรีแทนได้)",
      fix: "เปิดอนุญาต AI พร้อมตั้งงบรายวันที่หน้า ตั้งค่าโควตา หากต้องการใช้ AI Provider",
    },
  });

  pushGrants("ws_demo_a", "conn_tt_search_only", "tiktok_shop", "Creator Search Only", "creator", {
    catalog_search: { status: "active", reason: "เปิดสิทธิ์ค้นหาสินค้าแล้ว", fix: "" },
    showcase_read: { status: "active", reason: "อ่านรายการโชว์เคสได้", fix: "" },
    export_pack: { status: "active", reason: "ส่งออกชุดพร้อมโพสต์เองได้", fix: "" },
    media_upload: {
      status: "pending_approval",
      reason: "ยังไม่ได้รับสิทธิ์ creator.video.write สำหรับอัปโหลดคลิปขึ้น TikTok Shop",
      fix: "ขอสิทธิ์ Content Posting ใน TikTok Shop Partner Center หรือกด 'ส่งไปลงเอง'",
    },
    product_attach: {
      status: "pending_approval",
      reason: "ยังไม่ได้รับสิทธิ์แนบสินค้าผ่าน API",
      fix: "ใช้ชุด Manual Handoff เพื่อแนบสินค้าจากโชว์เคสในแอป TikTok",
    },
    video_publish: {
      status: "pending_approval",
      reason: "บัญชีนี้เปิดได้เฉพาะค้นหา ยังไม่มีสิทธิ์โพสต์ผ่าน API",
      fix: "ส่งออกชุดพร้อมโพสต์และลงคลิปผ่านแอป TikTok ด้วยตนเอง",
    },
    status_read: {
      status: "pending_approval",
      reason: "รอสิทธิ์อ่านสถานะคลิป",
      fix: "วางลิงก์คลิปหลังลงเองเพื่อติดตาม",
    },
    performance_read: {
      status: "pending_approval",
      reason: "รอสิทธิ์อ่านรายงานผลงาน",
      fix: "บันทึกตัวเลขผลงานเองพร้อมระบุแหล่งที่มา",
    },
    ai_assist: {
      status: "disconnected",
      reason: "ปิด AI ภายนอกเป็นค่าเริ่มต้น",
      fix: "เปิดใช้งานที่หน้าตั้งค่า",
    },
  });

  pushGrants(
    "ws_demo_a",
    "conn_sp_demo_full",
    "shopee",
    "Shopee Affiliate + Video Sandbox",
    "affiliate_user",
    {
      ai_assist: {
        status: "disconnected",
        reason: "ปิดการส่งข้อมูลไปยัง AI ภายนอกเป็นค่าเริ่มต้น",
        fix: "เปิดใช้งานพร้อมตั้งงบที่หน้าตั้งค่า",
      },
    }
  );

  const pendingAll: GrantOverrideMap = {};
  for (const cap of ALL_CAPABILITIES) {
    pendingAll[cap] = {
      status: cap === "export_pack" ? "active" : "pending_approval",
      reason:
        cap === "export_pack"
          ? "ส่งออกไฟล์ท้องถิ่นได้ตลอดเวลา"
          : "รอ API Key และการอนุมัติสิทธิ์จากแพลตฟอร์มในประเทศไทย",
      fix: "กรอกตัวแปรใน .env.local / Cloudflare Secrets และขออนุมัติผ่าน Partner Portal",
    };
  }
  pushGrants("ws_demo_a", "conn_tt_live_pending", "tiktok_shop", "TikTok Live TH", "creator", pendingAll);
  pushGrants(
    "ws_demo_a",
    "conn_sp_live_pending",
    "shopee",
    "Shopee Live TH",
    "affiliate_user",
    pendingAll
  );
  pushGrants("ws_demo_b", "conn_b_tt_demo", "tiktok_shop", "Demo B", "creator", {});

  return stmts;
}

export function buildDemoCsvStatements(
  workspaceId: string,
  platform: PlatformId,
  accountId: string,
  rawCsv: string,
  observedAt: string,
  ts: string
): DbStatement[] {
  const parsed = previewCsvImport({ rawCsv, targetPlatform: platform });
  const grouped = new Map<string, typeof parsed.validRows>();
  for (const row of parsed.validRows) {
    const arr = grouped.get(row.externalProductId) ?? [];
    arr.push(row);
    grouped.set(row.externalProductId, arr);
  }

  const stmts: DbStatement[] = [];
  let idx = 0;

  for (const [extId, rows] of grouped.entries()) {
    idx++;
    const first = rows[0];
    const pk = `prod_${workspaceId}_${platform}_${extId}`;

    const prices = rows.map((r) => r.listPriceSatang).filter((v): v is number => v !== null);
    const minPrice = prices.length ? Math.min(...prices) : null;
    const maxPrice = prices.length ? Math.max(...prices) : null;

    const commBpsList = rows.map((r) => r.commissionBps).filter((v): v is number => v !== null);
    const maxCommBps = commBpsList.length ? Math.max(...commBpsList) : null;

    const estComms = rows
      .map(
        (r) =>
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
    const totalStock = stocks.length > 0 ? stocks.reduce((a, b) => a + b, 0) : null;
    const attachStatus: "yes" | "no" | "unknown" = rows.some((r) => r.canAttach === "yes")
      ? "yes"
      : rows.every((r) => r.canAttach === "no")
        ? "no"
        : "unknown";
    const isMissingDataItem =
      extId.endsWith("004") || extId.endsWith("008") || extId.endsWith("011");

    stmts.push({
      sql: `INSERT OR IGNORE INTO products (
        id, workspace_id, platform, account_id, source, market, external_product_id,
        shop_id, shop_name, title, category_l1, category_l2, image_rights,
        rating, review_count, free_sample_available, listed_at,
        video_sales_7d, live_sales_7d, other_sales_7d, growth_7d_bps, promoting_creators_count,
        min_price_satang, max_price_satang, max_commission_bps, max_est_commission_satang,
        total_stock, attach_status, demo_shot_idea, currency, observed_at, data_as_of,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'DEMO', 'TH', ?, ?, ?, ?, ?, ?, 'placeholder_only', ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, 'THB', ?, '2026-12-23', ?, ?)`,
      params: [
        pk,
        workspaceId,
        platform,
        accountId,
        extId,
        first.shopId,
        first.shopName,
        first.title,
        first.category,
        `${first.category}ทั่วไป`,
        isMissingDataItem ? null : Number((4.5 + ((idx * 7) % 5) * 0.1).toFixed(1)),
        isMissingDataItem ? null : 25 + idx * 14,
        isMissingDataItem ? null : idx % 3 === 1 ? 1 : 0,
        `2026-11-${String(Math.min(28, idx)).padStart(2, "0")}`,
        minPrice,
        maxPrice,
        maxCommBps,
        maxEstComm,
        totalStock,
        attachStatus,
        first.demoShotIdea ?? null,
        observedAt,
        ts,
        ts,
      ],
    });

    if (idx <= 3 && first.listPriceSatang !== null) {
      for (let d = 6; d >= 0; d--) {
        const dateStr = `2026-12-${String(23 - d).padStart(2, "0")}`;
        stmts.push({
          sql: `INSERT OR IGNORE INTO permitted_snapshots (
            id, workspace_id, product_pk, platform, account_id, snapshot_date,
            list_price_satang, eligible_base_satang, commission_bps, stock,
            video_sales_count, live_sales_count, other_sales_count, source, observed_at, data_as_of
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 'DEMO', ?, ?)`,
          params: [
            `snap_${pk}_${dateStr}`,
            workspaceId,
            pk,
            platform,
            accountId,
            dateStr,
            first.listPriceSatang,
            first.eligibleBaseSatang,
            first.commissionBps,
            first.stock,
            observedAt,
            dateStr,
          ],
        });
      }
    }

    for (const r of rows) {
      stmts.push({
        sql: `INSERT OR IGNORE INTO variants (
          id, workspace_id, product_pk, platform, account_id, source, sku_id, variant_name,
          currency, list_price_satang, eligible_base_satang, commission_bps, cap_policy,
          cap_satang, stock, can_attach, is_auction_only, observed_at, data_as_of
        ) VALUES (?, ?, ?, ?, ?, 'DEMO', ?, ?, 'THB', ?, ?, ?, ?, ?, ?, ?, 0, ?, '2026-12-23')`,
        params: [
          `var_${pk}_${r.skuId}`,
          workspaceId,
          pk,
          platform,
          accountId,
          r.skuId,
          r.variantName,
          r.listPriceSatang,
          r.eligibleBaseSatang,
          r.commissionBps,
          r.capPolicy,
          r.capSatang,
          r.stock,
          r.canAttach,
          observedAt,
        ],
      });
    }
  }

  return stmts;
}

export function buildSavedCalendarResultStatements(
  observedAt: string,
  ts: string
): DbStatement[] {
  const fanTtPk = "prod_ws_demo_a_tiktok_shop_9010000000000000001";
  const fanTtSkuId = `var_${fanTtPk}_FAN-W`;
  const standTtPk = "prod_ws_demo_a_tiktok_shop_9010000000000000002";
  const oosTtPk = "prod_ws_demo_a_tiktok_shop_9010000000000000003";
  const fanSpPk = "prod_ws_demo_a_shopee_9020000000000000001";

  const colSql = `INSERT OR IGNORE INTO collections (id, workspace_id, platform, name, description, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
  const itemSql = `INSERT OR IGNORE INTO collection_items (
    id, workspace_id, collection_id, product_pk, variant_id, platform, stage,
    tags_json, notes, has_sample, sort_order, tracked_price_satang,
    tracked_commission_bps, tracked_stock, tracked_attach_status, last_change_alert_json,
    created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const calSql = `INSERT OR IGNORE INTO calendar_entries (id, workspace_id, platform, project_id, title, scheduled_date, scheduled_time_th, entry_mode, status, notes, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const perfSql = `INSERT OR IGNORE INTO performance_reports (
    id, workspace_id, platform, account_id, external_post_id, external_product_id,
    product_title, hook_version, report_date, post_age_days, attribution_window,
    provider_timezone, views, product_clicks, orders, cancelled_orders, gmv_satang,
    commission_estimated_satang, commission_pending_satang, commission_confirmed_satang,
    commission_clawback_satang, production_cost_satang, currency, report_status,
    source, observed_at, data_as_of
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Asia/Bangkok', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'THB', ?, 'DEMO', ?, ?)`;

  const collections: unknown[][] = [
    ["col_tt_desk", "ws_demo_a", "tiktok_shop", "คิวถ่ายโต๊ะทำงานสัปดาห์นี้", "คัดสินค้าที่สาธิตเห็นผลใน 3 วินาทีแรก", 1, ts, ts],
    ["col_tt_watch", "ws_demo_a", "tiktok_shop", "ติดตามราคาและคอมฯ เปลี่ยน", "เฝ้าดูสินค้าที่ค่าคอมฯ ผันผวน", 2, ts, ts],
    ["col_sp_desk", "ws_demo_a", "shopee", "คิว Shopee Video งบ 500 บาท", "สินค้า Shopee ที่ถ่ายไม่เห็นหน้าได้", 1, ts, ts],
  ];

  const collectionItems: unknown[][] = [
    [
      "ci_tt_fan", "ws_demo_a", "col_tt_desk", fanTtPk, fanTtSkuId, "tiktok_shop", "ready_to_shoot",
      JSON.stringify(["สาธิต 3 วิ", "ไม่เห็นหน้า", "มีตัวอย่าง"]),
      "มีพัดลมสีขาวบนโต๊ะแล้ว เตรียมถ่ายทดสอบเป่ากระดาษระยะคงที่",
      1, 1, 39900, 1200, 4, "yes", null, ts, ts,
    ],
    [
      "ci_tt_stand", "ws_demo_a", "col_tt_desk", standTtPk, null, "tiktok_shop", "waiting_sample",
      JSON.stringify(["งบ 500"]),
      "รอตัวอย่างขาตั้งสีขาวมาถึงวันพฤหัสบดี",
      0, 2, 19900, 1100, 6, "yes",
      JSON.stringify({
        changedAt: observedAt,
        field: "commission_bps",
        before: "10%",
        after: "11%",
        summaryTh: "ค่าคอมมิชชันจำลองปรับจาก 10% → 11%",
      }),
      ts, ts,
    ],
    [
      "ci_tt_oos", "ws_demo_a", "col_tt_watch", oosTtPk, null, "tiktok_shop", "interested",
      JSON.stringify(["ต้องตรวจด่วน"]),
      "ถาดจัดสายไฟสต๊อกหมด ห้ามถ่ายก่อนเติมสต๊อก",
      0, 1, 15000, 1400, 0, "no",
      JSON.stringify({
        changedAt: observedAt,
        field: "stock",
        before: "8 ชิ้น (ปักได้)",
        after: "0 ชิ้น (ปักไม่ได้)",
        summaryTh: "สินค้าหมดสต๊อกและปิดการแนบตะกร้าชั่วคราว",
      }),
      ts, ts,
    ],
    [
      "ci_sp_fan", "ws_demo_a", "col_sp_desk", fanSpPk, null, "shopee", "ready_to_shoot",
      JSON.stringify(["สาธิต 3 วิ", "Shopee Video"]),
      "ถ่ายเวอร์ชัน Shopee แยกแคปชันไม่มีลิงก์ออกนอกแอป",
      1, 1, 39900, 1200, 4, "yes", null, ts, ts,
    ],
  ];

  const calendarEntries: unknown[][] = [
    [
      "cal_tt_1", "ws_demo_a", "tiktok_shop",
      "ถ่ายและตรวจคลิป พัดลมพกพา FAN-W (30 วิ)", "2026-12-23", "18:30",
      "reminder_only", "planned",
      "โหมดแจ้งเตือนในเวลาไทย (ตั้งเวลาโพสต์อัตโนมัติเปิดเฉพาะเมื่อ API อนุญาต)",
      ts, ts,
    ],
    [
      "cal_tt_2", "ws_demo_a", "tiktok_shop",
      "ถ่ายเปรียบเทียบ ขาตั้งโทรศัพท์พับได้ สีขาว/ดำ", "2026-12-25", "19:00",
      "reminder_only", "planned", "รอเช็กสต๊อกก่อนถ่าย", ts, ts,
    ],
    [
      "cal_sp_1", "ws_demo_a", "shopee",
      "ลง Shopee Video พัดลมพกพา FAN-W", "2026-12-24", "20:00",
      "reminder_only", "planned", "อย่าลืมยืนยัน aigc_label ตามประกาศ 1554", ts, ts,
    ],
  ];

  const performanceReports: unknown[][] = [
    [
      "perf_tt_1", "ws_demo_a", "tiktok_shop", "tt_creator_demo_01", "demo_vid_001", "9010000000000000001",
      "พัดลมพกพา (FAN-W)", "Hook A: เป่ากระดาษ 3 วิ", "2026-12-15", 7, "7d_video_direct",
      14200, 580, 18, 2, 628200, 75384, 0, 67008, 8376, 50000, "confirmed", observedAt, "2026-12-22",
    ],
    [
      "perf_tt_2", "ws_demo_a", "tiktok_shop", "tt_creator_demo_01", "demo_vid_002", "9010000000000000002",
      "ขาตั้งโทรศัพท์พับได้", "Hook B: มุมพับเก็บบนโต๊ะ", "2026-12-16", 7, "7d_video_direct",
      8900, 310, 9, 1, 170100, 18711, 16632, null, 2079, 30000, "pending_approval", observedAt, "2026-12-22",
    ],
    [
      "perf_tt_3", "ws_demo_a", "tiktok_shop", "tt_creator_demo_01", "demo_vid_003", "9010000000000000005",
      "ที่วางแท็บเล็ต", "Hook C: 3 ข้อก่อนกด", "2026-12-23", 0, "7d_video_direct",
      null, null, null, null, null, null, null, null, null, 25000, "waiting_report", observedAt, "2026-12-23",
    ],
    [
      "perf_sp_1", "ws_demo_a", "shopee", "sp_user_demo_01", "demo_sp_vid_001", "9020000000000000001",
      "พัดลมพกพา (FAN-W)", "Hook A: เป่ากระดาษ 3 วิ", "2026-12-18", 5, "7d_video_direct",
      6400, 240, 10, 3, 349000, 41880, 12564, 29316, 12564, 50000, "returned", observedAt, "2026-12-21",
    ],
  ];

  return [
    ...collections.map((params) => ({ sql: colSql, params })),
    ...collectionItems.map((params) => ({ sql: itemSql, params })),
    ...calendarEntries.map((params) => ({ sql: calSql, params })),
    ...performanceReports.map((params) => ({ sql: perfSql, params })),
  ];
}

export function buildAllDemoSeedStatements(observedAt: string, ts: string): DbStatement[] {
  return [
    ...buildUserWorkspaceStatements(ts),
    ...buildConnectionAndGrantStatements(observedAt, ts),
    ...buildDemoCsvStatements(
      "ws_demo_a",
      "tiktok_shop",
      "tt_creator_demo_01",
      TIKTOK_DEMO_CSV,
      observedAt,
      ts
    ),
    ...buildDemoCsvStatements(
      "ws_demo_a",
      "shopee",
      "sp_user_demo_01",
      SHOPEE_DEMO_CSV,
      observedAt,
      ts
    ),
    ...buildSavedCalendarResultStatements(observedAt, ts),
  ];
}
