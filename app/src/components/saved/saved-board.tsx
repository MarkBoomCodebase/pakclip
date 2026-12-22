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
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { AttachStatusBadge, SourceBadge } from "@/components/source-badge";
import { formatBpsPercent, formatThbFromSatang, formatThbPreciseFromSatang } from "@/lib/domain/commission";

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
  stage: string;
  tags: string[];
  notes: string;
  hasSample: boolean;
  externalProductId: string;
  title: string;
  shopName: string;
  source: string;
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

export function SavedBoard({ platform }: { platform: PlatformId }) {
  const router = useRouter();
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [items, setItems] = useState<SavedItemDto[]>([]);
  const [activeColId, setActiveColId] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newFolderName, setNewFolderName] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/saved?platform=${platform}`);
      const json = (await res.json()) as { collections?: CollectionDto[]; items?: SavedItemDto[] };
      setCollections(json.collections || []);
      setItems(json.items || []);
    } finally {
      setLoading(false);
    }
  }, [platform]);

  useEffect(() => {
    let active = true;
    fetch(`/api/saved?platform=${platform}`)
      .then((r) => r.json() as Promise<{ collections?: CollectionDto[]; items?: SavedItemDto[] }>)
      .then((json) => {
        if (!active) return;
        setCollections(json.collections || []);
        setItems(json.items || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [platform]);

  const filteredItems =
    activeColId === "all" ? items : items.filter((i) => i.collectionId === activeColId);

  const createFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await fetch("/api/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_collection", platform, name: newFolderName.trim() }),
    });
    setNewFolderName("");
    load();
  };

  const moveStage = async (itemId: string, stage: string) => {
    await fetch("/api/saved", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId, stage }),
    });
    load();
  };

  const toggleSample = async (item: SavedItemDto) => {
    await fetch("/api/saved", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: item.id, hasSample: !item.hasSample }),
    });
    load();
  };

  const bulkMove = async (stage: string) => {
    if (selectedIds.size === 0) return;
    await fetch("/api/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "bulk_move_stage",
        platform,
        itemIds: Array.from(selectedIds),
        stage,
      }),
    });
    setSelectedIds(new Set());
    load();
  };

  const createBrief = async (productPk: string) => {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, productPk, durationSec: 30, tone: "demo" }),
    });
    const j = (await res.json()) as { studioUrl?: string };
    if (res.ok && j.studioUrl) router.push(j.studioUrl);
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
            className="rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer"
          >
            <FolderPlus className="size-3.5" /> เพิ่มโฟลเดอร์
          </button>
        </form>
      </div>

      {/* Folder Tabs + Bulk Stage Move */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveColId("all")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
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
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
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
                if (e.target.value) bulkMove(e.target.value);
              }}
              className="rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5"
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
                  stageItems.map((item) => (
                    <article
                      key={item.id}
                      className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2.5 shadow-xs space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <label className="flex items-start gap-1.5 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(item.id)}
                            onChange={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.id)) next.delete(item.id);
                                else next.add(item.id);
                                return next;
                              })
                            }
                            className="mt-0.5 accent-[var(--pk-accent)]"
                          />
                          <Link
                            href={`/${platform}/products/${item.externalProductId}`}
                            className="font-bold text-[var(--pk-text)] hover:text-[var(--pk-accent)] line-clamp-2"
                          >
                            {item.title}
                          </Link>
                        </label>
                        <button
                          type="button"
                          aria-label={`ลบ ${item.title}`}
                          onClick={async () => {
                            await fetch(`/api/saved?itemId=${encodeURIComponent(item.id)}`, { method: "DELETE" });
                            load();
                          }}
                          className="text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <SourceBadge source={item.source} />
                        <AttachStatusBadge status={item.attachStatus} />
                      </div>

                      <div className="tabular-nums text-[11px] flex justify-between text-[var(--pk-text-secondary)]">
                        <span>{formatThbFromSatang(item.minPriceSatang)}</span>
                        <span className="font-bold text-[var(--pk-accent)]">
                          {formatThbPreciseFromSatang(item.maxEstCommissionSatang)} ({formatBpsPercent(item.maxCommissionBps)})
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
                        <p className="text-[11px] text-[var(--pk-text-muted)] line-clamp-2">{item.notes}</p>
                      )}

                      <div className="flex items-center justify-between gap-1 pt-1 border-t border-[var(--pk-border)]">
                        <button
                          type="button"
                          onClick={() => toggleSample(item)}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-semibold cursor-pointer ${
                            item.hasSample
                              ? "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                              : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]"
                          }`}
                        >
                          <PackageCheck className="size-3" />
                          {item.hasSample ? "มีตัวอย่าง" : "ยังไม่มีตัวอย่าง"}
                        </button>
                        <button
                          type="button"
                          onClick={() => createBrief(item.productPk)}
                          className="inline-flex items-center gap-1 rounded bg-[var(--pk-accent)] px-2 py-1 text-[10px] font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                        >
                          <Sparkles className="size-3" /> บรีฟ
                        </button>
                      </div>

                      <select
                        aria-label={`ย้ายขั้นของ ${item.title}`}
                        value={item.stage}
                        onChange={(e) => moveStage(item.id, e.target.value)}
                        className="w-full rounded border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2 py-1 text-[11px]"
                      >
                        {STAGES.map((st) => (
                          <option key={st.key} value={st.key}>
                            ขั้น: {st.label}
                          </option>
                        ))}
                      </select>
                    </article>
                  ))
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
