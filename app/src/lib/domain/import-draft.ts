import type { PlatformId } from "@/lib/config";
import type { CapPolicy } from "@/lib/domain/commission";

export type ImportMethod = "file" | "screenshot" | "link" | "manual";

export interface OcrBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface FieldProvenance {
  sourceMethod: ImportMethod;
  rawText?: string;
  confidence?: number | null; // 0..100 ONLY when backed by real OCR evidence
  bbox?: OcrBbox | null;
  userEdited: boolean;
  confirmed: boolean;
  observedAt: string;
}

export interface DraftFieldConflict {
  field: string;
  existingValue: unknown;
  incomingValue: unknown;
  existingMethod?: ImportMethod;
  incomingMethod: ImportMethod;
  chosen?: "existing" | "incoming";
}

export interface ImportDraftRow {
  rowId: string;
  lineNumber?: number;
  platform: PlatformId;
  importMethod: ImportMethod;
  source: "MANUAL_IMPORT";
  externalProductId: string | null;
  shopId: string | null;
  shopName: string | null;
  title: string | null;
  category: string | null;
  /** NEVER fabricated as "DEFAULT": when SKU is missing, skuId is null and isProductLevel is true */
  skuId: string | null;
  variantName: string | null;
  isProductLevel: boolean;
  currency: string;
  listPriceSatang: number | null;
  promoPriceSatang: number | null;
  eligibleBaseSatang: number | null;
  priceRangeMinSatang?: number | null;
  priceRangeMaxSatang?: number | null;
  commissionBps: number | null;
  commissionFixedSatang?: number | null;
  capPolicy: CapPolicy;
  capSatang: number | null;
  stock: number | null;
  canAttach: "yes" | "no" | "unknown";
  demoShotIdea: string | null;
  rating: number | null;
  reviewCount: number | null;
  salesCountText: string | null;
  sourceUrl: string | null;
  affiliateUrl: string | null;
  imageMediaId?: string | null;
  imagePreviewUrl?: string | null;
  observedAt: string;
  rawValues: Record<string, string>;
  provenance: Record<string, FieldProvenance>;
  unconfirmedFields: string[];
  conflicts: DraftFieldConflict[];
}

export interface MergeDraftOptions {
  /**
   * "replace_on_product_change" (default): when incoming carries a DIFFERENT externalProductId
   * (e.g. user pastes a new product link on the active draft), reset all risk-carrying product fields
   * instead of contaminating the new product with old title/price/commission/stock/shop.
   * "merge_strict": reject any merge when both sides have non-null differing externalProductIds.
   */
  mode?: "replace_on_product_change" | "merge_strict";
  observedAt?: string;
}

export interface MergeDraftResult {
  merged: ImportDraftRow;
  action: "merged" | "product_changed_reset" | "rejected_mismatch";
  resetFields: string[];
  conflictsAdded: DraftFieldConflict[];
  reasonTh: string;
}

const MERGEABLE_FIELDS = [
  "externalProductId",
  "shopId",
  "shopName",
  "title",
  "category",
  "skuId",
  "variantName",
  "currency",
  "listPriceSatang",
  "promoPriceSatang",
  "eligibleBaseSatang",
  "priceRangeMinSatang",
  "priceRangeMaxSatang",
  "commissionBps",
  "commissionFixedSatang",
  "capPolicy",
  "capSatang",
  "stock",
  "canAttach",
  "demoShotIdea",
  "rating",
  "reviewCount",
  "salesCountText",
  "sourceUrl",
  "affiliateUrl",
  "imageMediaId",
  "imagePreviewUrl",
] as const;

type MergeableField = (typeof MERGEABLE_FIELDS)[number];

/**
 * Risk-carrying product fields that MUST be reset when switching to a DIFFERENT product ID (T13).
 */
export const RISK_CARRYING_PRODUCT_FIELDS: ReadonlyArray<MergeableField> = [
  "shopId",
  "shopName",
  "title",
  "category",
  "skuId",
  "variantName",
  "listPriceSatang",
  "promoPriceSatang",
  "eligibleBaseSatang",
  "priceRangeMinSatang",
  "priceRangeMaxSatang",
  "commissionBps",
  "commissionFixedSatang",
  "capPolicy",
  "capSatang",
  "stock",
  "canAttach",
  "demoShotIdea",
  "rating",
  "reviewCount",
  "salesCountText",
  "sourceUrl",
  "affiliateUrl",
  "imageMediaId",
  "imagePreviewUrl",
];

let fallbackRowCounter = 0;

export function createEmptyImportDraftRow(params: {
  platform: PlatformId;
  importMethod: ImportMethod;
  observedAt?: string;
  rowId?: string;
  lineNumber?: number;
}): ImportDraftRow {
  const observedAt = params.observedAt ?? new Date().toISOString();
  fallbackRowCounter += 1;
  return {
    rowId: params.rowId ?? `draft_${params.platform}_${fallbackRowCounter}`,
    lineNumber: params.lineNumber,
    platform: params.platform,
    importMethod: params.importMethod,
    source: "MANUAL_IMPORT",
    externalProductId: null,
    shopId: null,
    shopName: null,
    title: null,
    category: null,
    skuId: null,
    variantName: null,
    isProductLevel: true,
    currency: "THB",
    listPriceSatang: null,
    promoPriceSatang: null,
    eligibleBaseSatang: null,
    priceRangeMinSatang: null,
    priceRangeMaxSatang: null,
    commissionBps: null,
    commissionFixedSatang: null,
    capPolicy: "unknown",
    capSatang: null,
    stock: null,
    canAttach: "unknown",
    demoShotIdea: null,
    rating: null,
    reviewCount: null,
    salesCountText: null,
    sourceUrl: null,
    affiliateUrl: null,
    imageMediaId: null,
    imagePreviewUrl: null,
    observedAt,
    rawValues: {},
    provenance: {},
    unconfirmedFields: ["externalProductId", "title", "eligibleBaseSatang", "capPolicy"],
    conflicts: [],
  };
}

function isMeaningfulValue(field: MergeableField, value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string" && value.trim() === "") return false;
  if ((field === "capPolicy" || field === "canAttach") && value === "unknown") return false;
  return true;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "string" && typeof b === "string") {
    return a.trim() === b.trim();
  }
  return false;
}

function recomputeUnconfirmedFields(row: ImportDraftRow): string[] {
  const unconfirmed = new Set<string>(row.unconfirmedFields);

  if (!row.externalProductId) unconfirmed.add("externalProductId");
  else if (row.provenance.externalProductId?.confirmed) unconfirmed.delete("externalProductId");

  if (!row.title) unconfirmed.add("title");
  else if (row.provenance.title?.confirmed) unconfirmed.delete("title");

  if (row.eligibleBaseSatang === null) unconfirmed.add("eligibleBaseSatang");
  else if (row.provenance.eligibleBaseSatang?.confirmed) unconfirmed.delete("eligibleBaseSatang");

  if (row.capPolicy === "unknown") unconfirmed.add("capPolicy");
  else if (row.provenance.capPolicy?.confirmed) unconfirmed.delete("capPolicy");

  for (const [field, prov] of Object.entries(row.provenance)) {
    if (prov.confirmed) {
      unconfirmed.delete(field);
    } else if (prov.sourceMethod === "screenshot") {
      unconfirmed.add(field);
    }
  }

  return Array.from(unconfirmed).sort();
}

/**
 * Checks whether two draft payloads may be safely merged into the same record.
 * NEVER merges different products by similar title, different platforms, or different SKUs.
 */
export function canMergeDraftRows(
  base: ImportDraftRow,
  incoming: Partial<ImportDraftRow>
): { canMerge: boolean; reasonTh: string } {
  if (incoming.platform && incoming.platform !== base.platform) {
    return {
      canMerge: false,
      reasonTh: `ไม่สามารถรวมรายการข้ามแพลตฟอร์มได้ (${base.platform} กับ ${incoming.platform})`,
    };
  }
  if (
    base.externalProductId &&
    incoming.externalProductId &&
    base.externalProductId.trim() !== incoming.externalProductId.trim()
  ) {
    return {
      canMerge: false,
      reasonTh: `รหัสสินค้าไม่ตรงกัน (${base.externalProductId} กับ ${incoming.externalProductId}) ห้ามรวมคนละสินค้าแม้ชื่อคล้ายกัน`,
    };
  }
  if (base.skuId && incoming.skuId && base.skuId.trim() !== incoming.skuId.trim()) {
    return {
      canMerge: false,
      reasonTh: `รหัสรุ่น (SKU) ไม่ตรงกัน (${base.skuId} กับ ${incoming.skuId}) กรุณาแยกเป็นคนละรุ่น`,
    };
  }
  return { canMerge: true, reasonTh: "สามารถรวมข้อมูลเข้าในร่างเดียวกันได้" };
}

/**
 * Merges incoming data from another import method (file / screenshot / link / manual) into an active draft.
 * Enforces Spec §03 & T13:
 * - Never mixes platforms or different SKUs.
 * - Never merges two different products by similar title.
 * - When externalProductId changes to a DIFFERENT product on the active draft, resets all risk-carrying
 *   product fields (title, prices, commission, stock, shop, etc.) so stale fields never contaminate.
 * - NEVER overwrites fields where provenance[field].userEdited === true.
 * - Records field conflicts so the UI can let the user explicitly pick existing vs incoming.
 */
export function mergeDraftRows(
  base: ImportDraftRow,
  incoming: Partial<ImportDraftRow>,
  incomingMethod: ImportMethod,
  options?: MergeDraftOptions
): MergeDraftResult {
  const mode = options?.mode ?? "replace_on_product_change";
  const observedAt = options?.observedAt ?? incoming.observedAt ?? new Date().toISOString();

  // 1. Platform boundary guard
  if (incoming.platform && incoming.platform !== base.platform) {
    return {
      merged: base,
      action: "rejected_mismatch",
      resetFields: [],
      conflictsAdded: [],
      reasonTh: `ห้ามรวมข้อมูลข้ามแพลตฟอร์ม (${base.platform} กับ ${incoming.platform})`,
    };
  }

  const baseId = base.externalProductId?.trim() || null;
  const incomingId = incoming.externalProductId?.trim() || null;

  // 2. Product ID change detection
  if (baseId && incomingId && baseId !== incomingId) {
    if (mode === "merge_strict") {
      return {
        merged: base,
        action: "rejected_mismatch",
        resetFields: [],
        conflictsAdded: [],
        reasonTh: `รหัสสินค้าไม่ตรงกัน (${baseId} กับ ${incomingId}) — ไม่รวมข้อมูลคนละสินค้า`,
      };
    }

    // Reset all risk-carrying product fields so old product values NEVER leak into new product (T13)
    const resetFields: string[] = [];
    for (const f of RISK_CARRYING_PRODUCT_FIELDS) {
      if (isMeaningfulValue(f, base[f])) {
        resetFields.push(f);
      }
    }

    const fresh = createEmptyImportDraftRow({
      platform: base.platform,
      importMethod: incomingMethod,
      observedAt,
      rowId: base.rowId,
      lineNumber: incoming.lineNumber ?? base.lineNumber,
    });
    fresh.externalProductId = incomingId;
    fresh.provenance.externalProductId = incoming.provenance?.externalProductId ?? {
      sourceMethod: incomingMethod,
      rawText: incoming.rawValues?.product_id ?? incomingId,
      userEdited: incomingMethod === "manual",
      confirmed: incomingMethod === "link" || incomingMethod === "manual" || incomingMethod === "file",
      observedAt,
    };

    const incomingRecord = incoming as Record<string, unknown>;
    const freshRecord = fresh as unknown as Record<string, unknown>;
    for (const f of RISK_CARRYING_PRODUCT_FIELDS) {
      const val = incomingRecord[f];
      if (val !== undefined && isMeaningfulValue(f, val)) {
        freshRecord[f] = val;
        fresh.provenance[f] = incoming.provenance?.[f] ?? {
          sourceMethod: incomingMethod,
          userEdited: incomingMethod === "manual",
          confirmed: incomingMethod !== "screenshot",
          observedAt,
        };
      }
    }

    fresh.isProductLevel = fresh.skuId === null;
    fresh.rawValues = { ...(incoming.rawValues ?? {}) };
    if (incoming.unconfirmedFields) {
      fresh.unconfirmedFields = Array.from(new Set(incoming.unconfirmedFields));
    }
    fresh.unconfirmedFields = recomputeUnconfirmedFields(fresh);

    return {
      merged: fresh,
      action: "product_changed_reset",
      resetFields,
      conflictsAdded: [],
      reasonTh: `เปลี่ยนรหัสสินค้าจาก ${baseId} เป็น ${incomingId} — ล้างข้อมูลสินค้าเดิม ${resetFields.length} ช่องเพื่อป้องกันการปนกัน`,
    };
  }

  // 3. SKU mismatch guard on same product
  const baseSku = base.skuId?.trim() || null;
  const incomingSku = incoming.skuId?.trim() || null;
  if (baseSku && incomingSku && baseSku !== incomingSku) {
    return {
      merged: base,
      action: "rejected_mismatch",
      resetFields: [],
      conflictsAdded: [],
      reasonTh: `SKU ไม่ตรงกัน (${baseSku} กับ ${incomingSku}) — ไม่รวมข้อมูลคนละรุ่น`,
    };
  }

  // 4. Field-by-field provenance-safe merge
  const merged: ImportDraftRow = {
    ...base,
    observedAt,
    rawValues: { ...base.rawValues, ...(incoming.rawValues ?? {}) },
    provenance: { ...base.provenance },
    unconfirmedFields: [...base.unconfirmedFields],
    conflicts: [...base.conflicts],
  };

  const conflictsAdded: DraftFieldConflict[] = [];
  const mergedRec = merged as unknown as Record<string, unknown>;
  const incomingRec = incoming as Record<string, unknown>;

  for (const field of MERGEABLE_FIELDS) {
    const incomingVal = incomingRec[field];
    if (incomingVal === undefined) continue;
    if (!isMeaningfulValue(field, incomingVal)) continue;

    const existingVal = mergedRec[field];
    const existingProv = merged.provenance[field];
    const incomingProv: FieldProvenance = incoming.provenance?.[field] ?? {
      sourceMethod: incomingMethod,
      userEdited: incomingMethod === "manual",
      confirmed: incomingMethod !== "screenshot",
      observedAt,
    };

    // Keep imagePreviewUrl paired with imageMediaId when base already holds a different image
    if (
      field === "imagePreviewUrl" &&
      isMeaningfulValue("imageMediaId", merged.imageMediaId) &&
      isMeaningfulValue("imageMediaId", incomingRec.imageMediaId) &&
      !valuesEqual(merged.imageMediaId, incomingRec.imageMediaId)
    ) {
      continue;
    }

    // Never overwrite user-edited fields (and protect paired imagePreviewUrl if imageMediaId was userEdited)!
    const isPairedUserEditedImage =
      field === "imagePreviewUrl" && Boolean(merged.provenance.imageMediaId?.userEdited);
    if (existingProv?.userEdited || isPairedUserEditedImage) {
      if (!valuesEqual(existingVal, incomingVal)) {
        const conflict: DraftFieldConflict = {
          field,
          existingValue: existingVal,
          incomingValue: incomingVal,
          existingMethod: existingProv.sourceMethod,
          incomingMethod,
        };
        merged.conflicts = [
          ...merged.conflicts.filter((c) => c.field !== field),
          conflict,
        ];
        conflictsAdded.push(conflict);
      }
      continue;
    }

    // Empty/unknown base -> adopt incoming value
    if (!isMeaningfulValue(field, existingVal)) {
      mergedRec[field] = incomingVal;
      merged.provenance[field] = incomingProv;
      continue;
    }

    // Equal value -> keep and preserve confirmed status
    if (valuesEqual(existingVal, incomingVal)) {
      if (incomingProv.confirmed && existingProv && !existingProv.confirmed) {
        merged.provenance[field] = { ...existingProv, confirmed: true, observedAt };
      }
      continue;
    }

    // Differing meaningful values -> keep existing, record conflict for explicit user choice
    const conflict: DraftFieldConflict = {
      field,
      existingValue: existingVal,
      incomingValue: incomingVal,
      existingMethod: existingProv?.sourceMethod ?? base.importMethod,
      incomingMethod,
    };
    merged.conflicts = [
      ...merged.conflicts.filter((c) => c.field !== field),
      conflict,
    ];
    conflictsAdded.push(conflict);
  }

  // Merge unconfirmed field hints from incoming
  if (incoming.unconfirmedFields) {
    for (const f of incoming.unconfirmedFields) {
      if (!merged.provenance[f]?.confirmed) {
        merged.unconfirmedFields.push(f);
      }
    }
  }

  merged.isProductLevel = merged.skuId === null;
  merged.unconfirmedFields = recomputeUnconfirmedFields(merged);

  return {
    merged,
    action: "merged",
    resetFields: [],
    conflictsAdded,
    reasonTh:
      conflictsAdded.length > 0
        ? `รวมข้อมูลแล้ว แต่พบ ${conflictsAdded.length} ช่องที่ค่าไม่ตรงกัน กรุณาเลือกค่าที่ต้องการใช้`
        : "รวมข้อมูลเข้าในร่างเดียวกันเรียบร้อย",
  };
}

/**
 * Records an explicit user edit on a draft field, marking userEdited = true & confirmed = true
 * so subsequent merges will never silently overwrite it.
 */
export function applyUserDraftEdit<K extends MergeableField>(
  row: ImportDraftRow,
  field: K,
  value: ImportDraftRow[K],
  observedAt?: string
): ImportDraftRow {
  const ts = observedAt ?? new Date().toISOString();
  const next: ImportDraftRow = {
    ...row,
    [field]: value,
    observedAt: ts,
    provenance: {
      ...row.provenance,
      [field]: {
        ...(row.provenance[field] ?? { sourceMethod: "manual" as ImportMethod }),
        sourceMethod: "manual",
        userEdited: true,
        confirmed: true,
        observedAt: ts,
      },
    },
    conflicts: row.conflicts.filter((c) => c.field !== field),
  };
  next.isProductLevel = next.skuId === null;
  next.unconfirmedFields = recomputeUnconfirmedFields(next);
  return next;
}

/**
 * Resolves a recorded field conflict after the user chooses "existing" or "incoming".
 */
export function resolveDraftConflict(
  row: ImportDraftRow,
  field: string,
  choice: "existing" | "incoming",
  observedAt?: string
): ImportDraftRow {
  const conflict = row.conflicts.find((c) => c.field === field);
  if (!conflict) return row;

  const ts = observedAt ?? new Date().toISOString();
  const next: ImportDraftRow = {
    ...row,
    provenance: { ...row.provenance },
    conflicts: row.conflicts.map((c) => (c.field === field ? { ...c, chosen: choice } : c)),
  };
  const nextRec = next as unknown as Record<string, unknown>;

  if (choice === "incoming") {
    nextRec[field] = conflict.incomingValue;
    next.provenance[field] = {
      sourceMethod: conflict.incomingMethod,
      userEdited: true,
      confirmed: true,
      observedAt: ts,
    };
  } else {
    next.provenance[field] = {
      ...(next.provenance[field] ?? { sourceMethod: conflict.existingMethod ?? row.importMethod }),
      userEdited: true,
      confirmed: true,
      observedAt: ts,
    };
  }

  next.isProductLevel = next.skuId === null;
  next.unconfirmedFields = recomputeUnconfirmedFields(next);
  return next;
}

/**
 * Checks whether a draft row meets the minimum required fields to commit to the catalog (Spec §03).
 * Commit requires: valid platform, real string externalProductId, and non-empty title.
 */
export function isDraftRowCommitReady(row: ImportDraftRow): {
  ready: boolean;
  missingRequired: string[];
  warnings: string[];
} {
  const missingRequired: string[] = [];
  const warnings: string[] = [];

  if (!row.externalProductId || !row.externalProductId.trim()) {
    missingRequired.push("รหัสสินค้า (externalProductId)");
  } else if (/[eE]\+\d+/.test(row.externalProductId)) {
    missingRequired.push("รหัสสินค้าที่อยู่ในรูปแบบข้อความสมบูรณ์ (ห้ามใช้เลขย่อทางวิทยาศาสตร์)");
  }

  if (!row.title || !row.title.trim()) {
    missingRequired.push("ชื่อสินค้า (title)");
  }

  if (row.capPolicy === "capped" && row.capSatang === null) {
    missingRequired.push("จำนวนเพดานค่าคอมมิชชัน (cap_thb)");
  }

  if (row.isProductLevel || row.skuId === null) {
    warnings.push("ไม่มีรหัส SKU — จะบันทึกเป็นข้อมูลระดับสินค้า (ยังไม่ได้ยืนยันรุ่นย่อย)");
  }
  if (row.eligibleBaseSatang === null) {
    warnings.push("ยังไม่ระบุฐานคิดค่าคอมมิชชันสุทธิ");
  }
  if (row.capPolicy === "unknown") {
    warnings.push("ยังไม่ทราบเพดานค่าคอมมิชชัน");
  }
  if (row.conflicts.some((c) => !c.chosen)) {
    warnings.push("ยังมีช่องที่ข้อมูลขัดแย้งกันรอให้เลือกยืนยัน");
  }

  return {
    ready: missingRequired.length === 0,
    missingRequired,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Pure-TypeScript synchronous SHA-256 (Browser + Node + Cloudflare Workers)
// Used for deterministic draft revision hashing (T14 stale-preview invalidation).
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256HexSync(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

export interface DraftRevisionMeta {
  platform: PlatformId;
  accountId: string;
  unitMode?: string;
  sheetName?: string;
  headerRowIndex?: number;
}

/**
 * Computes a deterministic SHA-256 revision string over the draft rows and context metadata.
 * Used to bind user rights confirmation & preview results to the exact draft state (T14).
 * Works synchronously in Browser, Node, and Cloudflare Workers without node:crypto.
 */
export function computeDraftRevision(
  rows: ImportDraftRow[],
  meta: DraftRevisionMeta
): string {
  const canonicalRows = rows.map((r) => ({
    platform: r.platform,
    importMethod: r.importMethod,
    externalProductId: r.externalProductId ?? "",
    shopId: r.shopId ?? "",
    shopName: r.shopName ?? "",
    title: r.title ?? "",
    category: r.category ?? "",
    skuId: r.skuId ?? "",
    variantName: r.variantName ?? "",
    isProductLevel: r.isProductLevel,
    currency: r.currency,
    listPriceSatang: r.listPriceSatang,
    promoPriceSatang: r.promoPriceSatang,
    eligibleBaseSatang: r.eligibleBaseSatang,
    priceRangeMinSatang: r.priceRangeMinSatang ?? null,
    priceRangeMaxSatang: r.priceRangeMaxSatang ?? null,
    commissionBps: r.commissionBps,
    commissionFixedSatang: r.commissionFixedSatang ?? null,
    capPolicy: r.capPolicy,
    capSatang: r.capSatang,
    stock: r.stock,
    canAttach: r.canAttach,
    demoShotIdea: r.demoShotIdea ?? "",
    rating: r.rating,
    reviewCount: r.reviewCount,
    salesCountText: r.salesCountText ?? "",
    sourceUrl: r.sourceUrl ?? "",
    affiliateUrl: r.affiliateUrl ?? "",
    imageMediaId: r.imageMediaId ?? "",
  }));

  const canonical = JSON.stringify({
    platform: meta.platform,
    accountId: meta.accountId,
    unitMode: meta.unitMode ?? "percent",
    sheetName: meta.sheetName ?? "",
    headerRowIndex: meta.headerRowIndex ?? 0,
    rows: canonicalRows,
  });

  return `rev_${sha256HexSync(canonical).slice(0, 32)}`;
}
