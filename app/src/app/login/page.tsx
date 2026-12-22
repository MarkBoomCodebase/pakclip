"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Lock, LogOut, ShieldCheck, Users } from "lucide-react";
import { APP_CONFIG } from "@/lib/config";

interface SessionPayload {
  authenticated: boolean;
  session: {
    userId: string;
    email: string;
    displayName: string;
    workspaceId: string;
    workspaceName: string;
    role: string;
  } | null;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("creator@pakclip.local");
  const [password, setPassword] = useState("pakclip-demo-2026");
  const [current, setCurrent] = useState<SessionPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/session")
      .then((r) => r.json() as Promise<SessionPayload>)
      .then((d) => setCurrent(d))
      .catch(() => {});
  }, []);

  const submitLogin = async (targetEmail: string, targetPassword: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = (await res.json()) as { messageTh?: string };
      if (!res.ok) {
        setError(data.messageTh || "เข้าสู่ระบบไม่สำเร็จ");
        return;
      }
      router.push("/tiktok_shop/products");
      router.refresh();
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    await fetch("/api/auth/logout", { method: "POST" });
    setCurrent({ authenticated: false, session: null });
    setLoading(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--pk-bg)] p-4">
      <div className="w-full max-w-md rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex size-10 items-center justify-center rounded-lg bg-[var(--pk-accent)] text-[var(--pk-on-accent)] font-bold">
            ป
          </div>
          <div>
            <h1 className="text-lg font-bold text-[var(--pk-text)]">
              {APP_CONFIG.brandTh} ({APP_CONFIG.brandEn})
            </h1>
            <p className="text-xs text-[var(--pk-text-muted)]">
              จัดการบัญชีผู้ใช้และการแยก Workspace ปลอดภัย (HttpOnly Session)
            </p>
          </div>
        </div>

        {current?.authenticated && current.session && (
          <div className="mb-5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--pk-success)]">
                <ShieldCheck className="size-4" /> กำลังใช้งานอยู่
              </span>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loading}
                className="inline-flex items-center gap-1 text-[var(--pk-danger)] font-semibold hover:underline cursor-pointer"
              >
                <LogOut className="size-3.5" /> ออกจากระบบ
              </button>
            </div>
            <p className="mt-1.5 font-semibold text-[var(--pk-text)]">{current.session.displayName}</p>
            <p className="text-[var(--pk-text-muted)]">
              {current.session.email} • {current.session.workspaceName} ({current.session.role})
            </p>
            <Link
              href="/tiktok_shop/products"
              className="mt-2.5 inline-flex items-center justify-center rounded-md bg-[var(--pk-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)]"
            >
              กลับไปหน้าค้นหาสินค้า
            </Link>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitLogin(email, password);
          }}
          className="space-y-3"
        >
          <div>
            <label htmlFor="login-email" className="block text-xs font-semibold text-[var(--pk-text)] mb-1">
              อีเมล
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-sm text-[var(--pk-text)]"
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-xs font-semibold text-[var(--pk-text)] mb-1">
              รหัสผ่าน
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-sm text-[var(--pk-text)]"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-[var(--pk-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--pk-danger)]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-2.5 text-sm font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
          >
            <Lock className="size-4" />
            {loading ? "กำลังตรวจสอบ..." : "เข้าสู่ระบบ"}
          </button>
        </form>

        <div className="mt-5 border-t border-[var(--pk-border)] pt-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--pk-text-secondary)]">
            <Users className="size-4 text-[var(--pk-accent)]" />
            สลับบัญชีทดสอบแยก Workspace (สำหรับ QA ความปลอดภัย)
          </p>
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => submitLogin("creator@pakclip.local", "pakclip-demo-2026")}
              className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-2 text-left text-xs hover:border-[var(--pk-accent)] cursor-pointer"
            >
              <span className="block font-semibold text-[var(--pk-text)]">Workspace A — มายด์ ครีเอเตอร์ (บัญชีหลัก)</span>
              <span className="text-[var(--pk-text-muted)]">creator@pakclip.local • มีชุดสินค้า Demo ครบทั้ง 2 ค่าย</span>
            </button>
            <button
              type="button"
              onClick={() => submitLogin("agency-b@pakclip.local", "pakclip-demo-b")}
              className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-2 text-left text-xs hover:border-[var(--pk-accent)] cursor-pointer"
            >
              <span className="block font-semibold text-[var(--pk-text)]">Workspace B — ทีมทดสอบแยกสิทธิ์</span>
              <span className="text-[var(--pk-text-muted)]">agency-b@pakclip.local • ห้ามเข้าถึงงานหรือไฟล์ของ A</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
