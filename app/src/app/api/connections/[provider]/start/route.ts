import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, writeAuditEvent } from "@/server/db/client";
import { randomToken, sha256Hex } from "@/server/crypto";
import { isFreeLocalMode } from "@/server/providers/capability";

export async function POST(
  _request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { provider } = await context.params;

  // Strictly block outbound OAuth initiation in Free Local Mode (Spec §01)
  if (isFreeLocalMode()) {
    return NextResponse.json(
      {
        ok: false,
        error: "EXTERNAL_OAUTH_DISABLED_IN_FREE_MODE",
        freeOfflineMode: true,
        readyForLiveOAuth: false,
        provider,
        messageTh:
          "โหมดใช้งานฟรีบนเครื่องปิดการเชื่อม OAuth และ API ภายนอกเพื่อรักษาค่าใช้จ่าย 0 บาท (คงข้อมูลการเชื่อมต่อเดิมในฐานไว้ไม่ลบ) คุณสามารถนำเข้าสินค้า คำนวณ และสร้างบรีฟได้ทันทีโดยไม่ต้องเชื่อมบัญชีแพลตฟอร์ม",
      },
      { status: 403 }
    );
  }

  const supported = ["tiktok_shop_creator", "shopee_affiliate", "shopee_video"];
  if (!supported.includes(provider)) {
    return NextResponse.json(
      { error: "UNSUPPORTED_PROVIDER", messageTh: `ไม่รองรับผู้ให้บริการ ${provider}` },
      { status: 400 }
    );
  }

  const state = randomToken(24);
  const stateHash = sha256Hex(`${auth.session.workspaceId}:${auth.session.userId}:${provider}:${state}`);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const db = await getDb();

  const conn = await db.get<{ id: string }>(
    `SELECT id FROM connections WHERE workspace_id = ? AND provider_key = ? AND mode = 'LIVE' LIMIT 1`,
    auth.session.workspaceId,
    provider
  );

  if (conn) {
    await db.run(
      `UPDATE connections SET oauth_state_hash = ?, oauth_state_expires_at = ?, updated_at = ? WHERE id = ?`,
      stateHash,
      expiresAt,
      nowIso(),
      conn.id
    );
  }

  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "connection.oauth_start",
    resourceType: "connection",
    resourceId: conn?.id ?? provider,
    summaryTh: `สร้าง OAuth one-time state สำหรับ ${provider}`,
  });

  if (provider === "tiktok_shop_creator") {
    const appKey = process.env.TIKTOK_SHOP_APP_KEY;
    const redirectUri = process.env.TIKTOK_SHOP_REDIRECT_URI;
    if (!appKey || !redirectUri) {
      return NextResponse.json({
        readyForLiveOAuth: false,
        provider,
        stateIssued: true,
        missingEnvVars: ["TIKTOK_SHOP_APP_KEY", "TIKTOK_SHOP_APP_SECRET", "TIKTOK_SHOP_REDIRECT_URI"],
        messageTh:
          "ยังไม่ได้ตั้งค่า TIKTOK_SHOP_APP_KEY ใน .env.local / Cloudflare Secrets (ห้ามสร้าง token ปลอมในโหมดจริง) กรุณาใช้โหมด Demo/Sandbox หรือกรอกค่าจาก TikTok Shop Partner Center",
        docsUrl: "https://partner.tiktokshop.com/docv2/page/affiliate-integration",
      });
    }
    const authUrl = `https://services.tiktokshop.com/open/authorize?service_id=${encodeURIComponent(appKey)}&state=${encodeURIComponent(state)}`;
    return NextResponse.json({ readyForLiveOAuth: true, provider, authUrl, expiresAt });
  }

  if (provider === "shopee_video") {
    const partnerId = process.env.SHOPEE_VIDEO_PARTNER_ID;
    const redirectUri = process.env.SHOPEE_VIDEO_REDIRECT_URI;
    if (!partnerId || !redirectUri) {
      return NextResponse.json({
        readyForLiveOAuth: false,
        provider,
        stateIssued: true,
        missingEnvVars: ["SHOPEE_VIDEO_PARTNER_ID", "SHOPEE_VIDEO_PARTNER_KEY", "SHOPEE_VIDEO_REDIRECT_URI"],
        messageTh:
          "ยังไม่ได้ตั้งค่า SHOPEE_VIDEO_PARTNER_ID (แอปประเภท Shopee Video Management, auth_type=user) ใน Cloudflare Secrets กรุณาใช้โหมด Demo/Sandbox หรือตั้งค่าจาก Shopee Open Platform",
        docsUrl: "https://open.shopee.com/developer-guide/706",
      });
    }
    return NextResponse.json({
      readyForLiveOAuth: true,
      provider,
      authUrl: `https://partner.shopeemobile.com/api/v2/shop/auth_partner?partner_id=${encodeURIComponent(partnerId)}&redirect=${encodeURIComponent(redirectUri)}&auth_type=user&state=${encodeURIComponent(state)}`,
      expiresAt,
    });
  }

  return NextResponse.json({
    readyForLiveOAuth: false,
    provider,
    stateIssued: true,
    missingEnvVars: ["SHOPEE_AFFILIATE_APP_ID", "SHOPEE_AFFILIATE_SECRET"],
    messageTh:
      "Shopee Affiliate Open API (KOL) ใช้ AppId + Secret signature แยกจาก Shopee Video OpenAPI กรุณาตั้งค่าใน Secrets หรือใช้ CSV/Product Feed ที่มีสิทธิ์",
    docsUrl: "https://help.shopee.co.th/portal/4/article/198622",
  });
}
