import type { PlatformId } from "@/lib/config";
import type { CapPolicy } from "@/lib/domain/commission";
import {
  autoDetectColumnMapping,
  DEFAULT_CSV_MAPPING,
  parseTabularText,
  sanitizeImportedText,
  stripHtmlAndScripts,
  tabularRecordsToDraftRows,
  type CommissionUnitMode,
  type CsvColumnMapping,
  type CsvValidationIssue,
  type ExistingCatalogRecord,
} from "@/lib/domain/csv-import";
import {
  createEmptyImportDraftRow,
  type DraftFieldConflict,
  type FieldProvenance,
  type ImportDraftRow,
  type ImportMethod,
} from "@/lib/domain/import-draft";
import { validateProductExternalUrl } from "@/lib/domain/url-resolver";
import { nowIso, type DbHandle } from "@/server/db/client";
import { resolveActiveAccountId } from "@/server/providers/catalog-query";

export const IMPORT_PRODUCT_LEVEL_SKU_SENTINEL = "__PRODUCT__";
const EXISTING_LOOKUP_CHUNK_SIZE = 75; // 75 + <=4 scope params = <=79 <= 95 D1 bound-param cap

export interface ExistingProductDbRow {
  id: string;
  external_product_id: string;
  shop_id: string;
  shop_name: string;
  title: string;
  category_l1: string;
  source: string;
  import_method: string | null;
  source_url: string | null;
  affiliate_url: string | null;
  image_media_id: string | null;
  image_rights_note: string | null;
  provenance_json: string | null;
  rating: number | null;
  review_count: number | null;
  sales_count_text: string | null;
  demo_shot_idea: string | null;
  observed_at: string;
}

export interface ExistingVariantDbRow {
  id: string;
  product_pk: string;
  sku_id: string;
  variant_name: string;
  list_price_satang: number | null;
  eligible_base_satang: number | null;
  commission_bps: number | null;
  cap_policy: CapPolicy;
  cap_satang: number | null;
  stock: number | null;
  can_attach: "yes" | "no" | "unknown";
  provenance_json: string | null;
  is_product_level: number;
  observed_at: string;
}

export interface ExistingScopeLookupResult {
  existingRecords: Map<string, ExistingCatalogRecord>;
  existingProductsByExtId: Map<string, ExistingProductDbRow>;
  existingVariantsByProductPk: Map<string, Map<string, ExistingVariantDbRow>>;
  demoProductIds: Set<string>;
  rowsRead: number;
}

export async function resolveImportAccountId(
  workspaceId: string,
  platform: PlatformId,
  requestedAccountId?: string | null
): Promise<string> {
  const trimmed = requestedAccountId?.trim();
  if (trimmed && trimmed !== "all" && trimmed !== "active") {
    return trimmed.slice(0, 120);
  }
  return resolveActiveAccountId(workspaceId, platform);
}

function toSafeNullableInt(value: unknown, max?: number): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  const rounded = Math.round(n);
  if (max !== undefined && rounded > max) return null;
  return rounded;
}

function toSafeNullableRating(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 5) return null;
  return Math.round(n * 100) / 100;
}

function toSafeCleanString(value: unknown, maxLen = 500): string | null {
  if (value === null || value === undefined) return null;
  const cleaned = sanitizeImportedText(String(value));
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

function toSafeExternalUrl(raw: unknown, platform: PlatformId): string | null {
  if (raw === null || raw === undefined) return null;
  const s = stripHtmlAndScripts(String(raw)).trim();
  if (!s) return null;
  const check = validateProductExternalUrl(s, platform);
  if (check.ok) {
    return check.url;
  }
  return null;
}

const SAFE_IMAGE_MEDIA_ID_REGEX = /^[a-zA-Z0-9_-]{4,120}$/;

function toSafeImageMediaId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripHtmlAndScripts(raw).trim();
  if (!cleaned || !SAFE_IMAGE_MEDIA_ID_REGEX.test(cleaned)) return null;
  return cleaned;
}

function normalizeImportMethod(raw: unknown, fallback: ImportMethod = "file"): ImportMethod {
  if (raw === "file" || raw === "screenshot" || raw === "link" || raw === "manual") {
    return raw;
  }
  return fallback;
}

function normalizeCapPolicy(raw: unknown): CapPolicy {
  if (raw === "none" || raw === "capped" || raw === "unknown") return raw;
  return "unknown";
}

function normalizeCanAttach(raw: unknown): "yes" | "no" | "unknown" {
  if (raw === "yes" || raw === "no" || raw === "unknown") return raw;
  return "unknown";
}

function normalizeProvenance(raw: unknown, fallbackMethod: ImportMethod, observedAt: string): Record<string, FieldProvenance> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, FieldProvenance> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== "object") continue;
    const rec = val as Record<string, unknown>;
    result[key.slice(0, 64)] = {
      sourceMethod: normalizeImportMethod(rec.sourceMethod, fallbackMethod),
      rawText: typeof rec.rawText === "string" ? stripHtmlAndScripts(rec.rawText).slice(0, 500) : undefined,
      confidence:
        typeof rec.confidence === "number" && Number.isFinite(rec.confidence)
          ? Math.max(0, Math.min(100, rec.confidence))
          : null,
      userEdited: Boolean(rec.userEdited),
      confirmed: Boolean(rec.confirmed),
      observedAt: typeof rec.observedAt === "string" && rec.observedAt.trim() ? rec.observedAt : observedAt,
    };
  }
  return result;
}

function normalizeConflicts(raw: unknown, fallbackMethod: ImportMethod): DraftFieldConflict[] {
  if (!Array.isArray(raw)) return [];
  const out: DraftFieldConflict[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.field !== "string" || !rec.field.trim()) continue;
    out.push({
      field: rec.field.slice(0, 64),
      existingValue: rec.existingValue ?? null,
      incomingValue: rec.incomingValue ?? null,
      existingMethod: rec.existingMethod ? normalizeImportMethod(rec.existingMethod, fallbackMethod) : undefined,
      incomingMethod: normalizeImportMethod(rec.incomingMethod, fallbackMethod),
      chosen: rec.chosen === "existing" || rec.chosen === "incoming" ? rec.chosen : undefined,
    });
  }
  return out;
}

/**
 * Strictly allowlists and sanitizes an untrusted client ImportDraftRow.
 * Forces `source = "MANUAL_IMPORT"` and `platform = targetPlatform`,
 * never fabricates `"DEFAULT"` SKU, and strips HTML/script payloads.
 */
export function sanitizeIncomingDraftRow(
  raw: Record<string, unknown>,
  targetPlatform: PlatformId,
  index: number,
  defaultMethod: ImportMethod = "file",
  defaultObservedAt?: string
): ImportDraftRow {
  const observedAt =
    typeof raw.observedAt === "string" && raw.observedAt.trim()
      ? raw.observedAt.trim()
      : defaultObservedAt ?? nowIso();
  const importMethod = normalizeImportMethod(raw.importMethod, defaultMethod);
  const rowId =
    typeof raw.rowId === "string" && raw.rowId.trim()
      ? raw.rowId.trim().slice(0, 120)
      : `draft_row_${index + 1}`;
  const lineNumber =
    typeof raw.lineNumber === "number" && Number.isInteger(raw.lineNumber) && raw.lineNumber >= 1
      ? raw.lineNumber
      : index + 1;

  const base = createEmptyImportDraftRow({
    platform: targetPlatform,
    importMethod,
    observedAt,
    rowId,
    lineNumber,
  });

  // Preserve original product ID string verbatim (only trim/strip HTML, never cast to Number!)
  const rawExtId =
    raw.externalProductId !== null && raw.externalProductId !== undefined
      ? stripHtmlAndScripts(String(raw.externalProductId)).trim()
      : "";
  base.externalProductId = rawExtId ? rawExtId.slice(0, 64) : null;

  // Never fabricate "DEFAULT" SKU; treat blank or sentinel as null product-level
  const rawSku = toSafeCleanString(raw.skuId, 120);
  base.skuId = rawSku && rawSku !== IMPORT_PRODUCT_LEVEL_SKU_SENTINEL ? rawSku : null;
  base.isProductLevel = base.skuId === null;

  base.shopId = toSafeCleanString(raw.shopId, 120);
  base.shopName = toSafeCleanString(raw.shopName, 200);
  base.title = toSafeCleanString(raw.title, 300);
  base.category = toSafeCleanString(raw.category, 100);
  base.variantName = toSafeCleanString(raw.variantName, 160);
  base.currency =
    typeof raw.currency === "string" && raw.currency.trim()
      ? raw.currency.trim().toUpperCase().slice(0, 10)
      : "THB";

  base.listPriceSatang = toSafeNullableInt(raw.listPriceSatang);
  base.promoPriceSatang = toSafeNullableInt(raw.promoPriceSatang);
  base.eligibleBaseSatang = toSafeNullableInt(raw.eligibleBaseSatang);
  base.priceRangeMinSatang = toSafeNullableInt(raw.priceRangeMinSatang);
  base.priceRangeMaxSatang = toSafeNullableInt(raw.priceRangeMaxSatang);
  base.commissionBps = toSafeNullableInt(raw.commissionBps, 10_000);
  base.commissionFixedSatang = toSafeNullableInt(raw.commissionFixedSatang);
  base.capPolicy = normalizeCapPolicy(raw.capPolicy);
  base.capSatang = base.capPolicy === "capped" ? toSafeNullableInt(raw.capSatang) : null;
  base.stock = toSafeNullableInt(raw.stock);
  base.canAttach = normalizeCanAttach(raw.canAttach);
  base.demoShotIdea = toSafeCleanString(raw.demoShotIdea, 500);
  base.rating = toSafeNullableRating(raw.rating);
  base.reviewCount = toSafeNullableInt(raw.reviewCount);
  base.salesCountText = toSafeCleanString(raw.salesCountText, 64);
  base.sourceUrl = toSafeExternalUrl(raw.sourceUrl, targetPlatform);
  base.affiliateUrl = toSafeExternalUrl(raw.affiliateUrl, targetPlatform);
  base.imageMediaId = toSafeImageMediaId(raw.imageMediaId);
  base.imagePreviewUrl = base.imageMediaId ? `/api/products/images/${base.imageMediaId}` : null;

  if (raw.rawValues && typeof raw.rawValues === "object" && !Array.isArray(raw.rawValues)) {
    const cleanedRaw: Record<string, string> = {};
    let count = 0;
    for (const [k, v] of Object.entries(raw.rawValues as Record<string, unknown>)) {
      if (count >= 40) break;
      cleanedRaw[k.slice(0, 64)] = stripHtmlAndScripts(String(v ?? "")).slice(0, 500);
      count++;
    }
    base.rawValues = cleanedRaw;
  }

  base.provenance = normalizeProvenance(raw.provenance, importMethod, observedAt);
  base.unconfirmedFields = Array.isArray(raw.unconfirmedFields)
    ? raw.unconfirmedFields.filter((f): f is string => typeof f === "string").slice(0, 30)
    : [];
  base.conflicts = normalizeConflicts(raw.conflicts, importMethod);

  // Preserve explicit platform mismatch flag if client row carried wrong platform
  if (
    typeof raw.platform === "string" &&
    (raw.platform === "tiktok_shop" || raw.platform === "shopee") &&
    raw.platform !== targetPlatform
  ) {
    base.platform = raw.platform;
  }

  return base;
}

export function buildDraftRowsFromRawTabular(params: {
  rawCsv: string;
  targetPlatform: PlatformId;
  mapping?: Record<string, string>;
  commissionUnitMode?: CommissionUnitMode;
  headerRowIndex?: number;
  importMethod?: ImportMethod;
  observedAt?: string;
}): {
  headers: string[];
  rows: ImportDraftRow[];
  parseIssuesByRowId: Record<string, CsvValidationIssue[]>;
  autoDetectedMapping: Partial<CsvColumnMapping>;
  autoWarnings: string[];
} {
  const parsed = parseTabularText(params.rawCsv, { headerRowIndex: params.headerRowIndex ?? 0 });
  const detected = autoDetectColumnMapping(parsed.headers);

  // Merge mapping precedence: explicit user mapping > auto-detected > matching DEFAULT_CSV_MAPPING headers
  const headerSet = new Set(parsed.headers);
  const fallbackDefault: Partial<CsvColumnMapping> = {};
  for (const [k, v] of Object.entries(DEFAULT_CSV_MAPPING)) {
    if (v && headerSet.has(v)) {
      (fallbackDefault as Record<string, string>)[k] = v;
    }
  }
  const effectiveMapping: Partial<CsvColumnMapping> = {
    ...fallbackDefault,
    ...detected.mapping,
    ...(params.mapping ?? {}),
  };

  const converted = tabularRecordsToDraftRows({
    records: parsed.records,
    targetPlatform: params.targetPlatform,
    mapping: effectiveMapping,
    commissionUnitMode: params.commissionUnitMode ?? "percent",
    importMethod: params.importMethod ?? "file",
    observedAt: params.observedAt,
  });

  return {
    headers: parsed.headers,
    rows: converted.rows,
    parseIssuesByRowId: converted.parseIssuesByRowId,
    autoDetectedMapping: effectiveMapping,
    autoWarnings: detected.warnings,
  };
}

/**
 * Queries ONLY existing products & variants matching the incoming external_product_ids,
 * chunked <= 75 IDs per IN (...) query (<= 79 bound params <= 95 D1 limit),
 * strictly scoped to workspace_id + platform + account_id + source = 'MANUAL_IMPORT'.
 * Also detects DEMO collisions separately within workspace_id + platform.
 */
export async function loadExistingCatalogRecordsForIds(
  db: DbHandle,
  params: {
    workspaceId: string;
    platform: PlatformId;
    accountId: string;
    externalProductIds: string[];
  }
): Promise<ExistingScopeLookupResult> {
  const existingRecords = new Map<string, ExistingCatalogRecord>();
  const existingProductsByExtId = new Map<string, ExistingProductDbRow>();
  const existingVariantsByProductPk = new Map<string, Map<string, ExistingVariantDbRow>>();
  const demoProductIds = new Set<string>();

  const uniqueIds = Array.from(
    new Set(params.externalProductIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return {
      existingRecords,
      existingProductsByExtId,
      existingVariantsByProductPk,
      demoProductIds,
      rowsRead: 0,
    };
  }

  let rowsRead = 0;

  for (let i = 0; i < uniqueIds.length; i += EXISTING_LOOKUP_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + EXISTING_LOOKUP_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");

    const joinedRows = await db.all<Record<string, unknown>>(
      `SELECT
         p.id AS p_id,
         p.external_product_id AS p_external_product_id,
         p.shop_id AS p_shop_id,
         p.shop_name AS p_shop_name,
         p.title AS p_title,
         p.category_l1 AS p_category_l1,
         p.source AS p_source,
         p.import_method AS p_import_method,
         p.source_url AS p_source_url,
         p.affiliate_url AS p_affiliate_url,
         p.image_media_id AS p_image_media_id,
         p.image_rights_note AS p_image_rights_note,
         p.provenance_json AS p_provenance_json,
         p.rating AS p_rating,
         p.review_count AS p_review_count,
         p.sales_count_text AS p_sales_count_text,
         p.demo_shot_idea AS p_demo_shot_idea,
         p.observed_at AS p_observed_at,
         v.id AS v_id,
         v.sku_id AS v_sku_id,
         v.variant_name AS v_variant_name,
         v.list_price_satang AS v_list_price_satang,
         v.eligible_base_satang AS v_eligible_base_satang,
         v.commission_bps AS v_commission_bps,
         v.cap_policy AS v_cap_policy,
         v.cap_satang AS v_cap_satang,
         v.stock AS v_stock,
         v.can_attach AS v_can_attach,
         v.provenance_json AS v_provenance_json,
         v.is_product_level AS v_is_product_level,
         v.observed_at AS v_observed_at
       FROM products p
       LEFT JOIN variants v ON v.product_pk = p.id AND v.workspace_id = p.workspace_id
       WHERE p.workspace_id = ?
         AND p.platform = ?
         AND p.account_id = ?
         AND p.source = 'MANUAL_IMPORT'
         AND p.external_product_id IN (${placeholders})`,
      params.workspaceId,
      params.platform,
      params.accountId,
      ...chunk
    );
    rowsRead += Math.max(joinedRows.length, 1);

    for (const r of joinedRows) {
      const productPk = String(r.p_id);
      const extId = String(r.p_external_product_id);

      if (!existingProductsByExtId.has(extId)) {
        existingProductsByExtId.set(extId, {
          id: productPk,
          external_product_id: extId,
          shop_id: String(r.p_shop_id),
          shop_name: String(r.p_shop_name),
          title: String(r.p_title),
          category_l1: String(r.p_category_l1),
          source: String(r.p_source),
          import_method: r.p_import_method ? String(r.p_import_method) : null,
          source_url: r.p_source_url ? String(r.p_source_url) : null,
          affiliate_url: r.p_affiliate_url ? String(r.p_affiliate_url) : null,
          image_media_id: r.p_image_media_id ? String(r.p_image_media_id) : null,
          image_rights_note: r.p_image_rights_note ? String(r.p_image_rights_note) : null,
          provenance_json: r.p_provenance_json ? String(r.p_provenance_json) : null,
          rating: r.p_rating === null || r.p_rating === undefined ? null : Number(r.p_rating),
          review_count:
            r.p_review_count === null || r.p_review_count === undefined ? null : Number(r.p_review_count),
          sales_count_text: r.p_sales_count_text ? String(r.p_sales_count_text) : null,
          demo_shot_idea: r.p_demo_shot_idea ? String(r.p_demo_shot_idea) : null,
          observed_at: String(r.p_observed_at),
        });
      }

      if (r.v_id) {
        const rawSkuId = String(r.v_sku_id);
        const isProductLevel = Boolean(r.v_is_product_level) || rawSkuId === IMPORT_PRODUCT_LEVEL_SKU_SENTINEL;
        const normalizedSku: string | null = isProductLevel ? null : rawSkuId;
        const mapKey = `${extId}::${normalizedSku ?? IMPORT_PRODUCT_LEVEL_SKU_SENTINEL}`;

        const variantRow: ExistingVariantDbRow = {
          id: String(r.v_id),
          product_pk: productPk,
          sku_id: rawSkuId,
          variant_name: String(r.v_variant_name),
          list_price_satang: r.v_list_price_satang === null ? null : Number(r.v_list_price_satang),
          eligible_base_satang: r.v_eligible_base_satang === null ? null : Number(r.v_eligible_base_satang),
          commission_bps: r.v_commission_bps === null ? null : Number(r.v_commission_bps),
          cap_policy: ((r.v_cap_policy as CapPolicy) || "unknown") as CapPolicy,
          cap_satang: r.v_cap_satang === null ? null : Number(r.v_cap_satang),
          stock: r.v_stock === null ? null : Number(r.v_stock),
          can_attach: ((r.v_can_attach as "yes" | "no" | "unknown") || "unknown") as "yes" | "no" | "unknown",
          provenance_json: r.v_provenance_json ? String(r.v_provenance_json) : null,
          is_product_level: isProductLevel ? 1 : 0,
          observed_at: String(r.v_observed_at),
        };

        const prodVarMap = existingVariantsByProductPk.get(productPk) ?? new Map<string, ExistingVariantDbRow>();
        prodVarMap.set(rawSkuId, variantRow);
        existingVariantsByProductPk.set(productPk, prodVarMap);

        existingRecords.set(mapKey, {
          productPk,
          externalProductId: extId,
          shopId: String(r.p_shop_id),
          shopName: String(r.p_shop_name),
          title: String(r.p_title),
          category: String(r.p_category_l1),
          skuId: normalizedSku,
          variantName: String(r.v_variant_name),
          listPriceSatang: variantRow.list_price_satang,
          eligibleBaseSatang: variantRow.eligible_base_satang,
          commissionBps: variantRow.commission_bps,
          capPolicy: variantRow.cap_policy,
          capSatang: variantRow.cap_satang,
          stock: variantRow.stock,
          canAttach: variantRow.can_attach,
          demoShotIdea: r.p_demo_shot_idea ? String(r.p_demo_shot_idea) : null,
          source: String(r.p_source),
          observedAt: variantRow.observed_at,
        });
      }
    }

    const demoRows = await db.all<{ external_product_id: string }>(
      `SELECT DISTINCT external_product_id
       FROM products
       WHERE workspace_id = ?
         AND platform = ?
         AND source = 'DEMO'
         AND external_product_id IN (${placeholders})`,
      params.workspaceId,
      params.platform,
      ...chunk
    );
    rowsRead += Math.max(demoRows.length, 1);
    for (const dr of demoRows) {
      demoProductIds.add(String(dr.external_product_id));
    }
  }

  return {
    existingRecords,
    existingProductsByExtId,
    existingVariantsByProductPk,
    demoProductIds,
    rowsRead,
  };
}

export function buildAccountScopedManualProductPk(
  workspaceId: string,
  platform: PlatformId,
  accountId: string,
  externalProductId: string
): string {
  const safeAccount = accountId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || "local";
  return `prod_${workspaceId}_${platform}_${safeAccount}_manual_${externalProductId}`;
}

export function mergeJsonProvenance(
  existingJson: string | null,
  incoming: Record<string, FieldProvenance>
): string {
  let base: Record<string, unknown> = {};
  if (existingJson) {
    try {
      const parsed = JSON.parse(existingJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = parsed as Record<string, unknown>;
      }
    } catch {
      base = {};
    }
  }
  return JSON.stringify({ ...base, ...incoming });
}
