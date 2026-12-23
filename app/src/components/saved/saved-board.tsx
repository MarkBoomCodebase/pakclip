"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FolderPlus,
  Bookmark,
  AlertTriangle,
  Sparkles,
  Trash2,
  PackageCheck,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  X,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { AttachStatusBadge, ProductThumbnail, SourceBadge } from "@/components/source-badge";
import { getSafeExternalProductUrl } from "@/lib/domain/url-resolver";
import {
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
} from "@/lib/domain/commission";

const STAGES = [
  { key: "interested", label: "สนใจ" },
  { key: "waiting_sample", label: "รอตัวอย่าง" },
  { key: "ready_to_shoot", label: "พร้อมถ่าย" },
  { key: "editing", label: "กำลังตัดต่อ" },
  { key: "pending_review", label: "รอตรวจ" },
  { key: "published", label: "โพสต์แล้ว" },
] as const;

interface SavedItemDto {
  id: string;
  collectionId: string;
  productPk: string;
  variantId?: string | null;
  skuId?: string | null;
  stage: string;
  tags: string[];
  notes: string;
  hasSample: boolean;
  externalProductId: string;
  title: string;
  shopName: string;
  categoryL1?: string;
  source: string;
  importMethod?: string | null;
  imageMediaId?: string | null;
  imageUrl?: string | null;
  sourceUrl?: string | null;
  affiliateUrl?: string | null;
  canonicalUrl?: string | null;
  minPriceSatang: number | null;
  maxCommissionBps: number | null;
  maxEstCommissionSatang: number | null;
  totalStock: number | null;
  attachStatus: string;
  lastChangeAlert: { changedAt: string; before: string; after: string; summaryTh: string } | null;
}

interface CollectionDto {
  id: string;
  name: string;
  description: string;
}

interface ActionAlert {
  messageTh: string;
  retry?: () => void;
}

function buildProductDetailHref(platform: PlatformId, item: SavedItemDto): string {
  const base = `/${platform}/products/${encodeURIComponent(item.productPk)}`;
  return item.variantId ? `${base}?variantId=${encodeURIComponent(item.variantId)}` : base;
}

export function SavedBoard({ platform }: { platform: PlatformId }) {
  const router = useRouter();
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [items, setItems] = useState<SavedItemDto[]>([]);
  const [activeColId, setActiveColId] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newFolderName, setNewFolderName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorAlert, setErrorAlert] = useState<ActionAlert | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/saved?platform=${platform}`);
      const json = (await res.json().catch(() => ({}))) as {
        collections?: CollectionDto[];
        items?: SavedItemDto[];
        messageTh?: string;
      };
      if (!res.ok) {
        setErrorAlert({
          messageTh: json.messageTh || `โหลดรายการที่บันทึกไม่สำเร็จ (HTTP ${res.status})`,
          retry: () => void load(),
        });
        return;
      }
      setErrorAlert(null);
      setCollections(json.collections || []);
      setItems(json.items || []);
    } catch {
      setErrorAlert({
        messageTh: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อโหลดรายการที่บันทึกได้",
        retry: () => void load(),
      });
    } finally {
      setLoading(false);
    }
  }, [platform]);

  useEffect(() => {
    let active = true;
    fetch(`/api/saved?platform=${platform}`)
      .then(async (r) => ({
        ok: r.ok,
        status: r.status,
        json: (await r.json().catch(() => ({}))) as {
          collections?: CollectionDto[];
          items?: SavedItemDto[];
          messageTh?: string;
        },
      }))
      .then(({ ok, status, json }) => {
        if (!active) return;
        if (!ok) {
          setErrorAlert({
            messageTh: json.messageTh || `โหลดรายการที่บันทึกไม่สำเร็จ (HTTP ${status})`,
            retry: () => void load(),
          });
          return;
        }
        setCollections(json.collections || []);
        setItems(json.items || []);
      })
      .catch(() => {
        if (!active) return;
        setErrorAlert({
          messageTh: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อโหลดรายการที่บันทึกได้",
          retry: () => void load(),
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [platform, load]);

  const filteredItems =
    activeColId === "all" ? items : items.filter((i) => i.collectionId === activeColId);

  const createFolder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setErrorAlert(null);
    try {
      const res = await fetch("/api/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_collection", platform, name: trimmed }),
      });
      const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setErrorAlert({
          messageTh: json.messageTh || `สร้างโฟลเดอร์ไม่สำเร็จ (HTTP ${res.status})`,
          retry: () => void createFolder(),
        });
        return;
      }
      setNewFolderName("");
      await load();
    } catch {
      setErrorAlert({
        messageTh: "ไม่สามารถสร้างโฟลเดอร์ได้ในขณะนี้ ชื่อโฟลเดอร์ที่กรอกยังอยู่ครบ",
        retry: () => void createFolder(),
      });
    }
  };

  const moveStage = async (itemId: string, stage: string) => {
    setErrorAlert(null);
    try {
      const res = await fetch("/api/saved", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, stage }),
      });
      const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setErrorAlert({
          messageTh: json.messageTh || `ย้ายขั้นตอนงานไม่สำเร็จ (HTTP ${res.status})`,
          retry: () => void moveStage(itemId, stage),
        });
        return;
      }
      await load();
    } catch {
      setErrorAlert({
        messageTh: "ไม่สามารถย้ายขั้นตอนงานได้ในขณะนี้",
        retry: () => void moveStage(itemId, stage),
      });
    }
  };

  const toggleSample = async (item: SavedItemDto) => {
    setErrorAlert(null);
    try {
      const res = await fetch("/api/saved", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: item.id, hasSample: !item.hasSample }),
      });
      const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setErrorAlert({
          messageTh: json.messageTh || `อัปเดตสถานะตัวอย่างไม่สำเร็จ (HTTP ${res.status})`,
          retry: () => void toggleSample(item),
        });
        return;
      }
      await load();
    } catch {
      setErrorAlert({
        messageTh: "ไม่สามารถอัปเดตสถานะตัวอย่างได้ในขณะนี้",
        retry: () => void toggleSample(item),
      });
    }
  };

  const bulkMove = async (stage: string) => {
    if (selectedIds.size === 0) return;
    setErrorAlert(null);
    const ids = Array.from(selectedIds);
    try {
      const res = await fetch("/api/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk_move_stage",
          platform,
          itemIds: ids,
          stage,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setErrorAlert({
          messageTh: json.messageTh || `ย้ายหลายรายการไม่สำเร็จ (HTTP ${res.status})`,
          retry: () => void bulkMove(stage),
        });
        return;
      }
      setSelectedIds(new Set());
      await load();
    } catch {
      setErrorAlert({
        messageTh: "ไม่สามารถย้ายหลายรายการได้ในขณะนี้ รายการที่เลือกยังคงอยู่",
        retry: () => void bulkMove(stage),
      });
    }
  };

  const deleteItem = async (itemId: string) => {
    setErrorAlert(null);
    try {
      const res = await fetch(`/api/saved?itemId=${encodeURIComponent(itemId)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setErrorAlert({
          messageTh: json.messageTh || `ลบรายการไม่สำเร็จ (HTTP ${res.status})`,
          retry: () => void deleteItem(itemId),
        });
        return;
      }
      await load();
    } catch {
      setErrorAlert({
        messageTh: "ไม่สามารถลบรายการได้ในขณะนี้",
        retry: () => void deleteItem(itemId),
      });
    }
  };

  const createBrief = async (item: SavedItemDto) => {
    setBusyId(item.id);
    setErrorAlert(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          productPk: item.productPk,
          variantId: item.variantId || undefined,
          skuId: item.skuId || undefined,
          durationSec: 30,
          tone: "demo",
        }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        studioUrl?: string;
        messageTh?: string;
      };
      if (!res.ok || !j.studioUrl) {
        setErrorAlert({
          messageTh: j.messageTh || `สร้างบรีฟไม่สำเร็จ (HTTP ${res.status})`,
          retry: () => void createBrief(item),
        });
        return;
      }
      router.push(j.studioUrl);
    } catch {
      setErrorAlert({
        messageTh: "ไม่สามารถเชื่อมต่อเพื่อสร้างบรีฟได้ ข้อมูลรายการที่บันทึกยังอยู่ครบ",
        retry: () => void createBrief(item),
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1600px] px-3 sm:px-5 py-4 space-y-4">
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[var(--pk-text)] flex items-center gap-2">
            <Bookmark className="size-5 text-[var(--pk-accent)]" />
            เก็บไอเดียและบอร์ดติดตามงาน — {PLATFORM_META[platform].label}
          </h1>
          <p className="text-xs text-[var(--pk-text-muted)]">
            จัดโฟลเดอร์ ป้ายกำกับ บันทึกส่วนตัว ย้ายขั้นการถ่ายทำ และตรวจการแจ้งเตือนเมื่อราคา/คอมฯ/สต๊อกเปลี่ยน
          </p>
        </div>

        <form onSubmit={createFolder} className="flex gap-2">
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="สร้างโฟลเดอร์ใหม่..."
            aria-label="ชื่อโฟลเดอร์ใหม่"
            className="rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs min-h-[44px]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer min-h-[44px]"
          >
            <FolderPlus className="size-3.5" /> เพิ่มโฟลเดอร์
          </button>
        </form>
      </div>

      {errorAlert && (
        <div
          role="alert"
          data-testid="saved-error-alert"
          className="rounded-xl border border-[var(--pk-danger)]/40 bg-[var(--pk-danger-soft)] px-4 py-3 text-xs text-[var(--pk-danger)] flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="size-4 shrink-0" />
            <span>{errorAlert.messageTh}</span>
          </div>
          <div className="flex items-center gap-2">
            {errorAlert.retry && (
              <button
                type="button"
                onClick={errorAlert.retry}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--pk-surface)] border border-[var(--pk-danger)]/40 px-2.5 py-1.5 font-semibold text-[var(--pk-danger)] cursor-pointer min-h-[36px]"
              >
                <RefreshCw className="size-3.5" /> ลองใหม่
              </button>
            )}
            <button
              type="button"
              onClick={() => setErrorAlert(null)}
              aria-label="ปิดข้อความแจ้งเตือน"
              className="rounded p-1 hover:opacity-75 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Folder Tabs + Bulk Stage Move */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveColId("all")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer min-h-[38px] ${
              activeColId === "all"
                ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                : "border border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)]"
            }`}
          >
            ทั้งหมด ({items.length})
          </button>
          {collections.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveColId(c.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer min-h-[38px] ${
                activeColId === c.id
                  ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                  : "border border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)]"
              }`}
            >
              {c.name} ({items.filter((i) => i.collectionId === c.id).length})
            </button>
          ))}
        </div>

        {selectedIds.size > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold">เลือกแล้ว {selectedIds.size} รายการ — ย้ายไปขั้น:</span>
            <select
              aria-label="ย้ายหลายรายการไปขั้น"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) void bulkMove(e.target.value);
              }}
              className="rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 min-h-[38px]"
            >
              <option value="">เลือกขั้นตอน...</option>
              {STAGES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 6-Stage Creator Kanban Board */}
      {loading ? (
        <div className="h-64 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3 items-start">
          {STAGES.map((stage) => {
            const stageItems = filteredItems.filter((i) => i.stage === stage.key);
            return (
              <section
                key={stage.key}
                className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3 space-y-2.5 min-h-[260px]"
              >
                <div className="flex items-center justify-between border-b border-[var(--pk-border)] pb-2">
                  <h2 className="text-xs font-bold text-[var(--pk-text)]">{stage.label}</h2>
                  <span className="rounded-full bg-[var(--pk-surface)] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                    {stageItems.length}
                  </span>
                </div>

                {stageItems.length === 0 ? (
                  <p className="py-6 text-center text-[11px] text-[var(--pk-text-muted)]">
                    ยังไม่มีรายการในขั้นนี้
                  </p>
                ) : (
                  stageItems.map((item) => {
                    const safeExternalUrl =
                      getSafeExternalProductUrl(item.sourceUrl, platform) ??
                      (item.source !== "DEMO"
                        ? getSafeExternalProductUrl(item.canonicalUrl, platform)
                        : null);
                    return (
                    <article
                      key={item.id}
                      className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2.5 shadow-xs space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="flex items-start gap-2 min-w-0">
                          <input
                            type="checkbox"
                            aria-label={`เลือก ${item.title}`}
                            checked={selectedIds.has(item.id)}
                            onChange={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.id)) next.delete(item.id);
                                else next.add(item.id);
                                return next;
                              })
                            }
                            className="mt-1 shrink-0 accent-[var(--pk-accent)] cursor-pointer"
                          />
                          <ProductThumbnail
                            category={item.categoryL1 || "ทั่วไป"}
                            title={item.title}
                            imageUrl={item.imageUrl}
                            size="sm"
                          />
                          <Link
                            href={buildProductDetailHref(platform, item)}
                            className="font-bold text-[var(--pk-text)] hover:text-[var(--pk-accent)] line-clamp-2 min-w-0"
                          >
                            {item.title}
                          </Link>
                        </div>
                        <button
                          type="button"
                          aria-label={`ลบ ${item.title}`}
                          onClick={() => void deleteItem(item.id)}
                          className="text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer p-1 shrink-0"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <SourceBadge source={item.source} importMethod={item.importMethod} />
                        <AttachStatusBadge status={item.attachStatus} compact />
                        {item.skuId && (
                          <span className="rounded bg-[var(--pk-surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--pk-text-muted)]">
                            SKU: {item.skuId}
                          </span>
                        )}
                      </div>

                      <div className="tabular-nums text-[11px] flex justify-between text-[var(--pk-text-secondary)]">
                        <span>{formatThbFromSatang(item.minPriceSatang)}</span>
                        <span className="font-bold text-[var(--pk-accent)]">
                          {formatThbPreciseFromSatang(item.maxEstCommissionSatang)} (
                          {formatBpsPercent(item.maxCommissionBps)})
                        </span>
                      </div>

                      {item.lastChangeAlert && (
                        <div className="rounded bg-[var(--pk-warning-soft)] p-2 text-[11px] text-[var(--pk-warning)]">
                          <div className="font-bold flex items-center gap-1">
                            <AlertTriangle className="size-3 shrink-0" />
                            {item.lastChangeAlert.summaryTh}
                          </div>
                          <div>
                            ก่อน: {item.lastChangeAlert.before} → หลัง: {item.lastChangeAlert.after}
                          </div>
                        </div>
                      )}

                      {item.notes && (
                        <p className="text-[11px] text-[var(--pk-text-muted)] line-clamp-2">
                          {item.notes}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1 pt-1 border-t border-[var(--pk-border)]">
                        <button
                          type="button"
                          onClick={() => void toggleSample(item)}
                          className={`inline-flex items-center gap-1 rounded px-2 py-1.5 text-[10px] font-semibold cursor-pointer min-h-[32px] ${
                            item.hasSample
                              ? "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                              : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]"
                          }`}
                        >
                          <PackageCheck className="size-3" />
                          {item.hasSample ? "มีตัวอย่าง" : "ยังไม่มีตัวอย่าง"}
                        </button>
                        <div className="flex items-center gap-1">
                          {safeExternalUrl && (
                            <a
                              href={safeExternalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`saved-open-product-link-${item.productPk}`}
                              className="inline-flex items-center gap-1 rounded border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2 py-1.5 text-[10px] font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)] min-h-[32px]"
                            >
                              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                              เปิดสินค้า
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void createBrief(item)}
                            className="inline-flex items-center gap-1 rounded bg-[var(--pk-accent)] px-2.5 py-1.5 text-[10px] font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50 min-h-[32px]"
                          >
                            <Sparkles className="size-3" />{" "}
                            {busyId === item.id ? "กำลังสร้าง..." : "บรีฟ"}
                          </button>
                        </div>
                      </div>

                      <select
                        aria-label={`ย้ายขั้นของ ${item.title}`}
                        value={item.stage}
                        onChange={(e) => void moveStage(item.id, e.target.value)}
                        className="w-full rounded border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2 py-1.5 text-[11px]"
                      >
                        {STAGES.map((st) => (
                          <option key={st.key} value={st.key}>
                            ขั้น: {st.label}
                          </option>
                        ))}
                      </select>
                    </article>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
