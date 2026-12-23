import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, writeAuditEvent } from "@/server/db/client";
import { randomToken } from "@/server/crypto";
import { isFreeLocalMode } from "@/server/providers/capability";

const manageSchema = z.object({
  connectionId: z.string().min(1),
  action: z.enum(["revoke", "disconnect", "reconnect_demo", "purge_cached_snapshots"]),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = manageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "คำสั่งจัดการการเชื่อมต่อไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const conn = await db.get<{
    id: string;
    workspace_id: string;
    platform: string;
    account_display_name: string;
    external_account_id: string;
    mode: string;
  }>(
    `SELECT id, workspace_id, platform, account_display_name, external_account_id, mode
     FROM connections WHERE id = ? AND workspace_id = ?`,
    parsed.data.connectionId,
    auth.session.workspaceId
  );

  if (!conn) {
    return NextResponse.json(
      { error: "NOT_FOUND", messageTh: "ไม่พบการเชื่อมต่อนี้ใน Workspace ของคุณ" },
      { status: 404 }
    );
  }

  const ts = nowIso();
  const freeOfflineMode = isFreeLocalMode();

  if (parsed.data.action === "revoke" || parsed.data.action === "disconnect") {
    const newStatus = parsed.data.action === "revoke" ? "revoked" : "disconnected";
    await db.batch([
      {
        sql: `UPDATE connections
              SET status = ?, status_reason_th = ?, encrypted_access_token = NULL,
                  encrypted_refresh_token = NULL, updated_at = ?
              WHERE id = ?`,
        params: [
          newStatus,
          newStatus === "revoked"
            ? "ผู้ใช้ถอนสิทธิ์การเชื่อมต่อและลบโทเคนแล้ว หยุดงานซิงก์และระงับงานโพสต์ที่ค้างทั้งหมด"
            : "ตัดการเชื่อมต่อชั่วคราวแล้ว",
          ts,
          conn.id,
        ],
      },
      {
        sql: `UPDATE capability_grants
              SET status = ?, reason_th = ?, updated_at = ?
              WHERE connection_id = ? AND capability != 'export_pack'`,
        params: [newStatus, "บัญชีถูกถอนสิทธิ์หรือตัดการเชื่อมต่อแล้ว", ts, conn.id],
      },
      {
        sql: `UPDATE publication_jobs
              SET approval_invalidated = 1,
                  publication_status = CASE
                    WHEN publication_status IN ('LOCAL_DRAFT', 'READY', 'NEEDS_REVIEW', 'UPLOADING', 'PROCESSING')
                    THEN 'FAILED' ELSE publication_status END,
                  error_code = 'CONNECTION_REVOKED',
                  error_message_th = 'การเชื่อมต่อถูกถอนสิทธิ์ จึงระงับงานค้างและยกเลิกการอนุมัติเดิม',
                  updated_at = ?
              WHERE workspace_id = ? AND connection_id = ? AND publication_status NOT IN ('PUBLISHED', 'MANUAL_HANDOFF')`,
        params: [ts, auth.session.workspaceId, conn.id],
      },
      {
        sql: `UPDATE background_jobs SET status = 'paused', updated_at = ?
              WHERE workspace_id = ? AND status = 'queued'`,
        params: [ts, auth.session.workspaceId],
      },
      {
        sql: `DELETE FROM permitted_snapshots WHERE workspace_id = ? AND platform = ? AND account_id = ?`,
        params: [auth.session.workspaceId, conn.platform, conn.external_account_id],
      },
    ]);

    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: `connection.${parsed.data.action}`,
      resourceType: "connection",
      resourceId: conn.id,
      platform: conn.platform,
      summaryTh: `${parsed.data.action === "revoke" ? "ถอนสิทธิ์" : "ตัดการเชื่อมต่อ"}บัญชี ${conn.account_display_name} และระงับงานค้างเรียบร้อย`,
    });

    return NextResponse.json({
      ok: true,
      freeOfflineMode,
      status: newStatus,
      messageTh: "ถอนสิทธิ์และหยุดงานค้างพร้อมลบสำเนาชั่วคราวตามนโยบายเรียบร้อยแล้ว",
    });
  }

  if (parsed.data.action === "reconnect_demo") {
    if (conn.mode !== "DEMO") {
      return NextResponse.json(
        {
          error: freeOfflineMode ? "EXTERNAL_OAUTH_DISABLED_IN_FREE_MODE" : "LIVE_RECONNECT_REQUIRES_OAUTH",
          freeOfflineMode,
          messageTh: freeOfflineMode
            ? "โหมดใช้งานฟรีบนเครื่องปิดการเชื่อมต่อบัญชี LIVE ภายนอก (คงข้อมูลบัญชีเดิมไว้ไม่ลบ)"
            : "บัญชีโหมด Live ต้องเชื่อมต่อผ่าน OAuth ทางการเท่านั้น",
        },
        { status: freeOfflineMode ? 403 : 400 }
      );
    }
    const isSearchOnly = conn.id === "conn_tt_search_only";
    await db.batch([
      {
        sql: `UPDATE connections SET status = ?, status_reason_th = ?, updated_at = ? WHERE id = ?`,
        params: [
          isSearchOnly ? "partial" : "active",
          isSearchOnly
            ? "เปิดสิทธิ์ค้นหาสินค้า (โหมด Demo) — ยังไม่มีสิทธิ์โพสต์อัตโนมัติ"
            : "เชื่อมต่อโหมดทดสอบ Sandbox/Demo พร้อมใช้งาน",
          ts,
          conn.id,
        ],
      },
      {
        sql: `UPDATE capability_grants
              SET status = CASE
                WHEN capability = 'ai_assist' THEN 'disconnected'
                WHEN ? = 1 AND capability NOT IN ('catalog_search', 'showcase_read', 'export_pack') THEN 'pending_approval'
                ELSE 'active'
              END,
              updated_at = ?
              WHERE connection_id = ?`,
        params: [isSearchOnly ? 1 : 0, ts, conn.id],
      },
    ]);

    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: "connection.reconnect_demo",
      resourceType: "connection",
      resourceId: conn.id,
      platform: conn.platform,
      summaryTh: `เปิดใช้งานบัญชีทดสอบ ${conn.account_display_name} อีกครั้ง`,
    });

    return NextResponse.json({
      ok: true,
      freeOfflineMode,
      messageTh: "เปิดใช้งานบัญชีทดสอบอีกครั้งแล้ว",
    });
  }

  const del = await db.run(
    `DELETE FROM permitted_snapshots WHERE workspace_id = ? AND platform = ? AND account_id = ?`,
    auth.session.workspaceId,
    conn.platform,
    conn.external_account_id
  );

  await writeAuditEvent({
    id: `aud_${randomToken(8)}`,
    workspaceId: auth.session.workspaceId,
    actorUserId: auth.session.userId,
    action: "connection.purge_snapshots",
    resourceType: "connection",
    resourceId: conn.id,
    platform: conn.platform,
    summaryTh: `ลบสำเนา snapshot ชั่วคราวจำนวน ${del.changes} รายการสำหรับ ${conn.account_display_name}`,
  });

  return NextResponse.json({
    ok: true,
    freeOfflineMode,
    deletedCount: del.changes,
    messageTh: `ลบสำเนาข้อมูลชั่วคราว ${del.changes} รายการเรียบร้อยแล้ว`,
  });
}
