import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform");
  const db = await getDb();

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

  return NextResponse.json({
    workspaceId: auth.session.workspaceId,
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
      statusReasonTh: c.status_reason_th ? String(c.status_reason_th) : null,
      lastSyncedAt: c.last_synced_at ? String(c.last_synced_at) : null,
      capabilities: (grantsByConn.get(String(c.id)) ?? []).map((g) => ({
        capability: String(g.capability),
        status: String(g.status),
        reasonTh: g.reason_th ? String(g.reason_th) : "",
        remediationTh: g.remediation_th ? String(g.remediation_th) : "",
        verifiedAt: g.verified_at ? String(g.verified_at) : null,
      })),
    })),
    envReadiness: {
      tiktokShopConfigured: Boolean(process.env.TIKTOK_SHOP_APP_KEY && process.env.TIKTOK_SHOP_APP_SECRET),
      shopeeAffiliateConfigured: Boolean(process.env.SHOPEE_AFFILIATE_APP_ID && process.env.SHOPEE_AFFILIATE_SECRET),
      shopeeVideoConfigured: Boolean(process.env.SHOPEE_VIDEO_PARTNER_ID && process.env.SHOPEE_VIDEO_PARTNER_KEY),
      aiProviderConfigured: Boolean(
        process.env.PAKCLIP_AI_PROVIDER &&
          process.env.PAKCLIP_AI_PROVIDER !== "none" &&
          (process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY)
      ),
    },
  });
}
