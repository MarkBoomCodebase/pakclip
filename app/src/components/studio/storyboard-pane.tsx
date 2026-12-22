"use client";

import React from "react";
import { Lock, RefreshCw, Unlock } from "lucide-react";
import type { ShotItem } from "@/lib/domain/script-generator";
import type { ShotRewriteStyleHint } from "./types";

export interface StoryboardPaneProps {
  shots: ShotItem[];
  busyAction: string | null;
  onUpdateShot: (shotId: string, patch: Partial<ShotItem>) => void;
  onRewriteShot: (shotId: string, styleHint: ShotRewriteStyleHint) => void;
}

export function StoryboardPane({
  shots,
  busyAction,
  onUpdateShot,
  onRewriteShot,
}: StoryboardPaneProps) {
  return (
    <div className="space-y-3">
      {shots.map((shot) => (
        <article
          key={shot.id}
          data-testid={`shot-card-${shot.shotOrder}`}
          className={`rounded-xl border p-3.5 shadow-xs space-y-2.5 ${
            shot.isLocked
              ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)]/25"
              : "border-[var(--pk-border)] bg-[var(--pk-surface)]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-md bg-[var(--pk-surface-subtle)] px-2 py-1 font-bold text-[var(--pk-text)]">
                ช็อต {shot.shotOrder}
              </span>
              <input
                type="number"
                aria-label={`เวลาเริ่มช็อต ${shot.shotOrder}`}
                value={shot.startSec}
                onChange={(e) =>
                  onUpdateShot(shot.id, { startSec: Math.max(0, Number(e.target.value)) })
                }
                className="w-12 rounded border border-[var(--pk-border-input)] px-1.5 py-0.5 text-center tabular-nums"
              />
              <span>–</span>
              <input
                type="number"
                aria-label={`เวลาจบช็อต ${shot.shotOrder}`}
                value={shot.endSec}
                onChange={(e) =>
                  onUpdateShot(shot.id, { endSec: Math.max(1, Number(e.target.value)) })
                }
                className="w-12 rounded border border-[var(--pk-border-input)] px-1.5 py-0.5 text-center tabular-nums"
              />
              <span className="text-[var(--pk-text-muted)]">วิ</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid={`lock-shot-${shot.shotOrder}`}
                onClick={() => onUpdateShot(shot.id, { isLocked: !shot.isLocked })}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                  shot.isLocked
                    ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                    : "border border-[var(--pk-border)] text-[var(--pk-text-secondary)]"
                }`}
              >
                {shot.isLocked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                {shot.isLocked ? "ล็อกแล้ว" : "ล็อกช็อต"}
              </button>

              <button
                type="button"
                data-testid={`rewrite-shot-${shot.shotOrder}`}
                disabled={shot.isLocked || busyAction === shot.id}
                onClick={() => onRewriteShot(shot.id, "clearer_proof")}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--pk-border)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className="size-3" />
                เขียนใหม่เฉพาะช็อต
              </button>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div>
              <label className="block font-semibold text-[var(--pk-text-muted)] mb-0.5">
                คำพูด (Voiceover)
              </label>
              <textarea
                rows={2}
                data-testid={`shot-spoken-${shot.shotOrder}`}
                disabled={shot.isLocked}
                value={shot.spokenLine}
                onChange={(e) => onUpdateShot(shot.id, { spokenLine: e.target.value })}
                className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2 text-xs disabled:opacity-70"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-[var(--pk-text-muted)] mb-0.5">
                  ภาพ / มุมกล้อง
                </label>
                <input
                  type="text"
                  disabled={shot.isLocked}
                  value={shot.visualDirection}
                  onChange={(e) => onUpdateShot(shot.id, { visualDirection: e.target.value })}
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-xs disabled:opacity-70"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--pk-text-muted)] mb-0.5">
                  ข้อความบนจอ
                </label>
                <input
                  type="text"
                  disabled={shot.isLocked}
                  value={shot.onScreenText}
                  onChange={(e) => onUpdateShot(shot.id, { onScreenText: e.target.value })}
                  className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-xs disabled:opacity-70"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[var(--pk-text-muted)] mb-0.5">
                หลักฐานที่ต้องถ่ายให้เห็นด้วยตา
              </label>
              <input
                type="text"
                disabled={shot.isLocked}
                value={shot.proofToFilm}
                onChange={(e) => onUpdateShot(shot.id, { proofToFilm: e.target.value })}
                className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1.5 text-xs disabled:opacity-70"
              />
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
