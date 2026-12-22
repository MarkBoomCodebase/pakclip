"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { ShotItem } from "@/lib/domain/script-generator";

type TeleFontScale = "sm" | "md" | "lg";

const FONT_SCALE_CLASS: Record<TeleFontScale, string> = {
  sm: "text-xl sm:text-2xl",
  md: "text-2xl sm:text-4xl",
  lg: "text-3xl sm:text-5xl",
};

export interface TeleprompterModalProps {
  projectTitle: string;
  shots: ShotItem[];
  onClose: () => void;
}

export function TeleprompterModal({ projectTitle, shots, onClose }: TeleprompterModalProps) {
  const [teleSpeed, setTeleSpeed] = useState(2);
  const [teleRunning, setTeleRunning] = useState(false);
  const [fontScale, setFontScale] = useState<TeleFontScale>("md");
  const teleContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!teleRunning) return;
    const id = setInterval(() => {
      if (teleContainerRef.current) {
        teleContainerRef.current.scrollTop += teleSpeed;
      }
    }, 45);
    return () => clearInterval(id);
  }, [teleRunning, teleSpeed]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="โหมดอ่านหน้ากล้อง (Teleprompter)"
      className="fixed inset-0 z-50 flex flex-col bg-[#070D14] text-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 pb-3">
        <h2 className="text-base font-bold">โหมดอ่านหน้ากล้อง • {projectTitle}</h2>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2">
            ความเร็ว:
            <input
              type="range"
              min={1}
              max={6}
              value={teleSpeed}
              onChange={(e) => setTeleSpeed(Number(e.target.value))}
            />
          </label>
          <div className="inline-flex items-center rounded-lg border border-slate-700 overflow-hidden">
            {(
              [
                { key: "sm", label: "ก-" },
                { key: "md", label: "ก" },
                { key: "lg", label: "ก+" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-label={`ขนาดตัวอักษร ${opt.label}`}
                onClick={() => setFontScale(opt.key)}
                className={`px-2 py-1.5 font-semibold cursor-pointer ${
                  fontScale === opt.key ? "bg-slate-700 text-[#2DD4BF]" : "text-slate-300"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setTeleRunning((r) => !r)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#2DD4BF] px-3 py-2 font-bold text-[#052622] cursor-pointer"
          >
            {teleRunning ? <Pause className="size-4" /> : <Play className="size-4" />}
            {teleRunning ? "หยุด" : "เริ่มเลื่อน"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-600 px-3 py-2 cursor-pointer"
          >
            ปิด
          </button>
        </div>
      </div>
      <div
        ref={teleContainerRef}
        className={`flex-1 overflow-y-auto py-12 px-4 max-w-3xl mx-auto space-y-8 font-semibold leading-relaxed ${FONT_SCALE_CLASS[fontScale]}`}
      >
        {shots.map((s) => (
          <div key={s.id} className="space-y-1">
            <span className="block text-sm font-mono text-[#2DD4BF]">
              [{s.startSec}–{s.endSec} วิ] • {s.onScreenText}
            </span>
            <p>{s.spokenLine}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
