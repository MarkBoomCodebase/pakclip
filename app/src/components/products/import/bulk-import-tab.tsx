"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileSpreadsheet,
  FolderOpen,
  History,
  Info,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  autoDetectColumnMapping,
  IMPORT_MAPPING_PRESETS,
  parseTabularText,
  tabularRecordsToDraftRows,
  xlsxGridToTabularRecords,
  type CommissionUnitMode,
  type CsvColumnMapping,
  type CsvValidationIssue,
  type ImportMappingPresetId,
  type TabularRecord,
} from "@/lib/domain/csv-import";
import type { ImportDraftRow } from "@/lib/domain/import-draft";
import {
  parseXlsxWorkbook,
  type XlsxCell,
  type XlsxSheetMeta,
} from "@/lib/domain/xlsx-parser";
import {
  formatThaiDateTime,
  IMPORT_METHOD_LABEL_TH,
  type ImportDraftMetaContext,
  type ImportHistoryBatchItem,
  type SavedMappingPresetItem,
} from "./types";

const MAPPABLE_FIELDS: Array<{
  key: keyof CsvColumnMapping;
  labelTh: string;
  required?: boolean;
  group: "core" | "pricing" | "extra";
}> = [
  { key: "product_id", labelTh: "รหัสสินค้า (product_id)", required: true, group: "core" },
  { key: "title", labelTh: "ชื่อสินค้า (title)", required: true, group: "core" },
  { key: "shop_id", labelTh: "รหัสร้านค้า (shop_id)", group: "core" },
  { key: "shop_name", labelTh: "ชื่อร้านค้า (shop_name)", group: "core" },
  { key: "sku_id", labelTh: "รหัสรุ่น / SKU (sku_id)", group: "core" },
  { key: "variant", labelTh: "ชื่อรุ่น / ตัวเลือก (variant)", group: "core" },
  { key: "category", labelTh: "หมวดหมู่ (category)", group: "core" },
  { key: "list_price_thb", labelTh: "ราคาเต็ม (บาท)", group: "pricing" },
  { key: "promo_price_thb", labelTh: "ราคาโปรโมชัน (บาท)", group: "pricing" },
  { key: "eligible_base_thb", labelTh: "ฐานคิดค่าคอมฯ สุทธิ (บาท)", group: "pricing" },
  { key: "commission_pct", labelTh: "อัตราค่าคอมฯ (%)", group: "pricing" },
  { key: "commission_fixed_thb", labelTh: "ค่าคอมฯ ต่อชิ้น (บาท)", group: "pricing" },
  { key: "cap_policy", labelTh: "นโยบายเพดาน (none/capped/unknown)", group: "pricing" },
  { key: "cap_thb", labelTh: "เพดานค่าคอมฯ (บาท)", group: "pricing" },
  { key: "stock", labelTh: "สต๊อกคงเหลือ", group: "pricing" },
  { key: "can_attach", labelTh: "สถานะปักตะกร้า (yes/no/unknown)", group: "extra" },
  { key: "platform", labelTh: "แพลตฟอร์ม (platform)", group: "extra" },
  { key: "market", labelTh: "ตลาด (market)", group: "extra" },
  { key: "currency", labelTh: "สกุลเงิน (currency)", group: "extra" },
  { key: "source_url", labelTh: "ลิงก์สินค้า (source_url)", group: "extra" },
  { key: "affiliate_url", labelTh: "ลิงก์ข้อเสนอ Affiliate", group: "extra" },
  { key: "demo_shot_idea", labelTh: "ไอเดียถ่าย 3 วิแรก", group: "extra" },
  { key: "rating", labelTh: "คะแนน (rating)", group: "extra" },
  { key: "review_count", labelTh: "จำนวนรีวิว", group: "extra" },
  { key: "sales_count_text", labelTh: "ยอดขายที่ระบุ (ไม่ใส่เป็นสต๊อก)", group: "extra" },
];

export interface BulkImportTabProps {
  platform: PlatformId;
  accountId: string;
  existingDraftCount: number;
  unitMode: CommissionUnitMode;
  onUnitModeChange: (mode: CommissionUnitMode) => void;
  onInputMutated: (metaPatch?: Partial<ImportDraftMetaContext>) => void;
  onApplyDrafts: (params: {
    rows: ImportDraftRow[];
    parseIssuesByRowId: Record<string, CsvValidationIssue[]>;
    meta: ImportDraftMetaContext;
    mode: "replace" | "append";
  }) => void;
  pasteHandlerRef: React.MutableRefObject<((text: string) => void) | null>;
}

interface ParsedSourceState {
  kind: "empty" | "text" | "xlsx";
  fileName: string;
  delimiter?: "," | "\t";
  rawText: string;
  rawPreviewRows: string[][];
  xlsxSheets: XlsxSheetMeta[];
  selectedSheetIndex: number;
  selectedSheetName: string;
  xlsxGrid: XlsxCell[][];
  headerRowIndex: number;
  headers: string[];
  records: TabularRecord[];
  sourceWarnings: string[];
  hasFormulas: boolean;
  hasExternalLinks: boolean;
}

const INITIAL_SOURCE: ParsedSourceState = {
  kind: "empty",
  fileName: "",
  rawText: "",
  rawPreviewRows: [],
  xlsxSheets: [],
  selectedSheetIndex: 0,
  selectedSheetName: "",
  xlsxGrid: [],
  headerRowIndex: 0,
  headers: [],
  records: [],
  sourceWarnings: [],
  hasFormulas: false,
  hasExternalLinks: false,
};

function normalizePresetRecord(raw: Record<string, unknown>, fallbackPlatform: PlatformId): SavedMappingPresetItem | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  const name = typeof raw.name === "string" ? raw.name : "";
  if (!id || !name) return null;
  let mapping: Partial<CsvColumnMapping> = {};
  if (raw.mapping && typeof raw.mapping === "object") {
    mapping = raw.mapping as Partial<CsvColumnMapping>;
  } else if (typeof raw.mapping_json === "string") {
    try {
      mapping = JSON.parse(raw.mapping_json) as Partial<CsvColumnMapping>;
    } catch {
      mapping = {};
    }
  }
  const unitRaw = raw.unitMode ?? raw.unit_mode;
  const unitMode: CommissionUnitMode = unitRaw === "ratio" ? "ratio" : "percent";
  const platRaw = raw.platform;
  const platform: PlatformId =
    platRaw === "shopee" || platRaw === "tiktok_shop" ? platRaw : fallbackPlatform;
  return {
    id,
    name,
    platform,
    mapping,
    unitMode,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : (raw.created_at as string | undefined),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : (raw.updated_at as string | undefined),
  };
}

function normalizeHistoryRecord(raw: Record<string, unknown>, fallbackPlatform: PlatformId): ImportHistoryBatchItem | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  const num = (a: unknown, b: unknown) => {
    const v = typeof a === "number" ? a : typeof b === "number" ? b : 0;
    return Number.isFinite(v) ? v : 0;
  };
  return {
    id,
    platform:
      raw.platform === "shopee" || raw.platform === "tiktok_shop"
        ? raw.platform
        : fallbackPlatform,
    accountId: String(raw.accountId ?? raw.account_id ?? ""),
    importMethod: String(raw.importMethod ?? raw.import_method ?? "file"),
    fileName: (raw.fileName ?? raw.file_name ?? null) as string | null,
    revisionHash: (raw.revisionHash ?? raw.revision_hash) as string | undefined,
    totalRows: num(raw.totalRows, raw.total_rows),
    addedProducts: num(raw.addedProducts, raw.added_products),
    updatedProducts: num(raw.updatedProducts, raw.updated_products),
    addedSkus: num(raw.addedSkus, raw.added_skus),
    updatedSkus: num(raw.updatedSkus, raw.updated_skus),
    skippedIdentical: num(raw.skippedIdentical, raw.skipped_identical),
    failedRows: num(raw.failedRows, raw.failed_rows),
    status: String(raw.status ?? "committed"),
    observedAt: (raw.observedAt ?? raw.observed_at ?? null) as string | null,
    createdAt: String(raw.createdAt ?? raw.created_at ?? ""),
  };
}

export function BulkImportTab({
  platform,
  accountId,
  existingDraftCount,
  unitMode,
  onUnitModeChange,
  onInputMutated,
  onApplyDrafts,
  pasteHandlerRef,
}: BulkImportTabProps) {
  const [source, setSource] = useState<ParsedSourceState>(INITIAL_SOURCE);
  const [rawTextarea, setRawTextarea] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [parseError, setParseError] = useState<{ messageTh: string; remediationTh?: string } | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<ImportMappingPresetId>("PAKCLIP_CSV");
  const [mapping, setMapping] = useState<Partial<CsvColumnMapping>>({});
  const [autoWarnings, setAutoWarnings] = useState<string[]>([]);
  const [mapperExpanded, setMapperExpanded] = useState(false);
  const [appendMode, setAppendMode] = useState<"replace" | "append">("replace");

  // Saved presets state
  const [presetsState, setPresetsState] = useState<{
    settledPlatform: string | null;
    items: SavedMappingPresetItem[];
  }>({ settledPlatform: null, items: [] });
  const [presetsRefreshTick, setPresetsRefreshTick] = useState(0);
  const [presetNameInput, setPresetNameInput] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetFeedback, setPresetFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Import history state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRefreshTick, setHistoryRefreshTick] = useState(0);
  const [historyState, setHistoryState] = useState<{
    settledKey: string | null;
    batches: ImportHistoryBatchItem[];
    errorTh: string | null;
  }>({ settledKey: null, batches: [], errorTh: null });

  // Retain XLSX binary locally for zero-latency sheet switching
  const xlsxBufferRef = useRef<ArrayBuffer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const presetsKey = `${platform}::${presetsRefreshTick}`;
  const loadingPresets = presetsState.settledPlatform !== presetsKey;
  const savedPresets = presetsState.items;

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/imports/presets?platform=${encodeURIComponent(platform)}`, {
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("LOAD_FAILED");
        return (await res.json()) as {
          presets?: Array<Record<string, unknown>>;
          items?: Array<Record<string, unknown>>;
        };
      })
      .then((data) => {
          if (ctrl.signal.aborted) return;
          const rawList = data.presets ?? data.items ?? [];
          const normalized = rawList
            .map((item) => normalizePresetRecord(item, platform))
            .filter((item): item is SavedMappingPresetItem => item !== null);
          setPresetsState({ settledPlatform: presetsKey, items: normalized });
        }
      )
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setPresetsState((prev) => ({ ...prev, settledPlatform: presetsKey }));
        }
      });
    return () => {
      ctrl.abort();
    };
  }, [platform, presetsKey]);

  const historyKey = `${platform}::${accountId}::${historyRefreshTick}`;
  const loadingHistory = historyOpen && historyState.settledKey !== historyKey;
  const historyBatches = historyState.batches;
  const historyError = historyState.errorTh;

  useEffect(() => {
    if (!historyOpen) return;
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ platform, accountId });
    fetch(`/api/imports/history?${qs.toString()}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("LOAD_FAILED");
        return (await res.json()) as {
          batches?: Array<Record<string, unknown>>;
          items?: Array<Record<string, unknown>>;
        };
      })
      .then((data) => {
        if (ctrl.signal.aborted) return;
        const rawList = data.batches ?? data.items ?? [];
        const normalized = rawList
          .map((item) => normalizeHistoryRecord(item, platform))
          .filter((item): item is ImportHistoryBatchItem => item !== null);
        setHistoryState({ settledKey: historyKey, batches: normalized, errorTh: null });
      })
      .catch((err) => {
        if (ctrl.signal.aborted || (err as Error).name === "AbortError") return;
        setHistoryState((prev) => ({
          ...prev,
          settledKey: historyKey,
          errorTh: "ไม่สามารถโหลดประวัติการนำเข้าได้ในขณะนี้",
        }));
      });
    return () => {
      ctrl.abort();
    };
  }, [historyOpen, platform, accountId, historyKey]);

  const applyAutoMapping = useCallback((headers: string[], records: TabularRecord[]) => {
    const sample = records.slice(0, 3).map((r) => r.values);
    const detected = autoDetectColumnMapping(headers, sample);
    setSelectedPresetId(detected.presetId);
    setMapping(detected.mapping);
    setAutoWarnings(detected.warnings);
    // Expand mapper automatically if required fields (product_id or title) weren't matched
    if (!detected.mapping.product_id || !detected.mapping.title) {
      setMapperExpanded(true);
    }
  }, []);

  const parseRawTextInput = useCallback(
    (text: string, headerRowIndex = 0, fileName = "") => {
      setParseError(null);
      xlsxBufferRef.current = null;

      if (!text.trim()) {
        setSource(INITIAL_SOURCE);
        setMapping({});
        setAutoWarnings([]);
        onInputMutated({ fileName: "", sheetName: "", headerRowIndex: 0 });
        return;
      }

      const parsed = parseTabularText(text, { delimiter: "auto", headerRowIndex });
      setSource({
        kind: "text",
        fileName: fileName || (parsed.delimiter === "\t" ? "ตารางที่วาง (TSV)" : "ข้อความ CSV"),
        delimiter: parsed.delimiter,
        rawText: text,
        rawPreviewRows: parsed.rawRows.slice(0, 8),
        xlsxSheets: [],
        selectedSheetIndex: 0,
        selectedSheetName: "",
        xlsxGrid: [],
        headerRowIndex: parsed.headerRowIndex,
        headers: parsed.headers,
        records: parsed.records,
        sourceWarnings: [],
        hasFormulas: false,
        hasExternalLinks: false,
      });
      applyAutoMapping(parsed.headers, parsed.records);
      onInputMutated({
        fileName: fileName || undefined,
        sheetName: "",
        headerRowIndex: parsed.headerRowIndex,
        importMethod: "file",
      });
    },
    [applyAutoMapping, onInputMutated]
  );

  // Register paste handler for modal-level Ctrl+V / Cmd+V tabular pastes
  useEffect(() => {
    pasteHandlerRef.current = (text: string) => {
      setRawTextarea(text);
      parseRawTextInput(text, 0, "ตารางที่วางจากคลิปบอร์ด");
    };
    return () => {
      pasteHandlerRef.current = null;
    };
  }, [pasteHandlerRef, parseRawTextInput]);

  const parseXlsxBuffer = useCallback(
    (buffer: ArrayBuffer, fileName: string, sheetIndex = 0, headerRowIndex = 0) => {
      setParseError(null);
      const res = parseXlsxWorkbook(buffer, { sheetIndex });
      if (!res.ok) {
        setSource(INITIAL_SOURCE);
        setMapping({});
        setAutoWarnings([]);
        setParseError({
          messageTh: res.messageTh,
          remediationTh: res.remediationTh,
        });
        onInputMutated({ fileName: "", sheetName: "", headerRowIndex: 0 });
        return;
      }

      const safeHeaderIdx = Math.min(Math.max(0, headerRowIndex), Math.max(0, res.rows.length - 1));
      const tabular = xlsxGridToTabularRecords(res.rows, safeHeaderIdx);
      const previewRows = res.rows
        .slice(0, 8)
        .map((row) => row.map((cell) => cell.formatted || cell.raw));

      setSource({
        kind: "xlsx",
        fileName,
        rawText: "",
        rawPreviewRows: previewRows,
        xlsxSheets: res.sheets,
        selectedSheetIndex: res.selectedSheetIndex,
        selectedSheetName: res.selectedSheetName,
        xlsxGrid: res.rows,
        headerRowIndex: safeHeaderIdx,
        headers: tabular.headers,
        records: tabular.records,
        sourceWarnings: res.warnings,
        hasFormulas: res.hasFormulas,
        hasExternalLinks: res.hasExternalLinks,
      });
      applyAutoMapping(tabular.headers, tabular.records);
      onInputMutated({
        fileName,
        sheetName: res.selectedSheetName,
        headerRowIndex: safeHeaderIdx,
        importMethod: "file",
      });
    },
    [applyAutoMapping, onInputMutated]
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      setParseError(null);
      const lowerName = file.name.toLowerCase();

      // Check Excel binary (.xlsx / .xls)
      if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
        try {
          const buf = await file.arrayBuffer();
          xlsxBufferRef.current = buf;
          setRawTextarea("");
          parseXlsxBuffer(buf, file.name, 0, 0);
        } catch {
          setParseError({
            messageTh: "ไม่สามารถอ่านไฟล์ Excel ได้",
            remediationTh:
              "ลองเปิดไฟล์ใน Excel หรือ Google Sheets แล้วคัดลอกตารางมาวางในช่องด้านล่างแทน",
          });
        }
        return;
      }

      // Check text/CSV/TSV
      if (file.size > 30 * 1024 * 1024) {
        setParseError({
          messageTh: "ไฟล์ข้อความมีขนาดใหญ่เกิน 30 MB กรุณาแบ่งเป็นไฟล์ย่อย",
          remediationTh: "แนะนำแบ่งไฟล์ละไม่เกิน 10,000–20,000 แถว เพื่อความเร็วในการประมวลผลบนเครื่อง",
        });
        return;
      }

      try {
        const text = await file.text();
        // If user renamed an XLSX/XLS binary to .csv, guard against binary bytes
        if (text.startsWith("PK\x03\x04") || text.startsWith("\uFFFD")) {
          const buf = await file.arrayBuffer();
          xlsxBufferRef.current = buf;
          setRawTextarea("");
          parseXlsxBuffer(buf, file.name, 0, 0);
          return;
        }
        // Only populate textarea directly if <= 300 KB so 10,000-row CSV doesn't lag the <textarea> DOM
        if (text.length <= 300_000) {
          setRawTextarea(text);
        } else {
          setRawTextarea(
            text.slice(0, 4_000) +
              `\n... (แสดงตัวอย่าง 4,000 ตัวอักษรแรกจากทั้งหมด ${(file.size / 1024 / 1024).toFixed(2)} MB — ระบบอ่านครบทุกแถวแล้ว)`
          );
        }
        parseRawTextInput(text, 0, file.name);
      } catch {
        setParseError({
          messageTh: "ไม่สามารถอ่านไฟล์ CSV/TSV ได้",
          remediationTh: "ตรวจสอบว่าไฟล์เข้ารหัสเป็น UTF-8 หรือคัดลอกข้อมูลจากตารางมาวางโดยตรง",
        });
      }
    },
    [parseRawTextInput, parseXlsxBuffer]
  );

  const handleSheetChange = (nextIndex: number) => {
    const buf = xlsxBufferRef.current;
    if (!buf) return;
    parseXlsxBuffer(buf, source.fileName, nextIndex, 0);
  };

  const handleHeaderRowChange = (nextHeaderRowIdx: number) => {
    if (source.kind === "xlsx" && source.xlsxGrid.length > 0) {
      const tabular = xlsxGridToTabularRecords(source.xlsxGrid, nextHeaderRowIdx);
      setSource((prev) => ({
        ...prev,
        headerRowIndex: nextHeaderRowIdx,
        headers: tabular.headers,
        records: tabular.records,
      }));
      applyAutoMapping(tabular.headers, tabular.records);
      onInputMutated({
        sheetName: source.selectedSheetName,
        headerRowIndex: nextHeaderRowIdx,
      });
    } else if (source.kind === "text" && source.rawText) {
      const parsed = parseTabularText(source.rawText, {
        delimiter: "auto",
        headerRowIndex: nextHeaderRowIdx,
      });
      setSource((prev) => ({
        ...prev,
        headerRowIndex: parsed.headerRowIndex,
        headers: parsed.headers,
        records: parsed.records,
      }));
      applyAutoMapping(parsed.headers, parsed.records);
      onInputMutated({ headerRowIndex: parsed.headerRowIndex });
    }
  };

  const handleApplyBuiltInPreset = (presetId: ImportMappingPresetId) => {
    setSelectedPresetId(presetId);
    const preset = IMPORT_MAPPING_PRESETS[presetId];
    if (presetId === "GENERIC_TABLE") {
      setMapperExpanded(true);
      onInputMutated();
      return;
    }
    // Map preset column names against actual headers case-insensitively when present
    const headerByLower = new Map<string, string>();
    for (const h of source.headers) {
      headerByLower.set(h.trim().toLowerCase(), h);
    }
    const nextMap: Partial<CsvColumnMapping> = {};
    for (const [field, colName] of Object.entries(preset.mapping)) {
      if (!colName) continue;
      const exact = headerByLower.get(colName.trim().toLowerCase());
      if (exact) {
        nextMap[field as keyof CsvColumnMapping] = exact;
      }
    }
    // Fall back to auto-detect for any unmapped standard columns if preset headers differed slightly
    const detected = autoDetectColumnMapping(source.headers);
    setMapping({ ...detected.mapping, ...nextMap });
    setAutoWarnings(detected.warnings);
    onInputMutated();
  };

  const handleApplySavedPreset = (preset: SavedMappingPresetItem) => {
    const headerSet = new Set(source.headers);
    const matched: Partial<CsvColumnMapping> = {};
    for (const [k, v] of Object.entries(preset.mapping)) {
      if (v && (source.headers.length === 0 || headerSet.has(v))) {
        matched[k as keyof CsvColumnMapping] = v;
      }
    }
    setMapping(matched);
    onUnitModeChange(preset.unitMode);
    setPresetFeedback({ type: "ok", text: `โหลดชุดแมป "${preset.name}" แล้ว` });
    onInputMutated({ unitMode: preset.unitMode });
  };

  const handleSavePreset = async () => {
    const trimmed = presetNameInput.trim();
    if (!trimmed) {
      setPresetFeedback({ type: "err", text: "กรุณาตั้งชื่อชุดจับคู่คอลัมน์ก่อนบันทึก" });
      return;
    }
    setSavingPreset(true);
    setPresetFeedback(null);
    try {
      const res = await fetch("/api/imports/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          platform,
          mapping,
          unitMode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setPresetFeedback({ type: "err", text: data.messageTh || "บันทึกชุดจับคู่ไม่สำเร็จ" });
        return;
      }
      setPresetNameInput("");
      setPresetFeedback({ type: "ok", text: `บันทึกชุดจับคู่ "${trimmed}" เรียบร้อย` });
      setPresetsRefreshTick((t) => t + 1);
    } catch {
      setPresetFeedback({ type: "err", text: "เกิดข้อผิดพลาดขณะบันทึกชุดจับคู่" });
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async (id: string) => {
    setPresetFeedback(null);
    try {
      const res = await fetch(`/api/imports/presets?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setPresetsState((prev) => ({
          ...prev,
          items: prev.items.filter((p) => p.id !== id),
        }));
        setPresetFeedback({ type: "ok", text: "ลบชุดจับคู่แล้ว" });
      }
    } catch {
      setPresetFeedback({ type: "err", text: "ไม่สามารถลบชุดจับคู่ได้" });
    }
  };

  // Detect precision-risk IDs in current records preview
  const precisionRiskCount = useMemo(() => {
    const prodCol = mapping.product_id;
    if (!prodCol || source.records.length === 0) return 0;
    let count = 0;
    for (let i = 0; i < source.records.length; i++) {
      const rec = source.records[i];
      const val = rec.values[prodCol] ?? "";
      const meta = rec.cellMeta?.[prodCol];
      if (
        meta?.isNumericPrecisionRisk ||
        /[eE][+-]?\d+/.test(val) ||
        (/^[1-9]\d{15,}$/.test(val) && val.endsWith("0000"))
      ) {
        count++;
      }
    }
    return count;
  }, [source.records, mapping.product_id]);

  // Quick sample preview conversion (only first 5 rows for live UI preview; full conversion runs on Proceed!)
  const samplePreviewConversion = useMemo(() => {
    if (source.records.length === 0) return null;
    return tabularRecordsToDraftRows({
      records: source.records.slice(0, 5),
      targetPlatform: platform,
      mapping,
      commissionUnitMode: unitMode,
      importMethod: "file",
    });
  }, [source.records, platform, mapping, unitMode]);

  const handleProceedToReview = () => {
    if (source.records.length === 0) {
      setParseError({
        messageTh: "ยังไม่มีแถวข้อมูลสำหรับตรวจสอบ กรุณาเลือกไฟล์หรือวางตารางก่อน",
      });
      return;
    }
    const converted = tabularRecordsToDraftRows({
      records: source.records,
      targetPlatform: platform,
      mapping,
      commissionUnitMode: unitMode,
      importMethod: "file",
    });

    onApplyDrafts({
      rows: converted.rows,
      parseIssuesByRowId: converted.parseIssuesByRowId,
      meta: {
        unitMode,
        sheetName: source.selectedSheetName || undefined,
        headerRowIndex: source.headerRowIndex,
        fileName: source.fileName || undefined,
        importMethod: "file",
      },
      mode: existingDraftCount > 0 ? appendMode : "replace",
    });
  };

  const loadSampleShopeeA = () => {
    const csv =
      "platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock\n" +
      'shopee,9912345678901234567,777777,ร้านตัวอย่าง,"พัดลม, พกพา",FAN-W,ขาว,399,349,12,none,8\n' +
      'shopee,9912345678901234567,777777,ร้านตัวอย่าง,"พัดลม, พกพา",FAN-B,ดำ,459,400,8,none,0';
    setRawTextarea(csv);
    parseRawTextInput(csv, 0, "sample-shopee-a.csv");
  };

  return (
    <div className="space-y-4">
      {/* Dropzone & File Picker */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFileSelected(f);
        }}
        className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
          dragActive
            ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)]/50"
            : "border-[var(--pk-border-input)] bg-[var(--pk-surface-subtle)]/50"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]">
              <FileSpreadsheet className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--pk-text)]">
                ลากวางหรือเลือกไฟล์ .csv, .tsv, .xlsx สำหรับ {PLATFORM_META[platform].label}
              </p>
              <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">
                อ่านไฟล์บนเครื่อง 100% (รองรับ UTF-8 BOM, หลายชีต XLSX, ไม่รันสูตร/แมโคร, คงรหัสสินค้า 19 หลักเป็นข้อความ)
              </p>
              {source.fileName && (
                <p className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-[var(--pk-success-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--pk-success)]">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  โหลดแล้ว: {source.fileName} ({source.records.length.toLocaleString("th-TH")} แถวข้อมูล)
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer">
              <Upload className="size-4" aria-hidden="true" />
              เลือกไฟล์ตาราง
              <input
                ref={fileInputRef}
                data-testid="bulk-file-input"
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileSelected(f);
                  e.target.value = "";
                }}
                className="sr-only"
              />
            </label>
            {platform === "shopee" && (
              <button
                type="button"
                onClick={loadSampleShopeeA}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-2 text-xs font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
              >
                <Sparkles className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
                ใส่ตัวอย่าง A
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Paste CSV / TSV / Excel / Google Sheets Textarea */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <label
            htmlFor="bulk-paste-textarea"
            className="text-xs font-semibold text-[var(--pk-text-secondary)]"
          >
            หรือวางตารางจาก Excel / Google Sheets (TSV) หรือข้อความ CSV (รองรับเฉพาะ {PLATFORM_META[platform].label})
          </label>
          {rawTextarea && (
            <button
              type="button"
              onClick={() => {
                setRawTextarea("");
                parseRawTextInput("", 0, "");
              }}
              className="text-xs font-semibold text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer"
            >
              ล้างข้อมูล
            </button>
          )}
        </div>
        <textarea
          id="bulk-paste-textarea"
          data-testid="bulk-paste-textarea"
          rows={4}
          value={rawTextarea}
          onChange={(e) => {
            const val = e.target.value;
            setRawTextarea(val);
            parseRawTextInput(val, 0, "");
          }}
          placeholder="วางเซลล์ที่คัดลอกจาก Excel/Google Sheets หรือวาง CSV เช่น platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock"
          className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2.5 font-mono text-xs text-[var(--pk-text)] placeholder:text-[var(--pk-text-muted)]"
        />
      </div>

      {/* Parse Errors (including Legacy .xls / Encrypted / Zip Bomb guidance) */}
      {parseError && (
        <div
          role="alert"
          data-testid="bulk-parse-error"
          className="rounded-xl border border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)] p-3.5 text-xs text-[var(--pk-danger)]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-bold">{parseError.messageTh}</p>
              {parseError.remediationTh && (
                <p className="mt-1 text-[var(--pk-text-secondary)]">{parseError.remediationTh}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* XLSX Sheet Selector + Header Row Selector */}
      {source.kind !== "empty" && (
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {source.kind === "xlsx" && source.xlsxSheets.length > 0 && (
              <div>
                <label
                  htmlFor="xlsx-sheet-select"
                  className="block text-xs font-semibold text-[var(--pk-text-secondary)] mb-1"
                >
                  เลือกชีตในไฟล์ XLSX ({source.xlsxSheets.length} ชีต)
                </label>
                <select
                  id="xlsx-sheet-select"
                  data-testid="xlsx-sheet-select"
                  value={source.selectedSheetIndex}
                  onChange={(e) => handleSheetChange(Number(e.target.value))}
                  className="w-full min-h-[44px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs font-medium text-[var(--pk-text)]"
                >
                  {source.xlsxSheets.map((sh) => (
                    <option key={`${sh.index}-${sh.name}`} value={sh.index}>
                      {sh.name} ({sh.rowCount.toLocaleString("th-TH")} แถว)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {source.rawPreviewRows.length > 0 && (
              <div>
                <label
                  htmlFor="header-row-select"
                  className="block text-xs font-semibold text-[var(--pk-text-secondary)] mb-1"
                >
                  แถวหัวตาราง (Header Row)
                </label>
                <select
                  id="header-row-select"
                  data-testid="bulk-header-row-select"
                  value={source.headerRowIndex}
                  onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                  className="w-full min-h-[44px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs font-medium text-[var(--pk-text)]"
                >
                  {source.rawPreviewRows.map((row, idx) => {
                    const snippet = row.filter(Boolean).slice(0, 4).join(" | ");
                    return (
                      <option key={idx} value={idx}>
                        แถวที่ {idx + 1}: {snippet.slice(0, 70) || "(ว่าง)"}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>

          {/* XLSX / Formula / Precision / Aggregate / PII Warnings */}
          {(source.sourceWarnings.length > 0 || autoWarnings.length > 0 || precisionRiskCount > 0) && (
            <div
              role="status"
              data-testid="bulk-source-warnings"
              className="rounded-lg border border-[var(--pk-warning)]/30 bg-[var(--pk-warning-soft)] p-3 text-xs text-[var(--pk-warning)] space-y-1"
            >
              {source.sourceWarnings.map((w, i) => (
                <div key={`sw-${i}`} className="flex items-start gap-1.5">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{w}</span>
                </div>
              ))}
              {autoWarnings.map((w, i) => (
                <div key={`aw-${i}`} className="flex items-start gap-1.5">
                  <Info className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{w}</span>
                </div>
              ))}
              {precisionRiskCount > 0 && (
                <div className="flex items-start gap-1.5 font-semibold text-[var(--pk-danger)]">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    พบรหัสสินค้า {precisionRiskCount} แถวที่เสี่ยงถูก Excel ปัดเศษ/เป็นเลขวิทยาศาสตร์ (เช่น 9.91E+18) — ระบบจะบล็อกและขอรหัสต้นทางแบบข้อความ ห้ามเดาเลขคืน
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Explicit Commission 0.12 Unit Mode Selector (T09!) */}
          <fieldset className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/60 p-3">
            <legend className="px-1 text-xs font-bold text-[var(--pk-text)]">
              หน่วยอัตราค่าคอมมิชชันเมื่อตัวเลขไม่มีเครื่องหมาย % (เช่นค่า 0.12)
            </legend>
            <div
              data-testid="commission-unit-mode"
              className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-2"
            >
              <label
                className={`flex min-h-[44px] items-center gap-2.5 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-colors ${
                  unitMode === "percent"
                    ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)] font-semibold"
                    : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text)]"
                }`}
              >
                <input
                  type="radio"
                  name="commissionUnitMode"
                  value="percent"
                  checked={unitMode === "percent"}
                  onChange={() => {
                    onUnitModeChange("percent");
                    onInputMutated({ unitMode: "percent" });
                  }}
                  className="size-4 accent-[var(--pk-accent)]"
                />
                <span>เปอร์เซ็นต์ตรงตัว (12 = 12%, 0.12 = 0.12%)</span>
              </label>

              <label
                className={`flex min-h-[44px] items-center gap-2.5 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-colors ${
                  unitMode === "ratio"
                    ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)] font-semibold"
                    : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text)]"
                }`}
              >
                <input
                  type="radio"
                  name="commissionUnitMode"
                  value="ratio"
                  checked={unitMode === "ratio"}
                  onChange={() => {
                    onUnitModeChange("ratio");
                    onInputMutated({ unitMode: "ratio" });
                  }}
                  className="size-4 accent-[var(--pk-accent)]"
                />
                <span>สัดส่วนทศนิยม (0.12 = 12%)</span>
              </label>
            </div>
            <p className="mt-1.5 text-[11px] text-[var(--pk-text-muted)]">
              ระบบจะไม่เดาหน่วยจากขนาดตัวเลข • เซลล์ XLSX ที่จัดรูปแบบเปอร์เซ็นต์ (%) อยู่แล้วจะแปลงเป็น % เพียงครั้งเดียวไม่คูณ 100 ซ้ำ
            </p>
          </fieldset>

          {/* Built-in Mapping Presets + Saved User Presets */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--pk-text)]">
                ชุดจับคู่คอลัมน์ (Mapping Presets)
              </span>
              <button
                type="button"
                onClick={() => {
                  applyAutoMapping(source.headers, source.records);
                  onInputMutated();
                }}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)] cursor-pointer"
              >
                <Wand2 className="size-3.5" aria-hidden="true" />
                ตรวจจับคอลัมน์อัตโนมัติ
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(IMPORT_MAPPING_PRESETS) as ImportMappingPresetId[]).map((pid) => {
                const p = IMPORT_MAPPING_PRESETS[pid];
                const active = selectedPresetId === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => handleApplyBuiltInPreset(pid)}
                    className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
                        : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)]"
                    }`}
                  >
                    {p.labelTh}
                  </button>
                );
              })}
            </div>

            {/* Saved Presets Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/40 p-2.5">
              <div className="flex flex-1 flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--pk-text-muted)]">
                  <FolderOpen className="size-3.5" aria-hidden="true" />
                  ชุดที่บันทึกไว้:
                </span>
                {loadingPresets ? (
                  <Loader2 className="size-3.5 animate-spin text-[var(--pk-text-muted)]" />
                ) : savedPresets.length === 0 ? (
                  <span className="text-[11px] text-[var(--pk-text-muted)]">ยังไม่มีชุดที่บันทึกไว้</span>
                ) : (
                  savedPresets.map((sp) => (
                    <span
                      key={sp.id}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleApplySavedPreset(sp)}
                        className="font-semibold text-[var(--pk-text)] hover:text-[var(--pk-accent)] cursor-pointer"
                      >
                        {sp.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePreset(sp.id)}
                        aria-label={`ลบชุดแมป ${sp.name}`}
                        className="text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  placeholder="ตั้งชื่อชุดแมปใหม่..."
                  aria-label="ตั้งชื่อชุดจับคู่คอลัมน์"
                  className="min-h-[38px] w-40 rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1 text-xs text-[var(--pk-text)]"
                />
                <button
                  type="button"
                  disabled={savingPreset}
                  onClick={() => void handleSavePreset()}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer disabled:opacity-50"
                >
                  {savingPreset ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
                  )}
                  บันทึกชุดแมป
                </button>
              </div>
            </div>

            {presetFeedback && (
              <p
                className={`text-xs font-medium ${
                  presetFeedback.type === "ok"
                    ? "text-[var(--pk-success)]"
                    : "text-[var(--pk-danger)]"
                }`}
              >
                {presetFeedback.text}
              </p>
            )}
          </div>

          {/* Expandable Column Mapper with Live Sample Values */}
          <div className="border-t border-[var(--pk-border)] pt-2.5">
            <button
              type="button"
              onClick={() => setMapperExpanded((v) => !v)}
              data-testid="toggle-column-mapper-btn"
              className="flex w-full min-h-[40px] items-center justify-between text-xs font-bold text-[var(--pk-text)] cursor-pointer"
            >
              <span>
                จับคู่คอลัมน์เองและดูค่าตัวอย่างจริง (จับคู่แล้ว{" "}
                {Object.values(mapping).filter(Boolean).length} ช่อง จาก {source.headers.length} หัวคอลัมน์)
              </span>
              {mapperExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </button>

            {mapperExpanded && (
              <div className="mt-2.5 max-h-72 overflow-y-auto rounded-lg border border-[var(--pk-border)]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)]">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">ช่องข้อมูล PakClip</th>
                      <th className="px-2.5 py-2 font-semibold">คอลัมน์ในไฟล์</th>
                      <th className="px-2.5 py-2 font-semibold">ตัวอย่างค่าจริง (แถว 1–2)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--pk-border)]">
                    {MAPPABLE_FIELDS.map((field) => {
                      const mappedHeader = mapping[field.key] ?? "";
                      const sample1 = mappedHeader ? source.records[0]?.values[mappedHeader] ?? "" : "";
                      const sample2 = mappedHeader ? source.records[1]?.values[mappedHeader] ?? "" : "";
                      const meta1 = mappedHeader ? source.records[0]?.cellMeta?.[mappedHeader] : undefined;
                      return (
                        <tr key={field.key} className="bg-[var(--pk-surface)]">
                          <td className="px-2.5 py-1.5 font-medium text-[var(--pk-text)] whitespace-nowrap">
                            {field.labelTh}
                            {field.required && (
                              <span className="ml-1 text-[var(--pk-danger)]" aria-label="จำเป็น">
                                *
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5">
                            <select
                              aria-label={`เลือกคอลัมน์สำหรับ ${field.labelTh}`}
                              value={mappedHeader}
                              onChange={(e) => {
                                const val = e.target.value;
                                setMapping((prev) => ({
                                  ...prev,
                                  [field.key]: val || undefined,
                                }));
                                onInputMutated();
                              }}
                              className="w-full min-h-[36px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1 text-xs text-[var(--pk-text)]"
                            >
                              <option value="">(ไม่แมป)</option>
                              {source.headers.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[11px] text-[var(--pk-text-muted)]">
                            {mappedHeader ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate max-w-[160px]" title={sample1}>
                                  {sample1 || "—"}
                                </span>
                                {sample2 && (
                                  <span className="text-[var(--pk-border-input)]">|</span>
                                )}
                                {sample2 && (
                                  <span className="truncate max-w-[160px]" title={sample2}>
                                    {sample2}
                                  </span>
                                )}
                                {meta1?.isPercentFormat && (
                                  <span className="rounded bg-[var(--pk-info-soft)] px-1.5 py-0.5 text-[10px] font-sans font-semibold text-[var(--pk-info)]">
                                    XLSX % ({meta1.formatted})
                                  </span>
                                )}
                                {meta1?.isNumericPrecisionRisk && (
                                  <span className="rounded bg-[var(--pk-danger-soft)] px-1.5 py-0.5 text-[10px] font-sans font-semibold text-[var(--pk-danger)]">
                                    เสี่ยงเสียหลัก!
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Live Conversion Preview Strip + Proceed Button */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-[var(--pk-border)] pt-3">
            <div className="text-xs text-[var(--pk-text-secondary)] space-y-0.5">
              <p>
                พร้อมส่งตรวจทั้งหมด{" "}
                <strong className="tabular-nums text-[var(--pk-text)]">
                  {source.records.length.toLocaleString("th-TH")}
                </strong>{" "}
                แถว
                {samplePreviewConversion && (
                  <span className="ml-2 text-[var(--pk-text-muted)]">
                    (ตัวอย่างแถวแรก:{" "}
                    {samplePreviewConversion.rows[0]?.commissionBps !== null &&
                    samplePreviewConversion.rows[0]?.commissionBps !== undefined
                      ? `เรต ${(samplePreviewConversion.rows[0].commissionBps / 100).toFixed(2).replace(/\.00$/, "")}%`
                      : "ยังไม่ระบุเรต"}
                    )
                  </span>
                )}
              </p>
              {existingDraftCount > 0 && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="bulkApplyMode"
                      checked={appendMode === "replace"}
                      onChange={() => setAppendMode("replace")}
                      className="accent-[var(--pk-accent)]"
                    />
                    <span>แทนที่ร่างเดิม ({existingDraftCount} รายการ)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="bulkApplyMode"
                      checked={appendMode === "append"}
                      onChange={() => setAppendMode("append")}
                      className="accent-[var(--pk-accent)]"
                    />
                    <span>เพิ่มต่อจากร่างเดิม</span>
                  </label>
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="bulk-proceed-review-btn"
              onClick={handleProceedToReview}
              disabled={source.records.length === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-5 py-2.5 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
            >
              ไปขั้น 2: ตรวจสอบและแก้ไข ({source.records.length.toLocaleString("th-TH")} แถว)
            </button>
          </div>
        </div>
      )}

      {/* Built-in Import History Panel */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)]">
        <button
          type="button"
          data-testid="toggle-import-history-btn"
          onClick={() => setHistoryOpen((v) => !v)}
          className="flex w-full min-h-[44px] items-center justify-between px-4 py-2.5 text-xs font-bold text-[var(--pk-text)] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <History className="size-4 text-[var(--pk-accent)]" aria-hidden="true" />
            ประวัติการนำเข้าของบัญชีนี้ ({PLATFORM_META[platform].label})
          </span>
          {historyOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>

        {historyOpen && (
          <div className="border-t border-[var(--pk-border)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-[var(--pk-text-muted)]">
                แสดงชุดนำเข้าที่ผ่านมาในบัญชีนี้ พร้อมจำนวนเพิ่ม/อัปเดต/ข้าม/ผิดพลาดจริง
              </p>
              <button
                type="button"
                onClick={() => setHistoryRefreshTick((t) => t + 1)}
                disabled={loadingHistory}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--pk-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-text-secondary)] cursor-pointer"
              >
                <RefreshCw className={`size-3 ${loadingHistory ? "animate-spin" : ""}`} />
                รีเฟรช
              </button>
            </div>

            {historyError ? (
              <p className="text-xs text-[var(--pk-danger)]">{historyError}</p>
            ) : loadingHistory ? (
              <div className="flex items-center gap-2 py-4 text-xs text-[var(--pk-text-muted)]">
                <Loader2 className="size-4 animate-spin" />
                กำลังโหลดประวัติการนำเข้า...
              </div>
            ) : historyBatches.length === 0 ? (
              <p className="py-3 text-xs text-[var(--pk-text-muted)]">
                ยังไม่มีประวัติการนำเข้าในบัญชีนี้
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--pk-border)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)]">
                    <tr>
                      <th className="px-2.5 py-2">วันเวลา</th>
                      <th className="px-2.5 py-2">วิธี / ไฟล์</th>
                      <th className="px-2.5 py-2 text-right">เพิ่มสินค้า</th>
                      <th className="px-2.5 py-2 text-right">อัปเดต</th>
                      <th className="px-2.5 py-2 text-right">SKU (+/อัป)</th>
                      <th className="px-2.5 py-2 text-right">ข้าม</th>
                      <th className="px-2.5 py-2 text-right">ผิดพลาด</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--pk-border)]">
                    {historyBatches.slice(0, 20).map((b) => (
                      <tr key={b.id} className="bg-[var(--pk-surface)]">
                        <td className="px-2.5 py-1.5 whitespace-nowrap text-[var(--pk-text-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" aria-hidden="true" />
                            {formatThaiDateTime(b.createdAt)}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <span className="rounded bg-[var(--pk-info-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--pk-info)]">
                            {IMPORT_METHOD_LABEL_TH[b.importMethod] ?? b.importMethod}
                          </span>
                          {b.fileName && (
                            <span className="ml-1.5 text-[var(--pk-text-secondary)]">{b.fileName}</span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold text-[var(--pk-success)]">
                          +{b.addedProducts.toLocaleString("th-TH")}
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums text-[var(--pk-info)]">
                          {b.updatedProducts.toLocaleString("th-TH")}
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums text-[var(--pk-text-secondary)]">
                          +{b.addedSkus} / {b.updatedSkus}
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums text-[var(--pk-text-muted)]">
                          {b.skippedIdentical.toLocaleString("th-TH")}
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums text-[var(--pk-danger)]">
                          {b.failedRows.toLocaleString("th-TH")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
