"use client";

import React, { useState } from "react";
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
  FileSpreadsheet,
  Image as ImageIcon,
  Link2,
  PenLine,
  FlaskConical,
  HardDrive,
} from "lucide-react";
import type { PlatformId } from "@/lib/config";

export type SourceMethodBadgeKind =
  | "file"
  | "screenshot"
  | "link"
  | "manual"
  | "demo"
  | "sandbox"
  | "local";

export function resolveSourceBadgeMeta(
  source: string,
  importMethod?: string | null
): {
  kind: SourceMethodBadgeKind;
  labelTh: string;
  titleTh: string;
  testId?: string;
} {
  const upper = (source || "").toUpperCase();
  const method = (importMethod || "").toLowerCase();

  if (upper === "DEMO") {
    return {
      kind: "demo",
      labelTh: "จำลอง (DEMO)",
      titleTh: "ข้อมูลสมมติสำหรับทดสอบระบบในเครื่อง ไม่ใช่ข้อมูลตลาดจริง",
      testId: "source-badge-demo",
    };
  }

  if (upper === "SANDBOX") {
    return {
      kind: "sandbox",
      labelTh: "จำลอง (SANDBOX)",
      titleTh: "ข้อมูลทดสอบในสภาพแวดล้อมจำลอง ไม่ใช่ข้อมูลตลาดจริง",
    };
  }

  if (method === "file" || method === "csv" || method === "tsv" || method === "xlsx" || method === "table") {
    return {
      kind: "file",
      labelTh: "ไฟล์",
      titleTh: "ข้อมูลที่ผู้ใช้นำเข้าจากไฟล์ CSV/TSV/XLSX หรือวางตารางบนเครื่อง",
      testId: "source-badge-file",
    };
  }

  if (method === "screenshot" || method === "ocr") {
    return {
      kind: "screenshot",
      labelTh: "รูปแคป",
      titleTh: "ข้อมูลที่อ่านจากรูปแคปหน้าจอบนอุปกรณ์และผู้ใช้ตรวจสอบยืนยันแล้ว",
      testId: "source-badge-screenshot",
    };
  }

  if (method === "link" || method === "url") {
    return {
      kind: "link",
      labelTh: "ลิงก์",
      titleTh: "ข้อมูลที่ผู้ใช้เพิ่มจากลิงก์หรือรหัสสินค้า (ไม่ได้ดึงค่าสดจากแพลตฟอร์ม)",
      testId: "source-badge-link",
    };
  }

  if (method === "manual" || upper === "MANUAL_ENTRY") {
    return {
      kind: "manual",
      labelTh: "กรอกเอง",
      titleTh: "ข้อมูลที่ผู้ใช้กรอกและยืนยันด้วยตนเองในเครื่อง",
      testId: "source-badge-manual",
    };
  }

  if (upper === "MANUAL_IMPORT") {
    return {
      kind: "file",
      labelTh: "ไฟล์",
      titleTh: "ข้อมูลที่ผู้ใช้นำเข้าเองในโหมดฟรีบนเครื่อง",
      testId: "source-badge-file",
    };
  }

  // Strictly NEVER fall back to "LIVE" or "LIVE API" for unknown sources (Spec §07)
  return {
    kind: "local",
    labelTh: "ข้อมูลในเครื่อง",
    titleTh: "ข้อมูลที่จัดเก็บในฐานข้อมูลบนเครื่อง ไม่ใช่การเชื่อมต่อสดจากแพลตฟอร์ม",
  };
}

export function SourceBadge({
  source,
  importMethod,
}: {
  source: string;
  importMethod?: string | null;
}) {
  const meta = resolveSourceBadgeMeta(source, importMethod);

  if (meta.kind === "demo") {
    return (
      <span
        data-testid={meta.testId}
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-demo-bg)] text-[var(--pk-demo-text)] border border-current/20"
        title={meta.titleTh}
      >
        <FlaskConical className="size-3 shrink-0" aria-hidden="true" />
        {meta.labelTh}
      </span>
    );
  }

  if (meta.kind === "sandbox") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-warning-soft)] text-[var(--pk-warning)] border border-current/20"
        title={meta.titleTh}
      >
        <FlaskConical className="size-3 shrink-0" aria-hidden="true" />
        {meta.labelTh}
      </span>
    );
  }

  if (meta.kind === "file") {
    return (
      <span
        data-testid={meta.testId}
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-info-soft)] text-[var(--pk-info)] border border-current/20"
        title={meta.titleTh}
      >
        <FileSpreadsheet className="size-3 shrink-0" aria-hidden="true" />
        {meta.labelTh}
      </span>
    );
  }

  if (meta.kind === "screenshot") {
    return (
      <span
        data-testid={meta.testId}
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-accent-soft)] text-[var(--pk-accent)] border border-current/20"
        title={meta.titleTh}
      >
        <ImageIcon className="size-3 shrink-0" aria-hidden="true" />
        {meta.labelTh}
      </span>
    );
  }

  if (meta.kind === "link") {
    return (
      <span
        data-testid={meta.testId}
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-info-soft)] text-[var(--pk-info)] border border-current/20"
        title={meta.titleTh}
      >
        <Link2 className="size-3 shrink-0" aria-hidden="true" />
        {meta.labelTh}
      </span>
    );
  }

  if (meta.kind === "manual") {
    return (
      <span
        data-testid={meta.testId}
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)] border border-[var(--pk-border)]"
        title={meta.titleTh}
      >
        <PenLine className="size-3 shrink-0" aria-hidden="true" />
        {meta.labelTh}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)] border border-[var(--pk-border)]"
      title={meta.titleTh}
    >
      <HardDrive className="size-3 shrink-0" aria-hidden="true" />
      {meta.labelTh}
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

export function AttachStatusBadge({
  status,
  compact = false,
}: {
  status: string;
  compact?: boolean;
}) {
  if (status === "yes") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium bg-[var(--pk-success-soft)] text-[var(--pk-success)] whitespace-nowrap"
        title="สถานะตามที่ผู้ใช้บันทึกไว้ กรุณาตรวจสิทธิ์แนบตะกร้าจริงในแอปก่อนโพสต์"
      >
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
        {compact ? "ระบุว่าปักได้" : "ผู้ใช้ระบุว่าปักได้"}
      </span>
    );
  }
  if (status === "no") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium bg-[var(--pk-danger-soft)] text-[var(--pk-danger)] whitespace-nowrap"
        title="สินค้านี้ถูกระบุว่าไม่สามารถแนบตะกร้าได้"
      >
        <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
        ปักไม่ได้
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium bg-[var(--pk-warning-soft)] text-[var(--pk-warning)] whitespace-nowrap"
      title="ยังไม่ได้ยืนยันสิทธิ์แนบตะกร้า ต้องตรวจสอบในแอปปลายทาง แต่ยังสร้างบรีฟคลิปได้"
    >
      <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
      รอตรวจในแอป
    </span>
  );
}

export function ProductThumbnail({
  category,
  title,
  size = "md",
  imageUrl,
}: {
  category: string;
  title: string;
  size?: "sm" | "md" | "lg";
  imageUrl?: string | null;
}) {
  // Store failed URL string so changing `imageUrl` resets fallback automatically without useEffect
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  // Strictly allow ONLY local authenticated product image endpoints (ZERO external hotlinking!)
  const safeLocalImageUrl =
    typeof imageUrl === "string" && imageUrl.startsWith("/api/products/images/")
      ? imageUrl
      : null;

  const isFan = /พัดลม/.test(title);
  const dims =
    size === "sm"
      ? "size-10 rounded-md"
      : size === "lg"
        ? "w-full aspect-square max-w-[240px] rounded-xl"
        : "size-12 rounded-lg";
  const iconSize = size === "lg" ? "size-12" : size === "sm" ? "size-4" : "size-5";

  if (safeLocalImageUrl && failedUrl !== safeLocalImageUrl) {
    return (
      <div
        className={`${dims} shrink-0 flex items-center justify-center bg-[var(--pk-surface-subtle)] border border-[var(--pk-border)] relative overflow-hidden`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={safeLocalImageUrl}
          alt={title}
          loading="lazy"
          onError={() => setFailedUrl(safeLocalImageUrl)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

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
          ไอคอนหมวดสำรอง • ใช้ภาพที่มีสิทธิ์จริงเมื่อถ่าย
        </span>
      )}
    </div>
  );
}
