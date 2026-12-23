"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Loader2,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  SquareX,
  X,
  XCircle,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  exportFailedRowsCsv,
  type CsvValidationIssue,
  type DraftRowEvaluationStatus,
  type EvaluatedImportRow,
} from "@/lib/domain/csv-import";
import {
  applyUserDraftEdit,
  computeDraftRevision,
  resolveDraftConflict,
  type ImportDraftRow,
} from "@/lib/domain/import-draft";
import {
  calculateCommissionAndBreakEven,
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
  parseBahtInputStrict,
  parsePercentInputStrict,
  type CapPolicy,
} from "@/lib/domain/commission";
import {
  DRAFT_FIELD_LABEL_TH,
  formatDraftValueTh,
  IMPORT_METHOD_LABEL_TH,
  type AddProductCommitSummary,
  type ImportCommitChunkResponse,
  type ImportDraftMetaContext,
  type ImportPreviewApiResponse,
} from "./types";

const COMMIT_CHUNK_SIZE = 500;

type ReviewFilterTab = "all" | "valid" | "invalid" | "conflict" | "identical";

interface CommitProgressState {
  status: "idle" | "committing" | "partial_stopped" | "done" | "error";
  batchId: string;
  revisionHash: string;
  chunks: ImportDraftRow[][];
  selectedRowIdsForSingleChunk?: string[];
  nextChunkIndex: number;
  completedChunks: number;
  totalChunks: number;
  summary: AddProductCommitSummary;
  errorTh: string | null;
  isStaleRevision?: boolean;
}

interface InlineEditDraftState {
  rowId: string;
  externalProductId: string;
  shopId: string;
  shopName: string;
  title: string;
  skuId: string;
  variantName: string;
  listPriceBaht: string;
  eligibleBaseBaht: string;
  commissionPct: string;
  capPolicy: CapPolicy;
  capBaht: string;
  stock: string;
  canAttach: "yes" | "no" | "unknown";
  errorTh: string | null;
}

function satangToEditStr(satang: number | null | undefined): string {
  if (satang === null || satang === undefined || !Number.isFinite(satang)) return "";
  const baht = satang / 100;
  return baht % 1 === 0 ? String(baht) : baht.toFixed(2).replace(/0$/, "");
}

function bpsToEditStr(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "";
  const pct = bps / 100;
  return pct % 1 === 0 ? String(pct) : pct.toFixed(2).replace(/0$/, "");
}

function compactDraftRowsForTransport(rows: ImportDraftRow[]): ImportDraftRow[] {
  if (rows.length <= 500) return rows;
  // For large 1,000–10,000+ row batches, strip bulky per-row rawValues/provenance duplicates
  // to stay well within request body budgets while preserving exact computeDraftRevision hash!
  return rows.map((r) => ({
    ...r,
    rawValues: {},
    provenance: {},
    unconfirmedFields: r.unconfirmedFields,
    conflicts: r.conflicts,
  }));
}

function normalizePreviewResponse(
  raw: Record<string, unknown>,
  platform: PlatformId,
  accountId: string,
  fallbackRevision: string
): ImportPreviewApiResponse {
  const rows = Array.isArray(raw.rows) ? (raw.rows as EvaluatedImportRow[]) : [];
  const rawSummary = (raw.summary ?? {}) as Record<string, unknown>;
  const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

  const newCount = num(rawSummary.newCount, rows.filter((r) => r.status === "new").length);
  const updateCount = num(rawSummary.updateCount, rows.filter((r) => r.status === "update").length);
  const identicalCount = num(
    rawSummary.identicalCount,
    rows.filter((r) => r.status === "identical").length
  );
  const conflictCount = num(
    rawSummary.conflictCount,
    rows.filter((r) => r.status === "conflict").length
  );
  const duplicateInFileCount = num(
    rawSummary.duplicateInFileCount ?? rawSummary.inFileDuplicateCount,
    rows.filter((r) => r.status === "in_file_duplicate").length
  );
  const invalidCount = num(
    rawSummary.invalidCount,
    rows.filter((r) => r.status === "invalid").length
  );
  const demoCollisionCount = num(
    rawSummary.demoCollisionCount,
    rows.filter((r) => r.isDemoCollision).length
  );

  return {
    ok: raw.ok !== false,
    revisionHash: typeof raw.revisionHash === "string" ? raw.revisionHash : fallbackRevision,
    accountId: typeof raw.accountId === "string" ? raw.accountId : accountId,
    platform:
      raw.platform === "shopee" || raw.platform === "tiktok_shop" ? raw.platform : platform,
    totalRows: num(raw.totalRows, rows.length),
    summary: {
      newCount,
      updateCount,
      identicalCount,
      conflictCount,
      duplicateInFileCount,
      invalidCount,
      commitEligibleCount: num(rawSummary.commitEligibleCount, newCount + updateCount),
      demoCollisionCount,
    },
    rows,
    issues: Array.isArray(raw.issues) ? (raw.issues as CsvValidationIssue[]) : [],
    sourceLabelTh: typeof raw.sourceLabelTh === "string" ? raw.sourceLabelTh : undefined,
    messageTh: typeof raw.messageTh === "string" ? raw.messageTh : undefined,
  };
}

function StatusBadge({ status }: { status: DraftRowEvaluationStatus }) {
  switch (status) {
    case "new":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-success-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--pk-success)]">
          <PlusCircle className="size-3" aria-hidden="true" />
          ใหม่
        </span>
      );
    case "update":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-info-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--pk-info)]">
          <RefreshCw className="size-3" aria-hidden="true" />
          อัปเดต
        </span>
      );
    case "identical":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--pk-text-muted)]">
          <CheckCircle2 className="size-3" aria-hidden="true" />
          เหมือนเดิม
        </span>
      );
    case "conflict":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-warning-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--pk-warning)]">
          <AlertTriangle className="size-3" aria-hidden="true" />
          ขัดแย้ง
        </span>
      );
    case "in_file_duplicate":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-warning-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--pk-warning)]">
          <Copy className="size-3" aria-hidden="true" />
          ซ้ำในไฟล์
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pk-danger-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--pk-danger)]">
          <XCircle className="size-3" aria-hidden="true" />
          ต้องแก้
        </span>
      );
  }
}

export interface ImportReviewTableProps {
  platform: PlatformId;
  accountId: string;
  accountName: string;
  draftRows: ImportDraftRow[];
  parseIssuesByRowId: Record<string, CsvValidationIssue[]>;
  meta: ImportDraftMetaContext;
  onUpdateDraftRow: (rowId: string, updater: (prev: ImportDraftRow) => ImportDraftRow) => void;
  onBackToInput: () => void;
  onCommitFinished: (summary: AddProductCommitSummary) => void;
  onViewImportedProducts: (summary: AddProductCommitSummary) => void;
  onImportMore: (summary: AddProductCommitSummary) => void;
}

export function ImportReviewTable({
  platform,
  accountId,
  accountName,
  draftRows,
  parseIssuesByRowId,
  meta,
  onUpdateDraftRow,
  onBackToInput,
  onCommitFinished,
  onViewImportedProducts,
  onImportMore,
}: ImportReviewTableProps) {
  const localRevisionHash = useMemo(
    () =>
      computeDraftRevision(draftRows, {
        platform,
        accountId,
        unitMode: meta.unitMode,
        sheetName: meta.sheetName ?? "",
        headerRowIndex: meta.headerRowIndex ?? 0,
      }),
    [draftRows, platform, accountId, meta.unitMode, meta.sheetName, meta.headerRowIndex]
  );

  // Preview state keyed strictly to localRevisionHash so ANY change immediately invalidates stale results (T14!)
  const [previewState, setPreviewState] = useState<{
    revisionHash: string;
    data: ImportPreviewApiResponse | null;
    errorTh: string | null;
  }>({ revisionHash: "", data: null, errorTh: null });
  const [previewTick, setPreviewTick] = useState(0);

  // Rights confirmation strictly bound to the current verified server revisionHash (T14!)
  const [rightsConfirmedForRevision, setRightsConfirmedForRevision] = useState<string | null>(null);

  // Filters & row selection
  const [filterTab, setFilterTab] = useState<ReviewFilterTab>("all");
  const [selectValidOnly, setSelectValidOnly] = useState(true);
  const [manualDeselected, setManualDeselected] = useState<{
    revision: string;
    ids: Set<string>;
  }>({ revision: "", ids: new Set() });

  // Inline row editor state
  const [editingRow, setEditingRow] = useState<InlineEditDraftState | null>(null);

  // Chunked commit state
  const [commitState, setCommitState] = useState<CommitProgressState>({
    status: "idle",
    batchId: "",
    revisionHash: "",
    chunks: [],
    nextChunkIndex: 0,
    completedChunks: 0,
    totalChunks: 0,
    summary: {
      batchId: "",
      addedProducts: 0,
      updatedProducts: 0,
      addedSkus: 0,
      updatedSkus: 0,
      skippedIdentical: 0,
      failedRows: 0,
      importedProductPks: [],
    },
    errorTh: null,
  });

  const previewAbortRef = useRef<AbortController | null>(null);
  const commitAbortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Trigger POST /api/imports/preview with strict AbortController cancellation on any draft/scope change
  useEffect(() => {
    if (draftRows.length === 0) return;

    const ctrl = new AbortController();
    previewAbortRef.current?.abort();
    previewAbortRef.current = ctrl;

    const transportRows = compactDraftRowsForTransport(draftRows);

    (async () => {
      try {
        const res = await fetch("/api/imports/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            platform,
            accountId,
            draftRows: transportRows,
            commissionUnitMode: meta.unitMode,
            sheetName: meta.sheetName ?? "",
            headerRowIndex: meta.headerRowIndex ?? 0,
            importMethod: meta.importMethod,
            fileName: meta.fileName,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (ctrl.signal.aborted) return;

        if (!res.ok) {
          setPreviewState({
            revisionHash: localRevisionHash,
            data: null,
            errorTh:
              typeof json.messageTh === "string"
                ? json.messageTh
                : "ตรวจสอบข้อมูลนำเข้าไม่สำเร็จ",
          });
          return;
        }

        const normalized = normalizePreviewResponse(json, platform, accountId, localRevisionHash);

        // Merge client-side parseIssuesByRowId (e.g. XLSX precision/formula warnings) if server didn't see them
        if (Object.keys(parseIssuesByRowId).length > 0) {
          normalized.rows = normalized.rows.map((ev) => {
            const extra = parseIssuesByRowId[ev.row.rowId];
            if (!extra || extra.length === 0) return ev;
            const existingMsgs = new Set(ev.issues.map((i) => `${i.field}::${i.messageTh}`));
            const mergedIssues = [
              ...ev.issues,
              ...extra.filter((i) => !existingMsgs.has(`${i.field}::${i.messageTh}`)),
            ];
            const hasBlocking = mergedIssues.some((i) => i.severity === "error");
            return {
              ...ev,
              issues: mergedIssues,
              status: hasBlocking ? "invalid" : ev.status,
              reasonTh:
                hasBlocking && ev.status !== "invalid"
                  ? mergedIssues.find((i) => i.severity === "error")?.messageTh ?? ev.reasonTh
                  : ev.reasonTh,
            };
          });
          normalized.summary.invalidCount = normalized.rows.filter(
            (r) => r.status === "invalid"
          ).length;
          normalized.summary.newCount = normalized.rows.filter((r) => r.status === "new").length;
          normalized.summary.updateCount = normalized.rows.filter(
            (r) => r.status === "update"
          ).length;
          normalized.summary.commitEligibleCount =
            normalized.summary.newCount + normalized.summary.updateCount;
        }

        setPreviewState({
          revisionHash: localRevisionHash,
          data: normalized,
          errorTh: null,
        });
      } catch (err) {
        if (ctrl.signal.aborted || (err as Error).name === "AbortError") return;
        setPreviewState({
          revisionHash: localRevisionHash,
          data: null,
          errorTh: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อตรวจสอบข้อมูลได้",
        });
      }
    })();

    return () => {
      ctrl.abort();
    };
  }, [
    draftRows,
    platform,
    accountId,
    meta.unitMode,
    meta.sheetName,
    meta.headerRowIndex,
    meta.importMethod,
    meta.fileName,
    localRevisionHash,
    parseIssuesByRowId,
    previewTick,
  ]);

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
      commitAbortRef.current?.abort();
    };
  }, []);

  const previewLoading = draftRows.length > 0 && previewState.revisionHash !== localRevisionHash;
  const activePreview =
    previewState.revisionHash === localRevisionHash ? previewState.data : null;
  const previewError =
    previewState.revisionHash === localRevisionHash ? previewState.errorTh : null;

  const currentServerRevision = activePreview?.revisionHash ?? "";
  const isRightsConfirmed =
    Boolean(currentServerRevision) &&
    !previewLoading &&
    rightsConfirmedForRevision === currentServerRevision;

  // Map latest client draft rows by rowId so provenance/conflicts are always fresh
  const draftById = useMemo(() => {
    const m = new Map<string, ImportDraftRow>();
    for (const r of draftRows) {
      m.set(r.rowId, r);
    }
    return m;
  }, [draftRows]);

  const evaluatedRows = useMemo(() => activePreview?.rows ?? [], [activePreview]);

  const isRowCommittable = useCallback(
    (ev: EvaluatedImportRow): boolean => {
      if (ev.status !== "new" && ev.status !== "update") return false;
      const liveDraft = draftById.get(ev.row.rowId) ?? ev.row;
      if (liveDraft.conflicts.some((c) => !c.chosen)) return false;
      return true;
    },
    [draftById]
  );

  const deselectedSet = useMemo(
    () =>
      manualDeselected.revision === currentServerRevision
        ? manualDeselected.ids
        : new Set<string>(),
    [manualDeselected, currentServerRevision]
  );

  const selectedCommittableRows = useMemo(() => {
    return evaluatedRows.filter((ev) => {
      if (!isRowCommittable(ev)) return false;
      if (deselectedSet.has(ev.row.rowId)) return false;
      return true;
    });
  }, [evaluatedRows, isRowCommittable, deselectedSet]);

  const filteredRows = useMemo(() => {
    switch (filterTab) {
      case "valid":
        return evaluatedRows.filter((r) => r.status === "new" || r.status === "update");
      case "invalid":
        return evaluatedRows.filter(
          (r) => r.status === "invalid" || r.status === "in_file_duplicate"
        );
      case "conflict":
        return evaluatedRows.filter((r) => {
          const live = draftById.get(r.row.rowId) ?? r.row;
          return r.status === "conflict" || live.conflicts.some((c) => !c.chosen);
        });
      case "identical":
        return evaluatedRows.filter((r) => r.status === "identical");
      default:
        return evaluatedRows;
    }
  }, [evaluatedRows, filterTab, draftById]);

  const failedRowsCount = useMemo(
    () =>
      evaluatedRows.filter(
        (r) => r.status === "invalid" || r.status === "conflict" || r.status === "in_file_duplicate"
      ).length,
    [evaluatedRows]
  );

  // TanStack Virtualizer so 10,000+ rows scroll at 60fps without freezing DOM (T17!)
  const rowVirtualizer = useVirtualizer({
    count: filteredRows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 86,
    overscan: 10,
  });

  const toggleRowSelection = (rowId: string) => {
    setManualDeselected((prev) => {
      const next =
        prev.revision === currentServerRevision ? new Set(prev.ids) : new Set<string>();
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return { revision: currentServerRevision, ids: next };
    });
  };

  const handleDownloadFailedCsv = () => {
    if (!activePreview) return;
    const csvContent = exportFailedRowsCsv(activePreview.rows, activePreview.issues);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pakclip-failed-rows-${platform}-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const openInlineEditor = (ev: EvaluatedImportRow) => {
    const r = draftById.get(ev.row.rowId) ?? ev.row;
    setEditingRow({
      rowId: r.rowId,
      externalProductId: r.externalProductId ?? "",
      shopId: r.shopId ?? "",
      shopName: r.shopName ?? "",
      title: r.title ?? "",
      skuId: r.skuId ?? "",
      variantName: r.variantName ?? "",
      listPriceBaht: satangToEditStr(r.listPriceSatang),
      eligibleBaseBaht: satangToEditStr(r.eligibleBaseSatang),
      commissionPct: bpsToEditStr(r.commissionBps),
      capPolicy: r.capPolicy,
      capBaht: satangToEditStr(r.capSatang),
      stock: r.stock !== null ? String(r.stock) : "",
      canAttach: r.canAttach,
      errorTh: null,
    });
  };

  const saveInlineEditor = () => {
    if (!editingRow) return;

    const listP = parseBahtInputStrict(editingRow.listPriceBaht, {
      allowEmpty: true,
      labelTh: "ราคาเต็ม",
    });
    if (!listP.ok) {
      setEditingRow({ ...editingRow, errorTh: listP.errorTh });
      return;
    }
    const baseP = parseBahtInputStrict(editingRow.eligibleBaseBaht, {
      allowEmpty: true,
      labelTh: "ฐานคิดค่าคอมฯ",
    });
    if (!baseP.ok) {
      setEditingRow({ ...editingRow, errorTh: baseP.errorTh });
      return;
    }
    const rateP = parsePercentInputStrict(editingRow.commissionPct, { allowEmpty: true });
    if (!rateP.ok) {
      setEditingRow({ ...editingRow, errorTh: rateP.errorTh });
      return;
    }
    const capP = parseBahtInputStrict(editingRow.capBaht, {
      allowEmpty: true,
      labelTh: "เพดานค่าคอมฯ",
    });
    if (!capP.ok) {
      setEditingRow({ ...editingRow, errorTh: capP.errorTh });
      return;
    }
    if (editingRow.capPolicy === "capped" && capP.satang === null) {
      setEditingRow({
        ...editingRow,
        errorTh: "เมื่อเลือกมีเพดาน (capped) กรุณากรอกจำนวนเพดาน (รองรับ 0 บาท)",
      });
      return;
    }
    let stockVal: number | null = null;
    if (editingRow.stock.trim() !== "") {
      if (!/^\d+$/.test(editingRow.stock.trim())) {
        setEditingRow({ ...editingRow, errorTh: "สต๊อกต้องเป็นจำนวนเต็มไม่ติดลบ" });
        return;
      }
      stockVal = parseInt(editingRow.stock.trim(), 10);
    }

    onUpdateDraftRow(editingRow.rowId, (prev) => {
      let next = prev;
      next = applyUserDraftEdit(
        next,
        "externalProductId",
        editingRow.externalProductId.trim() || null
      );
      next = applyUserDraftEdit(next, "shopId", editingRow.shopId.trim() || null);
      next = applyUserDraftEdit(next, "shopName", editingRow.shopName.trim() || null);
      next = applyUserDraftEdit(next, "title", editingRow.title.trim() || null);
      next = applyUserDraftEdit(next, "skuId", editingRow.skuId.trim() || null);
      next = applyUserDraftEdit(next, "variantName", editingRow.variantName.trim() || null);
      next = applyUserDraftEdit(next, "listPriceSatang", listP.satang);
      next = applyUserDraftEdit(next, "eligibleBaseSatang", baseP.satang);
      next = applyUserDraftEdit(next, "commissionBps", rateP.bps);
      next = applyUserDraftEdit(next, "capPolicy", editingRow.capPolicy);
      next = applyUserDraftEdit(
        next,
        "capSatang",
        editingRow.capPolicy === "capped" ? capP.satang : null
      );
      next = applyUserDraftEdit(next, "stock", stockVal);
      next = applyUserDraftEdit(next, "canAttach", editingRow.canAttach);
      return next;
    });

    setEditingRow(null);
  };

  // Sequential Chunked Commit Executor (supports start & resume without duplicating already-committed chunks!)
  const executeCommitFromChunk = useCallback(
    async (params: {
      batchId: string;
      revisionHash: string;
      chunks: ImportDraftRow[][];
      selectedRowIdsForSingleChunk?: string[];
      startIndex: number;
      initialSummary: AddProductCommitSummary;
    }) => {
      const ctrl = new AbortController();
      commitAbortRef.current?.abort();
      commitAbortRef.current = ctrl;

      const totalChunks = params.chunks.length;
      const acc: AddProductCommitSummary = {
        ...params.initialSummary,
        importedProductPks: [...params.initialSummary.importedProductPks],
      };
      const pkSet = new Set(acc.importedProductPks);

      setCommitState({
        status: "committing",
        batchId: params.batchId,
        revisionHash: params.revisionHash,
        chunks: params.chunks,
        selectedRowIdsForSingleChunk: params.selectedRowIdsForSingleChunk,
        nextChunkIndex: params.startIndex,
        completedChunks: params.startIndex,
        totalChunks,
        summary: acc,
        errorTh: null,
        isStaleRevision: false,
      });

      const observedAt = new Date().toISOString();
      const effectiveAccountId = activePreview?.accountId || accountId;

      for (let idx = params.startIndex; idx < totalChunks; idx++) {
        if (ctrl.signal.aborted) {
          setCommitState((prev) => ({
            ...prev,
            status: "partial_stopped",
            nextChunkIndex: idx,
            errorTh: `ยกเลิกการบันทึกที่ชุด ${idx + 1}/${totalChunks} — ชุดก่อนหน้าบันทึกสำเร็จแล้ว ${idx} ชุด`,
          }));
          return;
        }

        const chunkRows = params.chunks[idx];
        try {
          const payload: Record<string, unknown> = {
            platform,
            accountId: effectiveAccountId,
            batchId: params.batchId,
            revisionHash: params.revisionHash,
            rightsConfirmed: true,
            importMethod: meta.importMethod,
            fileName: meta.fileName,
            observedAt,
            chunkIndex: idx,
            totalChunks,
            draftRows: chunkRows,
            commissionUnitMode: meta.unitMode,
            sheetName: meta.sheetName ?? "",
            headerRowIndex: meta.headerRowIndex ?? 0,
          };

          if (totalChunks === 1 && params.selectedRowIdsForSingleChunk) {
            payload.selectedRowIds = params.selectedRowIdsForSingleChunk;
          }

          const res = await fetch("/api/imports/commit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: ctrl.signal,
            body: JSON.stringify(payload),
          });
          const data = (await res.json().catch(() => ({}))) as ImportCommitChunkResponse;

          if (!res.ok) {
            const isStale = res.status === 409 && data.code === "STALE_REVISION";
            if (isStale) {
              setRightsConfirmedForRevision(null);
            }
            setCommitState({
              status: idx > 0 ? "partial_stopped" : "error",
              batchId: params.batchId,
              revisionHash: params.revisionHash,
              chunks: params.chunks,
              selectedRowIdsForSingleChunk: params.selectedRowIdsForSingleChunk,
              nextChunkIndex: idx,
              completedChunks: idx,
              totalChunks,
              summary: { ...acc, importedProductPks: Array.from(pkSet) },
              errorTh:
                data.messageTh ||
                (isStale
                  ? "ข้อมูลมีการเปลี่ยนแปลงหลังการตรวจสอบ กรุณากดตรวจสอบและยืนยันสิทธิ์ใหม่อีกครั้ง"
                  : `บันทึกชุดที่ ${idx + 1}/${totalChunks} ไม่สำเร็จ (HTTP ${res.status})`),
              isStaleRevision: isStale,
            });
            return;
          }

          acc.addedProducts += data.addedProducts ?? data.insertedProducts ?? 0;
          acc.updatedProducts += data.updatedProducts ?? 0;
          acc.addedSkus += data.addedSkus ?? data.insertedVariants ?? 0;
          acc.updatedSkus += data.updatedSkus ?? data.updatedVariants ?? 0;
          acc.skippedIdentical += data.skippedIdentical ?? 0;
          acc.failedRows += data.failedRows ?? 0;
          for (const pk of data.importedProductPks ?? []) {
            pkSet.add(pk);
          }
          acc.importedProductPks = Array.from(pkSet);

          setCommitState((prev) => ({
            ...prev,
            nextChunkIndex: idx + 1,
            completedChunks: idx + 1,
            summary: { ...acc },
          }));
        } catch (err) {
          const aborted = ctrl.signal.aborted || (err as Error).name === "AbortError";
          setCommitState({
            status: idx > 0 || aborted ? "partial_stopped" : "error",
            batchId: params.batchId,
            revisionHash: params.revisionHash,
            chunks: params.chunks,
            selectedRowIdsForSingleChunk: params.selectedRowIdsForSingleChunk,
            nextChunkIndex: idx,
            completedChunks: idx,
            totalChunks,
            summary: { ...acc, importedProductPks: Array.from(pkSet) },
            errorTh: aborted
              ? `หยุดการบันทึกที่ชุด ${idx + 1}/${totalChunks} (บันทึกสำเร็จไปแล้ว ${idx} ชุด — กด "ทำต่อ" ได้โดยไม่ซ้ำ)`
              : `การเชื่อมต่อขาดหายที่ชุด ${idx + 1}/${totalChunks} (บันทึกสำเร็จไปแล้ว ${idx} ชุด — กด "ทำต่อ" ได้โดยไม่ซ้ำ)`,
          });
          return;
        }
      }

      const finalSummary: AddProductCommitSummary = {
        ...acc,
        importedProductPks: Array.from(pkSet),
      };

      setCommitState({
        status: "done",
        batchId: params.batchId,
        revisionHash: params.revisionHash,
        chunks: params.chunks,
        nextChunkIndex: totalChunks,
        completedChunks: totalChunks,
        totalChunks,
        summary: finalSummary,
        errorTh: null,
      });
      onCommitFinished(finalSummary);
    },
    [platform, accountId, activePreview?.accountId, meta, onCommitFinished]
  );

  const handleStartCommit = () => {
    if (commitState.status === "committing") return;
    if (!activePreview || !isRightsConfirmed) return;

    const chosenRows = selectedCommittableRows.map(
      (ev) => draftById.get(ev.row.rowId) ?? ev.row
    );
    if (chosenRows.length === 0) return;

    const batchId = `batch_${currentServerRevision.replace(/^rev_/, "").slice(0, 12)}_${Date.now()}`;
    const compactAll = compactDraftRowsForTransport(draftRows);
    const compactChosen = compactDraftRowsForTransport(chosenRows);

    let chunks: ImportDraftRow[][];
    let selectedRowIdsForSingleChunk: string[] | undefined;

    if (compactAll.length <= COMMIT_CHUNK_SIZE) {
      // Single chunk: send all draftRows + selectedRowIds so server revisionHash matches computeDraftRevision(allRows, meta) 100%!
      chunks = [compactAll];
      selectedRowIdsForSingleChunk = chosenRows.map((r) => r.rowId);
    } else if (compactChosen.length <= COMMIT_CHUNK_SIZE) {
      // Total draft > 500 but user selected <= 500 valid rows: split chosen into 2 chunks or send all rows in chunks
      const mid = Math.max(1, Math.ceil(compactChosen.length / 2));
      chunks =
        compactChosen.length > 1
          ? [compactChosen.slice(0, mid), compactChosen.slice(mid)]
          : [compactChosen];
    } else {
      chunks = [];
      for (let i = 0; i < compactChosen.length; i += COMMIT_CHUNK_SIZE) {
        chunks.push(compactChosen.slice(i, i + COMMIT_CHUNK_SIZE));
      }
    }

    void executeCommitFromChunk({
      batchId,
      revisionHash: currentServerRevision,
      chunks,
      selectedRowIdsForSingleChunk,
      startIndex: 0,
      initialSummary: {
        batchId,
        addedProducts: 0,
        updatedProducts: 0,
        addedSkus: 0,
        updatedSkus: 0,
        skippedIdentical: activePreview.summary.identicalCount,
        failedRows: 0,
        importedProductPks: [],
      },
    });
  };

  const handleResumeCommit = () => {
    if (commitState.status !== "partial_stopped") return;
    void executeCommitFromChunk({
      batchId: commitState.batchId,
      revisionHash: commitState.revisionHash,
      chunks: commitState.chunks,
      selectedRowIdsForSingleChunk: commitState.selectedRowIdsForSingleChunk,
      startIndex: commitState.nextChunkIndex,
      initialSummary: commitState.summary,
    });
  };

  // Step 3 Final Summary Card
  if (commitState.status === "done") {
    const s = commitState.summary;
    return (
      <div
        data-testid="import-commit-summary"
        className="rounded-xl border border-[var(--pk-success)]/40 bg-[var(--pk-surface)] p-6 space-y-5"
      >
        <div className="flex items-start gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--pk-success-soft)] text-[var(--pk-success)]">
            <CheckCircle2 className="size-6" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[var(--pk-text)]">
              ยืนยันบันทึกข้อมูลสำเร็จ ({PLATFORM_META[platform].label})
            </h3>
            <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">
              บัญชี: <strong className="text-[var(--pk-text-secondary)]">{accountName}</strong> •
              รหัสชุดนำเข้า: <span className="font-mono">{s.batchId}</span> • แหล่งข้อมูล:{" "}
              <strong>MANUAL_IMPORT</strong> (ไม่ปนกับข้อมูล DEMO และไม่อ้างสถานะ LIVE)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
          <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-success-soft)]/50 p-3">
            <p className="text-[11px] font-medium text-[var(--pk-text-secondary)]">เพิ่มสินค้า</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-[var(--pk-success)]">
              {s.addedProducts.toLocaleString("th-TH")}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-info-soft)]/50 p-3">
            <p className="text-[11px] font-medium text-[var(--pk-text-secondary)]">อัปเดตสินค้า</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-[var(--pk-info)]">
              {s.updatedProducts.toLocaleString("th-TH")}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-3">
            <p className="text-[11px] font-medium text-[var(--pk-text-secondary)]">เพิ่ม SKU</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-[var(--pk-text)]">
              {s.addedSkus.toLocaleString("th-TH")}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-3">
            <p className="text-[11px] font-medium text-[var(--pk-text-secondary)]">อัปเดต SKU</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-[var(--pk-text)]">
              {s.updatedSkus.toLocaleString("th-TH")}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-3">
            <p className="text-[11px] font-medium text-[var(--pk-text-secondary)]">ข้ามเหมือนเดิม</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-[var(--pk-text-muted)]">
              {s.skippedIdentical.toLocaleString("th-TH")}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-danger-soft)]/50 p-3">
            <p className="text-[11px] font-medium text-[var(--pk-text-secondary)]">ผิดพลาด</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-[var(--pk-danger)]">
              {s.failedRows.toLocaleString("th-TH")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[var(--pk-border)]">
          <button
            type="button"
            data-testid="import-more-btn"
            onClick={() => onImportMore(s)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-4 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer"
          >
            <PlusCircle className="size-4 text-[var(--pk-accent)]" aria-hidden="true" />
            นำเข้าเพิ่ม
          </button>
          <button
            type="button"
            data-testid="view-imported-products-btn"
            onClick={() => onViewImportedProducts(s)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-5 py-2 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer"
          >
            ดูสินค้าที่เพิ่งนำเข้า
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Action & Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackToInput}
          disabled={commitState.status === "committing"}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer disabled:opacity-50"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          กลับไปขั้น 1 (แก้ไขต้นทาง / เพิ่มแหล่งข้อมูล)
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={previewLoading || commitState.status === "committing"}
            onClick={() => setPreviewTick((t) => t + 1)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${previewLoading ? "animate-spin" : ""}`} />
            ตรวจสอบอีกครั้ง
          </button>
          {failedRowsCount > 0 && (
            <button
              type="button"
              data-testid="download-failed-rows-btn"
              onClick={handleDownloadFailedCsv}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--pk-danger)]/40 bg-[var(--pk-danger-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-danger)] cursor-pointer"
            >
              <Download className="size-3.5" aria-hidden="true" />
              ดาวน์โหลดแถวที่ไม่ผ่าน (CSV • {failedRowsCount})
            </button>
          )}
        </div>
      </div>

      {/* Preview Loading / Error */}
      {previewLoading && (
        <div
          role="status"
          data-testid="preview-loading-indicator"
          className="flex items-center gap-2.5 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 text-xs text-[var(--pk-text-secondary)]"
        >
          <Loader2 className="size-4 animate-spin text-[var(--pk-accent)]" />
          <span>
            กำลังตรวจสอบ {draftRows.length.toLocaleString("th-TH")} แถว เทียบกับคลังสินค้าในบัญชี{" "}
            <strong>{accountName}</strong>...
          </span>
        </div>
      )}

      {previewError && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)] p-3.5 text-xs text-[var(--pk-danger)] flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4 shrink-0" />
            {previewError}
          </span>
          <button
            type="button"
            onClick={() => setPreviewTick((t) => t + 1)}
            className="rounded-md bg-[var(--pk-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--pk-text)] cursor-pointer"
          >
            ลองใหม่
          </button>
        </div>
      )}

      {/* Preview Summary Strip & Filter Tabs */}
      {activePreview && (
        <>
          <div
            data-testid="preview-summary-bar"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[var(--pk-text)]">
                ทั้งหมด {activePreview.totalRows.toLocaleString("th-TH")} แถว
              </span>
              <span className="rounded-full bg-[var(--pk-success-soft)] px-2.5 py-0.5 font-semibold text-[var(--pk-success)]">
                ใหม่: {activePreview.summary.newCount.toLocaleString("th-TH")}
              </span>
              <span className="rounded-full bg-[var(--pk-info-soft)] px-2.5 py-0.5 font-semibold text-[var(--pk-info)]">
                อัปเดต: {activePreview.summary.updateCount.toLocaleString("th-TH")}
              </span>
              <span className="rounded-full bg-[var(--pk-surface-subtle)] px-2.5 py-0.5 font-semibold text-[var(--pk-text-muted)]">
                เหมือนเดิม: {activePreview.summary.identicalCount.toLocaleString("th-TH")}
              </span>
              {activePreview.summary.conflictCount > 0 && (
                <span className="rounded-full bg-[var(--pk-warning-soft)] px-2.5 py-0.5 font-semibold text-[var(--pk-warning)]">
                  ขัดแย้ง: {activePreview.summary.conflictCount.toLocaleString("th-TH")}
                </span>
              )}
              {activePreview.summary.duplicateInFileCount > 0 && (
                <span className="rounded-full bg-[var(--pk-warning-soft)] px-2.5 py-0.5 font-semibold text-[var(--pk-warning)]">
                  ซ้ำในไฟล์: {activePreview.summary.duplicateInFileCount.toLocaleString("th-TH")}
                </span>
              )}
              {activePreview.summary.invalidCount > 0 && (
                <span className="rounded-full bg-[var(--pk-danger-soft)] px-2.5 py-0.5 font-semibold text-[var(--pk-danger)]">
                  ต้องแก้: {activePreview.summary.invalidCount.toLocaleString("th-TH")}
                </span>
              )}
              {activePreview.summary.demoCollisionCount > 0 && (
                <span className="rounded-full bg-[var(--pk-demo-bg)] px-2.5 py-0.5 font-semibold text-[var(--pk-demo-text)]">
                  รหัสชน DEMO: {activePreview.summary.demoCollisionCount} (แยกเป็นข้อมูลของฉัน)
                </span>
              )}
            </div>

            <label className="inline-flex min-h-[36px] items-center gap-2 text-xs font-semibold text-[var(--pk-text)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="select-valid-only-checkbox"
                checked={selectValidOnly}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSelectValidOnly(checked);
                  if (checked) {
                    setManualDeselected({ revision: currentServerRevision, ids: new Set() });
                  } else {
                    setManualDeselected({
                      revision: currentServerRevision,
                      ids: new Set(evaluatedRows.map((r) => r.row.rowId)),
                    });
                  }
                }}
                className="size-4 accent-[var(--pk-accent)]"
              />
              <span>
                เลือกเฉพาะแถวที่ผ่าน ({selectedCommittableRows.length.toLocaleString("th-TH")} แถว)
              </span>
            </label>
          </div>

          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="กรองสถานะแถว">
            {(
              [
                { id: "all", label: `ทั้งหมด (${evaluatedRows.length.toLocaleString("th-TH")})` },
                {
                  id: "valid",
                  label: `ผ่าน (${(activePreview.summary.newCount + activePreview.summary.updateCount).toLocaleString("th-TH")})`,
                },
                {
                  id: "invalid",
                  label: `ต้องแก้ (${(activePreview.summary.invalidCount + activePreview.summary.duplicateInFileCount).toLocaleString("th-TH")})`,
                },
                {
                  id: "conflict",
                  label: `ขัดแย้ง (${activePreview.summary.conflictCount.toLocaleString("th-TH")})`,
                },
                {
                  id: "identical",
                  label: `เหมือนเดิม (${activePreview.summary.identicalCount.toLocaleString("th-TH")})`,
                },
              ] as Array<{ id: ReviewFilterTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filterTab === tab.id}
                data-testid={`review-filter-${tab.id}`}
                onClick={() => setFilterTab(tab.id)}
                className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                  filterTab === tab.id
                    ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
                    : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Inline Row Editor Drawer (triggers clean re-preview & invalidates rights on Save!) */}
          {editingRow && (
            <div
              data-testid="inline-row-editor"
              className="rounded-xl border-2 border-[var(--pk-accent)] bg-[var(--pk-surface)] p-4 space-y-3 shadow-sm"
            >
              <div className="flex items-center justify-between border-b border-[var(--pk-border)] pb-2">
                <h4 className="text-xs font-bold text-[var(--pk-text)] flex items-center gap-1.5">
                  <Edit3 className="size-4 text-[var(--pk-accent)]" />
                  แก้ไขแถวข้อมูลโดยตรง (บันทึกแล้วระบบจะตรวจสอบใหม่ทันที)
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  aria-label="ปิดกล่องแก้ไขแถว"
                  className="rounded p-1 text-[var(--pk-text-muted)] hover:text-[var(--pk-text)] cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>

              {editingRow.errorTh && (
                <p role="alert" className="rounded bg-[var(--pk-danger-soft)] px-3 py-2 text-xs text-[var(--pk-danger)]">
                  {editingRow.errorTh}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">รหัสสินค้า *</span>
                  <input
                    type="text"
                    data-testid="inline-edit-product-id"
                    value={editingRow.externalProductId}
                    onChange={(e) =>
                      setEditingRow({ ...editingRow, externalProductId: e.target.value })
                    }
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">ชื่อสินค้า *</span>
                  <input
                    type="text"
                    data-testid="inline-edit-title"
                    value={editingRow.title}
                    onChange={(e) => setEditingRow({ ...editingRow, title: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">รหัสร้าน (Shop ID)</span>
                  <input
                    type="text"
                    value={editingRow.shopId}
                    onChange={(e) => setEditingRow({ ...editingRow, shopId: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">ชื่อร้านค้า</span>
                  <input
                    type="text"
                    value={editingRow.shopName}
                    onChange={(e) => setEditingRow({ ...editingRow, shopName: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">SKU (ว่าง = ระดับสินค้า)</span>
                  <input
                    type="text"
                    value={editingRow.skuId}
                    onChange={(e) => setEditingRow({ ...editingRow, skuId: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">รุ่น / ตัวเลือก</span>
                  <input
                    type="text"
                    value={editingRow.variantName}
                    onChange={(e) => setEditingRow({ ...editingRow, variantName: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">ราคาเต็ม (บาท)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editingRow.listPriceBaht}
                    onChange={(e) => setEditingRow({ ...editingRow, listPriceBaht: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-right tabular-nums text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">ฐานคิดคอมฯ (บาท)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editingRow.eligibleBaseBaht}
                    onChange={(e) =>
                      setEditingRow({ ...editingRow, eligibleBaseBaht: e.target.value })
                    }
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-right tabular-nums text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">อัตราคอมฯ (%)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editingRow.commissionPct}
                    onChange={(e) => setEditingRow({ ...editingRow, commissionPct: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-right tabular-nums text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">เพดาน</span>
                  <select
                    value={editingRow.capPolicy}
                    onChange={(e) =>
                      setEditingRow({ ...editingRow, capPolicy: e.target.value as CapPolicy })
                    }
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 text-xs"
                  >
                    <option value="unknown">ไม่ทราบ</option>
                    <option value="none">ไม่มีเพดาน</option>
                    <option value="capped">มีเพดาน</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">เพดาน (บาท)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={editingRow.capPolicy !== "capped"}
                    value={editingRow.capBaht}
                    onChange={(e) => setEditingRow({ ...editingRow, capBaht: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-right tabular-nums text-xs disabled:opacity-50"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">สต๊อก</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={editingRow.stock}
                    onChange={(e) => setEditingRow({ ...editingRow, stock: e.target.value })}
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 text-right tabular-nums text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">สถานะปัก</span>
                  <select
                    value={editingRow.canAttach}
                    onChange={(e) =>
                      setEditingRow({
                        ...editingRow,
                        canAttach: e.target.value as "yes" | "no" | "unknown",
                      })
                    }
                    className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 text-xs"
                  >
                    <option value="unknown">รอตรวจในแอป</option>
                    <option value="yes">ผู้ใช้ระบุว่าปักได้</option>
                    <option value="no">ปักไม่ได้</option>
                  </select>
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="min-h-[38px] rounded-lg border border-[var(--pk-border)] px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  data-testid="inline-edit-save-btn"
                  onClick={saveInlineEditor}
                  className="min-h-[38px] rounded-lg bg-[var(--pk-accent)] px-4 py-1.5 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer"
                >
                  บันทึกการแก้และตรวจใหม่
                </button>
              </div>
            </div>
          )}

          {/* Virtualized Review Table (handles 10,000+ rows cleanly!) */}
          <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] overflow-hidden">
            <div
              ref={scrollContainerRef}
              data-testid="import-review-virtual-container"
              className="max-h-[420px] overflow-auto relative"
            >
              {filteredRows.length === 0 ? (
                <p className="p-8 text-center text-xs text-[var(--pk-text-muted)]">
                  ไม่มีรายการในกลุ่มตัวกรองนี้
                </p>
              ) : (
                <div className="min-w-[820px]">
                  {/* Sticky Header */}
                  <div className="sticky top-0 z-10 grid grid-cols-12 gap-2 border-b border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-2 text-[11px] font-bold text-[var(--pk-text-secondary)]">
                    <div className="col-span-2">สถานะ / แหล่ง</div>
                    <div className="col-span-3">รหัสสินค้า / ชื่อสินค้า / SKU</div>
                    <div className="col-span-2 text-right">ราคา / ฐานสุทธิ</div>
                    <div className="col-span-2 text-right">คอมฯ ประมาณ</div>
                    <div className="col-span-2">Diff / ปัญหา / ขัดแย้ง</div>
                    <div className="col-span-1 text-right">แก้ไข</div>
                  </div>

                  {/* Virtualized Body */}
                  <div
                    style={{
                      height: `${rowVirtualizer.getTotalSize()}px`,
                      position: "relative",
                    }}
                  >
                    {rowVirtualizer.getVirtualItems().map((vRow) => {
                      const ev = filteredRows[vRow.index];
                      const r = draftById.get(ev.row.rowId) ?? ev.row;
                      const committable = isRowCommittable(ev);
                      const checked = committable && !deselectedSet.has(r.rowId);
                      const unresolvedConflicts = r.conflicts.filter((c) => !c.chosen);

                      const calc = calculateCommissionAndBreakEven({
                        listPriceSatang: r.listPriceSatang,
                        eligibleBaseSatang: r.eligibleBaseSatang,
                        commissionBps: r.commissionBps,
                        capPolicy: r.capPolicy,
                        capSatang: r.capSatang,
                        fixedCostSatang: 0,
                        variableCostPerOrderSatang: 0,
                      });

                      return (
                        <div
                          key={r.rowId}
                          data-testid="import-review-row"
                          style={{
                            position: "absolute",
                            top: 0,
                            left: 0,
                            width: "100%",
                            height: `${vRow.size}px`,
                            transform: `translateY(${vRow.start}px)`,
                          }}
                          className="grid grid-cols-12 gap-2 items-center border-b border-[var(--pk-border)] px-3 py-2 text-xs bg-[var(--pk-surface)] hover:bg-[var(--pk-surface-subtle)]/40"
                        >
                          {/* Checkbox + Status + Method */}
                          <div className="col-span-2 flex items-start gap-2 min-w-0">
                            <input
                              type="checkbox"
                              aria-label={`เลือกแถว ${r.title || r.externalProductId || vRow.index + 1}`}
                              disabled={!committable}
                              checked={checked}
                              onChange={() => toggleRowSelection(r.rowId)}
                              className="mt-1 size-4 accent-[var(--pk-accent)] cursor-pointer disabled:opacity-30"
                            />
                            <div className="min-w-0 space-y-1">
                              <StatusBadge status={ev.status} />
                              <div className="flex flex-wrap items-center gap-1 text-[10px] text-[var(--pk-text-muted)]">
                                <span>#{r.lineNumber ?? vRow.index + 1}</span>
                                <span>•</span>
                                <span>{IMPORT_METHOD_LABEL_TH[r.importMethod] ?? r.importMethod}</span>
                                {ev.isDemoCollision && (
                                  <span className="rounded bg-[var(--pk-demo-bg)] px-1 text-[var(--pk-demo-text)] font-bold">
                                    ชน DEMO
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Product ID + Title + SKU */}
                          <div className="col-span-3 min-w-0">
                            <p className="truncate font-semibold text-[var(--pk-text)]" title={r.title ?? ""}>
                              {r.title || <span className="text-[var(--pk-danger)]">(ไม่มีชื่อสินค้า)</span>}
                            </p>
                            <p className="truncate font-mono text-[11px] text-[var(--pk-text-secondary)]">
                              ID: {r.externalProductId || "(ไม่มีรหัส)"}
                              {r.shopName ? ` • ${r.shopName}` : ""}
                            </p>
                            <p className="truncate text-[10px] text-[var(--pk-text-muted)]">
                              {r.skuId ? (
                                <span>
                                  SKU: <span className="font-mono">{r.skuId}</span>
                                  {r.variantName ? ` (${r.variantName})` : ""}
                                </span>
                              ) : (
                                <span className="rounded bg-[var(--pk-surface-subtle)] px-1 py-0.5">
                                  ระดับสินค้า (ไม่ระบุ SKU)
                                </span>
                              )}
                              {r.stock !== null ? ` • สต๊อก ${r.stock}` : ""}
                            </p>
                          </div>

                          {/* Price / Eligible Base */}
                          <div className="col-span-2 text-right tabular-nums">
                            <p className="font-semibold text-[var(--pk-text)]">
                              {formatThbFromSatang(r.listPriceSatang)}
                            </p>
                            <p className="text-[11px] text-[var(--pk-text-muted)]">
                              ฐาน: {formatThbFromSatang(r.eligibleBaseSatang)}
                            </p>
                          </div>

                          {/* Live Commission Estimate */}
                          <div className="col-span-2 text-right tabular-nums">
                            {calc.effectiveCommissionSatang !== null ? (
                              <p className="font-bold text-[var(--pk-accent)]">
                                {formatThbPreciseFromSatang(calc.effectiveCommissionSatang)}
                              </p>
                            ) : calc.preCapCommissionSatang !== null ? (
                              <p className="font-semibold text-[var(--pk-warning)]" title={calc.reasonTh}>
                                ก่อนเพดาน {formatThbPreciseFromSatang(calc.preCapCommissionSatang)}
                              </p>
                            ) : (
                              <p className="text-[var(--pk-text-muted)]">—</p>
                            )}
                            <p className="text-[10px] text-[var(--pk-text-muted)]">
                              เรต: {formatBpsPercent(r.commissionBps)}
                              {r.capPolicy === "capped"
                                ? ` • เพดาน ${formatThbFromSatang(r.capSatang)}`
                                : r.capPolicy === "none"
                                  ? " • ไม่มีเพดาน"
                                  : " • ไม่ทราบเพดาน"}
                            </p>
                          </div>

                          {/* Diffs / Validation Issues / Conflicts */}
                          <div className="col-span-2 min-w-0 text-[11px] space-y-0.5 overflow-hidden">
                            {ev.diffs.length > 0 && (
                              <p
                                className="truncate text-[var(--pk-info)] font-medium"
                                title={ev.diffs
                                  .map(
                                    (d) =>
                                      `${d.labelTh}: ${formatDraftValueTh(d.field, d.oldValue)} → ${formatDraftValueTh(d.field, d.newValue)}`
                                  )
                                  .join(" | ")}
                              >
                                {ev.diffs
                                  .slice(0, 2)
                                  .map(
                                    (d) =>
                                      `${d.labelTh}: ${formatDraftValueTh(d.field, d.oldValue)}→${formatDraftValueTh(d.field, d.newValue)}`
                                  )
                                  .join(", ")}
                              </p>
                            )}

                            {/* Server conflict quick resolution (e.g. shopId mismatch) */}
                            {ev.status === "conflict" && ev.diffs[0]?.field === "shopId" && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateDraftRow(r.rowId, (prev) =>
                                      applyUserDraftEdit(
                                        prev,
                                        "shopId",
                                        String(ev.diffs[0].oldValue ?? "")
                                      )
                                    )
                                  }
                                  className="rounded border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer"
                                >
                                  ใช้ค่าเดิม ({String(ev.diffs[0].oldValue)})
                                </button>
                              </div>
                            )}

                            {/* Draft multi-source conflicts */}
                            {unresolvedConflicts.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateDraftRow(r.rowId, (prev) =>
                                      resolveDraftConflict(
                                        prev,
                                        unresolvedConflicts[0].field,
                                        "existing"
                                      )
                                    )
                                  }
                                  className="rounded border border-[var(--pk-border)] px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer"
                                >
                                  ใช้ค่าเดิม (
                                  {DRAFT_FIELD_LABEL_TH[unresolvedConflicts[0].field] ??
                                    unresolvedConflicts[0].field}
                                  )
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateDraftRow(r.rowId, (prev) =>
                                      resolveDraftConflict(
                                        prev,
                                        unresolvedConflicts[0].field,
                                        "incoming"
                                      )
                                    )
                                  }
                                  className="rounded bg-[var(--pk-accent)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                                >
                                  ใช้ค่าใหม่
                                </button>
                              </div>
                            )}

                            {ev.issues.length > 0 ? (
                              <p
                                className={`truncate ${
                                  ev.status === "invalid"
                                    ? "text-[var(--pk-danger)] font-medium"
                                    : "text-[var(--pk-warning)]"
                                }`}
                                title={ev.issues.map((i) => i.messageTh).join(" | ")}
                              >
                                {ev.issues[0].messageTh}
                              </p>
                            ) : (
                              ev.diffs.length === 0 && (
                                <p className="truncate text-[var(--pk-text-muted)]" title={ev.reasonTh}>
                                  {ev.reasonTh}
                                </p>
                              )
                            )}
                          </div>

                          {/* Edit Action */}
                          <div className="col-span-1 text-right">
                            <button
                              type="button"
                              data-testid={`review-edit-row-${vRow.index}`}
                              onClick={() => openInlineEditor(ev)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer"
                            >
                              <Edit3 className="size-3" aria-hidden="true" />
                              แก้
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 px-3 py-1.5 text-[11px] text-[var(--pk-text-muted)] flex flex-wrap items-center justify-between gap-2">
              <span>
                แสดง {filteredRows.length.toLocaleString("th-TH")} แถว (Virtualized DOM:{" "}
                {rowVirtualizer.getVirtualItems().length} แถว)
              </span>
              <span className="font-mono">Revision: {currentServerRevision || "กำลังตรวจ..."}</span>
            </div>
          </div>

          {/* Commit Progress & Partial-Success / Resume Panel */}
          {(commitState.status === "committing" ||
            commitState.status === "partial_stopped" ||
            commitState.status === "error") && (
            <div
              role="status"
              data-testid="import-commit-progress"
              className={`rounded-xl border p-4 space-y-3 text-xs ${
                commitState.status === "committing"
                  ? "border-[var(--pk-accent)]/40 bg-[var(--pk-accent-soft)]/30"
                  : "border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[var(--pk-text)] flex items-center gap-2">
                  {commitState.status === "committing" ? (
                    <Loader2 className="size-4 animate-spin text-[var(--pk-accent)]" />
                  ) : (
                    <AlertTriangle className="size-4 text-[var(--pk-warning)]" />
                  )}
                  <span>
                    {commitState.status === "committing"
                      ? `กำลังบันทึกชุดที่ ${Math.min(commitState.completedChunks + 1, commitState.totalChunks)} / ${commitState.totalChunks}...`
                      : commitState.errorTh || "การบันทึกหยุดชั่วคราว"}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {commitState.status === "committing" && (
                    <button
                      type="button"
                      data-testid="cancel-commit-btn"
                      onClick={() => commitAbortRef.current?.abort()}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--pk-danger)] bg-[var(--pk-danger-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-danger)] cursor-pointer"
                    >
                      <SquareX className="size-3.5" />
                      ยกเลิกชุดที่เหลือ
                    </button>
                  )}
                  {commitState.status === "partial_stopped" && !commitState.isStaleRevision && (
                    <button
                      type="button"
                      data-testid="resume-commit-btn"
                      onClick={handleResumeCommit}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer"
                    >
                      ทำต่อจากชุดที่ {commitState.nextChunkIndex + 1}/{commitState.totalChunks}
                    </button>
                  )}
                  {commitState.isStaleRevision && (
                    <button
                      type="button"
                      onClick={() => {
                        setCommitState((prev) => ({ ...prev, status: "idle", errorTh: null }));
                        setPreviewTick((t) => t + 1);
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[var(--pk-accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer"
                    >
                      ตรวจสอบใหม่ทันที
                    </button>
                  )}
                </div>
              </div>

              {commitState.totalChunks > 0 && (
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--pk-border)]">
                    <div
                      className="h-full bg-[var(--pk-accent)] transition-all"
                      style={{
                        width: `${Math.round((commitState.completedChunks / commitState.totalChunks) * 100)}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--pk-text-secondary)]">
                    บันทึกแล้ว {commitState.completedChunks}/{commitState.totalChunks} ชุด •
                    เพิ่มสินค้า {commitState.summary.addedProducts} • อัปเดตสินค้า{" "}
                    {commitState.summary.updatedProducts} • SKU +{commitState.summary.addedSkus}/
                    {commitState.summary.updatedSkus}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Rights Attestation + Final Commit Footer (Bound to currentServerRevision — T14!) */}
          <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-4 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-[var(--pk-text)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="rights-attestation-checkbox"
                disabled={previewLoading || commitState.status === "committing" || !currentServerRevision}
                checked={isRightsConfirmed}
                onChange={(e) =>
                  setRightsConfirmedForRevision(e.target.checked ? currentServerRevision : null)
                }
                className="mt-0.5 size-4 accent-[var(--pk-accent)]"
              />
              <span>
                <strong className="text-[var(--pk-text)]">
                  ฉันยืนยันว่ามีสิทธิ์จัดเก็บและใช้งานข้อมูลชุดนี้
                </strong>
                <span className="block mt-0.5 text-[11px] text-[var(--pk-text-muted)]">
                  การยืนยันนี้ผูกกับรอบตรวจสอบ <span className="font-mono">{currentServerRevision}</span>{" "}
                  สำหรับบัญชี {accountName} ({PLATFORM_META[platform].label}) — หากมีการแก้ไขข้อมูล เปลี่ยนไฟล์ หรือเปลี่ยนบัญชี ระบบจะให้ตรวจและยืนยันสิทธิ์ใหม่ทุกครั้ง
                </span>
              </span>
            </label>

            {selectedCommittableRows.length === 0 && !previewLoading && (
              <p className="flex items-center gap-1.5 text-xs text-[var(--pk-warning)] font-medium">
                <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                ยังไม่มีแถวใหม่หรือแถวอัปเดตที่พร้อมบันทึก (หากรายการทั้งหมด &ldquo;เหมือนเดิม&rdquo; ไม่จำเป็นต้องเขียนซ้ำ หรือแก้แถวที่ผิดก่อน)
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[var(--pk-text-muted)]">
                {selectedCommittableRows.length > COMMIT_CHUNK_SIZE
                  ? `จะแบ่งบันทึกอัตโนมัติชุดละ ${COMMIT_CHUNK_SIZE} แถว (${Math.ceil(selectedCommittableRows.length / COMMIT_CHUNK_SIZE)} ชุด)`
                  : `พร้อมบันทึก ${selectedCommittableRows.length.toLocaleString("th-TH")} แถว`}
              </span>

              <button
                type="button"
                data-testid="confirm-commit-btn"
                disabled={
                  previewLoading ||
                  commitState.status === "committing" ||
                  !isRightsConfirmed ||
                  selectedCommittableRows.length === 0
                }
                onClick={handleStartCommit}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-5 py-2.5 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
              >
                {commitState.status === "committing" ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    กำลังบันทึก...
                  </>
                ) : (
                  <>
                    ยืนยันบันทึก {selectedCommittableRows.length.toLocaleString("th-TH")} แถวเข้าคลัง
                  </>
                )}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
