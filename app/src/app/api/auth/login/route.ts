import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  authenticateWithPassword,
  createSessionForUser,
} from "@/server/auth/session";
import { writeAuditEvent } from "@/server/db/client";
import { randomToken } from "@/server/crypto";

const loginSchema = z.object({
  email: z.string().email("รูปแบบอีเมลไม่ถูกต้อง"),
  password: z.string().min(4, "กรุณากรอกรหัสผ่าน"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", messageTh: parsed.error.issues[0]?.message || "ข้อมูลไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    const auth = await authenticateWithPassword(parsed.data.email, parsed.data.password);
    if (!auth.ok || !auth.user) {
      return NextResponse.json(
        { error: "INVALID_CREDENTIALS", messageTh: auth.errorTh || "เข้าสู่ระบบไม่สำเร็จ" },
        { status: 401 }
      );
    }

    const sess = await createSessionForUser(auth.user.id, auth.user.workspaceId);
    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.user.workspaceId,
      actorUserId: auth.user.id,
      action: "auth.login",
      resourceType: "session",
      resourceId: sess.sessionId,
      summaryTh: `เข้าสู่ระบบด้วยบัญชี ${auth.user.email}`,
    });

    const response = NextResponse.json({
      ok: true,
      user: {
        id: auth.user.id,
        email: auth.user.email,
        displayName: auth.user.displayName,
        workspaceId: auth.user.workspaceId,
        role: auth.user.role,
      },
    });
    attachSessionCookie(response, sess.rawToken, sess.expiresAt);
    return response;
  } catch {
    return NextResponse.json(
      { error: "INTERNAL_ERROR", messageTh: "ไม่สามารถเข้าสู่ระบบได้ในขณะนี้" },
      { status: 500 }
    );
  }
}
