"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Calendar as CalIcon, Plus, Bell, CheckCircle2, Trash2 } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";

interface CalendarEntry {
  id: string;
  title: string;
  scheduled_date: string;
  scheduled_time_th: string;
  entry_mode: string;
  status: string;
  notes: string;
}

export function CalendarView({ platform }: { platform: PlatformId }) {
  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [policyNote, setPolicyNote] = useState("");
  const [viewMode, setViewMode] = useState<"day" | "week" | "month">("week");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("2026-12-24");
  const [timeTh, setTimeTh] = useState("19:00");
  const [notes, setNotes] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/calendar?platform=${platform}`);
    const json = (await res.json()) as { entries?: CalendarEntry[]; apiSchedulePolicyTh?: string };
    setEntries(json.entries || []);
    setPolicyNote(json.apiSchedulePolicyTh || "");
  }, [platform]);

  useEffect(() => {
    let active = true;
    fetch(`/api/calendar?platform=${platform}`)
      .then((r) => r.json() as Promise<{ entries?: CalendarEntry[]; apiSchedulePolicyTh?: string }>)
      .then((json) => {
        if (!active) return;
        setEntries(json.entries || []);
        setPolicyNote(json.apiSchedulePolicyTh || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [platform]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        platform,
        title: title.trim(),
        scheduledDate: date,
        scheduledTimeTh: timeTh,
        notes,
      }),
    });
    setTitle("");
    setNotes("");
    load();
  };

  const reschedule = async (id: string, nextDate: string) => {
    await fetch("/api/calendar", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, scheduledDate: nextDate }),
    });
    load();
  };

  const markDone = async (id: string) => {
    await fetch("/api/calendar", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: "completed" }),
    });
    load();
  };

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-5 py-4 space-y-4">
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[var(--pk-text)] flex items-center gap-2">
            <CalIcon className="size-5 text-[var(--pk-accent)]" />
            ปฏิทินคิวถ่ายและลงคลิป — {PLATFORM_META[platform].label} (Asia/Bangkok)
          </h1>
          <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">{policyNote}</p>
        </div>
        <div className="inline-flex rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-0.5 text-xs">
          {(["day", "week", "month"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                viewMode === m ? "bg-[var(--pk-surface)] text-[var(--pk-accent)] shadow-xs" : "text-[var(--pk-text-secondary)]"
              }`}
            >
              {m === "day" ? "รายวัน" : m === "week" ? "รายสัปดาห์" : "รายเดือน"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Add Schedule Form */}
        <form
          onSubmit={handleAdd}
          className="lg:col-span-4 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3 text-xs"
        >
          <h2 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-1.5">
            <Plus className="size-4 text-[var(--pk-accent)]" /> เพิ่มคิวงานในปฏิทิน (แจ้งเตือนเวลาไทย)
          </h2>
          <div>
            <label htmlFor="cal-title" className="block font-semibold mb-1">ชื่องาน / คลิป</label>
            <input
              id="cal-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="เช่น ถ่ายคลิปพัดลม FAN-W ช็อตเป่ากระดาษ"
              className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="cal-date" className="block font-semibold mb-1">วันที่</label>
              <input
                id="cal-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2"
              />
            </div>
            <div>
              <label htmlFor="cal-time" className="block font-semibold mb-1">เวลา (ICT)</label>
              <input
                id="cal-time"
                type="time"
                value={timeTh}
                onChange={(e) => setTimeTh(e.target.value)}
                className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2"
              />
            </div>
          </div>
          <div>
            <label htmlFor="cal-notes" className="block font-semibold mb-1">บันทึกเพิ่มเติม</label>
            <textarea
              id="cal-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] py-2.5 font-bold text-[var(--pk-on-accent)] cursor-pointer"
          >
            บันทึกคิวแจ้งเตือน
          </button>
        </form>

        {/* Calendar Entries */}
        <section className="lg:col-span-8 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3">
          <h2 className="text-sm font-bold text-[var(--pk-text)]">
            รายการคิว ({viewMode === "day" ? "วันนี้" : viewMode === "week" ? "สัปดาห์นี้" : "ทั้งเดือน"}) — {entries.length} งาน
          </h2>
          {entries.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--pk-text-muted)]">ยังไม่มีคิวงานในปฏิทิน</p>
          ) : (
            <div className="space-y-2.5">
              {entries.map((entry) => (
                <article
                  key={entry.id}
                  className="rounded-lg border border-[var(--pk-border)] p-3 text-xs flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[var(--pk-accent)]">
                        {entry.scheduled_date} • {entry.scheduled_time_th} น.
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-info-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pk-info)]">
                        <Bell className="size-3" />
                        {entry.entry_mode === "reminder_only" ? "เตือนความจำเท่านั้น" : "คิว API"}
                      </span>
                      <span className="rounded-full bg-[var(--pk-surface-subtle)] px-2 py-0.5 text-[10px] font-semibold">
                        {entry.status}
                      </span>
                    </div>
                    <p className="font-bold text-sm text-[var(--pk-text)]">{entry.title}</p>
                    {entry.notes && <p className="text-[var(--pk-text-muted)]">{entry.notes}</p>}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      aria-label={`เลื่อนกำหนด ${entry.title}`}
                      value={entry.scheduled_date}
                      onChange={(e) => reschedule(entry.id, e.target.value)}
                      className="rounded border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => markDone(entry.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--pk-success-soft)] px-2.5 py-1.5 font-semibold text-[var(--pk-success)] cursor-pointer"
                    >
                      <CheckCircle2 className="size-3.5" /> เสร็จ
                    </button>
                    <button
                      type="button"
                      aria-label={`ลบ ${entry.title}`}
                      onClick={async () => {
                        await fetch(`/api/calendar?id=${encodeURIComponent(entry.id)}`, { method: "DELETE" });
                        load();
                      }}
                      className="p-1.5 text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
