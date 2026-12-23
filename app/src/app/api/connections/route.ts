import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";
import { getFreeLocalModeSummary, isFreeLocalMode } from "@/server/providers/capability";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform");
  const db = await getDb();

  // Preserve ALL existing connection rows & encrypted tokens untouched in DB!
  const connections = platform
    ? await db.all<Record<string, unknown>>(
        `SELECT id, workspace_id, platform, provider_key, market, app_type, account_role,
                external_account_id, account_display_name, account_avatar_url, mode, status,
                status_reason_th, token_expires_at, last_synced_at, created_at, updated_at
         FROM connections WHERE workspace_id = ? AND platform = ? ORDER BY mode ASC, created_at ASC`,
        auth.session.workspaceId,
        platform
      )
    : await db.all<Record<string, unknown>>(
        `SELECT id, workspace_id, platform, provider_key, market, app_type, account_role,
                external_account_id, account_display_name, account_avatar_url, mode, status,
                status_reason_th, token_expires_at, last_synced_at, created_at, updated_at
         FROM connections WHERE workspace_id = ? ORDER BY platform ASC, mode ASC, created_at ASC`,
        auth.session.workspaceId
      );

  const grants = await db.all<Record<string, unknown>>(
    `SELECT id, connection_id, platform, market, app_type, account_role, capability,
            status, reason_th, remediation_th, verified_at, expires_at
     FROM capability_grants WHERE workspace_id = ?`,
    auth.session.workspaceId
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: connections.length + grants.length });

  const grantsByConn = new Map<string, Array<Record<string, unknown>>>();
  for (const g of grants) {
    const cid = String(g.connection_id);
    const arr = grantsByConn.get(cid) ?? [];
    arr.push(g);
    grantsByConn.set(cid, arr);
  }

  const freeOfflineMode = isFreeLocalMode();
  const localMode = getFreeLocalModeSummary();

  return NextResponse.json({
    workspaceId: auth.session.workspaceId,
    freeOfflineMode,
    localMode,
    connections: connections.map((c) => ({
      id: String(c.id),
      platform: String(c.platform),
      providerKey: String(c.provider_key),
      market: String(c.market),
      appType: String(c.app_type),
      accountRole: String(c.account_role),
      externalAccountId: String(c.external_account_id),
      accountDisplayName: String(c.account_display_name),
      mode: String(c.mode),
      status: String(c.status),
      statusReasonTh:
        freeOfflineMode && String(c.mode) === "LIVE"
          ? "ปิดการเชื่อมต่อ OAuth/API ภายนอกชั่วคราวในโหมดใช้งานฟรีบนเครื่อง (คงข้อมูลการเชื่อมต่อเดิมไว้ไม่ลบ)"
          : c.status_reason_th
            ? String(c.status_reason_th)
            : null,
      lastSyncedAt: c.last_synced_at ? String(c.last_synced_at) : null,
      capabilities: (grantsByConn.get(String(c.id)) ?? []).map((g) => ({
        capability: String(g.capability),
        status:
          freeOfflineMode && String(c.mode) === "LIVE" && String(g.capability) !== "export_pack"
            ? "manual_free_mode"
            : String(g.status),
        reasonTh:
          freeOfflineMode && String(c.mode) === "LIVE" && String(g.capability) !== "export_pack"
            ? "ปิดการเรียก API ภายนอกในโหมดใช้งานฟรีบนเครื่อง"
            : g.reason_th
              ? String(g.reason_th)
              : "",
        remediationTh:
          freeOfflineMode && String(c.mode) === "LIVE" && String(g.capability) !== "export_pack"
            ? "ใช้นำเข้าไฟล์/รูปแคป/ลิงก์บนเครื่อง และส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)"
            : g.remediation_th
              ? String(g.remediation_th)
              : "",
        verifiedAt: g.verified_at ? String(g.verified_at) : null,
      })),
    })),
    envReadiness: {
      tiktokShopConfigured:
        !freeOfflineMode && Boolean(process.env.TIKTOK_SHOP_APP_KEY && process.env.TIKTOK_SHOP_APP_SECRET),
      shopeeAffiliateConfigured:
        !freeOfflineMode && Boolean(process.env.SHOPEE_AFFILIATE_APP_ID && process.env.SHOPEE_AFFILIATE_SECRET),
      shopeeVideoConfigured:
        !freeOfflineMode && Boolean(process.env.SHOPEE_VIDEO_PARTNER_ID && process.env.SHOPEE_VIDEO_PARTNER_KEY),
      aiProviderConfigured:
        !freeOfflineMode &&
        Boolean(
          process.env.PAKCLIP_AI_PROVIDER &&
            process.env.PAKCLIP_AI_PROVIDER !== "none" &&
            (process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY)
        ),
      externalApiPausedByFreeMode: freeOfflineMode,
    },
  });
}
