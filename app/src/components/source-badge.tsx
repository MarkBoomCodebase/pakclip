"use client";

import React from "react";
import {
  CheckCircle2,
  XCircle,
  HelpCircle,
  Fan,
  Camera,
  UtensilsCrossed,
  Luggage,
  Home,
  Package,
} from "lucide-react";
import type { PlatformId } from "@/lib/config";

export function SourceBadge({ source }: { source: string }) {
  const upper = source.toUpperCase();
  if (upper === "DEMO") {
    return (
      <span
        data-testid="source-badge-demo"
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-demo-bg)] text-[var(--pk-demo-text)] border border-current/20"
        title="ข้อมูลสมมติสำหรับทดสอบระบบในเครื่อง ไม่ใช่ข้อมูลตลาดจริง"
      >
        DEMO • จำลอง
      </span>
    );
  }
  if (upper === "MANUAL_IMPORT" || upper === "MANUAL_ENTRY") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-info-soft)] text-[var(--pk-info)] border border-current/20">
        ไฟล์ของฉัน
      </span>
    );
  }
  if (upper === "SANDBOX") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-warning-soft)] text-[var(--pk-warning)] border border-current/20">
        SANDBOX
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-success-soft)] text-[var(--pk-success)] border border-current/20">
      LIVE API
    </span>
  );
}

export function PlatformBadge({ platform }: { platform: PlatformId }) {
  if (platform === "tiktok_shop") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-tiktok-bg)] text-[var(--pk-tiktok-fg)]">
        <span className="size-1.5 rounded-full bg-[#2DD4BF]" aria-hidden="true" />
        TikTok Shop
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-shopee-soft)] text-[var(--pk-shopee-text)] border border-current/20">
      <span className="size-1.5 rounded-full bg-[var(--pk-shopee-bg)]" aria-hidden="true" />
      Shopee
    </span>
  );
}

export function AttachStatusBadge({ status }: { status: string }) {
  if (status === "yes") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium bg-[var(--pk-success-soft)] text-[var(--pk-success)]">
        <CheckCircle2 className="size-3.5" aria-hidden="true" />
        ปักได้
      </span>
    );
  }
  if (status === "no") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]">
        <XCircle className="size-3.5" aria-hidden="true" />
        ปักไม่ได้
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]">
      <HelpCircle className="size-3.5" aria-hidden="true" />
      รอตรวจสิทธิ์
    </span>
  );
}

export function ProductThumbnail({
  category,
  title,
  size = "md",
}: {
  category: string;
  title: string;
  size?: "sm" | "md" | "lg";
}) {
  const isFan = /พัดลม/.test(title);
  const dims =
    size === "sm"
      ? "size-10 rounded-md"
      : size === "lg"
        ? "w-full aspect-square max-w-[240px] rounded-xl"
        : "size-12 rounded-lg";
  const iconSize = size === "lg" ? "size-12" : size === "sm" ? "size-4" : "size-5";

  const Icon = isFan
    ? Fan
    : category.includes("ถ่ายคลิป")
      ? Camera
      : category.includes("ครัว")
        ? UtensilsCrossed
        : category.includes("เดินทาง")
          ? Luggage
          : category.includes("จัดบ้าน")
            ? Home
            : Package;

  return (
    <div
      role="img"
      className={`${dims} shrink-0 flex flex-col items-center justify-center bg-[var(--pk-surface-subtle)] border border-[var(--pk-border)] text-[var(--pk-accent)] relative overflow-hidden`}
      aria-label={`ภาพประกอบหมวด ${category}: ${title}`}
    >
      <Icon className={iconSize} aria-hidden="true" />
      {size === "lg" && (
        <span className="mt-2 px-2 text-center text-xs font-medium text-[var(--pk-text-muted)]">
          ภาพจำลอง • ใช้ภาพที่มีสิทธิ์จริงเมื่อถ่าย
        </span>
      )}
    </div>
  );
}
