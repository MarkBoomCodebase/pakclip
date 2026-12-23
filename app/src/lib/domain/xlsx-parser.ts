import { strFromU8, unzipSync } from "fflate";

export interface XlsxLimits {
  maxCompressedBytes: number;
  maxUncompressedTotalBytes: number;
  maxSingleEntryBytes: number;
  maxCells: number;
  maxRows: number;
}

export const XLSX_LIMITS: Readonly<XlsxLimits> = {
  maxCompressedBytes: 15 * 1024 * 1024, // 15 MB
  maxUncompressedTotalBytes: 80 * 1024 * 1024, // 80 MB
  maxSingleEntryBytes: 40 * 1024 * 1024, // 40 MB
  maxCells: 500_000,
  maxRows: 25_000,
};

export interface XlsxCell {
  raw: string;
  formatted: string;
  isPercentFormat: boolean;
  hasFormula: boolean;
  isNumericPrecisionRisk: boolean;
  cellType: "string" | "number" | "boolean" | "error" | "empty";
}

export interface XlsxSheetMeta {
  name: string;
  index: number;
  rowCount: number;
  colCount: number;
}

export type XlsxErrorCode =
  | "LEGACY_XLS"
  | "ENCRYPTED_OR_LOCKED"
  | "ZIP_BOMB_OR_TOO_LARGE"
  | "INVALID_XLSX"
  | "ROW_OR_CELL_LIMIT";

export type XlsxParseResult =
  | {
      ok: true;
      sheets: XlsxSheetMeta[];
      selectedSheetIndex: number;
      selectedSheetName: string;
      rows: XlsxCell[][];
      warnings: string[];
      hasFormulas: boolean;
      hasExternalLinks: boolean;
    }
  | {
      ok: false;
      errorCode: XlsxErrorCode;
      messageTh: string;
      remediationTh: string;
    };

export interface XlsxParseOptions {
  sheetIndex?: number;
  sheetName?: string;
  limits?: Partial<XlsxLimits>;
}

const COPY_PASTE_REMEDIATION_TH =
  "แนะนำให้เปิดไฟล์ใน Excel หรือ Google Sheets แล้วเลือกเซลล์ที่ต้องการกดคัดลอก (Ctrl+C) มาวางในช่องวางตารางแทน";

class XlsxGuardError extends Error {
  readonly code: XlsxErrorCode;
  readonly remediationTh: string;
  constructor(code: XlsxErrorCode, messageTh: string, remediationTh: string) {
    super(messageTh);
    this.code = code;
    this.remediationTh = remediationTh;
  }
}

function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

/**
 * Checks OLE2 Compound Binary magic bytes (D0 CF 11 E0) used by legacy .xls and encrypted OOXML files.
 */
function isOle2CompoundBinary(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  );
}

/**
 * Checks PKZIP signature (50 4B 03 04 or 50 4B 05 06).
 */
function isZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}

/**
 * Scans ZIP local file headers & central directory headers for bit 0 (encryption flag).
 */
function hasEncryptedZipEntry(bytes: Uint8Array): boolean {
  for (let i = 0; i + 30 <= bytes.length; i++) {
    // Local file header: PK\x03\x04 -> general purpose bit flag at offset +6..+7
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) {
      const flags = bytes[i + 6] | (bytes[i + 7] << 8);
      if ((flags & 0x0001) !== 0) return true;
    }
    // Central directory header: PK\x01\x02 -> general purpose bit flag at offset +8..+9
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x01 && bytes[i + 3] === 0x02) {
      const flags = bytes[i + 8] | (bytes[i + 9] << 8);
      if ((flags & 0x0001) !== 0) return true;
    }
  }
  return false;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrString)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

function colRefToIndex(ref: string): number {
  const lettersMatch = ref.match(/^([A-Za-z]+)/);
  if (!lettersMatch) return -1;
  const letters = lettersMatch[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function normalizeZipPath(rawPath: string): string {
  return rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
}

function resolveWorkbookTarget(target: string): string {
  const cleaned = normalizeZipPath(target);
  if (cleaned.startsWith("xl/")) return cleaned;
  return `xl/${cleaned.replace(/^\.\//, "")}`;
}

/**
 * Formats an Excel numeric ratio (e.g. "0.12") into a human percentage string (e.g. "12%")
 * without floating-point artifacts like 12.000000000000002%.
 */
function formatExcelRatioAsPercent(rawNumeric: string): string {
  const trimmed = rawNumeric.trim();
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return trimmed;
  const pct = num * 100;
  const fixed = Number(pct.toFixed(6));
  return `${fixed}%`;
}

function isPrecisionRiskNumeric(raw: string, isNumericCell: boolean): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/[eE][+-]?\d+/.test(trimmed)) return true;
  if (isNumericCell) {
    const digitsOnly = trimmed.replace(/^[+-]/, "").split(".")[0];
    if (/^\d{16,}$/.test(digitsOnly)) return true;
  }
  return false;
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi;
  let m: RegExpExecArray | null;
  while ((m = siRegex.exec(xml)) !== null) {
    const inner = m[1];
    let combined = "";
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tRegex.exec(inner)) !== null) {
      combined += decodeXmlEntities(tm[1]);
    }
    strings.push(combined);
  }
  return strings;
}

interface ParsedStyles {
  isPercentStyleIndex: (styleIdx: number | null) => boolean;
}

function parseStylesXml(xml: string | null): ParsedStyles {
  if (!xml) {
    return { isPercentStyleIndex: () => false };
  }

  const customNumFmts = new Map<number, string>();
  const numFmtsSection = xml.match(/<numFmts(?:\s[^>]*)?>([\s\S]*?)<\/numFmts>/i);
  if (numFmtsSection) {
    const nfRegex = /<numFmt\s+([^/>]+)\/?\s*>/gi;
    let m: RegExpExecArray | null;
    while ((m = nfRegex.exec(numFmtsSection[1])) !== null) {
      const attrs = parseAttributes(m[1]);
      const id = Number(attrs.numFmtId);
      if (Number.isInteger(id) && attrs.formatCode !== undefined) {
        customNumFmts.set(id, attrs.formatCode);
      }
    }
  }

  const cellXfsNumFmtIds: number[] = [];
  const cellXfsSection = xml.match(/<cellXfs(?:\s[^>]*)?>([\s\S]*?)<\/cellXfs>/i);
  if (cellXfsSection) {
    const xfRegex = /<xf\s+([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/gi;
    let m: RegExpExecArray | null;
    while ((m = xfRegex.exec(cellXfsSection[1])) !== null) {
      const attrs = parseAttributes(m[1]);
      const id = Number(attrs.numFmtId ?? 0);
      cellXfsNumFmtIds.push(Number.isInteger(id) ? id : 0);
    }
  }

  const isPercentFormatCode = (code: string): boolean => {
    // Strip quoted literals "..." and bracketed metadata [Red], [$-409]
    const stripped = code
      .replace(/"[^"]*"/g, "")
      .replace(/\\./g, "")
      .replace(/\[[^\]]*\]/g, "");
    return stripped.includes("%");
  };

  return {
    isPercentStyleIndex(styleIdx: number | null): boolean {
      if (styleIdx === null || styleIdx < 0 || styleIdx >= cellXfsNumFmtIds.length) {
        return false;
      }
      const numFmtId = cellXfsNumFmtIds[styleIdx];
      // OOXML built-in percent formats: 9 = "0%", 10 = "0.00%"
      if (numFmtId === 9 || numFmtId === 10) return true;
      const customCode = customNumFmts.get(numFmtId);
      return customCode ? isPercentFormatCode(customCode) : false;
    },
  };
}

interface SheetDef {
  name: string;
  targetPath: string;
}

function parseWorkbookSheets(workbookXml: string, relsXml: string | null): SheetDef[] {
  const relMap = new Map<string, string>();
  if (relsXml) {
    const relRegex = /<Relationship\s+([^/>]+)\/?\s*>/gi;
    let m: RegExpExecArray | null;
    while ((m = relRegex.exec(relsXml)) !== null) {
      const attrs = parseAttributes(m[1]);
      if (attrs.Id && attrs.Target) {
        relMap.set(attrs.Id, resolveWorkbookTarget(attrs.Target));
      }
    }
  }

  const sheets: SheetDef[] = [];
  const sheetRegex = /<sheet\s+([^/>]+)\/?\s*>/gi;
  let m: RegExpExecArray | null;
  let idx = 1;
  while ((m = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = parseAttributes(m[1]);
    const name = attrs.name || `Sheet${idx}`;
    const rId = attrs["r:id"] || attrs.id;
    const targetPath = (rId && relMap.get(rId)) || `xl/worksheets/sheet${idx}.xml`;
    sheets.push({ name, targetPath });
    idx++;
  }
  return sheets;
}

const EMPTY_CELL: XlsxCell = {
  raw: "",
  formatted: "",
  isPercentFormat: false,
  hasFormula: false,
  isNumericPrecisionRisk: false,
  cellType: "empty",
};

function parseWorksheetXml(
  xml: string,
  sharedStrings: string[],
  styles: ParsedStyles,
  limits: XlsxLimits
): { rows: XlsxCell[][]; rowCount: number; colCount: number; hasFormulas: boolean } {
  const rows: XlsxCell[][] = [];
  let maxColCount = 0;
  let totalCellsSeen = 0;
  let hasFormulas = false;

  const rowRegex = /<row(?:\s+([^>]*))?>([\s\S]*?)<\/row>/gi;
  let rm: RegExpExecArray | null;

  while ((rm = rowRegex.exec(xml)) !== null) {
    if (rows.length >= limits.maxRows) {
      throw new XlsxGuardError(
        "ROW_OR_CELL_LIMIT",
        `ชีตมีจำนวนแถวเกินขีดจำกัดที่อนุญาต (${limits.maxRows.toLocaleString("th-TH")} แถว)`,
        "กรุณาแบ่งไฟล์ออกเป็นชุดย่อยไม่เกิน 25,000 แถวต่อไฟล์ หรือคัดลอกเฉพาะช่วงที่ต้องการมาวาง"
      );
    }

    const rowInner = rm[2];
    const rowCells: XlsxCell[] = [];
    let fallbackColIdx = 0;

    const cellRegex = /<c(?:\s+([^>]*?))?(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cm: RegExpExecArray | null;

    while ((cm = cellRegex.exec(rowInner)) !== null) {
      totalCellsSeen++;
      if (totalCellsSeen > limits.maxCells) {
        throw new XlsxGuardError(
          "ROW_OR_CELL_LIMIT",
          `ชีตมีจำนวนเซลล์เกินขีดจำกัดที่อนุญาต (${limits.maxCells.toLocaleString("th-TH")} เซลล์)`,
          "กรุณาลบคอลัมน์หรือแถวว่างที่ไม่ใช้ แล้วลองนำเข้าใหม่อีกครั้ง"
        );
      }

      const attrs = cm[1] ? parseAttributes(cm[1]) : {};
      const cellInner = cm[2] ?? "";
      const colIdx = attrs.r ? colRefToIndex(attrs.r) : fallbackColIdx;
      const safeColIdx = colIdx >= 0 ? colIdx : fallbackColIdx;
      fallbackColIdx = safeColIdx + 1;

      if (safeColIdx >= 2_000) {
        continue; // Guard against sparse garbage columns like XFD
      }

      const t = attrs.t || "n";
      const s = attrs.s !== undefined ? parseInt(attrs.s, 10) : null;
      const hasFormula = /<f(?:\s|>|\/)/i.test(cellInner);
      if (hasFormula) hasFormulas = true;

      let raw = "";
      let formatted = "";
      let isPercentFormat = false;
      let isNumericPrecisionRisk = false;
      let cellType: XlsxCell["cellType"] = "empty";

      if (t === "inlineStr") {
        let text = "";
        const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
        let tm: RegExpExecArray | null;
        while ((tm = tRegex.exec(cellInner)) !== null) {
          text += decodeXmlEntities(tm[1]);
        }
        raw = text;
        formatted = text;
        cellType = text ? "string" : "empty";
        isNumericPrecisionRisk = isPrecisionRiskNumeric(raw, false);
      } else {
        const vMatch = cellInner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i);
        const vText = vMatch ? decodeXmlEntities(vMatch[1]) : "";

        if (vText === "") {
          cellType = "empty";
        } else if (t === "s") {
          const idx = parseInt(vText, 10);
          const resolved = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : "";
          raw = resolved;
          formatted = resolved;
          cellType = "string";
          isNumericPrecisionRisk = isPrecisionRiskNumeric(raw, false);
        } else if (t === "str") {
          raw = vText;
          formatted = vText;
          cellType = "string";
          isNumericPrecisionRisk = isPrecisionRiskNumeric(raw, false);
        } else if (t === "b") {
          raw = vText === "1" ? "TRUE" : "FALSE";
          formatted = raw;
          cellType = "boolean";
        } else if (t === "e") {
          raw = vText;
          formatted = vText;
          cellType = "error";
        } else {
          // Numeric cell
          raw = vText;
          cellType = "number";
          isPercentFormat = styles.isPercentStyleIndex(s);
          formatted = isPercentFormat ? formatExcelRatioAsPercent(vText) : vText;
          isNumericPrecisionRisk = isPrecisionRiskNumeric(vText, true);
        }
      }

      while (rowCells.length < safeColIdx) {
        rowCells.push({ ...EMPTY_CELL });
      }
      rowCells[safeColIdx] = {
        raw,
        formatted,
        isPercentFormat,
        hasFormula,
        isNumericPrecisionRisk,
        cellType,
      };
    }

    if (rowCells.some((c) => c.cellType !== "empty" || c.hasFormula)) {
      if (rowCells.length > maxColCount) maxColCount = rowCells.length;
      rows.push(rowCells);
    }
  }

  // Normalize rectangular grid width
  for (const row of rows) {
    while (row.length < maxColCount) {
      row.push({ ...EMPTY_CELL });
    }
  }

  return { rows, rowCount: rows.length, colCount: maxColCount, hasFormulas };
}

/**
 * Pure safe OOXML (.xlsx) reader working in both Browser and Node (uses fflate only).
 * - Rejects legacy .xls binary (D0 CF 11 E0) and encrypted/locked ZIPs.
 * - Enforces zip-bomb, compressed/uncompressed size, row, and cell guards BEFORE & AFTER inflating.
 * - Never executes formulas or follows external links.
 * - Detects Excel percent cell styles so 0.12 (12%) is never multiplied by 100 twice.
 */
export function parseXlsxWorkbook(
  data: Uint8Array | ArrayBuffer,
  options?: XlsxParseOptions
): XlsxParseResult {
  const limits: XlsxLimits = { ...XLSX_LIMITS, ...options?.limits };
  const bytes = toUint8Array(data);

  if (bytes.byteLength === 0) {
    return {
      ok: false,
      errorCode: "INVALID_XLSX",
      messageTh: "ไฟล์ว่างเปล่า ไม่สามารถอ่านข้อมูลได้",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  if (bytes.byteLength > limits.maxCompressedBytes) {
    return {
      ok: false,
      errorCode: "ZIP_BOMB_OR_TOO_LARGE",
      messageTh: `ขนาดไฟล์เกินขีดจำกัด ${(limits.maxCompressedBytes / (1024 * 1024)).toFixed(0)} MB`,
      remediationTh: "กรุณาลบชีตหรือคอลัมน์ที่ไม่จำเป็น หรือส่งออกเป็น CSV/คัดลอกตารางมาวางเป็นชุดย่อย",
    };
  }

  if (isOle2CompoundBinary(bytes)) {
    return {
      ok: false,
      errorCode: "LEGACY_XLS",
      messageTh: "ไฟล์นี้เป็น .xls รุ่นเก่าหรือไฟล์ที่เข้ารหัส/ล็อกรหัสผ่าน ซึ่งไม่รองรับการเปิดโดยตรง",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  if (!isZipSignature(bytes)) {
    return {
      ok: false,
      errorCode: "INVALID_XLSX",
      messageTh: "รูปแบบไฟล์ไม่ใช่ .xlsx (OOXML ZIP) ที่ถูกต้อง",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  if (hasEncryptedZipEntry(bytes)) {
    return {
      ok: false,
      errorCode: "ENCRYPTED_OR_LOCKED",
      messageTh: "ไฟล์ .xlsx นี้ถูกเข้ารหัสหรือล็อกรหัสผ่าน ไม่สามารถอ่านได้โดยตรง",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  const warnings: string[] = [];
  let hasExternalLinks = false;
  let declaredTotalUncompressed = 0;

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes, {
      filter(file) {
        const norm = normalizeZipPath(file.name);
        const lower = norm.toLowerCase();

        if (lower.includes("externallinks")) {
          hasExternalLinks = true;
          return false; // Never extract or follow external links
        }
        if (lower.endsWith("vbaproject.bin")) {
          warnings.push("พบแมโคร (VBA) ในไฟล์ ระบบข้ามการอ่านแมโครเพื่อความปลอดภัย");
          return false;
        }

        const isNeeded =
          lower === "xl/workbook.xml" ||
          lower === "xl/_rels/workbook.xml.rels" ||
          lower === "xl/sharedstrings.xml" ||
          lower === "xl/styles.xml" ||
          (lower.startsWith("xl/worksheets/") && lower.endsWith(".xml"));

        if (!isNeeded) return false;

        if (file.originalSize > limits.maxSingleEntryBytes) {
          throw new XlsxGuardError(
            "ZIP_BOMB_OR_TOO_LARGE",
            `ไฟล์ XML ภายใน (${norm}) มีขนาดหลังคลายบีบอัดเกิน ${(limits.maxSingleEntryBytes / (1024 * 1024)).toFixed(0)} MB`,
            "กรุณาแบ่งไฟล์ให้เล็กลงหรือส่งออกเป็น CSV"
          );
        }

        declaredTotalUncompressed += file.originalSize;
        if (declaredTotalUncompressed > limits.maxUncompressedTotalBytes) {
          throw new XlsxGuardError(
            "ZIP_BOMB_OR_TOO_LARGE",
            `ขนาดรวมหลังคลายบีบอัดเกินขีดจำกัด ${(limits.maxUncompressedTotalBytes / (1024 * 1024)).toFixed(0)} MB (ป้องกัน Zip Bomb)`,
            "กรุณาแบ่งไฟล์ให้เล็กลงหรือคัดลอกเฉพาะตารางสินค้ามาวาง"
          );
        }

        return true;
      },
    });
  } catch (err) {
    if (err instanceof XlsxGuardError) {
      return {
        ok: false,
        errorCode: err.code,
        messageTh: err.message,
        remediationTh: err.remediationTh,
      };
    }
    return {
      ok: false,
      errorCode: "INVALID_XLSX",
      messageTh: "ไม่สามารถคลายไฟล์ .xlsx ได้ ไฟล์อาจเสียหายหรือถูกล็อก",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  // Post-inflation byte size verification (defense against spoofed ZIP central directory headers)
  let actualTotalBytes = 0;
  const normalizedFiles = new Map<string, Uint8Array>();
  for (const [k, buf] of Object.entries(unzipped)) {
    if (buf.byteLength > limits.maxSingleEntryBytes) {
      return {
        ok: false,
        errorCode: "ZIP_BOMB_OR_TOO_LARGE",
        messageTh: `ขนาดไฟล์ภายในหลังคลายบีบอัดจริงเกิน ${(limits.maxSingleEntryBytes / (1024 * 1024)).toFixed(0)} MB`,
        remediationTh: COPY_PASTE_REMEDIATION_TH,
      };
    }
    actualTotalBytes += buf.byteLength;
    if (actualTotalBytes > limits.maxUncompressedTotalBytes) {
      return {
        ok: false,
        errorCode: "ZIP_BOMB_OR_TOO_LARGE",
        messageTh: `ขนาดรวมหลังคลายบีบอัดจริงเกิน ${(limits.maxUncompressedTotalBytes / (1024 * 1024)).toFixed(0)} MB`,
        remediationTh: COPY_PASTE_REMEDIATION_TH,
      };
    }
    normalizedFiles.set(normalizeZipPath(k).toLowerCase(), buf);
  }

  const workbookBuf = normalizedFiles.get("xl/workbook.xml");
  if (!workbookBuf) {
    return {
      ok: false,
      errorCode: "INVALID_XLSX",
      messageTh: "ไม่พบโครงสร้าง xl/workbook.xml ในไฟล์ .xlsx",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  const workbookXml = strFromU8(workbookBuf);
  const relsBuf = normalizedFiles.get("xl/_rels/workbook.xml.rels");
  const relsXml = relsBuf ? strFromU8(relsBuf) : null;
  const sharedStringsBuf = normalizedFiles.get("xl/sharedstrings.xml");
  const sharedStrings = sharedStringsBuf ? parseSharedStringsXml(strFromU8(sharedStringsBuf)) : [];
  const stylesBuf = normalizedFiles.get("xl/styles.xml");
  const styles = parseStylesXml(stylesBuf ? strFromU8(stylesBuf) : null);

  const sheetDefs = parseWorkbookSheets(workbookXml, relsXml);
  if (sheetDefs.length === 0) {
    return {
      ok: false,
      errorCode: "INVALID_XLSX",
      messageTh: "ไม่พบชีตข้อมูลในไฟล์ .xlsx",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  // Quick metadata scan & select target sheet
  let selectedSheetIndex = 0;
  if (options?.sheetName) {
    const byName = sheetDefs.findIndex((s) => s.name === options.sheetName);
    if (byName >= 0) selectedSheetIndex = byName;
  } else if (
    options?.sheetIndex !== undefined &&
    options.sheetIndex >= 0 &&
    options.sheetIndex < sheetDefs.length
  ) {
    selectedSheetIndex = options.sheetIndex;
  }

  const sheetsMeta: XlsxSheetMeta[] = [];
  let selectedRows: XlsxCell[][] = [];
  let hasFormulas = false;

  try {
    for (let i = 0; i < sheetDefs.length; i++) {
      const def = sheetDefs[i];
      const buf = normalizedFiles.get(def.targetPath.toLowerCase());
      if (!buf) {
        sheetsMeta.push({ name: def.name, index: i, rowCount: 0, colCount: 0 });
        continue;
      }
      const xml = strFromU8(buf);
      if (i === selectedSheetIndex) {
        const parsed = parseWorksheetXml(xml, sharedStrings, styles, limits);
        selectedRows = parsed.rows;
        hasFormulas = parsed.hasFormulas;
        sheetsMeta.push({
          name: def.name,
          index: i,
          rowCount: parsed.rowCount,
          colCount: parsed.colCount,
        });
      } else {
        // Lightweight row count estimate for non-selected sheets
        const rowMatches = xml.match(/<row(?:\s|>)/gi);
        sheetsMeta.push({
          name: def.name,
          index: i,
          rowCount: rowMatches ? rowMatches.length : 0,
          colCount: 0,
        });
      }
    }
  } catch (err) {
    if (err instanceof XlsxGuardError) {
      return {
        ok: false,
        errorCode: err.code,
        messageTh: err.message,
        remediationTh: err.remediationTh,
      };
    }
    return {
      ok: false,
      errorCode: "INVALID_XLSX",
      messageTh: "เกิดข้อผิดพลาดระหว่างอ่านชีตในไฟล์ .xlsx",
      remediationTh: COPY_PASTE_REMEDIATION_TH,
    };
  }

  if (hasExternalLinks) {
    warnings.push("พบลิงก์ภายนอก (externalLinks) ในไฟล์ ระบบไม่อ่านหรือเชื่อมต่อปลายทางภายนอกเพื่อความปลอดภัย");
  }
  if (hasFormulas) {
    warnings.push("พบเซลล์สูตรคำนวณในชีต ระบบอ่านเฉพาะค่าผลลัพธ์ที่เก็บไว้โดยไม่รันสูตร");
  }

  return {
    ok: true,
    sheets: sheetsMeta,
    selectedSheetIndex,
    selectedSheetName: sheetDefs[selectedSheetIndex].name,
    rows: selectedRows,
    warnings,
    hasFormulas,
    hasExternalLinks,
  };
}
