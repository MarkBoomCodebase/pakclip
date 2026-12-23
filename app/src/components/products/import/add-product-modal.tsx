"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  Link2,
  X,
} from "lucide-react";
import { PLATFORM_META } from "@/lib/config";
import type { CommissionUnitMode, CsvValidationIssue } from "@/lib/domain/csv-import";
import { mergeDraftRows, type ImportDraftRow } from "@/lib/domain/import-draft";
import { BulkImportTab } from "./bulk-import-tab";
import { ScreenshotImportTab } from "./screenshot-import-tab";
import { QuickImportTab } from "./quick-import-tab";
import { ImportReviewTable } from "./import-review-table";
import type {
  AddProductCommitSummary,
  AddProductModalProps,
  AddProductStep,
  AddProductTab,
  ImportDraftMetaContext,
} from "./types";

function looksLikeTabularText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return false;
  if (lines[0].includes("\t") && lines[1].includes("\t")) return true;
  if (
    lines[0].includes(",") &&
    lines[1].includes(",") &&
    /(?:product_id|item\s*id|รหัสสินค้า|platform|title|ชื่อสินค้า|commission)/i.test(lines[0])
  ) {
    return true;
  }
  return false;
}

function looksLikeUrlOrProductIdText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/https?:\/\/\S+/i.test(trimmed)) return true;
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return lines.length > 0 && lines.every((l) => /^\d{6,25}$/.test(l.trim()));
}

function isEditableElement(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (el.isContentEditable) return true;
  return false;
}

function AddProductModalContent({
  initialTab = "file",
  platform,
  accountId,
  accountName,
  onClose,
  onCommitted,
  onOpenProduct,
}: Omit<AddProductModalProps, "open">) {
  const [activeTab, setActiveTab] = useState<AddProductTab>(initialTab);
  const [step, setStep] = useState<AddProductStep>("select");
  const [draftRows, setDraftRows] = useState<ImportDraftRow[]>([]);
  const [activeDraftRowId, setActiveDraftRowId] = useState<string | null>(null);
  const [activeDraftSyncVersion, setActiveDraftSyncVersion] = useState(0);
  const [parseIssuesByRowId, setParseIssuesByRowId] = useState<
    Record<string, CsvValidationIssue[]>
  >({});
  const [unitMode, setUnitMode] = useState<CommissionUnitMode>("percent");
  const [draftMeta, setDraftMeta] = useState<ImportDraftMetaContext>({
    unitMode: "percent",
    sheetName: "",
    headerRowIndex: 0,
    fileName: "",
    importMethod: initialTab === "screenshot" ? "screenshot" : initialTab === "quick" ? "link" : "file",
  });
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  // Ref callbacks registered by each tab for instant, race-free paste routing
  const bulkPasteRef = useRef<((text: string) => void) | null>(null);
  const screenshotPasteRef = useRef<((files: File[]) => void) | null>(null);
  const quickPasteRef = useRef<((text: string) => void) | null>(null);
  const pasteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showPasteNotice = useCallback((msg: string) => {
    setPasteNotice(msg);
    if (pasteTimerRef.current) clearTimeout(pasteTimerRef.current);
    pasteTimerRef.current = setTimeout(() => setPasteNotice(null), 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (pasteTimerRef.current) clearTimeout(pasteTimerRef.current);
    };
  }, []);

  // Lock background scroll while modal is open & handle Escape key
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  // Event-driven paste listener (Ctrl+V Windows / Cmd+V Mac) — NEVER calls navigator.clipboard.read()!
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const cd = e.clipboardData;
      if (!cd) return;

      // 1. Check pasted image files first (always route screenshots to OCR queue!)
      const imageFiles: File[] = [];
      if (cd.files && cd.files.length > 0) {
        for (let i = 0; i < cd.files.length; i++) {
          const f = cd.files[i];
          if (f && f.type.startsWith("image/")) {
            imageFiles.push(f);
          }
        }
      }
      if (imageFiles.length === 0 && cd.items) {
        for (let i = 0; i < cd.items.length; i++) {
          const item = cd.items[i];
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const f = item.getAsFile();
            if (f) imageFiles.push(f);
          }
        }
      }

      if (imageFiles.length > 0) {
        e.preventDefault();
        setStep("select");
        setActiveTab("screenshot");
        screenshotPasteRef.current?.(imageFiles);
        showPasteNotice(`วางรูปภาพ ${imageFiles.length} รูปเข้าคิวอ่าน OCR แล้ว`);
        return;
      }

      // 2. For text pastes, NEVER hijack when user is focused inside an editable form field
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
        return;
      }

      const text = cd.getData("text/plain");
      if (!text || !text.trim()) return;

      if (looksLikeTabularText(text)) {
        e.preventDefault();
        setStep("select");
        setActiveTab("file");
        bulkPasteRef.current?.(text);
        showPasteNotice("ตรวจพบตารางที่วาง — นำเข้าแท็บ 'ไฟล์ / วางตาราง' แล้ว");
        return;
      }

      if (looksLikeUrlOrProductIdText(text)) {
        e.preventDefault();
        setStep("select");
        setActiveTab("quick");
        quickPasteRef.current?.(text);
        showPasteNotice("ตรวจพบลิงก์/รหัสสินค้า — ส่งไปตรวจที่แท็บ 'ลิงก์ / กรอกเอง' แล้ว");
      }
    };

    document.addEventListener("paste", handlePaste);
    return () => {
      document.removeEventListener("paste", handlePaste);
    };
  }, [showPasteNotice]);

  const activeDraft = useMemo(() => {
    if (draftRows.length === 0) return null;
    if (activeDraftRowId) {
      return draftRows.find((r) => r.rowId === activeDraftRowId) ?? draftRows[0];
    }
    return draftRows[0];
  }, [draftRows, activeDraftRowId]);

  const handleInputMutated = useCallback((metaPatch?: Partial<ImportDraftMetaContext>) => {
    if (metaPatch) {
      setDraftMeta((prev) => ({ ...prev, ...metaPatch }));
    }
  }, []);

  const handleBulkApplyDrafts = useCallback(
    (params: {
      rows: ImportDraftRow[];
      parseIssuesByRowId: Record<string, CsvValidationIssue[]>;
      meta: ImportDraftMetaContext;
      mode: "replace" | "append";
    }) => {
      setDraftMeta(params.meta);
      if (params.mode === "append") {
        setDraftRows((prev) => [...prev, ...params.rows]);
        setParseIssuesByRowId((prev) => ({ ...prev, ...params.parseIssuesByRowId }));
      } else {
        setDraftRows(params.rows);
        setParseIssuesByRowId(params.parseIssuesByRowId);
        setActiveDraftRowId(params.rows[0]?.rowId ?? null);
      }
      setStep("review");
    },
    []
  );

  const handleUpsertActiveDraft = useCallback(
    (nextDraft: ImportDraftRow, bumpSyncVersion = false) => {
      setDraftRows((prev) => {
        const exists = prev.some((r) => r.rowId === nextDraft.rowId);
        if (exists) {
          return prev.map((r) => (r.rowId === nextDraft.rowId ? nextDraft : r));
        }
        return [nextDraft, ...prev];
      });
      setActiveDraftRowId(nextDraft.rowId);
      setDraftMeta((prev) => ({
        ...prev,
        importMethod: nextDraft.importMethod,
      }));
      if (bumpSyncVersion) {
        setActiveDraftSyncVersion((v) => v + 1);
      }
    },
    []
  );

  const handleAttachScreenshotToDraft = useCallback(
    (draft: ImportDraftRow) => {
      handleUpsertActiveDraft(draft, false);
      setActiveTab("screenshot");
      setStep("select");
    },
    [handleUpsertActiveDraft]
  );

  const handleMergeScreenshotIntoActiveDraft = useCallback(
    (incoming: ImportDraftRow): { ok: boolean; messageTh: string; conflictsCount: number } => {
      if (!activeDraft) {
        handleUpsertActiveDraft(incoming, true);
        return {
          ok: true,
          messageTh: "สร้างร่างสินค้าจากรูปแคปแล้ว",
          conflictsCount: 0,
        };
      }

      const result = mergeDraftRows(activeDraft, incoming, "screenshot", {
        mode: "merge_strict",
      });

      if (result.action === "rejected_mismatch") {
        return {
          ok: false,
          messageTh: result.reasonTh,
          conflictsCount: 0,
        };
      }

      setDraftRows((prev) =>
        prev.map((r) => (r.rowId === activeDraft.rowId ? result.merged : r))
      );
      setActiveDraftRowId(result.merged.rowId);
      setActiveDraftSyncVersion((v) => v + 1);
      setDraftMeta((prev) => ({
        ...prev,
        importMethod: activeDraft.importMethod === "link" ? "link" : "screenshot",
      }));

      return {
        ok: true,
        messageTh: result.reasonTh,
        conflictsCount: result.conflictsAdded.length,
      };
    },
    [activeDraft, handleUpsertActiveDraft]
  );

  const handleAddScreenshotDraftAndReview = useCallback(
    (draft: ImportDraftRow) => {
      setDraftRows((prev) => [...prev, draft]);
      setActiveDraftRowId(draft.rowId);
      setDraftMeta((prev) => ({ ...prev, importMethod: "screenshot" }));
      setStep("review");
    },
    []
  );

  const handleSendQuickDraftToReview = useCallback(
    (draft: ImportDraftRow) => {
      handleUpsertActiveDraft(draft, false);
      setStep("review");
    },
    [handleUpsertActiveDraft]
  );

  const handleAddMultipleQuickDraftsAndReview = useCallback((rows: ImportDraftRow[]) => {
    setDraftRows(rows);
    setActiveDraftRowId(rows[0]?.rowId ?? null);
    setParseIssuesByRowId({});
    setDraftMeta((prev) => ({ ...prev, importMethod: "link" }));
    setStep("review");
  }, []);

  const handleUpdateDraftRowInReview = useCallback(
    (rowId: string, updater: (prev: ImportDraftRow) => ImportDraftRow) => {
      setDraftRows((prev) => prev.map((r) => (r.rowId === rowId ? updater(r) : r)));
      // Clear stale client parse errors for this row so fresh server re-preview validates edited values cleanly
      setParseIssuesByRowId((prev) => {
        if (!prev[rowId]) return prev;
        const copy = { ...prev };
        delete copy[rowId];
        return copy;
      });
      setActiveDraftSyncVersion((v) => v + 1);
    },
    []
  );

  const handleCommitFinished = useCallback(() => {
    setStep("done");
  }, []);

  const handleViewImportedProducts = useCallback(
    (summary: AddProductCommitSummary) => {
      onCommitted(summary);
      if (summary.importedProductPks.length === 1 && onOpenProduct) {
        onOpenProduct(summary.importedProductPks[0], null);
      }
      onClose();
    },
    [onCommitted, onOpenProduct, onClose]
  );

  const handleImportMore = useCallback(
    (summary: AddProductCommitSummary) => {
      onCommitted(summary);
      setDraftRows([]);
      setActiveDraftRowId(null);
      setParseIssuesByRowId({});
      setActiveDraftSyncVersion((v) => v + 1);
      setStep("select");
    },
    [onCommitted]
  );

  const platformMeta = PLATFORM_META[platform];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`เพิ่มสินค้า — ${platformMeta.label}`}
      data-testid="add-product-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 sm:p-4"
    >
      <div className="flex flex-col w-full h-[100dvh] sm:h-auto sm:max-h-[94vh] max-w-6xl rounded-none sm:rounded-2xl border-0 sm:border border-[var(--pk-border)] bg-[var(--pk-bg)] shadow-2xl overflow-hidden">
        {/* Sticky Header: Platform, Account, Step Indicator, Draft Count, Close */}
        <header className="shrink-0 border-b border-[var(--pk-border)] bg-[var(--pk-surface)] px-4 py-3 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-[var(--pk-text)]">
                  เพิ่มสินค้า
                </h2>
                <span
                  data-testid="modal-platform-badge"
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                    platform === "tiktok_shop"
                      ? "bg-[var(--pk-tiktok-bg)] text-[var(--pk-tiktok-fg)]"
                      : "bg-[var(--pk-shopee-soft)] text-[var(--pk-shopee-text)] border border-current/20"
                  }`}
                >
                  {platformMeta.label}
                </span>
                <span
                  data-testid="modal-account-badge"
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--pk-text-secondary)] max-w-[240px] truncate"
                  title={`${accountName} (${accountId})`}
                >
                  บัญชี: <strong className="text-[var(--pk-text)] truncate">{accountName}</strong>
                </span>
                {draftRows.length > 0 && (
                  <span
                    data-testid="modal-draft-count"
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--pk-accent)] tabular-nums"
                  >
                    ร่างปัจจุบัน: {draftRows.length.toLocaleString("th-TH")} รายการ
                  </span>
                )}
              </div>

              {/* Step Indicator: 1. เลือกข้อมูล -> 2. ตรวจและแก้ -> 3. ยืนยันบันทึก */}
              <nav aria-label="ขั้นตอนการเพิ่มสินค้า" className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => step !== "done" && setStep("select")}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                    step === "select"
                      ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                      : "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                  }`}
                >
                  {step !== "select" && <CheckCircle2 className="size-3" aria-hidden="true" />}
                  1. เลือกข้อมูล
                </button>
                <span className="text-[var(--pk-text-muted)]" aria-hidden="true">
                  →
                </span>
                <button
                  type="button"
                  disabled={draftRows.length === 0 || step === "done"}
                  onClick={() => setStep("review")}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    step === "review"
                      ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)]"
                      : step === "done"
                        ? "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                        : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]"
                  }`}
                >
                  {step === "done" && <CheckCircle2 className="size-3" aria-hidden="true" />}
                  2. ตรวจและแก้
                </button>
                <span className="text-[var(--pk-text-muted)]" aria-hidden="true">
                  →
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                    step === "done"
                      ? "bg-[var(--pk-success)] text-white"
                      : "bg-[var(--pk-surface-subtle)] text-[var(--pk-text-muted)]"
                  }`}
                >
                  3. ยืนยันบันทึก
                </span>
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {step === "select" && draftRows.length > 0 && (
                <button
                  type="button"
                  data-testid="header-go-review-btn"
                  onClick={() => setStep("review")}
                  className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--pk-accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--pk-accent)] hover:opacity-90 cursor-pointer"
                >
                  ไปตรวจ ({draftRows.length.toLocaleString("th-TH")})
                  <ArrowRight className="size-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="ปิดหน้าต่างเพิ่มสินค้า"
                data-testid="close-add-product-modal-btn"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)] hover:bg-[var(--pk-surface-subtle)] cursor-pointer"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 3 Clear Input Tabs (visible on Step 1) */}
          {step === "select" && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-0.5">
              <div
                role="tablist"
                aria-label="เลือกวิธีนำเข้าสินค้า"
                className="grid grid-cols-3 sm:inline-flex rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-1 gap-1"
              >
                {(
                  [
                    { id: "file", label: "ไฟล์ / วางตาราง", icon: FileSpreadsheet },
                    { id: "screenshot", label: "รูปแคป", icon: Camera },
                    { id: "quick", label: "ลิงก์ / กรอกเอง", icon: Link2 },
                  ] as Array<{
                    id: AddProductTab;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`import-tab-${tab.id}`}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--pk-surface)] text-[var(--pk-accent)] shadow-xs"
                          : "text-[var(--pk-text-secondary)] hover:text-[var(--pk-text)]"
                      }`}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-[var(--pk-text-muted)]">
                <ClipboardPaste className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
                รองรับ Ctrl+V / Cmd+V แยกรูปภาพ ตาราง และลิงก์อัตโนมัติ
              </span>
            </div>
          )}

          {pasteNotice && (
            <div
              role="status"
              data-testid="modal-paste-notice"
              className="rounded-lg bg-[var(--pk-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-accent)]"
            >
              {pasteNotice}
            </div>
          )}
        </header>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {/* Keep Step 1 tabs mounted via CSS hidden while on Step 1/2 so switching tabs for T13 enrichment never loses state or OCR queue! */}
          <div className={step === "select" ? "block" : "hidden"}>
            <div className={activeTab === "file" ? "block" : "hidden"}>
              <BulkImportTab
                platform={platform}
                accountId={accountId}
                existingDraftCount={draftRows.length}
                unitMode={unitMode}
                onUnitModeChange={(mode) => {
                  setUnitMode(mode);
                  setDraftMeta((prev) => ({ ...prev, unitMode: mode }));
                }}
                onInputMutated={handleInputMutated}
                onApplyDrafts={handleBulkApplyDrafts}
                pasteHandlerRef={bulkPasteRef}
              />
            </div>

            <div className={activeTab === "screenshot" ? "block" : "hidden"}>
              <ScreenshotImportTab
                platform={platform}
                accountId={accountId}
                activeDraft={activeDraft}
                onInputMutated={() => handleInputMutated({ importMethod: "screenshot" })}
                onMergeIntoActiveDraft={handleMergeScreenshotIntoActiveDraft}
                onAddDraftAndReview={handleAddScreenshotDraftAndReview}
                onGoToReview={() => setStep("review")}
                pasteFilesHandlerRef={screenshotPasteRef}
              />
            </div>

            <div className={activeTab === "quick" ? "block" : "hidden"}>
              <QuickImportTab
                platform={platform}
                accountId={accountId}
                activeDraft={activeDraft}
                activeDraftSyncVersion={activeDraftSyncVersion}
                onUpsertActiveDraft={handleUpsertActiveDraft}
                onAddMultipleDraftsAndReview={handleAddMultipleQuickDraftsAndReview}
                onAttachScreenshotToDraft={handleAttachScreenshotToDraft}
                onSendDraftToReview={handleSendQuickDraftToReview}
                onOpenProduct={onOpenProduct}
                pasteTextHandlerRef={quickPasteRef}
              />
            </div>
          </div>

          {/* Step 2 & Step 3: Shared Review & Chunked Commit Pipeline */}
          {(step === "review" || step === "done") && (
            <ImportReviewTable
              platform={platform}
              accountId={accountId}
              accountName={accountName}
              draftRows={draftRows}
              parseIssuesByRowId={parseIssuesByRowId}
              meta={draftMeta}
              onUpdateDraftRow={handleUpdateDraftRowInReview}
              onBackToInput={() => setStep("select")}
              onCommitFinished={handleCommitFinished}
              onViewImportedProducts={handleViewImportedProducts}
              onImportMore={handleImportMore}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function AddProductModal(props: AddProductModalProps) {
  if (!props.open) return null;
  return (
    <AddProductModalContent
      key={props.initialTab ?? "file"}
      initialTab={props.initialTab}
      platform={props.platform}
      accountId={props.accountId}
      accountName={props.accountName}
      onClose={props.onClose}
      onCommitted={props.onCommitted}
      onOpenProduct={props.onOpenProduct}
    />
  );
}
