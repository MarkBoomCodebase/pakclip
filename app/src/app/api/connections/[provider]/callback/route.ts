import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, writeAuditEvent } from "@/server/db/client";
import { randomToken, sha256Hex } from "@/server/crypto";
import { isFreeLocalMode } from "@/server/providers/capability";

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { provider } = await context.params;

  if (isFreeLocalMode()) {
    return NextResponse.json(
      {
        ok: false,
        error: "EXTERNAL_OAUTH_DISABLED_IN_FREE_MODE",
        freeOfflineMode: true,
        provider,
        messageTh:
          "โหมดใช้งานฟรีบนเครื่องปิดรับ OAuth Callback จากภายนอก (คงข้อมูลการเชื่อมต่อเดิมในฐานไว้ไม่ลบ)",
      },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const state = searchParams.get("state");
  const code = searchParams.get("code");

  if (!state || !code) {
    return NextResponse.json(
      { error: "MISSING_OAUTH_PARAMS", messageTh: "ไม่พบค่า state หรือ code จากผู้ให้บริการ" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const expectedHash = sha256Hex(`${auth.session.workspaceId}:${auth.session.userId}:${provider}:${state}`);
  const conn = await db.get<{ id: string; oauth_state_hash: string; oauth_state_expires_at: string }>(
    `SELECT id, oauth_state_hash, oauth_state_expires_at
     FROM connections WHERE workspace_id = ? AND provider_key = ? AND oauth_state_hash = ?`,
    auth.session.workspaceId,
    provider,
    expectedHash
  );

  if (!conn) {
    return NextResponse.json(
      { error: "INVALID_OR_REPLAYED_STATE", messageTh: "OAuth state ไม่ถูกต้องหรือถูกใช้งานไปแล้ว (ป้องกัน Replay Attack)" },
      { status: 400 }
    );
  }

  await db.run(
    `UPDATE connections SET oauth_state_hash = NULL, oauth_state_expires_at = NULL, updated_at = ? WHERE id = ?`,
    nowIso(),
    conn.id
  );

  if (new Date(conn.oauth_state_expires_at).getTime() < Date.now()) {
    return NextResponse.json(
      { error: "STATE_EXPIRED", messageTh: "OAuth state หมดอายุแล้ว กรุณาเริ่มเชื่อมต่อใหม่" },
      { status: 400 }
    );
  }

  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "connection.oauth_callback_verified",
    resourceType: "connection",
    resourceId: conn.id,
    summaryTh: `ยืนยัน one-time state สำเร็จสำหรับ ${provider} (รอแลก token เมื่อมี credentials ครบ)`,
  });

  return NextResponse.json({
    ok: true,
    connectionId: conn.id,
    messageTh: "ตรวจยืนยัน OAuth state ผ่านแล้ว (พร้อมแลก token เมื่อเปิดใช้งาน credentials จริงใน production)",
  });
}
