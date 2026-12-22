import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  revokeSessionToken,
  SESSION_COOKIE_NAME,
} from "@/server/auth/session";

export async function POST() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    await revokeSessionToken(rawToken);
  }
  const response = NextResponse.json({ ok: true, messageTh: "ออกจากระบบแล้ว" });
  clearSessionCookie(response);
  return response;
}
