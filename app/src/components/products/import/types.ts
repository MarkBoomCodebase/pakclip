import type { PlatformId } from "@/lib/config";
import type {
  CommissionUnitMode,
  CsvColumnMapping,
  CsvValidationIssue,
  EvaluatedImportRow,
} from "@/lib/domain/csv-import";
import type { ImportDraftRow, ImportMethod } from "@/lib/domain/import-draft";
import type { CapPolicy } from "@/lib/domain/commission";

export type AddProductTab = "file" | "screenshot" | "quick";

export type AddProductStep = "select" | "review" | "done";

export interface AddProductCommitSummary {
  batchId: string;
  addedProducts: number;
  updatedProducts: number;
  addedSkus: number;
  updatedSkus: number;
  skippedIdentical: number;
  failedRows: number;
  importedProductPks: string[];
}

export interface AddProductModalProps {
  open: boolean;
  initialTab?: AddProductTab;
  platform: PlatformId;
  accountId: string;
  accountName: string;
  onClose: () => void;
  onCommitted: (result: AddProductCommitSummary) => void;
  onOpenProduct?: (productPk: string, variantId?: string | null) => void;
}

export interface PastedClipboardPayload {
  id: number;
  kind: "image" | "tabular" | "quick_text";
  files?: File[];
  text?: string;
}

export interface ImportDraftMetaContext {
  unitMode: CommissionUnitMode;
  sheetName?: string;
  headerRowIndex?: number;
  fileName?: string;
  importMethod: ImportMethod;
}

export interface ImportPreviewSummary {
  newCount: number;
  updateCount: number;
  identicalCount: number;
  conflictCount: number;
  duplicateInFileCount: number;
  invalidCount: number;
  commitEligibleCount: number;
  demoCollisionCount: number;
}

export interface ImportPreviewApiResponse {
  ok?: boolean;
  revisionHash: string;
  accountId: string;
  platform: PlatformId;
  totalRows: number;
  summary: ImportPreviewSummary;
  rows: EvaluatedImportRow[];
  issues: CsvValidationIssue[];
  sourceLabelTh?: string;
  messageTh?: string;
}

export interface ImportCommitChunkResponse {
  ok?: boolean;
  code?: string;
  error?: string;
  messageTh?: string;
  batchId?: string;
  revisionHash?: string;
  chunkIndex?: number;
  totalChunks?: number;
  insertedProducts?: number;
  addedProducts?: number;
  updatedProducts?: number;
  insertedVariants?: number;
  addedSkus?: number;
  updatedVariants?: number;
  updatedSkus?: number;
  skippedIdentical?: number;
  failedRows?: number;
  importedProductPks?: string[];
  errors?: Array<{ rowId?: string; lineNumber?: number; messageTh: string }>;
}

export interface SavedMappingPresetItem {
  id: string;
  name: string;
  platform: PlatformId;
  mapping: Partial<CsvColumnMapping>;
  unitMode: CommissionUnitMode;
  createdAt?: string;
  updatedAt?: string;
}

export interface ImportHistoryBatchItem {
  id: string;
  platform: PlatformId;
  accountId: string;
  importMethod: string;
  fileName?: string | null;
  revisionHash?: string;
  totalRows: number;
  addedProducts: number;
  updatedProducts: number;
  addedSkus: number;
  updatedSkus: number;
  skippedIdentical: number;
  failedRows: number;
  status: string;
  observedAt?: string | null;
  createdAt: string;
}

export interface SavedImportDraftItem {
  id: string;
  platform: PlatformId;
  accountId: string;
  title: string | null;
  revision: string;
  status: string;
  rows: ImportDraftRow[];
  createdAt: string;
  updatedAt: string;
}

export interface LocalResolveMatch {
  productPk: string;
  externalProductId: string;
  title: string;
  shopName?: string | null;
  shopId?: string | null;
  category?: string | null;
  source: string;
  importMethod?: string | null;
  observedAt?: string | null;
  dataAsOf?: string | null;
  variantId?: string | null;
  skuId?: string | null;
  variantName?: string | null;
  listPriceSatang?: number | null;
  minPriceSatang?: number | null;
  maxPriceSatang?: number | null;
  eligibleBaseSatang?: number | null;
  commissionBps?: number | null;
  maxCommissionBps?: number | null;
  accountId?: string;
  capPolicy?: CapPolicy;
  capSatang?: number | null;
  stock?: number | null;
  canAttach?: "yes" | "no" | "unknown";
  sourceUrl?: string | null;
  affiliateUrl?: string | null;
}

export interface ResolveCatalogApiResponse {
  ok: boolean;
  kind?: string;
  productId?: string;
  shopId?: string | null;
  productPk?: string;
  title?: string;
  shopName?: string;
  source?: string;
  cleanProductUrl?: string | null;
  isSafeExternalUrl?: boolean;
  detectedPlatform?: PlatformId;
  messageTh: string;
  remediationTh?: string;
  localMatches?: LocalResolveMatch[];
}

export const IMPORT_METHOD_LABEL_TH: Record<string, string> = {
  file: "ไฟล์/ตาราง",
  screenshot: "รูปแคป",
  link: "ลิงก์",
  manual: "กรอกเอง",
  mixed: "หลายแหล่ง",
};

export const DRAFT_FIELD_LABEL_TH: Record<string, string> = {
  externalProductId: "รหัสสินค้า",
  shopId: "รหัสร้านค้า",
  shopName: "ชื่อร้านค้า",
  title: "ชื่อสินค้า",
  category: "หมวดหมู่",
  skuId: "รหัส SKU",
  variantName: "รุ่น/ตัวเลือก",
  listPriceSatang: "ราคาเต็ม",
  promoPriceSatang: "ราคาโปร",
  eligibleBaseSatang: "ฐานคิดค่าคอมฯ",
  priceRangeMinSatang: "ราคาต่ำสุด",
  priceRangeMaxSatang: "ราคาสูงสุด",
  commissionBps: "อัตราค่าคอมฯ (%)",
  commissionFixedSatang: "ค่าคอมฯ ต่อชิ้น (บาท)",
  capPolicy: "นโยบายเพดาน",
  capSatang: "เพดานค่าคอมฯ (บาท)",
  stock: "สต๊อก",
  canAttach: "สถานะปักตะกร้า",
  demoShotIdea: "ไอเดียถ่าย",
  rating: "คะแนน",
  reviewCount: "จำนวนรีวิว",
  salesCountText: "ยอดขายที่ระบุ",
  sourceUrl: "ลิงก์สินค้า",
  affiliateUrl: "ลิงก์ Affiliate",
  imageMediaId: "รูปสินค้า (ในเครื่อง)",
};

export function formatDraftValueTh(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (
    field === "listPriceSatang" ||
    field === "promoPriceSatang" ||
    field === "eligibleBaseSatang" ||
    field === "capSatang" ||
    field === "commissionFixedSatang" ||
    field === "priceRangeMinSatang" ||
    field === "priceRangeMaxSatang"
  ) {
    const num = Number(value);
    if (!Number.isFinite(num)) return String(value);
    return `฿${(num / 100).toLocaleString("th-TH", {
      minimumFractionDigits: num % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (field === "commissionBps") {
    const num = Number(value);
    if (!Number.isFinite(num)) return String(value);
    const pct = num / 100;
    return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(2)}%`;
  }
  if (field === "capPolicy") {
    if (value === "none") return "ไม่มีเพดาน";
    if (value === "capped") return "มีเพดาน";
    return "ไม่ทราบ";
  }
  if (field === "canAttach") {
    if (value === "yes") return "ผู้ใช้ระบุว่าปักได้";
    if (value === "no") return "ปักไม่ได้";
    return "รอตรวจในแอป";
  }
  return String(value);
}

export function formatThaiDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
