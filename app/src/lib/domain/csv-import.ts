import type { PlatformId } from "@/lib/config";
import type { CapPolicy } from "@/lib/domain/commission";
import {
  createEmptyImportDraftRow,
  type ImportDraftRow,
  type ImportMethod,
} from "@/lib/domain/import-draft";
import { resolveProductInput } from "@/lib/domain/url-resolver";
import type { XlsxCell } from "@/lib/domain/xlsx-parser";

export const PAKCLIP_CSV_HEADERS = [
  "source",
  "platform",
  "market",
  "product_id",
  "shop_id",
  "shop_name",
  "title",
  "category",
  "sku_id",
  "variant",
  "currency",
  "list_price_thb",
  "eligible_base_thb",
  "commission_pct",
  "cap_policy",
  "cap_thb",
  "stock",
  "can_attach",
  "demo_shot_idea",
] as const;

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
  // Extended optional columns (backward-compatible with 19-col contract)
  promo_price_thb?: string;
  source_url?: string;
  affiliate_url?: string;
  rating?: string;
  review_count?: string;
  sales_count_text?: string;
  commission_fixed_thb?: string;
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

export type ImportMappingPresetId =
  | "PAKCLIP_CSV"
  | "SHOPEE_FEED"
  | "TIKTOK_PRODUCT_LIST"
  | "GENERIC_TABLE";

export interface ImportMappingPreset {
  id: ImportMappingPresetId;
  labelTh: string;
  descriptionTh: string;
  mapping: Partial<CsvColumnMapping>;
}

export const IMPORT_MAPPING_PRESETS: Record<ImportMappingPresetId, ImportMappingPreset> = {
  PAKCLIP_CSV: {
    id: "PAKCLIP_CSV",
    labelTh: "PakClip CSV (19 คอลัมน์มาตรฐาน)",
    descriptionTh: "รูปแบบไฟล์มาตรฐานของปักคลิป รองรับรับเข้าและส่งออกครบ 19 ช่อง",
    mapping: { ...DEFAULT_CSV_MAPPING },
  },
  SHOPEE_FEED: {
    id: "SHOPEE_FEED",
    labelTh: "Shopee Product Feed / ไฟล์รับลิงก์ชุด",
    descriptionTh: "รองรับหัวคอลัมน์ Item ID / รหัสสินค้า, Shop ID, ชื่อสินค้า, ราคา, Commission Rate และลิงก์ข้อเสนอ",
    mapping: {
      platform: "platform",
      product_id: "Item ID",
      shop_id: "Shop ID",
      shop_name: "Shop Name",
      title: "Product Name",
      category: "Category",
      sku_id: "SKU",
      variant: "Variation",
      list_price_thb: "Price",
      eligible_base_thb: "Eligible Base",
      commission_pct: "Commission Rate",
      cap_policy: "Cap Policy",
      cap_thb: "Cap THB",
      stock: "Stock",
      can_attach: "Can Attach",
      source_url: "Product Link",
      affiliate_url: "Offer Link",
    },
  },
  TIKTOK_PRODUCT_LIST: {
    id: "TIKTOK_PRODUCT_LIST",
    labelTh: "TikTok Shop Product List",
    descriptionTh: "รองรับตารางรายการสินค้า TikTok Shop เช่น Product ID, Product Name, SKU ID, Commission Rate",
    mapping: {
      platform: "platform",
      product_id: "Product ID",
      shop_id: "Shop ID",
      shop_name: "Shop Name",
      title: "Product Name",
      category: "Category",
      sku_id: "SKU ID",
      variant: "SKU Name",
      list_price_thb: "Price",
      eligible_base_thb: "Eligible Base",
      commission_pct: "Commission Rate",
      cap_policy: "Cap Policy",
      cap_thb: "Cap THB",
      stock: "Inventory",
      can_attach: "Can Attach",
      source_url: "Product URL",
    },
  },
  GENERIC_TABLE: {
    id: "GENERIC_TABLE",
    labelTh: "ตารางทั่วไป (เลือกจับคู่เอง)",
    descriptionTh: "สำหรับตารางจาก Excel หรือ Google Sheets ที่ตั้งชื่อหัวคอลัมน์เอง",
    mapping: {},
  },
};

export type CommissionUnitMode = "percent" | "ratio";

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

export interface TabularCellMeta {
  raw: string;
  formatted: string;
  isPercentFormat: boolean;
  hasFormula: boolean;
  isNumericPrecisionRisk: boolean;
}

export interface TabularRecord {
  lineNumber: number;
  values: Record<string, string>;
  cellMeta?: Record<string, TabularCellMeta>;
}

export interface ParsedTabularResult {
  delimiter: "," | "\t";
  rawRows: string[][];
  headerRowIndex: number;
  headers: string[];
  records: TabularRecord[];
}

const THAI_NUMERAL_MAP: Record<string, string> = {
  "๐": "0",
  "๑": "1",
  "๒": "2",
  "๓": "3",
  "๔": "4",
  "๕": "5",
  "๖": "6",
  "๗": "7",
  "๘": "8",
  "๙": "9",
};

export function normalizeThaiNumerals(raw: string): string {
  return raw.replace(/[๐-๙]/g, (ch) => THAI_NUMERAL_MAP[ch] ?? ch);
}

/**
 * Strips <script>...</script>, <style>...</style>, and any HTML tags from untrusted text.
 */
export function stripHtmlAndScripts(raw: string): string {
  return raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .trim();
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
 * Strips HTML/scripts and leading formula triggers from untrusted imported text fields (names/titles).
 */
export function sanitizeImportedText(raw: string): string {
  const noHtml = stripHtmlAndScripts(raw);
  const trimmed = noHtml.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return trimmed.replace(/^[=+\-@\t\r]+/, "").trim();
  }
  return trimmed;
}

/**
 * Auto-detects tab (TSV / Excel / Google Sheets paste) vs comma (CSV) delimiter outside quoted strings.
 */
function detectDelimiter(text: string): "," | "\t" {
  const sampleLines: string[] = [];
  let inQuotes = false;
  let current = "";
  for (let i = 0; i < text.length && sampleLines.length < 5; i++) {
    const ch = text[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (current.trim().length > 0) sampleLines.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0 && sampleLines.length < 5) {
    sampleLines.push(current);
  }
  if (sampleLines.length === 0) return ",";

  const countUnquoted = (line: string, sep: string) => {
    let q = false;
    let count = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') q = !q;
      else if (!q && line[i] === sep) count++;
    }
    return count;
  };

  const firstTabs = countUnquoted(sampleLines[0], "\t");
  const firstCommas = countUnquoted(sampleLines[0], ",");
  if (firstTabs >= 1 && firstTabs >= firstCommas) return "\t";
  if (firstTabs >= 1 && sampleLines.every((l) => countUnquoted(l, "\t") === firstTabs)) return "\t";
  return ",";
}

/**
 * Unified RFC-4180 CSV & TSV / pasted spreadsheet table parser.
 * Strips UTF-8 BOM, supports quoted commas & embedded newlines, auto-detects tab vs comma,
 * and allows selecting an arbitrary 0-based header row index.
 */
export function parseTabularText(
  rawText: string,
  options?: { delimiter?: "," | "\t" | "auto"; headerRowIndex?: number }
): ParsedTabularResult {
  const text = rawText.replace(/^\uFEFF/, "");
  const delimiter: "," | "\t" =
    options?.delimiter && options.delimiter !== "auto"
      ? options.delimiter
      : detectDelimiter(text);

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
    } else if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" && next === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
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
    return { delimiter, rawRows: [], headerRowIndex: 0, headers: [], records: [] };
  }

  const headerRowIndex = Math.min(
    Math.max(0, options?.headerRowIndex ?? 0),
    nonEmptyRows.length - 1
  );
  const headers = nonEmptyRows[headerRowIndex].map((h) => h.trim());
  const records: TabularRecord[] = [];

  for (let r = headerRowIndex + 1; r < nonEmptyRows.length; r++) {
    const row = nonEmptyRows[r];
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      values[key] = (row[c] ?? "").trim();
    }
    records.push({ lineNumber: r + 1, values });
  }

  return { delimiter, rawRows: nonEmptyRows, headerRowIndex, headers, records };
}

/**
 * RFC-4180 CSV parser preserving all values strictly as strings (never converts 19-digit IDs to Number).
 * Strips UTF-8 BOM cleanly. Backwards-compatible export.
 */
export function parseCsvRecords(
  rawCsv: string
): { headers: string[]; records: Array<{ lineNumber: number; values: Record<string, string> }> } {
  const parsed = parseTabularText(rawCsv, { delimiter: "," });
  return {
    headers: parsed.headers,
    records: parsed.records.map((r) => ({ lineNumber: r.lineNumber, values: r.values })),
  };
}

function parseDecimalToHundredths(cleaned: string): number | null {
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const [intPart, fracPart = ""] = cleaned.split(".");
  const whole = Number(intPart);
  if (!Number.isSafeInteger(whole)) return null;
  const paddedFrac = fracPart.padEnd(3, "0");
  const twoDigits = parseInt(paddedFrac.slice(0, 2), 10);
  const thirdDigit = parseInt(paddedFrac[2], 10);
  const total = whole * 100 + twoDigits + (thirdDigit >= 5 ? 1 : 0);
  return Number.isSafeInteger(total) ? total : null;
}

function parseOptionalBahtToSatang(raw: string | undefined): { value: number | null; invalid: boolean } {
  if (raw === undefined || raw.trim() === "") {
    return { value: null, invalid: false };
  }
  const normalized = normalizeThaiNumerals(raw)
    .replace(/^฿\s*/u, "")
    .replace(/\s*(?:บาท|THB)$/i, "")
    .replace(/,/g, "")
    .trim();
  if (normalized === "") return { value: null, invalid: false };
  if (normalized.startsWith("-")) return { value: null, invalid: true };
  const satang = parseDecimalToHundredths(normalized);
  if (satang === null) return { value: null, invalid: true };
  return { value: satang, invalid: false };
}

/**
 * Explicit commission rate parser with zero magnitude-guessing (Spec §04 & T09):
 * - If Excel cell has isPercentFormat === true: "0.12" -> 1200 bps (12%) ONCE (never double-multiplied!).
 * - If string ends with "%": "12%" -> 1200 bps, "0.12%" -> 12 bps.
 * - Otherwise obeys commissionUnitMode strictly:
 *   - "percent" (default): "12" -> 1200 bps (12%), "0.12" -> 12 bps (0.12%).
 *   - "ratio": "0.12" -> 1200 bps (12%), "1" -> 10000 bps (100%), "12" -> invalid (> 1.0).
 */
export function parseCommissionRateToBps(
  raw: string | undefined,
  options?: { unitMode?: CommissionUnitMode; isPercentFormat?: boolean }
): { value: number | null; invalid: boolean; errorTh?: string } {
  if (raw === undefined || raw.trim() === "") {
    return { value: null, invalid: false };
  }
  const normalized = normalizeThaiNumerals(raw).replace(/,/g, "").trim();
  if (normalized === "") return { value: null, invalid: false };

  const hasPercentSymbol = normalized.includes("%");
  const numericText = normalized.replace(/%/g, "").trim();
  if (numericText.startsWith("-")) {
    return { value: null, invalid: true, errorTh: "อัตราค่าคอมมิชชันต้องไม่ติดลบ" };
  }
  if (!/^\d+(?:\.\d+)?$/.test(numericText)) {
    return { value: null, invalid: true, errorTh: `อัตราค่าคอมมิชชัน "${raw}" ไม่ใช่ตัวเลขที่ถูกต้อง` };
  }

  // Case 1: XLSX percent-formatted cell (raw value is ratio e.g. 0.12 for 12%)
  if (options?.isPercentFormat && !hasPercentSymbol) {
    const num = Number(numericText);
    if (!Number.isFinite(num) || num < 0 || num > 1) {
      return { value: null, invalid: true, errorTh: `ค่าเปอร์เซ็นต์ในไฟล์เกินช่วง 0%–100% (${raw})` };
    }
    const pctStr = (num * 100).toFixed(4);
    const bps = parseDecimalToHundredths(pctStr);
    if (bps === null || bps > 10_000) {
      return { value: null, invalid: true, errorTh: `อัตราค่าคอมมิชชันเกิน 100% (${raw})` };
    }
    return { value: bps, invalid: false };
  }

  // Case 2: Explicit "%" sign in text (e.g. "12%" or "0.12%") -> always percentage value
  if (hasPercentSymbol) {
    const bps = parseDecimalToHundredths(numericText);
    if (bps === null || bps > 10_000) {
      return { value: null, invalid: true, errorTh: `อัตราค่าคอมมิชชัน "${raw}" เกิน 100%` };
    }
    return { value: bps, invalid: false };
  }

  // Case 3: Plain number without "%" -> strictly obey unitMode (NEVER guess by magnitude!)
  const unitMode: CommissionUnitMode = options?.unitMode ?? "percent";
  if (unitMode === "ratio") {
    const num = Number(numericText);
    if (!Number.isFinite(num) || num < 0 || num > 1) {
      return {
        value: null,
        invalid: true,
        errorTh: `โหมดสัดส่วน (0–1) ไม่รองรับค่า "${raw}" (ต้องอยู่ระหว่าง 0 ถึง 1 เช่น 0.12 = 12%)`,
      };
    }
    const pctStr = (num * 100).toFixed(4);
    const bps = parseDecimalToHundredths(pctStr);
    if (bps === null || bps > 10_000) {
      return { value: null, invalid: true, errorTh: `อัตราค่าคอมมิชชัน "${raw}" เกิน 100%` };
    }
    return { value: bps, invalid: false };
  }

  // Default "percent" mode: 12 -> 12% (1200 bps), 0.12 -> 0.12% (12 bps)
  const bps = parseDecimalToHundredths(numericText);
  if (bps === null || bps > 10_000) {
    return { value: null, invalid: true, errorTh: `อัตราค่าคอมมิชชัน "${raw}" เกิน 100%` };
  }
  return { value: bps, invalid: false };
}

function parseOptionalNonNegInt(raw: string | undefined): { value: number | null; invalid: boolean } {
  if (raw === undefined || raw.trim() === "") {
    return { value: null, invalid: false };
  }
  const normalized = normalizeThaiNumerals(raw).replace(/,/g, "").trim();
  if (normalized === "") return { value: null, invalid: false };
  if (!/^\d+$/.test(normalized)) {
    return { value: null, invalid: true };
  }
  const n = parseInt(normalized, 10);
  if (!Number.isSafeInteger(n) || n < 0) return { value: null, invalid: true };
  return { value: n, invalid: false };
}

function parseOptionalRating(raw: string | undefined): { value: number | null; invalid: boolean } {
  if (raw === undefined || raw.trim() === "") return { value: null, invalid: false };
  const normalized = normalizeThaiNumerals(raw).replace(/[★⭐]/g, "").trim();
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0 || num > 5) return { value: null, invalid: true };
  return { value: Math.round(num * 100) / 100, invalid: false };
}

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .replace(/[()[\]]/g, "")
    .trim();
}

const AGGREGATE_REPORT_PATTERNS: RegExp[] = [
  /\bgmv\b/i,
  /ยอดขายสะสม/,
  /ยอดขายรวม/,
  /total[\s_-]*sales/i,
  /gross[\s_-]*merchandise/i,
  /คอมฯ?\s*รวม/,
  /ค่าคอม(?:มิชชัน)?\s*รวม/,
  /total[\s_-]*commission/i,
  /estimated[\s_-]*total[\s_-]*commission/i,
  /จำนวนขาย/,
  /จำนวนออเดอร์/,
  /order[\s_-]*count/i,
  /orders[\s_-]*sold/i,
];

const PII_COLUMN_PATTERNS: RegExp[] = [
  /\bbuyer\b/i,
  /\bcustomer\b/i,
  /\bphone\b/i,
  /\bmobile\b/i,
  /\btel\b/i,
  /\bemail\b/i,
  /\baddress\b/i,
  /\brecipient\b/i,
  /ผู้ซื้อ/,
  /ชื่อลูกค้า/,
  /เบอร์โทร/,
  /ที่อยู่จัดส่ง/,
  /ที่อยู่/,
  /อีเมล/,
];

const HEADER_MATCHERS: Array<{ field: keyof CsvColumnMapping; patterns: RegExp[] }> = [
  { field: "source", patterns: [/^source$/i, /^แหล่งข้อมูล$/] },
  { field: "platform", patterns: [/^platform$/i, /^แพลตฟอร์ม$/, /^ค่าย$/] },
  { field: "market", patterns: [/^market$/i, /^ตลาด$/, /^ประเทศ$/] },
  {
    field: "product_id",
    patterns: [
      /^product\s*id$/i,
      /^item\s*id$/i,
      /^itemid$/i,
      /^external\s*product\s*id$/i,
      /^รหัสสินค้า$/,
      /^ไอดีสินค้า$/,
    ],
  },
  {
    field: "shop_id",
    patterns: [/^shop\s*id$/i, /^shopid$/i, /^seller\s*id$/i, /^store\s*id$/i, /^รหัสร้าน(?:ค้า)?$/],
  },
  {
    field: "shop_name",
    patterns: [/^shop\s*name$/i, /^store\s*name$/i, /^seller\s*name$/i, /^ชื่อร้าน(?:ค้า)?$/, /^ร้านค้า$/],
  },
  {
    field: "title",
    patterns: [/^title$/i, /^product\s*name$/i, /^item\s*name$/i, /^product\s*title$/i, /^ชื่อสินค้า$/],
  },
  {
    field: "category",
    patterns: [/^category(?:\s*l1)?$/i, /^หมวด(?:หมู่)?$/],
  },
  {
    field: "sku_id",
    patterns: [/^sku\s*id$/i, /^sku$/i, /^model\s*id$/i, /^variation\s*id$/i, /^รหัส\s*sku$/i, /^รหัสรุ่น$/],
  },
  {
    field: "variant",
    patterns: [/^variant(?:\s*name)?$/i, /^variation$/i, /^sku\s*name$/i, /^model\s*name$/i, /^ตัวเลือก$/, /^รุ่น$/, /^สี\/รุ่น$/],
  },
  { field: "currency", patterns: [/^currency$/i, /^สกุลเงิน$/] },
  {
    field: "eligible_base_thb",
    patterns: [
      /^eligible\s*base(?:\s*thb)?$/i,
      /^commission\s*base$/i,
      /^net\s*price(?:\s*thb)?$/i,
      /^ฐานคิดคอม(?:มิชชัน)?$/,
      /^ฐานคำนวณ/,
      /^ราคาฐาน/,
    ],
  },
  {
    field: "promo_price_thb",
    patterns: [/^promo\s*price(?:\s*thb)?$/i, /^sale\s*price(?:\s*thb)?$/i, /^ราคาโปร/, /^ราคาพิเศษ$/],
  },
  {
    field: "list_price_thb",
    patterns: [
      /^list\s*price(?:\s*thb)?$/i,
      /^original\s*price(?:\s*thb)?$/i,
      /^price(?:\s*thb)?$/i,
      /^ราคาเต็ม$/,
      /^ราคาป้าย$/,
      /^ราคา$/,
    ],
  },
  {
    field: "commission_pct",
    patterns: [
      /^commission\s*pct$/i,
      /^commission\s*rate(?:\s*%)?$/i,
      /^commission\s*%$/i,
      /^comm\s*rate$/i,
      /^อัตราค่าคอม(?:มิชชัน)?$/,
      /^เรต(?:ค่า)?คอม(?:ฯ)?$/,
      /^ค่าคอม(?:มิชชัน)?\s*%$/,
    ],
  },
  {
    field: "cap_policy",
    patterns: [/^cap\s*policy$/i, /^นโยบายเพดาน$/, /^เพดาน$/],
  },
  {
    field: "cap_thb",
    patterns: [/^cap\s*thb$/i, /^commission\s*cap(?:\s*thb)?$/i, /^เพดาน(?:ค่าคอม)?\s*(?:บาท|thb)?$/i],
  },
  {
    field: "stock",
    patterns: [/^stock$/i, /^inventory$/i, /^qty\s*available$/i, /^สต๊อก$/, /^คงเหลือ$/, /^จำนวนคงเหลือ$/],
  },
  {
    field: "can_attach",
    patterns: [/^can\s*attach$/i, /^attachable$/i, /^สถานะปัก$/, /^ปักตะกร้า$/],
  },
  {
    field: "demo_shot_idea",
    patterns: [/^demo\s*shot\s*idea$/i, /^แนวทางสาธิต$/, /^ไอเดียถ่าย$/],
  },
  {
    field: "affiliate_url",
    patterns: [/^affiliate\s*(?:url|link)$/i, /^offer\s*link$/i, /^ลิงก์ข้อเสนอ$/, /^ลิงก์\s*affiliate$/i],
  },
  {
    field: "source_url",
    patterns: [/^source\s*url$/i, /^product\s*(?:url|link)$/i, /^item\s*(?:url|link)$/i, /^url$/i, /^ลิงก์สินค้า$/],
  },
  {
    field: "rating",
    patterns: [/^rating$/i, /^คะแนน$/],
  },
  {
    field: "review_count",
    patterns: [/^review\s*count$/i, /^reviews$/i, /^จำนวนรีวิว$/],
  },
  {
    field: "sales_count_text",
    patterns: [/^sales\s*count(?:\s*text)?$/i, /^sold$/i, /^ขายแล้ว$/],
  },
];

export interface AutoDetectedMappingResult {
  presetId: ImportMappingPresetId;
  mapping: Partial<CsvColumnMapping>;
  matchedHeaders: Record<string, string>;
  ignoredAggregateColumns: string[];
  ignoredPiiColumns: string[];
  unmappedHeaders: string[];
  warnings: string[];
}

/**
 * Automatically maps Thai/English headers to PakClip columns while explicitly distinguishing
 * aggregate report columns (GMV, total sales, total commission) and blocking buyer/PII columns (Spec §04).
 */
export function autoDetectColumnMapping(
  headers: string[],
  _sampleRows?: Array<Record<string, string>>
): AutoDetectedMappingResult {
  void _sampleRows;
  const mapping: Partial<CsvColumnMapping> = {};
  const matchedHeaders: Record<string, string> = {};
  const ignoredAggregateColumns: string[] = [];
  const ignoredPiiColumns: string[] = [];
  const unmappedHeaders: string[] = [];
  const warnings: string[] = [];

  for (const header of headers) {
    const trimmed = header.trim();
    if (!trimmed) continue;

    if (PII_COLUMN_PATTERNS.some((re) => re.test(trimmed))) {
      ignoredPiiColumns.push(trimmed);
      continue;
    }

    if (AGGREGATE_REPORT_PATTERNS.some((re) => re.test(trimmed))) {
      ignoredAggregateColumns.push(trimmed);
      continue;
    }

    const norm = normalizeHeaderKey(trimmed);
    let matched = false;
    for (const rule of HEADER_MATCHERS) {
      if (mapping[rule.field]) continue;
      if (rule.patterns.some((re) => re.test(norm) || re.test(trimmed))) {
        mapping[rule.field] = trimmed;
        matchedHeaders[rule.field] = trimmed;
        matched = true;
        break;
      }
    }

    if (!matched) {
      unmappedHeaders.push(trimmed);
    }
  }

  if (ignoredAggregateColumns.length > 0) {
    warnings.push(
      `ข้ามคอลัมน์รายงานสะสม (${ignoredAggregateColumns.join(", ")}) ไม่นำมาใช้แทนราคาต่อชิ้น เรต% หรือสต๊อก`
    );
  }
  if (ignoredPiiColumns.length > 0) {
    warnings.push(
      `ข้ามคอลัมน์ข้อมูลส่วนบุคคล/ผู้ซื้อ (${ignoredPiiColumns.join(", ")}) เพื่อความปลอดภัย`
    );
  }

  // Determine closest preset
  const headerSet = new Set(headers.map((h) => h.trim().toLowerCase()));
  let presetId: ImportMappingPresetId = "GENERIC_TABLE";
  if (
    headerSet.has("product_id") &&
    headerSet.has("eligible_base_thb") &&
    headerSet.has("commission_pct")
  ) {
    presetId = "PAKCLIP_CSV";
  } else if (
    headerSet.has("item id") ||
    headerSet.has("offer link") ||
    headers.some((h) => /ลิงก์ข้อเสนอ/.test(h))
  ) {
    presetId = "SHOPEE_FEED";
  } else if (
    headerSet.has("sku id") ||
    headerSet.has("product id") ||
    headerSet.has("inventory")
  ) {
    presetId = "TIKTOK_PRODUCT_LIST";
  }

  return {
    presetId,
    mapping,
    matchedHeaders,
    ignoredAggregateColumns,
    ignoredPiiColumns,
    unmappedHeaders,
    warnings,
  };
}

/**
 * Converts a parsed XLSX 2D cell grid into TabularRecords carrying cell-level metadata
 * (isPercentFormat, hasFormula, isNumericPrecisionRisk) for draft conversion.
 */
export function xlsxGridToTabularRecords(
  grid: XlsxCell[][],
  headerRowIndex = 0
): { headers: string[]; records: TabularRecord[] } {
  if (grid.length === 0) return { headers: [], records: [] };
  const safeHeaderIdx = Math.min(Math.max(0, headerRowIndex), grid.length - 1);
  const headerRow = grid[safeHeaderIdx];
  const headers = headerRow.map((cell) => (cell.formatted || cell.raw).trim());

  const records: TabularRecord[] = [];
  for (let r = safeHeaderIdx + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row.some((c) => c.cellType !== "empty")) continue;
    const values: Record<string, string> = {};
    const cellMeta: Record<string, TabularCellMeta> = {};

    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      const cell = row[c];
      if (!cell) continue;
      // Preserve raw for numeric/percent cells so unit logic inspects isPercentFormat cleanly
      values[key] = cell.cellType === "number" ? cell.raw.trim() : cell.formatted.trim();
      cellMeta[key] = {
        raw: cell.raw,
        formatted: cell.formatted,
        isPercentFormat: cell.isPercentFormat,
        hasFormula: cell.hasFormula,
        isNumericPrecisionRisk: cell.isNumericPrecisionRisk,
      };
    }
    records.push({ lineNumber: r + 1, values, cellMeta });
  }

  return { headers, records };
}

export interface TabularToDraftOptions {
  records: TabularRecord[];
  targetPlatform: PlatformId;
  mapping: Partial<CsvColumnMapping>;
  commissionUnitMode?: CommissionUnitMode;
  importMethod?: ImportMethod;
  observedAt?: string;
}

export interface TabularToDraftResult {
  rows: ImportDraftRow[];
  parseIssuesByRowId: Record<string, CsvValidationIssue[]>;
}

function isPrecisionTruncatedProductId(id: string, meta?: TabularCellMeta): boolean {
  const trimmed = id.trim();
  if (!trimmed) return false;
  if (/[eE][+-]?\d+/.test(trimmed)) return true;
  if (meta?.isNumericPrecisionRisk) return true;
  // Detect classic Excel 16+ digit IEEE-754 zero-tail truncation saved into CSV (e.g. 9912345678901230000)
  if (/^[1-9]\d{15,}$/.test(trimmed) && trimmed.endsWith("0000")) {
    const prefix = trimmed.slice(0, 15);
    const nonZeroInPrefix = prefix.replace(/0/g, "").length;
    if (nonZeroInPrefix >= 6) return true;
  }
  return false;
}

/**
 * Converts tabular records (from CSV, TSV, pasted spreadsheet, or XLSX) into unified ImportDraftRow[]
 * WITHOUT fabricating "DEFAULT" SKU IDs and preserving full rawValues + field provenance.
 */
export function tabularRecordsToDraftRows(options: TabularToDraftOptions): TabularToDraftResult {
  const map = options.mapping;
  const unitMode: CommissionUnitMode = options.commissionUnitMode ?? "percent";
  const importMethod: ImportMethod = options.importMethod ?? "file";
  const observedAt = options.observedAt ?? new Date().toISOString();

  const rows: ImportDraftRow[] = [];
  const parseIssuesByRowId: Record<string, CsvValidationIssue[]> = {};

  for (let idx = 0; idx < options.records.length; idx++) {
    const rec = options.records[idx];
    const line = rec.lineNumber;
    const rowId = `file_row_${line}_${idx}`;
    const issues: CsvValidationIssue[] = [];

    const get = (col?: string) => (col ? rec.values[col] ?? "" : "");
    const getMeta = (col?: string) => (col ? rec.cellMeta?.[col] : undefined);

    const draft = createEmptyImportDraftRow({
      platform: options.targetPlatform,
      importMethod,
      observedAt,
      rowId,
      lineNumber: line,
    });

    // Store raw values (excluding PII columns already omitted by mapping)
    draft.rawValues = { ...rec.values };

    const rawPlatform = get(map.platform).trim().toLowerCase();
    if (rawPlatform) {
      draft.rawValues.__row_platform = rawPlatform;
      if (rawPlatform !== options.targetPlatform) {
        issues.push({
          lineNumber: line,
          severity: "error",
          field: "platform",
          messageTh: `แถวนี้ระบุแพลตฟอร์ม "${rawPlatform}" ไม่ตรงกับพื้นที่ปัจจุบัน "${options.targetPlatform}" (ห้ามผสมข้ามค่าย)`,
        });
      }
    }

    const rawMarket = get(map.market).trim().toUpperCase();
    if (rawMarket && rawMarket !== "TH") {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "market",
        messageTh: `ตลาด "${rawMarket}" ไม่ใช่ตลาดประเทศไทย (TH) ที่รองรับ`,
      });
    }

    const rawCurrency = get(map.currency).trim().toUpperCase();
    if (rawCurrency && rawCurrency !== "THB") {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "currency",
        messageTh: `สกุลเงิน "${rawCurrency}" ไม่ใช่ THB ที่รองรับ`,
      });
    }
    draft.currency = rawCurrency || "THB";

    // URL & Product ID extraction
    const rawSourceUrl = get(map.source_url).trim();
    const rawAffiliateUrl = get(map.affiliate_url).trim();
    let productId = normalizeThaiNumerals(get(map.product_id)).trim();
    const productIdMeta = getMeta(map.product_id);
    let shopId = sanitizeImportedText(get(map.shop_id)) || null;

    if (rawSourceUrl) {
      const resolved = resolveProductInput(rawSourceUrl, options.targetPlatform);
      if (resolved.ok) {
        draft.sourceUrl = resolved.cleanProductUrl ?? rawSourceUrl;
        if (!productId && resolved.productId) {
          productId = resolved.productId;
        }
        if (!shopId && resolved.shopId) {
          shopId = resolved.shopId;
        }
      } else if (resolved.kind === "wrong_platform") {
        issues.push({
          lineNumber: line,
          severity: "error",
          field: "source_url",
          messageTh: resolved.messageTh,
        });
      } else if (resolved.kind === "short_link_needs_full" && resolved.cleanProductUrl) {
        draft.sourceUrl = resolved.cleanProductUrl;
        issues.push({
          lineNumber: line,
          severity: "warning",
          field: "source_url",
          messageTh: "ลิงก์สินค้าเป็นลิงก์สั้น กรุณาระบุรหัสสินค้าหรือลิงก์เต็ม",
        });
      }
    }

    if (rawAffiliateUrl) {
      const resolvedAff = resolveProductInput(rawAffiliateUrl, options.targetPlatform);
      if (resolvedAff.isSafeExternalUrl || resolvedAff.ok) {
        draft.affiliateUrl = rawAffiliateUrl;
      } else {
        issues.push({
          lineNumber: line,
          severity: "warning",
          field: "affiliate_url",
          messageTh: `ลิงก์ข้อเสนอไม่ผ่านการตรวจโดเมน: ${resolvedAff.messageTh}`,
        });
      }
    }

    if (!productId) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "product_id",
        messageTh: "ไม่พบรหัสสินค้า (product_id)",
      });
    } else if (isPrecisionTruncatedProductId(productId, productIdMeta)) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "product_id",
        messageTh: `รหัสสินค้า "${productId}" ถูก Excel แปลงเป็นเลขย่อหรือเสียความแม่นยำ กรุณานำเข้าเป็นข้อความต้นทาง ห้ามเดาเลขคืน`,
      });
    } else if (/^\d+$/.test(productId) && productId.length > 25) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "product_id",
        messageTh: `รหัสสินค้า "${productId}" ยาวเกิน 25 หลัก ระบบไม่ตัดเลขอัตโนมัติ`,
      });
    }

    draft.externalProductId = productId || null;
    draft.shopId = shopId;

    const shopName = sanitizeImportedText(get(map.shop_name)) || null;
    const title = sanitizeImportedText(get(map.title)) || null;
    const category = sanitizeImportedText(get(map.category)) || null;

    if (!title) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "title",
        messageTh: "ไม่พบชื่อสินค้า (title)",
      });
    }

    draft.shopName = shopName;
    draft.title = title;
    draft.category = category;

    // SKU: NEVER fabricate "DEFAULT" — preserve null + isProductLevel = true when missing!
    const rawSku = sanitizeImportedText(get(map.sku_id));
    draft.skuId = rawSku || null;
    draft.isProductLevel = draft.skuId === null;
    draft.variantName = sanitizeImportedText(get(map.variant)) || null;

    // Numeric fields (strict blank vs 0)
    const listPrice = parseOptionalBahtToSatang(get(map.list_price_thb));
    const promoPrice = parseOptionalBahtToSatang(get(map.promo_price_thb));
    const eligibleBase = parseOptionalBahtToSatang(get(map.eligible_base_thb));
    const commMeta = getMeta(map.commission_pct);
    const commBps = parseCommissionRateToBps(get(map.commission_pct), {
      unitMode,
      isPercentFormat: commMeta?.isPercentFormat,
    });
    const commFixed = parseOptionalBahtToSatang(get(map.commission_fixed_thb));
    const capThb = parseOptionalBahtToSatang(get(map.cap_thb));
    const stock = parseOptionalNonNegInt(get(map.stock));
    const rating = parseOptionalRating(get(map.rating));
    const reviewCount = parseOptionalNonNegInt(get(map.review_count));

    if (listPrice.invalid) {
      issues.push({ lineNumber: line, severity: "error", field: "list_price_thb", messageTh: "ราคาเต็มไม่ถูกต้อง" });
    }
    if (promoPrice.invalid) {
      issues.push({ lineNumber: line, severity: "error", field: "promo_price_thb", messageTh: "ราคาโปรไม่ถูกต้อง" });
    }
    if (eligibleBase.invalid) {
      issues.push({ lineNumber: line, severity: "error", field: "eligible_base_thb", messageTh: "ราคาฐานคิดค่าคอมมิชชันไม่ถูกต้อง" });
    }
    if (commBps.invalid) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "commission_pct",
        messageTh: commBps.errorTh ?? "อัตราค่าคอมมิชชันไม่ถูกต้อง",
      });
    }
    if (commFixed.invalid) {
      issues.push({ lineNumber: line, severity: "error", field: "commission_fixed_thb", messageTh: "ค่าคอมมิชชันต่อชิ้น (บาท) ไม่ถูกต้อง" });
    }
    if (capThb.invalid) {
      issues.push({ lineNumber: line, severity: "error", field: "cap_thb", messageTh: "เพดานค่าคอมมิชชัน (บาท) ไม่ถูกต้อง" });
    }
    if (stock.invalid) {
      issues.push({ lineNumber: line, severity: "error", field: "stock", messageTh: "จำนวนสต๊อกต้องเป็นจำนวนเต็มไม่ติดลบ" });
    }
    if (rating.invalid) {
      issues.push({ lineNumber: line, severity: "warning", field: "rating", messageTh: "คะแนนต้องอยู่ระหว่าง 0 ถึง 5" });
    }

    draft.listPriceSatang = listPrice.value;
    draft.promoPriceSatang = promoPrice.value;
    draft.eligibleBaseSatang = eligibleBase.value;
    draft.commissionBps = commBps.value;
    draft.commissionFixedSatang = commFixed.value;
    draft.stock = stock.value;
    draft.rating = rating.value;
    draft.reviewCount = reviewCount.value;
    draft.salesCountText = sanitizeImportedText(get(map.sales_count_text)) || null;
    draft.demoShotIdea = sanitizeImportedText(get(map.demo_shot_idea)) || null;

    // Cap policy: "none", "capped" (requires cap_thb, ALLOWING 0!), "unknown"
    const rawCapPolicy = get(map.cap_policy).trim().toLowerCase();
    let capPolicy: CapPolicy;
    if (rawCapPolicy === "none" || rawCapPolicy === "capped" || rawCapPolicy === "unknown") {
      capPolicy = rawCapPolicy;
    } else if (rawCapPolicy === "") {
      capPolicy = capThb.value !== null ? "capped" : "unknown";
    } else {
      capPolicy = "unknown";
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "cap_policy",
        messageTh: `ค่า cap_policy "${rawCapPolicy}" ไม่ถูกต้อง (รองรับเฉพาะ none, capped, unknown)`,
      });
    }

    if (capPolicy === "capped" && capThb.value === null) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "cap_thb",
        messageTh: "เมื่อระบุ cap_policy เป็น capped ต้องระบุ cap_thb (รองรับ 0 บาทได้)",
      });
    }

    draft.capPolicy = capPolicy;
    draft.capSatang = capPolicy === "capped" ? capThb.value : null;

    // can_attach: "yes" | "no" | "unknown"
    const rawAttach = get(map.can_attach).trim().toLowerCase();
    if (rawAttach === "yes" || rawAttach === "no" || rawAttach === "unknown") {
      draft.canAttach = rawAttach;
    } else if (rawAttach === "") {
      draft.canAttach = "unknown";
    } else {
      draft.canAttach = "unknown";
      issues.push({
        lineNumber: line,
        severity: "warning",
        field: "can_attach",
        messageTh: `ค่า can_attach "${rawAttach}" ไม่รองรับ ระบบตั้งเป็น unknown (รองรับ yes/no/unknown)`,
      });
    }

    // Warn on any formula cells in XLSX
    if (rec.cellMeta) {
      const formulaCols = Object.entries(rec.cellMeta)
        .filter(([, m]) => m.hasFormula)
        .map(([col]) => col);
      if (formulaCols.length > 0) {
        issues.push({
          lineNumber: line,
          severity: "warning",
          field: "formula",
          messageTh: `พบเซลล์สูตรในคอลัมน์ (${formulaCols.join(", ")}) ระบบอ่านเฉพาะค่าผลลัพธ์โดยไม่รันสูตร`,
        });
      }
    }

    // Populate provenance for non-null fields
    const setProv = (field: string, rawKey?: string) => {
      draft.provenance[field] = {
        sourceMethod: importMethod,
        rawText: rawKey ? get(rawKey) : undefined,
        userEdited: false,
        confirmed: true,
        observedAt,
      };
    };
    if (draft.externalProductId) setProv("externalProductId", map.product_id);
    if (draft.shopId) setProv("shopId", map.shop_id);
    if (draft.shopName) setProv("shopName", map.shop_name);
    if (draft.title) setProv("title", map.title);
    if (draft.category) setProv("category", map.category);
    if (draft.skuId) setProv("skuId", map.sku_id);
    if (draft.variantName) setProv("variantName", map.variant);
    if (draft.listPriceSatang !== null) setProv("listPriceSatang", map.list_price_thb);
    if (draft.promoPriceSatang !== null) setProv("promoPriceSatang", map.promo_price_thb);
    if (draft.eligibleBaseSatang !== null) setProv("eligibleBaseSatang", map.eligible_base_thb);
    if (draft.commissionBps !== null) setProv("commissionBps", map.commission_pct);
    if (draft.capPolicy !== "unknown") setProv("capPolicy", map.cap_policy);
    if (draft.capSatang !== null) setProv("capSatang", map.cap_thb);
    if (draft.stock !== null) setProv("stock", map.stock);
    if (draft.canAttach !== "unknown") setProv("canAttach", map.can_attach);

    const unconfirmed: string[] = [];
    if (!draft.externalProductId) unconfirmed.push("externalProductId");
    if (!draft.title) unconfirmed.push("title");
    if (draft.eligibleBaseSatang === null) unconfirmed.push("eligibleBaseSatang");
    if (draft.capPolicy === "unknown") unconfirmed.push("capPolicy");
    draft.unconfirmedFields = unconfirmed;

    rows.push(draft);
    if (issues.length > 0) {
      parseIssuesByRowId[rowId] = issues;
    }
  }

  return { rows, parseIssuesByRowId };
}

export interface ExistingCatalogRecord {
  productPk: string;
  externalProductId: string;
  shopId: string | null;
  shopName: string | null;
  title: string;
  category: string | null;
  skuId: string | null;
  variantName: string | null;
  listPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  commissionBps: number | null;
  capPolicy: CapPolicy;
  capSatang: number | null;
  stock: number | null;
  canAttach: "yes" | "no" | "unknown";
  demoShotIdea: string | null;
  source: string;
  observedAt?: string;
}

export type DraftRowEvaluationStatus =
  | "new"
  | "update"
  | "identical"
  | "conflict"
  | "in_file_duplicate"
  | "invalid";

export interface DraftFieldDiff {
  field: string;
  labelTh: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface EvaluatedImportRow {
  row: ImportDraftRow;
  status: DraftRowEvaluationStatus;
  issues: CsvValidationIssue[];
  diffs: DraftFieldDiff[];
  existingRecord?: ExistingCatalogRecord;
  isDemoCollision: boolean;
  reasonTh: string;
}

export interface DraftEvaluationSummary {
  total: number;
  newCount: number;
  updateCount: number;
  identicalCount: number;
  conflictCount: number;
  inFileDuplicateCount: number;
  invalidCount: number;
  commitEligibleCount: number;
  demoCollisionCount: number;
}

export interface DraftEvaluationResult {
  rows: EvaluatedImportRow[];
  summary: DraftEvaluationSummary;
  issues: CsvValidationIssue[];
}

const DIFF_FIELDS: Array<{ key: keyof ImportDraftRow & keyof ExistingCatalogRecord; labelTh: string }> = [
  { key: "title", labelTh: "ชื่อสินค้า" },
  { key: "shopName", labelTh: "ชื่อร้าน" },
  { key: "category", labelTh: "หมวดหมู่" },
  { key: "variantName", labelTh: "ชื่อตัวเลือก/รุ่น" },
  { key: "listPriceSatang", labelTh: "ราคาเต็ม" },
  { key: "eligibleBaseSatang", labelTh: "ฐานคิดค่าคอมฯ" },
  { key: "commissionBps", labelTh: "อัตราค่าคอมฯ (%)" },
  { key: "capPolicy", labelTh: "นโยบายเพดาน" },
  { key: "capSatang", labelTh: "เพดานค่าคอมฯ (บาท)" },
  { key: "stock", labelTh: "สต๊อก" },
  { key: "canAttach", labelTh: "สถานะปักตะกร้า" },
  { key: "demoShotIdea", labelTh: "แนวทางสาธิต" },
];

/**
 * Evaluates ImportDraftRows against existing catalog records in the same workspace + platform + account scope.
 * Distinguishes: new / update (with field diffs) / identical / conflict (shop_id mismatch or multi-SKU ambiguity)
 * / in_file_duplicate / invalid, and flags DEMO collisions explicitly (Spec §03, §07, T08, T09).
 * Blank incoming values NEVER overwrite existing values; explicit 0 DOES produce an update diff.
 */
export function evaluateImportDraftRows(params: {
  rows: ImportDraftRow[];
  targetPlatform: PlatformId;
  existingRecords?: Map<string, ExistingCatalogRecord>; // `${externalProductId}::${skuId ?? "__PRODUCT__"}`
  demoProductIds?: Set<string>;
  parseIssuesByRowId?: Record<string, CsvValidationIssue[]>;
}): DraftEvaluationResult {
  const existingMap = params.existingRecords ?? new Map<string, ExistingCatalogRecord>();
  const demoIds = params.demoProductIds ?? new Set<string>();
  const parseIssuesMap = params.parseIssuesByRowId ?? {};

  // Index existing records by externalProductId for shop_id conflict & multi-SKU detection
  const existingByProductId = new Map<string, ExistingCatalogRecord[]>();
  for (const rec of existingMap.values()) {
    const list = existingByProductId.get(rec.externalProductId) ?? [];
    list.push(rec);
    existingByProductId.set(rec.externalProductId, list);
  }

  const seenInBatch = new Set<string>();
  const evaluated: EvaluatedImportRow[] = [];
  const allIssues: CsvValidationIssue[] = [];

  for (let i = 0; i < params.rows.length; i++) {
    const row = params.rows[i];
    const line = row.lineNumber ?? i + 1;
    const issues: CsvValidationIssue[] = [...(parseIssuesMap[row.rowId] ?? [])];

    // Structural validation checks
    if (row.platform !== params.targetPlatform) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "platform",
        messageTh: `แพลตฟอร์ม "${row.platform}" ไม่ตรงกับพื้นที่ปัจจุบัน "${params.targetPlatform}"`,
      });
    }
    if (!row.externalProductId || !row.externalProductId.trim()) {
      if (!issues.some((it) => it.field === "product_id")) {
        issues.push({
          lineNumber: line,
          severity: "error",
          field: "product_id",
          messageTh: "ไม่พบรหัสสินค้า (externalProductId)",
        });
      }
    } else if (/[eE][+-]?\d+/.test(row.externalProductId)) {
      if (!issues.some((it) => it.field === "product_id")) {
        issues.push({
          lineNumber: line,
          severity: "error",
          field: "product_id",
          messageTh: `รหัสสินค้า "${row.externalProductId}" อยู่ในรูปแบบวิทยาศาสตร์ กรุณานำเข้าเป็นข้อความ`,
        });
      }
    } else if (/^\d+$/.test(row.externalProductId) && row.externalProductId.length > 25) {
      if (!issues.some((it) => it.field === "product_id")) {
        issues.push({
          lineNumber: line,
          severity: "error",
          field: "product_id",
          messageTh: `รหัสสินค้า "${row.externalProductId}" ยาวเกิน 25 หลัก`,
        });
      }
    }

    if (!row.title || !row.title.trim()) {
      if (!issues.some((it) => it.field === "title")) {
        issues.push({
          lineNumber: line,
          severity: "error",
          field: "title",
          messageTh: "ไม่พบชื่อสินค้า (title)",
        });
      }
    }

    if (row.capPolicy === "capped" && row.capSatang === null) {
      if (!issues.some((it) => it.field === "cap_thb")) {
        issues.push({
          lineNumber: line,
          severity: "error",
          field: "cap_thb",
          messageTh: "เมื่อระบุเพดานแบบ capped ต้องกรอกจำนวนเพดาน (บาท) รองรับ 0 ได้",
        });
      }
    }

    const isDemoCollision = Boolean(row.externalProductId && demoIds.has(row.externalProductId));
    if (isDemoCollision) {
      issues.push({
        lineNumber: line,
        severity: "warning",
        field: "source",
        messageTh: `รหัสสินค้า ${row.externalProductId} ซ้ำกับข้อมูลตัวอย่าง (DEMO) — ระบบจะแยกเก็บเป็นข้อมูลของฉัน (MANUAL_IMPORT) ไม่ผสมทับ DEMO`,
      });
    }

    const hasBlockingError = issues.some((it) => it.severity === "error");
    if (hasBlockingError) {
      allIssues.push(...issues);
      evaluated.push({
        row,
        status: "invalid",
        issues,
        diffs: [],
        isDemoCollision,
        reasonTh: issues.find((it) => it.severity === "error")?.messageTh ?? "ข้อมูลไม่ถูกต้อง",
      });
      continue;
    }

    const extId = row.externalProductId!;
    const skuKey = row.skuId ?? "__PRODUCT__";
    const batchKey = `${extId}::${skuKey}`;

    if (seenInBatch.has(batchKey)) {
      const dupIssue: CsvValidationIssue = {
        lineNumber: line,
        severity: "duplicate",
        field: "sku_id",
        messageTh: `ซ้ำกับแถวก่อนหน้าในชุดนำเข้าเดียวกัน (${extId} / ${row.skuId ?? "ระดับสินค้า"})`,
      };
      issues.push(dupIssue);
      allIssues.push(...issues);
      evaluated.push({
        row,
        status: "in_file_duplicate",
        issues,
        diffs: [],
        isDemoCollision,
        reasonTh: dupIssue.messageTh,
      });
      continue;
    }
    seenInBatch.add(batchKey);

    // Check against existing records in this account scope
    const existingForProduct = existingByProductId.get(extId) ?? [];

    // 1. Shop ID conflict guard
    if (row.shopId && existingForProduct.length > 0) {
      const existingShopIds = existingForProduct
        .map((r) => r.shopId)
        .filter((s): s is string => Boolean(s && s !== "UNKNOWN-SHOP"));
      if (existingShopIds.length > 0 && !existingShopIds.includes(row.shopId)) {
        const conflictIssue: CsvValidationIssue = {
          lineNumber: line,
          severity: "warning",
          field: "shop_id",
          messageTh: `รหัสร้านค้าขัดแย้งกัน: ของเดิมคือ "${existingShopIds[0]}" แต่รายการใหม่คือ "${row.shopId}" กรุณาตรวจสอบก่อนรวม`,
        };
        issues.push(conflictIssue);
        allIssues.push(...issues);
        evaluated.push({
          row,
          status: "conflict",
          issues,
          diffs: [
            {
              field: "shopId",
              labelTh: "รหัสร้านค้า",
              oldValue: existingShopIds[0],
              newValue: row.shopId,
            },
          ],
          existingRecord: existingForProduct[0],
          isDemoCollision,
          reasonTh: conflictIssue.messageTh,
        });
        continue;
      }
    }

    // 2. Multi-SKU ambiguity guard: existing product has multiple SKUs, incoming has NO skuId
    const existingDistinctSkus = Array.from(
      new Set(existingForProduct.map((r) => r.skuId).filter((s): s is string => Boolean(s)))
    );
    if (row.skuId === null && existingDistinctSkus.length >= 2) {
      const skuConflict: CsvValidationIssue = {
        lineNumber: line,
        severity: "warning",
        field: "sku_id",
        messageTh: `สินค้าเดิมมีหลายรุ่น (${existingDistinctSkus.join(", ")}) แต่รายการใหม่ไม่ได้ระบุ SKU — กรุณาเลือกรุ่นที่ต้องการอัปเดตหรือแก้เฉพาะระดับสินค้า`,
      };
      issues.push(skuConflict);
      allIssues.push(...issues);
      evaluated.push({
        row,
        status: "conflict",
        issues,
        diffs: [],
        existingRecord: existingForProduct[0],
        isDemoCollision,
        reasonTh: skuConflict.messageTh,
      });
      continue;
    }

    // 3. Exact match check (new vs identical vs update)
    const exactMatch =
      existingMap.get(batchKey) ??
      (row.skuId === null && existingForProduct.length === 1 ? existingForProduct[0] : undefined);

    if (!exactMatch) {
      allIssues.push(...issues);
      evaluated.push({
        row,
        status: "new",
        issues,
        diffs: [],
        isDemoCollision,
        reasonTh:
          existingForProduct.length > 0
            ? `เพิ่มรุ่นใหม่ (${row.skuId ?? "ระดับสินค้า"}) ให้สินค้าเดิม`
            : "สินค้าใหม่",
      });
      continue;
    }

    // Compute per-field diff (blank incoming does NOT overwrite existing; explicit 0 DOES update!)
    const diffs: DraftFieldDiff[] = [];
    for (const df of DIFF_FIELDS) {
      const incomingVal = row[df.key];
      const existingVal = exactMatch[df.key];

      // Blank / null incoming -> skip (do not overwrite existing)
      if (incomingVal === null || incomingVal === undefined || incomingVal === "") continue;
      // Unknown policy/attach does not overwrite confirmed values
      if ((df.key === "capPolicy" || df.key === "canAttach") && incomingVal === "unknown" && existingVal !== "unknown") {
        continue;
      }

      if (incomingVal !== existingVal) {
        diffs.push({
          field: df.key,
          labelTh: df.labelTh,
          oldValue: existingVal,
          newValue: incomingVal,
        });
      }
    }

    allIssues.push(...issues);
    if (diffs.length === 0) {
      evaluated.push({
        row,
        status: "identical",
        issues,
        diffs: [],
        existingRecord: exactMatch,
        isDemoCollision,
        reasonTh: "ข้อมูลเหมือนเดิมทุกช่อง (ไม่จำเป็นต้องเขียนทับ)",
      });
    } else {
      evaluated.push({
        row,
        status: "update",
        issues,
        diffs,
        existingRecord: exactMatch,
        isDemoCollision,
        reasonTh: `อัปเดต ${diffs.length} ช่อง: ${diffs.map((d) => d.labelTh).join(", ")}`,
      });
    }
  }

  const summary: DraftEvaluationSummary = {
    total: evaluated.length,
    newCount: evaluated.filter((r) => r.status === "new").length,
    updateCount: evaluated.filter((r) => r.status === "update").length,
    identicalCount: evaluated.filter((r) => r.status === "identical").length,
    conflictCount: evaluated.filter((r) => r.status === "conflict").length,
    inFileDuplicateCount: evaluated.filter((r) => r.status === "in_file_duplicate").length,
    invalidCount: evaluated.filter((r) => r.status === "invalid").length,
    commitEligibleCount: evaluated.filter((r) => r.status === "new" || r.status === "update").length,
    demoCollisionCount: evaluated.filter((r) => r.isDemoCollision).length,
  };

  return { rows: evaluated, summary, issues: allIssues };
}

function formatSatangForCsv(satang: number | null | undefined): string {
  if (satang === null || satang === undefined || !Number.isFinite(satang)) return "";
  const baht = satang / 100;
  return Number.isInteger(baht) ? String(baht) : baht.toFixed(2).replace(/0$/, "");
}

function formatBpsForCsv(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "";
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0$/, "");
}

/**
 * Exports rows using the exact 19-column UTF-8 BOM PakClip CSV format with formula-injection protection.
 */
export function exportPakClipCsv(
  rows: Array<
    Pick<
      ImportDraftRow,
      | "platform"
      | "externalProductId"
      | "shopId"
      | "shopName"
      | "title"
      | "category"
      | "skuId"
      | "variantName"
      | "currency"
      | "listPriceSatang"
      | "eligibleBaseSatang"
      | "commissionBps"
      | "capPolicy"
      | "capSatang"
      | "stock"
      | "canAttach"
      | "demoShotIdea"
    > & { source?: string; market?: string }
  >
): string {
  const lines: string[] = [PAKCLIP_CSV_HEADERS.join(",")];
  for (const r of rows) {
    const cells = [
      r.source ?? "MANUAL_IMPORT",
      r.platform,
      r.market ?? "TH",
      r.externalProductId ?? "",
      r.shopId ?? "",
      r.shopName ?? "",
      r.title ?? "",
      r.category ?? "",
      r.skuId ?? "",
      r.variantName ?? "",
      r.currency || "THB",
      formatSatangForCsv(r.listPriceSatang),
      formatSatangForCsv(r.eligibleBaseSatang),
      formatBpsForCsv(r.commissionBps),
      r.capPolicy,
      r.capPolicy === "capped" ? formatSatangForCsv(r.capSatang) : "",
      r.stock === null || r.stock === undefined ? "" : String(r.stock),
      r.canAttach,
      r.demoShotIdea ?? "",
    ];
    lines.push(cells.map((c) => sanitizeCsvCellForExport(c)).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/**
 * Exports failed/conflicting/duplicate rows with exact Thai error reasons and CSV formula neutralization (Spec §03).
 */
export function exportFailedRowsCsv(
  evaluatedRows: EvaluatedImportRow[],
  extraIssues?: CsvValidationIssue[]
): string {
  const failed = evaluatedRows.filter(
    (e) => e.status === "invalid" || e.status === "conflict" || e.status === "in_file_duplicate"
  );
  const headers = [
    "line_number",
    "status",
    "platform",
    "product_id",
    "shop_id",
    "title",
    "sku_id",
    "error_fields",
    "error_reasons_th",
  ];
  const lines: string[] = [headers.join(",")];

  for (const item of failed) {
    const row = item.row;
    const lineNum = row.lineNumber ?? "";
    const matchingExtra = (extraIssues ?? []).filter((it) => it.lineNumber === row.lineNumber);
    const allRowIssues = [...item.issues, ...matchingExtra];
    const fields = Array.from(new Set(allRowIssues.map((it) => it.field))).join("; ");
    const reasons =
      allRowIssues.length > 0
        ? Array.from(new Set(allRowIssues.map((it) => it.messageTh))).join(" | ")
        : item.reasonTh;

    const cells = [
      lineNum,
      item.status,
      row.platform,
      row.externalProductId ?? row.rawValues.product_id ?? "",
      row.shopId ?? "",
      row.title ?? "",
      row.skuId ?? "",
      fields,
      reasons,
    ];
    lines.push(cells.map((c) => sanitizeCsvCellForExport(c)).join(","));
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/**
 * Backwards-compatible legacy previewCsvImport function preserving original 19-col signature & behavior.
 */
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
    const commBps = parseCommissionRateToBps(get(map.commission_pct), { unitMode: "percent" });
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

    if (capPolicy === "capped" && capThb.value === null) {
      issues.push({
        lineNumber: line,
        severity: "error",
        field: "cap_thb",
        messageTh: "เมื่อระบุ cap_policy เป็น capped ต้องระบุ cap_thb (รองรับ 0 บาทได้)",
      });
      continue;
    }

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
