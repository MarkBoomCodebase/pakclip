import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { randomToken, sha256Hex, verifyPassword } from "@/server/crypto";
import { ensureSeeded } from "@/server/db/seed";

export const SESSION_COOKIE_NAME = "pakclip_session";
export const LOGOUT_FLAG_COOKIE = "pakclip_logged_out";

export interface AuthSession {
  sessionId: string;
  userId: string;
  email: string;
  displayName: string;
  workspaceId: string;
  workspaceName: string;
  role: "owner" | "admin" | "creator" | "viewer";
}

export async function createSessionForUser(
  userId: string,
  workspaceId: string
): Promise<{ rawToken: string; expiresAt: string; sessionId: string }> {
  const db = await getDb();
  const rawToken = randomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const sessionId = `sess_${randomToken(12)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  await db.run(
    `INSERT INTO sessions (id, user_id, workspace_id, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    sessionId,
    userId,
    workspaceId,
    tokenHash,
    expiresAt,
    now.toISOString()
  );

  await recordUsage(workspaceId, { rowsWritten: 1 });
  return { rawToken, expiresAt, sessionId };
}

export async function authenticateWithPassword(
  email: string,
  password: string
): Promise<{
  ok: boolean;
  errorTh?: string;
  user?: { id: string; email: string; displayName: string; workspaceId: string; role: string };
}> {
  await ensureSeeded();
  const db = await getDb();
  const user = await db.get<{
    id: string;
    email: string;
    display_name: string;
    password_hash: string;
  }>(`SELECT id, email, display_name, password_hash FROM users WHERE LOWER(email) = LOWER(?)`, email.trim());

  if (!user || !verifyPassword(password, user.password_hash)) {
    return { ok: false, errorTh: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" };
  }

  const membership = await db.get<{ workspace_id: string; role: string }>(
    `SELECT workspace_id, role FROM memberships WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`,
    user.id
  );

  if (!membership) {
    return { ok: false, errorTh: "ไม่พบ Workspace ของผู้ใช้นี้" };
  }

  return {
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      workspaceId: membership.workspace_id,
      role: membership.role,
    },
  };
}

export async function getSessionByRawToken(rawToken: string | undefined | null): Promise<AuthSession | null> {
  if (!rawToken) return null;
  await ensureSeeded();
  const db = await getDb();
  const tokenHash = sha256Hex(rawToken);
  const row = await db.get<{
    session_id: string;
    user_id: string;
    workspace_id: string;
    expires_at: string;
    revoked_at: string | null;
    email: string;
    display_name: string;
    workspace_name: string;
    role: "owner" | "admin" | "creator" | "viewer";
  }>(
    `SELECT s.id AS session_id, s.user_id, s.workspace_id, s.expires_at, s.revoked_at,
            u.email, u.display_name, w.name AS workspace_name, m.role
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     JOIN workspaces w ON w.id = s.workspace_id
     JOIN memberships m ON m.workspace_id = s.workspace_id AND m.user_id = s.user_id
     WHERE s.token_hash = ?`,
    tokenHash
  );

  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;

  return {
    sessionId: row.session_id,
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    role: row.role,
  };
}

export async function getDefaultLocalDemoSession(): Promise<AuthSession | null> {
  if (process.env.PAKCLIP_LOCAL_SINGLE_USER_AUTO_LOGIN === "false") {
    return null;
  }
  await ensureSeeded();
  const db = await getDb();
  const row = await db.get<{
    user_id: string;
    email: string;
    display_name: string;
    workspace_id: string;
    workspace_name: string;
    role: "owner" | "admin" | "creator" | "viewer";
  }>(
    `SELECT u.id AS user_id, u.email, u.display_name, w.id AS workspace_id, w.name AS workspace_name, m.role
     FROM users u
     JOIN memberships m ON m.user_id = u.id
     JOIN workspaces w ON w.id = m.workspace_id
     WHERE w.id = 'ws_demo_a'
     LIMIT 1`
  );

  if (!row) return null;
  return {
    sessionId: "local_single_user_default",
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    role: row.role,
  };
}

export async function getCurrentSession(): Promise<AuthSession | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    return getSessionByRawToken(rawToken);
  }
  const loggedOut = cookieStore.get(LOGOUT_FLAG_COOKIE)?.value;
  if (loggedOut === "1") {
    return null;
  }
  return getDefaultLocalDemoSession();
}

export async function requireAuth(): Promise<
  { ok: true; session: AuthSession } | { ok: false; response: NextResponse }
> {
  const session = await getCurrentSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "UNAUTHORIZED", messageTh: "กรุณาเข้าสู่ระบบก่อนใช้งานส่วนนี้" },
        { status: 401 }
      ),
    };
  }
  await recordUsage(session.workspaceId, { apiRequests: 1 });
  return { ok: true, session };
}

export function assertWorkspaceOwnership(
  session: AuthSession,
  resourceWorkspaceId: string | null | undefined
): NextResponse | null {
  if (!resourceWorkspaceId || resourceWorkspaceId !== session.workspaceId) {
    return NextResponse.json(
      {
        error: "FORBIDDEN_WORKSPACE",
        messageTh: "ไม่มีสิทธิ์เข้าถึงข้อมูลของ Workspace อื่น",
      },
      { status: 403 }
    );
  }
  return null;
}

export async function revokeSessionToken(rawToken: string): Promise<void> {
  const db = await getDb();
  const tokenHash = sha256Hex(rawToken);
  await db.run(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`, nowIso(), tokenHash);
}

export function attachSessionCookie(response: NextResponse, rawToken: string, expiresAt: string): void {
  response.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_APP_URL?.startsWith("http://localhost") && !process.env.NEXT_PUBLIC_APP_URL?.startsWith("http://127.0.0.1"),
    path: "/",
    expires: new Date(expiresAt),
  });
  response.cookies.delete(LOGOUT_FLAG_COOKIE);
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.set(LOGOUT_FLAG_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
}
