"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Compass,
  Search,
  Bookmark,
  Calendar,
  BarChart3,
  Plug,
  Gauge,
  Sun,
  Moon,
  Monitor,
  WifiOff,
  UserCircle2,
  ShieldAlert,
} from "lucide-react";
import { APP_CONFIG, type PlatformId } from "@/lib/config";
import { useThemeMode } from "@/components/theme-provider";

interface SessionInfo {
  userId: string;
  email: string;
  displayName: string;
  workspaceId: string;
  workspaceName: string;
  role: string;
}

export function AppShell({
  platform,
  children,
}: {
  platform: PlatformId;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { mode, cycleMode } = useThemeMode();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const offline = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("online", onStoreChange);
      window.addEventListener("offline", onStoreChange);
      return () => {
        window.removeEventListener("online", onStoreChange);
        window.removeEventListener("offline", onStoreChange);
      };
    },
    () => !navigator.onLine,
    () => false
  );

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session")
      .then((r) => r.json() as Promise<{ authenticated?: boolean; session?: SessionInfo | null }>)
      .then((d) => {
        if (active && d.authenticated && d.session) {
          setSession(d.session);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const handlePlatformSwitch = (nextPlatform: PlatformId) => {
    if (nextPlatform === platform) return;
    if (pathname.startsWith("/tiktok_shop/")) {
      const rest = pathname.replace(/^\/tiktok_shop\//, "");
      // If on product detail / studio / publish, switch to products list of target platform to prevent cross-platform ID bleed!
      if (rest.startsWith("products/") || rest.startsWith("studio/") || rest.startsWith("publish/")) {
        router.push(`/${nextPlatform}/products`);
      } else {
        router.push(`/${nextPlatform}/${rest}`);
      }
    } else if (pathname.startsWith("/shopee/")) {
      const rest = pathname.replace(/^\/shopee\//, "");
      if (rest.startsWith("products/") || rest.startsWith("studio/") || rest.startsWith("publish/")) {
        router.push(`/${nextPlatform}/products`);
      } else {
        router.push(`/${nextPlatform}/${rest}`);
      }
    } else if (pathname === "/explore") {
      router.push(`/explore?platform=${nextPlatform}`);
    } else {
      router.push(`/${nextPlatform}/products`);
    }
  };

  const navItems = [
    { href: `/explore?platform=${platform}`, match: "/explore", label: "สำรวจ", icon: Compass },
    { href: `/${platform}/products`, match: `/${platform}/products`, label: "ค้นหาสินค้า", icon: Search },
    { href: `/${platform}/saved`, match: `/${platform}/saved`, label: "เก็บไอเดีย", icon: Bookmark },
    { href: `/${platform}/calendar`, match: `/${platform}/calendar`, label: "ปฏิทิน", icon: Calendar },
    { href: `/${platform}/results`, match: `/${platform}/results`, label: "ผลงาน", icon: BarChart3 },
    { href: "/settings/connections", match: "/settings/connections", label: "เชื่อมต่อ", icon: Plug },
    { href: "/settings/usage", match: "/settings/usage", label: "โควตา", icon: Gauge },
  ];

  const ThemeIcon = mode === "dark" ? Moon : mode === "system" ? Monitor : Sun;
  const themeLabel =
    mode === "dark" ? "โหมดมืด" : mode === "system" ? "ตามระบบ" : "โหมดสว่าง";

  return (
    <div className="min-h-screen flex flex-col bg-[var(--pk-bg)] text-[var(--pk-text)]">
      {/* Sticky Top Header ~60px */}
      <header className="sticky top-0 z-40 h-[60px] w-full border-b border-[var(--pk-border)] bg-[var(--pk-surface)]/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-[1680px] items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left: Brand + Platform Switcher */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <Link
              href={`/${platform}/products`}
              className="flex items-center gap-2 shrink-0 rounded-md focus-visible:outline-2"
            >
              <span
                className="flex size-8 items-center justify-center rounded-lg bg-[var(--pk-accent)] text-[var(--pk-on-accent)] font-bold text-sm shadow-xs"
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <path d="M9 4h6l1 6 3 2v2H5v-2l3-2 1-6Z" strokeLinejoin="round" />
                  <path d="M12 14v7" strokeLinecap="round" />
                </svg>
              </span>
              <div className="leading-tight">
                <span className="block text-sm font-bold tracking-tight text-[var(--pk-text)]">
                  {APP_CONFIG.brandTh}
                </span>
                <span className="hidden sm:block text-[10px] font-medium text-[var(--pk-text-muted)]">
                  {APP_CONFIG.brandEn} • TH
                </span>
              </div>
            </Link>

            {/* Strict Platform Switcher — always visible */}
            <div
              role="group"
              aria-label="สลับแพลตฟอร์ม"
              className="inline-flex items-center rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-0.5 shrink-0"
            >
              <button
                type="button"
                data-testid="switch-platform-tiktok"
                onClick={() => handlePlatformSwitch("tiktok_shop")}
                aria-pressed={platform === "tiktok_shop"}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors min-h-[32px] cursor-pointer ${
                  platform === "tiktok_shop"
                    ? "bg-[var(--pk-tiktok-bg)] text-[var(--pk-tiktok-fg)] shadow-xs"
                    : "text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)]"
                }`}
              >
                TikTok Shop
              </button>
              <button
                type="button"
                data-testid="switch-platform-shopee"
                onClick={() => handlePlatformSwitch("shopee")}
                aria-pressed={platform === "shopee"}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors min-h-[32px] cursor-pointer ${
                  platform === "shopee"
                    ? "bg-[var(--pk-shopee-bg)] text-[var(--pk-shopee-fg)] shadow-xs"
                    : "text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)]"
                }`}
              >
                Shopee
              </button>
            </div>
          </div>

          {/* Center: Desktop Navigation */}
          <nav aria-label="เมนูหลัก" className="hidden lg:flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                pathname === item.match ||
                (item.match !== "/explore" && pathname.startsWith(item.match));
              return (
                <Link
                  key={item.match}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
                      : "text-[var(--pk-text-secondary)] hover:bg-[var(--pk-surface-subtle)] hover:text-[var(--pk-text)]"
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right: Account + Theme Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              href="/login"
              data-testid="account-switcher-link"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)] max-w-[200px]"
              title={session ? `${session.workspaceName} (${session.email})` : "เข้าสู่ระบบ / สลับ Workspace"}
            >
              <UserCircle2 className="size-4 shrink-0 text-[var(--pk-accent)]" aria-hidden="true" />
              <span className="truncate">
                {session ? session.workspaceName : "เข้าสู่ระบบ"}
              </span>
            </Link>

            <button
              type="button"
              onClick={cycleMode}
              data-testid="theme-toggle-btn"
              aria-label={`เปลี่ยนธีม (ปัจจุบัน: ${themeLabel})`}
              title={`ธีม: ${themeLabel} (คลิกเพื่อสลับ)`}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 min-h-[36px] min-w-[36px] text-xs font-medium text-[var(--pk-text-secondary)] hover:bg-[var(--pk-surface-subtle)] cursor-pointer"
            >
              <ThemeIcon className="size-4" aria-hidden="true" />
              <span className="hidden xl:inline">{themeLabel}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Offline Warning Banner */}
      {offline && (
        <div
          role="alert"
          className="flex items-center justify-center gap-2 bg-[var(--pk-danger-soft)] px-4 py-2 text-xs font-semibold text-[var(--pk-danger)] border-b border-[var(--pk-border)]"
        >
          <WifiOff className="size-4" aria-hidden="true" />
          ขณะนี้ออฟไลน์ — การบันทึกและส่งออกที่ต้องเชื่อมต่อเซิร์ฟเวอร์อาจไม่สำเร็จจนกว่าเครือข่ายจะกลับมา
        </div>
      )}

      {/* Strict Isolation Notice Strip */}
      <div className="border-b border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/70 px-3 sm:px-5 py-1 text-[11px] text-[var(--pk-text-muted)]">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="size-3.5 text-[var(--pk-accent)] shrink-0" aria-hidden="true" />
            พื้นที่แยกแพลตฟอร์ม:{" "}
            <strong className="text-[var(--pk-text)]">
              {platform === "tiktok_shop" ? "TikTok Shop ประเทศไทย" : "Shopee ประเทศไทย"}
            </strong>{" "}
            • ไม่ผสมข้อมูลข้ามค่าย • หน่วยเงินบาท (THB) • เวลา Asia/Bangkok
          </span>
          <span className="hidden md:inline">
            โหมดทดสอบในเครื่อง (ปิดการโพสต์จริงภายนอก)
          </span>
        </div>
      </div>

      {/* Main Content Area (padded bottom for mobile bottom bar) */}
      <main className="flex-1 w-full pb-20 lg:pb-6">{children}</main>

      {/* Mobile Bottom Navigation Bar (>=44px touch targets) */}
      <nav
        aria-label="เมนูมือถือ"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-[var(--pk-border)] bg-[var(--pk-surface)]/95 backdrop-blur lg:hidden"
      >
        <div className="grid grid-cols-5">
          {[
            { href: `/explore?platform=${platform}`, match: "/explore", label: "สำรวจ", icon: Compass },
            { href: `/${platform}/products`, match: `/${platform}/products`, label: "สินค้า", icon: Search },
            { href: `/${platform}/saved`, match: `/${platform}/saved`, label: "เก็บไว้", icon: Bookmark },
            { href: `/${platform}/results`, match: `/${platform}/results`, label: "ผลงาน", icon: BarChart3 },
            { href: "/settings/connections", match: "/settings", label: "ตั้งค่า", icon: Plug },
          ].map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.match ||
              (item.match !== "/explore" && pathname.startsWith(item.match));
            return (
              <Link
                key={item.match}
                href={item.href}
                className={`flex flex-col items-center justify-center min-h-[52px] gap-0.5 text-[11px] font-semibold ${
                  isActive ? "text-[var(--pk-accent)]" : "text-[var(--pk-text-muted)]"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
