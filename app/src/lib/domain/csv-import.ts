import type { PlatformId } from "@/lib/config";
import type { CapPolicy } from "@/lib/domain/commission";

export interface CsvColumnMapping {
  source?: string;
  platform?: string;
  market?: string;
  product_id: string;
  shop_id: string;
  shop_name: string;
  title: string;
  category: string;
  sku_id: string;
  variant: string;
  currency?: string;
  list_price_thb: string;
  eligible_base_thb: string;
  commission_pct: string;
  cap_policy: string;
  cap_thb: string;
  stock: string;
  can_attach: string;
  demo_shot_idea?: string;
}

export const DEFAULT_CSV_MAPPING: CsvColumnMapping = {
  source: "source",
  platform: "platform",
  market: "market",
  product_id: "product_id",
  shop_id: "shop_id",
  shop_name: "shop_name",
  title: "title",
  category: "category",
  sku_id: "sku_id",
  variant: "variant",
  currency: "currency",
  list_price_thb: "list_price_thb",
  eligible_base_thb: "eligible_base_thb",
  commission_pct: "commission_pct",
  cap_policy: "cap_policy",
  cap_thb: "cap_thb",
  stock: "stock",
  can_attach: "can_attach",
  demo_shot_idea: "demo_shot_idea",
};

export interface ParsedImportRow {
  lineNumber: number;
  externalProductId: string;
  shopId: string;
  shopName: string;
  title: string;
  category: string;
  skuId: string;
  variantName: string;
  currency: string;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  capPolicy: CapPolicy;
  capSatang: number | null;
  stock: number | null;
  canAttach: "yes" | "no" | "unknown";
  demoShotIdea: string | null;
  rowPlatform: string | null;
  rowSource: string | null;
}

export interface CsvValidationIssue {
  lineNumber: number;
  severity: "error" | "warning" | "duplicate";
  field: string;
  messageTh: string;
}

export interface CsvPreviewResult {
  headers: string[];
  totalRows: number;
  validRows: ParsedImportRow[];
  duplicateRows: Array<{ lineNumber: number; externalProductId: string; skuId: string; reasonTh: string }>;
  issues: CsvValidationIssue[];
}

/**
 * Neutralizes CSV formula injection (=, +, -, @, tab, CR) when exporting CSV cells.
 */
export function sanitizeCsvCellForExport(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Strips leading formula triggers from untrusted imported text fields (names/titles).
 */
export function sanitizeImportedText(raw: string): string {
  const trimmed = raw.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return trimmed.replace(/^[=+\-@\t\r]+/, "").trim();
  }
  return trimmed;
}

/**
 * RFC-4180 CSV parser preserving all values strictly as strings (never converts 19-digit IDs to Number).
 * Strips UTF-8 BOM cleanly.
 */
export function parseCsvRecords(rawCsv: string): { headers: string[]; records: Array<{ lineNumber: number; values: Record<string, string> }> } {
  const text = rawCsv.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" && next === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
      i++;
    } else if (ch === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim() !== ""));
  if (nonEmptyRows.length === 0) {
    return { headers: [], records: [] };
  }

  const headers = nonEmptyRows[0].map((h) => h.trim());
  const records: Array<{ lineNumber: number; values: Record<string, string> }> = [];
  for (let r = 1; r < nonEmptyRows.length; r++) {
    const row = nonEmptyRows[r];
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      values[headers[c]] = (row[c] ?? "").trim();
    }
    records.push({ lineNumber: r + 1, values });
  }
  return { headers, records };
}

function parseOptionalBahtToSatang(raw: string | undefined): { value: number | null; invalid: boolean } {
  if (raw === undefined || raw.trim() === "") {
    return { value: null, invalid: false };
  }
  const cleaned = raw.replace(/,/g, "").trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { value: null, invalid: true };
  }
  return { value: Math.round(num * 100), invalid: false };
}

function parseOptionalPercentToBps(raw: string | undefined): { value: number | null; invalid: boolean } {
  if (raw === undefined || raw.trim() === "") {
    return { value: null, invalid: false };
  }
  const cleaned = raw.replace(/%/g, "").trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return { value: null, invalid: true };
  }
  return { value: Math.round(num * 100), invalid: false };
}

function parseOptionalNonNegInt(raw: string | undefined): { value: number | null; invalid: boolean } {
  if (raw === undefined || raw.trim() === "") {
    return { value: null, invalid: false };
  }
  if (!/^\d+$/.test(raw.trim())) {
    return { value: null, invalid: true };
  }
  return { value: parseInt(raw.trim(), 10), invalid: false };
}

export function previewCsvImport(params: {
  rawCsv: string;
  targetPlatform: PlatformId;
  mapping?: Partial<CsvColumnMapping>;
  existingKeys?: Set<string>; // `${externalProductId}::${skuId}`
}): CsvPreviewResult {
  const map: CsvColumnMapping = { ...DEFAULT_CSV_MAPPING, ...params.mapping };
  const { headers, records } = parseCsvRecords(params.rawCsv);
  const validRows: ParsedImportRow[] = [];
  const duplicateRows: CsvPreviewResult["duplicateRows"] = [];
  const issues: CsvValidationIssue[] = [];
  const seenInFile = new Set<string>();
  const existingKeys = params.existingKeys ?? new Set<string>();

  for (const rec of records) {
    const get = (col?: string) => (col ? rec.values[col] ?? "" : "");
    const line = rec.lineNumber;

    const productId = get(map.product_id).trim();
    const skuId = get(map.sku_id).trim() || "DEFAULT";
    const title = sanitizeImportedText(get(map.title));
    const shopId = sanitizeImportedText(get(map.shop_id)) || "UNKNOWN-SHOP";
    const shopName = sanitizeImportedText(get(map.shop_name)) || "ร้านไม่ระบุชื่อ";
    const category = sanitizeImportedText(get(map.category)) || "ทั่วไป";
    const variantName = sanitizeImportedText(get(map.variant)) || "มาตรฐาน";
    const rowPlatform = get(map.platform).trim().toLowerCase() || null;
    const rowSource = get(map.source).trim().toUpperCase() || null;

    if (!productId) {
      issues.push({ lineNumber: line, severity: "error", field: "product_id", messageTh: "ไม่พบรหัสสินค้า (product_id)" });
      continue;
    }
    if (/e\+/i.test(productId)) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "product_id",
        messageTh: `รหัสสินค้า "${productId}" ถูกแปลงเป็นรูปแบบวิทยาศาสตร์ (scientific notation) กรุณานำเข้าเป็นข้อความ`,
      });
      continue;
    }
    if (!title) {
      issues.push({ lineNumber: line, severity: "error", field: "title", messageTh: "ไม่พบชื่อสินค้า (title)" });
      continue;
    }

    // Strictly block cross-platform rows
    if (rowPlatform && rowPlatform !== params.targetPlatform) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "platform",
        messageTh: `แถวนี้ระบุแพลตฟอร์ม "${rowPlatform}" ไม่ตรงกับพื้นที่ปัจจุบัน "${params.targetPlatform}" (ห้ามผสมข้ามค่าย)`,
      });
      continue;
    }

    const listPrice = parseOptionalBahtToSatang(get(map.list_price_thb));
    const eligibleBase = parseOptionalBahtToSatang(get(map.eligible_base_thb));
    const commBps = parseOptionalPercentToBps(get(map.commission_pct));
    const capThb = parseOptionalBahtToSatang(get(map.cap_thb));
    const stock = parseOptionalNonNegInt(get(map.stock));

    if (listPrice.invalid || eligibleBase.invalid || commBps.invalid || capThb.invalid || stock.invalid) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "numbers",
        messageTh: "พบค่าตัวเลขไม่ถูกต้องในคอลัมน์ราคา/ค่าคอมฯ/เพดาน/สต๊อก",
      });
      continue;
    }

    const rawCapPolicy = get(map.cap_policy).trim().toLowerCase();
    const capPolicy: CapPolicy =
      rawCapPolicy === "none" || rawCapPolicy === "capped" || rawCapPolicy === "unknown"
        ? rawCapPolicy
        : capThb.value !== null
          ? "capped"
          : "unknown";

    const rawAttach = get(map.can_attach).trim().toLowerCase();
    const canAttach: "yes" | "no" | "unknown" =
      rawAttach === "yes" || rawAttach === "no" || rawAttach === "unknown"
        ? rawAttach
        : "unknown";

    const dedupKey = `${productId}::${skuId}`;
    if (seenInFile.has(dedupKey)) {
      duplicateRows.push({
        lineNumber: line,
        externalProductId: productId,
        skuId,
        reasonTh: "ซ้ำกับแถวก่อนหน้าในไฟล์เดียวกัน",
      });
      issues.push({
        lineNumber: line,
        severity: "duplicate",
        field: "sku_id",
        messageTh: `ซ้ำภายในไฟล์: ${productId} / SKU ${skuId}`,
      });
      continue;
    }
    seenInFile.add(dedupKey);

    if (existingKeys.has(dedupKey)) {
      duplicateRows.push({
        lineNumber: line,
        externalProductId: productId,
        skuId,
        reasonTh: "มีรหัสสินค้าและ SKU นี้อยู่แล้วในฐานข้อมูลของบัญชีนี้",
      });
      issues.push({
        lineNumber: line,
        severity: "duplicate",
        field: "sku_id",
        messageTh: `ซ้ำกับรายการที่มีอยู่แล้ว: ${productId} / SKU ${skuId}`,
      });
      continue;
    }

    validRows.push({
      lineNumber: line,
      externalProductId: productId,
      shopId,
      shopName,
      title,
      category,
      skuId,
      variantName,
      currency: get(map.currency).trim().toUpperCase() || "THB",
      listPriceSatang: listPrice.value,
      eligibleBaseSatang: eligibleBase.value,
      commissionBps: commBps.value,
      capPolicy,
      capSatang: capThb.value,
      stock: stock.value,
      canAttach,
      demoShotIdea: sanitizeImportedText(get(map.demo_shot_idea)) || null,
      rowPlatform,
      rowSource,
    });
  }

  return {
    headers,
    totalRows: records.length,
    validRows,
    duplicateRows,
    issues,
  };
}
