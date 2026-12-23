"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Compass,
  AlertTriangle,
  Sparkles,
  Store,
  Film,
  ArrowRight,
  Clock,
  ExternalLink,
  Info,
} from "lucide-react";
import { isValidPlatform, PLATFORM_META, type PlatformId } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { AttachStatusBadge, ProductThumbnail, SourceBadge } from "@/components/source-badge";
import { formatBpsPercent, formatPriceRange, formatThbPreciseFromSatang } from "@/lib/domain/commission";
import { getSafeExternalProductUrl } from "@/lib/domain/url-resolver";

const PRESETS = [
  { id: "", label: "ทั้งหมดที่พร้อมถ่าย", desc: "สินค้าที่ปักได้และมีสต๊อกในขอบเขตปัจจุบัน" },
  { id: "demo_3s", label: "สาธิตใน 3 วินาที", desc: "มีแนวทางสาธิตเห็นผลไว + ปักตะกร้าได้ + มีสต๊อก" },
  { id: "faceless", label: "ถ่ายไม่เห็นหน้า", desc: "หมวดโต๊ะทำงาน/อุปกรณ์ถ่าย/ครัว/จัดบ้าน ที่ถ่ายเฉพาะมือได้" },
  { id: "high_commission", label: "คอมฯ ต่อชิ้นสูง", desc: "ค่าคอมมิชชันประมาณการสุทธิ ≥ ฿30 ต่อชิ้น" },
  { id: "budget_500", label: "ถ่ายได้ด้วยงบ 500 บาท", desc: "ราคาสินค้า ≤ ฿500 และพร้อมปักตะกร้า" },
  { id: "has_sample", label: "มีตัวอย่างอยู่แล้ว", desc: "รายการที่คุณทำเครื่องหมายว่ามีสินค้าตัวอย่างในคลังเก็บไอเดีย" },
];

interface ExplorePayload {
  platform: PlatformId;
  windowLabelTh: string;
  presetRuleTh: string;
  ongoingProjects: Array<{
    id: string;
    title: string;
    external_product_id: string;
    sku_id: string | null;
    stage: string;
    duration_sec: number;
    price_stale_flag: number;
    source: string;
  }>;
  urgentAlerts: Array<{
    id: string;
    product_pk: string;
    external_product_id: string;
    title: string;
    total_stock: number | null;
    attach_status: string;
    source?: string;
    imageMediaId?: string | null;
    imageUrl?: string | null;
    sourceUrl?: string | null;
    affiliateUrl?: string | null;
    canonicalUrl?: string | null;
    lastChangeAlert: { summaryTh: string; before: string; after: string } | null;
  }>;
  topProducts: Array<{
    id: string;
    external_product_id: string;
    title: string;
    shop_name: string;
    category_l1: string;
    source: string;
    min_price_satang: number | null;
    max_price_satang: number | null;
    max_commission_bps: number | null;
    max_est_commission_satang: number | null;
    total_stock: number | null;
    attach_status: string;
    demo_shot_idea: string | null;
    imageMediaId?: string | null;
    imageUrl?: string | null;
    sourceUrl?: string | null;
    affiliateUrl?: string | null;
    canonicalUrl?: string | null;
  }>;
  topShops: Array<{
    shop_id: string;
    shop_name: string;
    source: string;
    product_count: number;
    top_comm_satang: number | null;
  }>;
  topVideos: Array<{
    id: string;
    product_title: string;
    hook_version: string;
    views: number | null;
    orders: number | null;
    commission_confirmed_satang: number | null;
    report_status: string;
    source: string;
  }>;
  topCreatorsNoticeTh: string;
}

export function ExploreView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawPlatform = searchParams.get("platform") || "tiktok_shop";
  const platform: PlatformId = isValidPlatform(rawPlatform) ? rawPlatform : "tiktok_shop";
  const [preset, setPreset] = useState("");
  const [data, setData] = useState<ExplorePayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`/api/explore?platform=${platform}&preset=${encodeURIComponent(preset)}`)
      .then((r) => r.json() as Promise<ExplorePayload>)
      .then((d) => {
        if (active) setData(d);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [platform, preset]);

  const handleQuickBrief = async (productPk: string) => {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, productPk, durationSec: 30, tone: "demo" }),
    });
    const j = (await res.json()) as { studioUrl?: string };
    if (res.ok && j.studioUrl) {
      router.push(j.studioUrl);
    }
  };

  return (
    <AppShell platform={platform}>
      <div className="mx-auto max-w-[1480px] px-3 sm:px-5 py-4 space-y-5">
        {/* Header & Transparent Scope Notice */}
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-bold text-[var(--pk-text)] flex items-center gap-2">
                <Compass className="size-5 text-[var(--pk-accent)]" />
                วันนี้ถ่ายอะไรดี — {PLATFORM_META[platform].label}
              </h1>
              <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">
                {data?.windowLabelTh || "จากรายการที่คุณบันทึกและชุดข้อมูลจำลอง 7 วันล่าสุด (ไม่ตั้งชื่อว่าอันดับทั้งประเทศ)"}
              </p>
            </div>
            <Link
              href={`/${platform}/products`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3.5 py-2 text-xs font-bold text-[var(--pk-on-accent)]"
            >
              ไปหน้าค้นหาสินค้าทั้งหมด <ArrowRight className="size-4" />
            </Link>
          </div>

          {/* 5 Creator Decision Presets with explicit rule explanations */}
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.id || "all"}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer min-h-[38px] ${
                    preset === p.id
                      ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                      : "border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-[var(--pk-text-muted)] flex items-center gap-1.5">
              <Info className="size-3.5 text-[var(--pk-accent)] shrink-0" />
              {data?.presetRuleTh || PRESETS.find((x) => x.id === preset)?.desc}
            </p>
          </div>
        </div>

        {/* Ongoing Drafts & Urgent Alerts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <Clock className="size-4 text-[var(--pk-accent)]" />
                งานที่ทำค้างอยู่ ({data?.ongoingProjects.length ?? 0})
              </h2>
              <Link href={`/${platform}/saved`} className="text-xs font-semibold text-[var(--pk-accent)] hover:underline">
                ดูบอร์ดงานทั้งหมด
              </Link>
            </div>
            {loading ? (
              <div className="h-24 animate-pulse rounded-lg bg-[var(--pk-surface-subtle)]" />
            ) : data && data.ongoingProjects.length > 0 ? (
              <div className="space-y-2">
                {data.ongoingProjects.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--pk-border)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[var(--pk-text)]">{p.title}</p>
                      <p className="text-[var(--pk-text-muted)]">
                        SKU: {p.sku_id || "—"} • ขั้นตอน: {p.stage} • {p.duration_sec} วิ
                      </p>
                    </div>
                    <Link
                      href={`/${platform}/studio/${p.id}`}
                      className="rounded-md bg-[var(--pk-accent-soft)] px-3 py-1.5 font-semibold text-[var(--pk-accent)]"
                    >
                      ทำต่อใน Studio
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--pk-text-muted)] py-4">
                ยังไม่มีงานค้าง — เลือกสินค้าด้านล่างแล้วกด &quot;สร้างบรีฟ&quot; เพื่อเริ่มคลิปแรกได้ทันที
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <AlertTriangle className="size-4 text-[var(--pk-warning)]" />
              สิ่งที่ต้องแก้ด่วน (สินค้าหมด / ค่าคอมฯ เปลี่ยน)
            </h2>
            {loading ? (
              <div className="h-24 animate-pulse rounded-lg bg-[var(--pk-surface-subtle)]" />
            ) : data && data.urgentAlerts.length > 0 ? (
              <div className="space-y-2">
                {data.urgentAlerts.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-[var(--pk-warning)]/30 bg-[var(--pk-warning-soft)]/50 p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold text-[var(--pk-text)]">{a.title}</p>
                      <p className="text-[var(--pk-warning)] font-medium">
                        {a.lastChangeAlert
                          ? `${a.lastChangeAlert.summaryTh} (${a.lastChangeAlert.before} → ${a.lastChangeAlert.after})`
                          : a.total_stock === 0
                            ? "สินค้าหมดสต๊อก (0 ชิ้น)"
                            : "แนบตะกร้าไม่ได้"}
                      </p>
                    </div>
                    <Link
                      href={`/${platform}/products/${a.external_product_id}`}
                      className="rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 font-semibold text-[var(--pk-text)]"
                    >
                      ตรวจสอบ
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--pk-text-muted)] py-4">ไม่พบรายการที่ต้องแก้ไขด่วนในขณะนี้</p>
            )}
          </section>
        </div>

        {/* Top 5 Products (Permitted / Saved / Demo Scope) */}
        <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--pk-text)]">
                รายการเด่นสูงสุด 5 สินค้า (7 วัน • จากรายการที่คุณบันทึก / Demo)
              </h2>
            </div>
            <Link
              href={`/${platform}/products${preset ? `?preset=${preset}` : ""}`}
              className="text-xs font-semibold text-[var(--pk-accent)] hover:underline"
            >
              ดูทั้งหมดในตาราง &gt;
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {(data?.topProducts ?? []).map((p) => {
              const safeExternalUrl =
                getSafeExternalProductUrl(p.sourceUrl, platform) ??
                (p.source !== "DEMO" ? getSafeExternalProductUrl(p.canonicalUrl, platform) : null);
              return (
              <article
                key={p.id}
                className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-bg)]/40 p-3 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <SourceBadge source={p.source} />
                    <AttachStatusBadge status={p.attach_status} />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <ProductThumbnail
                      category={p.category_l1}
                      title={p.title}
                      imageUrl={p.imageUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <Link
                        href={`/${platform}/products/${p.external_product_id}`}
                        className="block font-bold text-xs text-[var(--pk-text)] hover:text-[var(--pk-accent)] line-clamp-2"
                      >
                        {p.title}
                      </Link>
                      <span className="text-[11px] text-[var(--pk-text-muted)]">{p.shop_name}</span>
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between text-xs pt-1 border-t border-[var(--pk-border)]">
                    <span className="tabular-nums font-semibold">
                      {formatPriceRange(p.min_price_satang, p.max_price_satang)}
                    </span>
                    <span className="tabular-nums font-bold text-[var(--pk-accent)]">
                      {formatThbPreciseFromSatang(p.max_est_commission_satang)} ({formatBpsPercent(p.max_commission_bps)})
                    </span>
                  </div>
                  {p.demo_shot_idea && (
                    <p className="text-[11px] text-[var(--pk-text-secondary)] line-clamp-2">
                      {p.demo_shot_idea}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  {safeExternalUrl && (
                    <a
                      href={safeExternalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`explore-open-product-link-${p.id}`}
                      className="w-full inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] py-1.5 text-xs font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)]"
                    >
                      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                      เปิดสินค้า
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleQuickBrief(p.id)}
                    className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                  >
                    <Sparkles className="size-3.5" /> สร้างบรีฟ
                  </button>
                </div>
              </article>
              );
            })}
          </div>
        </section>

        {/* 2-Column Side-by-Side (Top Shops & Top Videos from Permitted Scope — Mobile Responsive Single Column!) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <Store className="size-4 text-[var(--pk-accent)]" />
              ร้านค้าเด่นในชุดข้อมูลของคุณ (สูงสุด 5 ร้าน)
            </h2>
            <div className="divide-y divide-[var(--pk-border)] text-xs">
              {(data?.topShops ?? []).map((s) => (
                <div key={s.shop_id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-[var(--pk-text)]">{s.shop_name}</span>
                    <span className="ml-2 text-[var(--pk-text-muted)]">{s.product_count} สินค้า</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <SourceBadge source={s.source} />
                    <span className="tabular-nums font-bold text-[var(--pk-accent)]">
                      สูงสุด {formatThbPreciseFromSatang(s.top_comm_satang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <Film className="size-4 text-[var(--pk-accent)]" />
              คลิปของคุณในช่วง 7 วัน (จากรายการที่คุณบันทึก / Demo)
            </h2>
            <div className="divide-y divide-[var(--pk-border)] text-xs">
              {(data?.topVideos ?? []).map((v) => (
                <div key={v.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[var(--pk-text)] truncate">{v.product_title}</p>
                    <p className="text-[var(--pk-text-muted)] truncate">{v.hook_version}</p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-bold">
                      {v.views !== null ? `${v.views.toLocaleString("th-TH")} วิว` : "รอรายงาน"}
                    </div>
                    <div className="text-[11px] text-[var(--pk-accent)]">
                      {v.commission_confirmed_satang !== null
                        ? `ยืนยัน ${formatThbPreciseFromSatang(v.commission_confirmed_satang)}`
                        : v.report_status}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {data?.topCreatorsNoticeTh && (
              <p className="rounded-lg bg-[var(--pk-surface-subtle)] p-2.5 text-[11px] text-[var(--pk-text-muted)]">
                {data.topCreatorsNoticeTh}
              </p>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
