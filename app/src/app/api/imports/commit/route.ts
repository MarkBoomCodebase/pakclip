import { NextResponse } from "next/server";
import { z } from "zod";
import { assertWorkspaceOwnership, requireAuth } from "@/server/auth/session";
import {
  getBangkokDateString,
  getDb,
  nowIso,
  recordUsage,
  runInTransaction,
  writeAuditEvent,
  type DbStatement,
} from "@/server/db/client";
import {
  evaluateImportDraftRows,
  type CsvValidationIssue,
  type EvaluatedImportRow,
} from "@/lib/domain/csv-import";
import {
  computeDraftRevision,
  type ImportDraftRow,
  type ImportMethod,
} from "@/lib/domain/import-draft";
import {
  computeProductSummaryFromVariants,
  recomputeProductSummaryFromVariants,
} from "@/server/providers/catalog-query";
import { randomToken } from "@/server/crypto";
import {
  buildAccountScopedManualProductPk,
  buildDraftRowsFromRawTabular,
  IMPORT_PRODUCT_LEVEL_SKU_SENTINEL,
  loadExistingCatalogRecordsForIds,
  mergeJsonProvenance,
  resolveImportAccountId,
  sanitizeIncomingDraftRow,
  type ExistingProductDbRow,
  type ExistingVariantDbRow,
} from "@/app/api/imports/_import-helpers";
import type { CapPolicy } from "@/lib/domain/commission";

const commitSchema = z
  .object({
    platform: z.enum(["tiktok_shop", "shopee"]),
    accountId: z.string().min(1).max(120).optional(),
    batchId: z.string().min(1).max(120).optional(),
    revisionHash: z.string().min(1).max(128).optional(),
    rightsConfirmed: z.boolean().optional(),
    rightsAttested: z.boolean().optional(),
    importMethod: z.enum(["file", "screenshot", "link", "manual", "mixed"]).optional(),
    fileName: z.string().max(255).nullable().optional(),
    observedAt: z.string().max(64).optional(),
    chunkIndex: z.number().int().min(0).default(0),
    totalChunks: z.number().int().min(1).max(200).default(1),
    draftRows: z.array(z.record(z.string(), z.unknown())).max(15_000).optional(),
    rawCsv: z.string().min(1).max(5 * 1024 * 1024).optional(),
    mapping: z.record(z.string(), z.string()).optional(),
    commissionUnitMode: z.enum(["percent", "ratio"]).optional(),
    sheetName: z.string().max(120).optional(),
    headerRowIndex: z.number().int().min(0).max(100).optional(),
    selectedRowIds: z.array(z.string()).optional(),
    mode: z.enum(["upsert", "update_product_level_only"]).default("upsert"),
  })
  .refine((d) => Boolean(d.rawCsv) || Boolean(d.draftRows && d.draftRows.length > 0), {
    message: "กรุณาระบุข้อมูล draftRows หรือ rawCsv สำหรับบันทึก",
  });

interface BatchErrorSummaryPayload {
  committedChunks: number[];
  errors: Array<{
    rowId: string;
    lineNumber?: number;
    externalProductId?: string | null;
    skuId?: string | null;
    reasonTh: string;
  }>;
}

function parseBatchSummaryJson(raw: unknown): BatchErrorSummaryPayload {
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as Partial<BatchErrorSummaryPayload>;
      return {
        committedChunks: Array.isArray(parsed.committedChunks)
          ? parsed.committedChunks.filter((n): n is number => typeof n === "number")
          : [],
        errors: Array.isArray(parsed.errors) ? parsed.errors : [],
      };
    } catch {
      // fall through
    }
  }
  return { committedChunks: [], errors: [] };
}

const IMAGE_LOOKUP_CHUNK_SIZE = 75;

const IMAGE_RIGHTS_NOTES_TH: Record<string, string> = {
  user_cropped: "ครอปจากรูปแคปบนเครื่องโดยผู้ใช้ (ยืนยันสิทธิ์แล้ว)",
  user_owned: "รูปภาพที่ผู้ใช้ถ่ายเองหรือเป็นเจ้าของสิทธิ์ (ยืนยันสิทธิ์แล้ว)",
  brand_authorized: "รูปภาพที่ได้รับอนุญาตจากแบรนด์หรือร้านค้า (ยืนยันสิทธิ์แล้ว)",
};

function parseSafeObservedAt(raw?: string): string {
  if (!raw || !raw.trim()) return nowIso();
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return nowIso();
  return new Date(ms).toISOString();
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลคำขอไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = commitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "VALIDATION_ERROR",
        messageTh: parsed.error.issues[0]?.message || "ข้อมูลนำเข้าไม่ถูกต้อง",
      },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const rightsConfirmed = d.rightsConfirmed === true || d.rightsAttested === true;
  if (!rightsConfirmed) {
    return NextResponse.json(
      {
        ok: false,
        error: "RIGHTS_CONFIRMATION_REQUIRED",
        messageTh: "กรุณายืนยันว่าคุณมีสิทธิ์ใช้งานและจัดเก็บข้อมูลชุดนี้ก่อนบันทึก",
      },
      { status: 400 }
    );
  }

  if (d.chunkIndex >= d.totalChunks) {
    return NextResponse.json(
      { ok: false, error: "INVALID_CHUNK_INDEX", messageTh: "ลำดับชุดข้อมูล (chunkIndex) ไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const accountId = await resolveImportAccountId(auth.session.workspaceId, d.platform, d.accountId);
  const unitMode = d.commissionUnitMode ?? "percent";
  const headerRowIndex = d.headerRowIndex ?? 0;
  const defaultMethod: ImportMethod =
    d.importMethod && d.importMethod !== "mixed" ? d.importMethod : "file";
  const batchObservedAt = parseSafeObservedAt(d.observedAt);
  const commitTs = nowIso();
  const dataAsOf = getBangkokDateString(new Date(batchObservedAt));

  let allRows: ImportDraftRow[] = [];
  let parseIssuesByRowId: Record<string, CsvValidationIssue[]> = {};

  if (d.draftRows && d.draftRows.length > 0) {
    allRows = d.draftRows.map((raw, idx) =>
      sanitizeIncomingDraftRow(raw, d.platform, idx, defaultMethod, batchObservedAt)
    );
  } else if (d.rawCsv) {
    const built = buildDraftRowsFromRawTabular({
      rawCsv: d.rawCsv,
      targetPlatform: d.platform,
      mapping: d.mapping,
      commissionUnitMode: unitMode,
      headerRowIndex,
      importMethod: defaultMethod,
      observedAt: batchObservedAt,
    });
    allRows = built.rows;
    parseIssuesByRowId = built.parseIssuesByRowId;
  }

  const computedRevisionHash = computeDraftRevision(allRows, {
    platform: d.platform,
    accountId,
    unitMode,
    sheetName: d.sheetName ?? "",
    headerRowIndex,
  });

  // Strict stale-revision verification (T14) for both draftRows and rawCsv single-chunk commits
  if (d.revisionHash && d.totalChunks === 1) {
    if (d.revisionHash !== computedRevisionHash) {
      return NextResponse.json(
        {
          ok: false,
          error: "STALE_REVISION",
          code: "STALE_REVISION",
          expectedRevisionHash: computedRevisionHash,
          messageTh:
            "ข้อมูลร่าง ไฟล์ บัญชี หรือแพลตฟอร์มถูกเปลี่ยนแปลงหลังตรวจสอบครั้งล่าสุด กรุณาตรวจสอบและยืนยันสิทธิ์ใหม่ก่อนบันทึก",
        },
        { status: 409 }
      );
    }
  }

  const effectiveBatchId = d.batchId?.trim() || `batch_${randomToken(8)}`;
  const effectiveRevisionHash = d.revisionHash || computedRevisionHash;

  // Idempotency & batch-scope guard (T14: prevents double-click / chunk retry duplication)
  const existingBatch = await db.get<Record<string, unknown>>(
    `SELECT * FROM import_batches WHERE id = ?`,
    effectiveBatchId
  );

  if (existingBatch) {
    if (
      String(existingBatch.workspace_id) !== auth.session.workspaceId ||
      String(existingBatch.platform) !== d.platform ||
      String(existingBatch.account_id) !== accountId
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "BATCH_SCOPE_MISMATCH",
          code: "STALE_REVISION",
          messageTh: "รหัสชุดนำเข้า (batchId) ไม่ตรงกับ Workspace แพลตฟอร์ม หรือบัญชีปัจจุบัน",
        },
        { status: 409 }
      );
    }

    if (d.revisionHash && String(existingBatch.revision_hash) !== d.revisionHash) {
      return NextResponse.json(
        {
          ok: false,
          error: "STALE_REVISION",
          code: "STALE_REVISION",
          expectedRevisionHash: String(existingBatch.revision_hash),
          messageTh: "ชุดข้อมูลมีการเปลี่ยนแปลงระหว่างการส่งแต่ละช่วง กรุณาตรวจสอบและเริ่มนำเข้าใหม่",
        },
        { status: 409 }
      );
    }

    const batchMeta = parseBatchSummaryJson(existingBatch.error_summary_json);
    const alreadyCommitted =
      batchMeta.committedChunks.includes(d.chunkIndex) ||
      (String(existingBatch.status) === "committed" && d.totalChunks === 1);

    if (alreadyCommitted) {
      return NextResponse.json({
        ok: true,
        deduplicated: true,
        source: "MANUAL_IMPORT",
        batchId: effectiveBatchId,
        revisionHash: String(existingBatch.revision_hash),
        chunkIndex: d.chunkIndex,
        totalChunks: d.totalChunks,
        insertedProducts: Number(existingBatch.added_products),
        updatedProducts: Number(existingBatch.updated_products),
        insertedVariants: Number(existingBatch.added_skus),
        updatedVariants: Number(existingBatch.updated_skus),
        addedProducts: Number(existingBatch.added_products),
        addedSkus: Number(existingBatch.added_skus),
        updatedSkus: Number(existingBatch.updated_skus),
        productsCommitted: Number(existingBatch.added_products) + Number(existingBatch.updated_products),
        variantsCommitted: Number(existingBatch.added_skus) + Number(existingBatch.updated_skus),
        skippedIdentical: Number(existingBatch.skipped_identical),
        duplicateSkipped: Number(existingBatch.skipped_identical),
        failedRows: Number(existingBatch.failed_rows),
        importedProductPks: [],
        errors: batchMeta.errors,
        messageTh:
          "ตรวจพบชุดคำขอเดิมที่บันทึกไปแล้ว (Idempotency Guard) — ส่งคืนผลเดิมโดยไม่สร้างรายการซ้ำ",
      });
    }
  }

  // Optional row-selection filter AFTER revision check
  const selectedIdSet =
    d.selectedRowIds && d.selectedRowIds.length > 0 ? new Set(d.selectedRowIds) : null;
  const targetRows = selectedIdSet ? allRows.filter((r) => selectedIdSet.has(r.rowId)) : allRows;

  // Query ONLY incoming external_product_ids in exact workspace + platform + account scope
  const incomingExtIds = targetRows
    .map((r) => r.externalProductId)
    .filter((id): id is string => Boolean(id && id.trim()));

  const existingLookup = await loadExistingCatalogRecordsForIds(db, {
    workspaceId: auth.session.workspaceId,
    platform: d.platform,
    accountId,
    externalProductIds: incomingExtIds,
  });

  const evaluation = evaluateImportDraftRows({
    rows: targetRows,
    targetPlatform: d.platform,
    existingRecords: existingLookup.existingRecords,
    demoProductIds: existingLookup.demoProductIds,
    parseIssuesByRowId,
  });

  // Group evaluated rows by externalProductId while collecting non-committable rows cleanly
  const errors: BatchErrorSummaryPayload["errors"] = [];
  let skippedIdentical = 0;
  let failedRows = 0;

  const committableByExtId = new Map<string, EvaluatedImportRow[]>();

  for (const er of evaluation.rows) {
    if (er.status === "identical") {
      const existingProd = er.row.externalProductId
        ? existingLookup.existingProductsByExtId.get(er.row.externalProductId)
        : undefined;
      const hasNewImage = Boolean(
        er.row.imageMediaId && er.row.imageMediaId !== (existingProd?.image_media_id ?? null)
      );
      if (!hasNewImage) {
        skippedIdentical++;
        continue;
      }
    }
    if (er.status === "in_file_duplicate") {
      skippedIdentical++;
      continue;
    }
    if (er.status === "invalid") {
      failedRows++;
      errors.push({
        rowId: er.row.rowId,
        lineNumber: er.row.lineNumber,
        externalProductId: er.row.externalProductId,
        skuId: er.row.skuId,
        reasonTh: er.reasonTh,
      });
      continue;
    }
    if (er.status === "conflict") {
      // Allow explicit resolution for shop_id conflict or product-level-only update
      const shopConflictChoice = er.row.conflicts.find((c) => c.field === "shopId")?.chosen;
      const isShopConflict = er.issues.some((i) => i.field === "shop_id");
      const isMultiSkuConflict = er.issues.some((i) => i.field === "sku_id");

      if (isMultiSkuConflict && d.mode === "update_product_level_only") {
        // Proceed with product-level fields ONLY (never touches any SKU variant!)
      } else if (isShopConflict && shopConflictChoice) {
        // User explicitly resolved shopId conflict
      } else {
        failedRows++;
        errors.push({
          rowId: er.row.rowId,
          lineNumber: er.row.lineNumber,
          externalProductId: er.row.externalProductId,
          skuId: er.row.skuId,
          reasonTh: er.reasonTh,
        });
        continue;
      }
    }

    const extId = er.row.externalProductId!;
    const list = committableByExtId.get(extId) ?? [];
    list.push(er);
    committableByExtId.set(extId, list);
  }

  // Verify every incoming imageMediaId belongs to auth.session.workspaceId in product_images
  const incomingImageIds = Array.from(
    new Set(
      Array.from(committableByExtId.values())
        .flat()
        .map((g) => g.row.imageMediaId)
        .filter((imgId): imgId is string => Boolean(imgId && imgId.trim()))
    )
  );
  const verifiedImages = new Map<string, { id: string; rights_type: string }>();
  let imageLookupRowsRead = 0;

  for (let i = 0; i < incomingImageIds.length; i += IMAGE_LOOKUP_CHUNK_SIZE) {
    const chunk = incomingImageIds.slice(i, i + IMAGE_LOOKUP_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");
    const imgRows = await db.all<{ id: string; workspace_id: string; rights_type: string }>(
      `SELECT id, workspace_id, rights_type FROM product_images WHERE id IN (${placeholders})`,
      ...chunk
    );
    imageLookupRowsRead += Math.max(imgRows.length, 1);
    for (const imgRow of imgRows) {
      const imgForbidden = assertWorkspaceOwnership(auth.session, imgRow.workspace_id);
      if (imgForbidden) return imgForbidden;
      verifiedImages.set(imgRow.id, { id: imgRow.id, rights_type: imgRow.rights_type });
    }
  }

  const stmts: DbStatement[] = [];
  let insertedProducts = 0;
  let updatedProducts = 0;
  let insertedVariants = 0;
  let updatedVariants = 0;
  const importedProductPks: string[] = [];
  const productPksNeedingRecompute = new Set<string>();

  if (d.chunkIndex === 0) {
    stmts.push({
      sql: `INSERT INTO consent_records (id, workspace_id, user_id, consent_type, granted, scope_detail, granted_at)
            VALUES (?, ?, ?, 'csv_rights_attestation', 1, ?, ?)`,
      params: [
        `con_${randomToken(8)}`,
        auth.session.workspaceId,
        auth.session.userId,
        `Manual import (${d.importMethod ?? defaultMethod}) for ${d.platform}/${accountId} batch=${effectiveBatchId} rev=${effectiveRevisionHash}`,
        commitTs,
      ],
    });
  }

  const distinctMethods = new Set<string>();

  for (const [extId, group] of committableByExtId.entries()) {
    const existingProduct: ExistingProductDbRow | undefined =
      existingLookup.existingProductsByExtId.get(extId);
    const productPk = existingProduct
      ? existingProduct.id
      : buildAccountScopedManualProductPk(auth.session.workspaceId, d.platform, accountId, extId);

    const firstRow = group[0].row;
    const rowObservedAt = parseSafeObservedAt(firstRow.observedAt || batchObservedAt);
    const rowDataAsOf = getBangkokDateString(new Date(rowObservedAt));
    const groupMethods = Array.from(new Set(group.map((g) => g.row.importMethod)));
    for (const m of groupMethods) distinctMethods.add(m);
    const productImportMethod =
      groupMethods.length === 1 ? groupMethods[0] : "mixed";

    // Merge product-level fields across rows in the group (blank never overwrites!)
    const pickNonEmptyStr = <K extends keyof ImportDraftRow>(
      key: K,
      existingVal: string | null | undefined,
      fallback: string
    ): string => {
      for (const item of group) {
        const v = item.row[key];
        if (typeof v === "string" && v.trim()) return v.trim();
      }
      return existingVal && existingVal.trim() ? existingVal : fallback;
    };

    const pickNullableStr = <K extends keyof ImportDraftRow>(
      key: K,
      existingVal: string | null | undefined
    ): string | null => {
      for (const item of group) {
        const v = item.row[key];
        if (typeof v === "string" && v.trim()) return v.trim();
      }
      return existingVal ?? null;
    };

    const pickNullableNum = <K extends keyof ImportDraftRow>(
      key: K,
      existingVal: number | null | undefined
    ): number | null => {
      for (const item of group) {
        const v = item.row[key];
        if (typeof v === "number" && Number.isFinite(v)) return v;
      }
      return existingVal ?? null;
    };

    // Respect explicit shopId conflict choice if present
    const shopConflictChoice = firstRow.conflicts.find((c) => c.field === "shopId")?.chosen;
    const finalShopId =
      existingProduct && shopConflictChoice === "existing"
        ? existingProduct.shop_id
        : pickNonEmptyStr("shopId", existingProduct?.shop_id, "UNKNOWN-SHOP");
    const finalShopName = pickNonEmptyStr("shopName", existingProduct?.shop_name, "ร้านไม่ระบุชื่อ");
    const finalTitle = pickNonEmptyStr("title", existingProduct?.title, extId);
    const finalCategory = pickNonEmptyStr("category", existingProduct?.category_l1, "ทั่วไป");
    const finalSourceUrl = pickNullableStr("sourceUrl", existingProduct?.source_url);
    const finalAffiliateUrl = pickNullableStr("affiliateUrl", existingProduct?.affiliate_url);
    const finalSalesCountText = pickNullableStr("salesCountText", existingProduct?.sales_count_text);
    const finalDemoShotIdea = pickNullableStr("demoShotIdea", existingProduct?.demo_shot_idea);
    const finalRating = pickNullableNum("rating", existingProduct?.rating);
    const finalReviewCount = pickNullableNum("reviewCount", existingProduct?.review_count);

    // Pick first verified incoming imageMediaId in group; NEVER overwrite existing image_media_id when incoming is null/blank!
    let verifiedIncomingImageId: string | null = null;
    for (const item of group) {
      const candidateImg = item.row.imageMediaId?.trim() || null;
      if (candidateImg && verifiedImages.has(candidateImg)) {
        verifiedIncomingImageId = candidateImg;
        break;
      }
    }
    const finalImageMediaId = verifiedIncomingImageId ?? existingProduct?.image_media_id ?? null;
    const finalImageRightsNote = verifiedIncomingImageId
      ? existingProduct?.image_rights_note ||
        IMAGE_RIGHTS_NOTES_TH[verifiedImages.get(verifiedIncomingImageId)?.rights_type ?? "user_cropped"] ||
        IMAGE_RIGHTS_NOTES_TH.user_cropped
      : existingProduct?.image_rights_note ?? null;

    const mergedProv = mergeJsonProvenance(
      existingProduct?.provenance_json ?? null,
      firstRow.provenance
    );

    const existingVarMap: Map<string, ExistingVariantDbRow> =
      existingLookup.existingVariantsByProductPk.get(productPk) ?? new Map();

    // Pre-compute summary for brand-new products directly (avoids N extra DB round-trips on 10k inserts!)
    const brandNewSummary = !existingProduct
      ? computeProductSummaryFromVariants(
          group.map((g) => ({
            listPriceSatang: g.row.listPriceSatang,
            eligibleBaseSatang: g.row.eligibleBaseSatang,
            commissionBps: g.row.commissionBps,
            capPolicy: g.row.capPolicy,
            capSatang: g.row.capSatang,
            stock: g.row.stock,
            canAttach: g.row.canAttach,
          })),
          productPk
        )
      : null;

    if (!existingProduct) {
      stmts.push({
        sql: `INSERT INTO products (
          id, workspace_id, platform, account_id, source, market, external_product_id,
          shop_id, shop_name, title, category_l1, image_rights, product_url,
          rating, review_count,
          min_price_satang, max_price_satang, max_commission_bps,
          min_commission_satang, max_commission_satang, max_est_commission_satang,
          total_stock, attach_status, demo_shot_idea, currency,
          observed_at, data_as_of, created_at, updated_at,
          import_method, source_url, affiliate_url, provenance_json, sales_count_text,
          image_media_id, image_rights_note
        ) VALUES (?, ?, ?, ?, 'MANUAL_IMPORT', 'TH', ?, ?, ?, ?, ?, 'display_only', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          productPk,
          auth.session.workspaceId,
          d.platform,
          accountId,
          extId,
          finalShopId,
          finalShopName,
          finalTitle,
          finalCategory,
          finalSourceUrl,
          finalRating,
          finalReviewCount,
          brandNewSummary!.minPriceSatang,
          brandNewSummary!.maxPriceSatang,
          brandNewSummary!.maxCommissionBps,
          brandNewSummary!.minCommissionSatang,
          brandNewSummary!.maxCommissionSatang,
          brandNewSummary!.maxEstCommissionSatang,
          brandNewSummary!.totalStock,
          brandNewSummary!.attachStatus,
          finalDemoShotIdea,
          firstRow.currency || "THB",
          rowObservedAt,
          rowDataAsOf,
          commitTs,
          commitTs,
          productImportMethod,
          finalSourceUrl,
          finalAffiliateUrl,
          mergedProv,
          finalSalesCountText,
          finalImageMediaId,
          finalImageRightsNote,
        ],
      });
      insertedProducts++;
    } else {
      // Preserve existing product PK — NEVER use REPLACE!
      stmts.push({
        sql: `UPDATE products SET
          shop_id = ?,
          shop_name = ?,
          title = ?,
          category_l1 = ?,
          product_url = COALESCE(?, product_url),
          rating = ?,
          review_count = ?,
          demo_shot_idea = ?,
          observed_at = ?,
          data_as_of = ?,
          updated_at = ?,
          import_method = COALESCE(?, import_method),
          source_url = ?,
          affiliate_url = ?,
          provenance_json = ?,
          sales_count_text = ?,
          image_media_id = ?,
          image_rights_note = ?,
          version = version + 1
        WHERE id = ? AND workspace_id = ?`,
        params: [
          finalShopId,
          finalShopName,
          finalTitle,
          finalCategory,
          finalSourceUrl,
          finalRating,
          finalReviewCount,
          finalDemoShotIdea,
          rowObservedAt,
          rowDataAsOf,
          commitTs,
          productImportMethod,
          finalSourceUrl,
          finalAffiliateUrl,
          mergedProv,
          finalSalesCountText,
          finalImageMediaId,
          finalImageRightsNote,
          productPk,
          auth.session.workspaceId,
        ],
      });
      updatedProducts++;
      productPksNeedingRecompute.add(productPk);
    }

    if (verifiedIncomingImageId) {
      stmts.push({
        sql: `UPDATE product_images SET product_pk = ? WHERE id = ? AND workspace_id = ?`,
        params: [productPk, verifiedIncomingImageId, auth.session.workspaceId],
      });
    }

    importedProductPks.push(productPk);

    // Track price/commission changes to flag creative_projects.price_changed_notice WITHOUT editing locked scripts
    const productPriceChanges: string[] = [];

    for (const item of group) {
      const r = item.row;
      const isMultiSkuProductLevelOnly =
        item.status === "conflict" &&
        item.issues.some((i) => i.field === "sku_id") &&
        d.mode === "update_product_level_only";

      // When updating product-level only on a multi-SKU product, DO NOT touch or pick any SKU!
      if (isMultiSkuProductLevelOnly) {
        continue;
      }

      const isProductLevel = r.skuId === null;
      const dbSkuId = isProductLevel ? IMPORT_PRODUCT_LEVEL_SKU_SENTINEL : r.skuId!;
      const itemObservedAt = parseSafeObservedAt(r.observedAt || batchObservedAt);
      const itemDataAsOf = getBangkokDateString(new Date(itemObservedAt));

      let existingVar = existingVarMap.get(dbSkuId);
      if (!existingVar && isProductLevel && existingVarMap.size === 1) {
        const onlyExisting = Array.from(existingVarMap.values())[0];
        if (onlyExisting.is_product_level === 1 || onlyExisting.sku_id === IMPORT_PRODUCT_LEVEL_SKU_SENTINEL) {
          existingVar = onlyExisting;
        }
      }

      if (!existingVar) {
        const variantPk = `var_${productPk}_${dbSkuId}`;
        const variantName =
          r.variantName || (isProductLevel ? "ระดับสินค้า (ยังไม่ระบุรุ่น)" : dbSkuId);
        stmts.push({
          sql: `INSERT INTO variants (
            id, workspace_id, product_pk, platform, account_id, source, sku_id, variant_name,
            currency, list_price_satang, eligible_base_satang, commission_bps, cap_policy,
            cap_satang, stock, can_attach, is_auction_only, observed_at, data_as_of,
            provenance_json, is_product_level
          ) VALUES (?, ?, ?, ?, ?, 'MANUAL_IMPORT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
          params: [
            variantPk,
            auth.session.workspaceId,
            productPk,
            d.platform,
            accountId,
            dbSkuId,
            variantName,
            r.currency || "THB",
            r.listPriceSatang,
            r.eligibleBaseSatang,
            r.commissionBps,
            r.capPolicy,
            r.capPolicy === "capped" ? r.capSatang : null,
            r.stock,
            r.canAttach,
            itemObservedAt,
            itemDataAsOf,
            JSON.stringify(r.provenance ?? {}),
            isProductLevel ? 1 : 0,
          ],
        });
        insertedVariants++;
        if (existingProduct) {
          productPksNeedingRecompute.add(productPk);
        }
      } else {
        // Targeted UPDATE preserving existing variant PK — blank never overwrites, explicit 0 DOES update!
        const nextVariantName = r.variantName ? r.variantName : existingVar.variant_name;
        const nextListPrice =
          r.listPriceSatang !== null ? r.listPriceSatang : existingVar.list_price_satang;
        const nextEligibleBase =
          r.eligibleBaseSatang !== null ? r.eligibleBaseSatang : existingVar.eligible_base_satang;
        const nextCommBps =
          r.commissionBps !== null ? r.commissionBps : existingVar.commission_bps;
        const nextCapPolicy: CapPolicy =
          r.capPolicy !== "unknown" ? r.capPolicy : existingVar.cap_policy;
        const nextCapSatang =
          nextCapPolicy === "none"
            ? null
            : r.capPolicy === "capped" && r.capSatang !== null
              ? r.capSatang
              : existingVar.cap_satang;
        const nextStock = r.stock !== null ? r.stock : existingVar.stock;
        const nextCanAttach =
          r.canAttach !== "unknown" ? r.canAttach : existingVar.can_attach;
        const nextVarProv = mergeJsonProvenance(existingVar.provenance_json, r.provenance);

        // Record every changed tracked field into product_price_history
        const trackedDiffs: Array<{ field: string; oldVal: unknown; newVal: unknown }> = [
          { field: "list_price_satang", oldVal: existingVar.list_price_satang, newVal: nextListPrice },
          { field: "eligible_base_satang", oldVal: existingVar.eligible_base_satang, newVal: nextEligibleBase },
          { field: "commission_bps", oldVal: existingVar.commission_bps, newVal: nextCommBps },
          { field: "cap_policy", oldVal: existingVar.cap_policy, newVal: nextCapPolicy },
          { field: "cap_satang", oldVal: existingVar.cap_satang, newVal: nextCapSatang },
          { field: "stock", oldVal: existingVar.stock, newVal: nextStock },
          { field: "can_attach", oldVal: existingVar.can_attach, newVal: nextCanAttach },
        ];

        let anyFieldChanged = nextVariantName !== existingVar.variant_name;
        for (const td of trackedDiffs) {
          if (td.oldVal !== td.newVal) {
            anyFieldChanged = true;
            stmts.push({
              sql: `INSERT INTO product_price_history (
                id, workspace_id, product_pk, variant_pk, batch_id, field_name,
                old_value, new_value, import_method, observed_at, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              params: [
                `pph_${randomToken(8)}`,
                auth.session.workspaceId,
                productPk,
                existingVar.id,
                effectiveBatchId,
                td.field,
                td.oldVal === null || td.oldVal === undefined ? null : String(td.oldVal),
                td.newVal === null || td.newVal === undefined ? null : String(td.newVal),
                r.importMethod,
                itemObservedAt,
                commitTs,
              ],
            });

            if (
              td.field === "list_price_satang" ||
              td.field === "eligible_base_satang" ||
              td.field === "commission_bps" ||
              td.field === "cap_policy" ||
              td.field === "cap_satang"
            ) {
              const skuLabel = existingVar.is_product_level ? "ระดับสินค้า" : existingVar.sku_id;
              productPriceChanges.push(
                `${skuLabel}: ${td.field} (${td.oldVal ?? "—"} → ${td.newVal ?? "—"})`
              );
            }
          }
        }

        if (anyFieldChanged) {
          stmts.push({
            sql: `UPDATE variants SET
              variant_name = ?,
              list_price_satang = ?,
              eligible_base_satang = ?,
              commission_bps = ?,
              cap_policy = ?,
              cap_satang = ?,
              stock = ?,
              can_attach = ?,
              observed_at = ?,
              data_as_of = ?,
              provenance_json = ?,
              version = version + 1
            WHERE id = ? AND workspace_id = ?`,
            params: [
              nextVariantName,
              nextListPrice,
              nextEligibleBase,
              nextCommBps,
              nextCapPolicy,
              nextCapSatang,
              nextStock,
              nextCanAttach,
              itemObservedAt,
              itemDataAsOf,
              nextVarProv,
              existingVar.id,
              auth.session.workspaceId,
            ],
          });
          updatedVariants++;
          productPksNeedingRecompute.add(productPk);
        }
      }
    }

    // Notify existing creative_projects ONLY when price/rate changed (NEVER touches locked shots/scripts!)
    if (existingProduct && productPriceChanges.length > 0) {
      const notice = `พบข้อมูลราคา/ค่าคอมฯ เปลี่ยนจากการนำเข้า (${dataAsOf}): ${productPriceChanges.slice(0, 3).join(", ")}`;
      stmts.push({
        sql: `UPDATE creative_projects
              SET price_stale_flag = 1,
                  price_changed_notice = ?,
                  stale_diff_json = ?,
                  updated_at = ?
              WHERE workspace_id = ? AND product_pk = ?`,
        params: [
          notice,
          JSON.stringify({ changedAt: commitTs, batchId: effectiveBatchId, changes: productPriceChanges }),
          commitTs,
          auth.session.workspaceId,
          productPk,
        ],
      });
    }
  }

  // Upsert import_batches tracking committed chunks and cumulative totals
  const isFinalChunk = d.chunkIndex + 1 >= d.totalChunks;
  const prevMeta = existingBatch
    ? parseBatchSummaryJson(existingBatch.error_summary_json)
    : { committedChunks: [], errors: [] };
  const nextCommittedChunks = Array.from(new Set([...prevMeta.committedChunks, d.chunkIndex])).sort(
    (a, b) => a - b
  );
  const nextErrors = [...prevMeta.errors, ...errors].slice(0, 200);
  const batchStatus = isFinalChunk ? (failedRows > 0 && importedProductPks.length === 0 ? "failed" : "committed") : "partial";
  const batchImportMethod =
    d.importMethod || (distinctMethods.size === 1 ? Array.from(distinctMethods)[0] : defaultMethod);

  if (!existingBatch) {
    stmts.push({
      sql: `INSERT INTO import_batches (
        id, workspace_id, account_id, platform, import_method, file_name, revision_hash,
        total_rows, added_products, updated_products, added_skus, updated_skus,
        skipped_identical, failed_rows, status, error_summary_json, observed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        effectiveBatchId,
        auth.session.workspaceId,
        accountId,
        d.platform,
        batchImportMethod,
        d.fileName ?? null,
        effectiveRevisionHash,
        targetRows.length,
        insertedProducts,
        updatedProducts,
        insertedVariants,
        updatedVariants,
        skippedIdentical,
        failedRows,
        batchStatus,
        JSON.stringify({ committedChunks: nextCommittedChunks, errors: nextErrors }),
        batchObservedAt,
        commitTs,
      ],
    });
  } else {
    stmts.push({
      sql: `UPDATE import_batches SET
        total_rows = total_rows + ?,
        added_products = added_products + ?,
        updated_products = updated_products + ?,
        added_skus = added_skus + ?,
        updated_skus = updated_skus + ?,
        skipped_identical = skipped_identical + ?,
        failed_rows = failed_rows + ?,
        status = ?,
        error_summary_json = ?
      WHERE id = ? AND workspace_id = ?`,
      params: [
        targetRows.length,
        insertedProducts,
        updatedProducts,
        insertedVariants,
        updatedVariants,
        skippedIdentical,
        failedRows,
        batchStatus,
        JSON.stringify({ committedChunks: nextCommittedChunks, errors: nextErrors }),
        effectiveBatchId,
        auth.session.workspaceId,
      ],
    });
  }

  await runInTransaction(db, stmts);

  // Recompute product-level summaries across ALL variants (including untouched SKUs — T06 & T08!)
  for (const productPk of productPksNeedingRecompute) {
    await recomputeProductSummaryFromVariants(db, productPk);
  }

  await recordUsage(auth.session.workspaceId, {
    rowsRead: existingLookup.rowsRead + imageLookupRowsRead,
    rowsWritten: stmts.length + productPksNeedingRecompute.size,
  });

  if (isFinalChunk) {
    await writeAuditEvent({
      id: `aud_${randomToken(8)}`,
      workspaceId: auth.session.workspaceId,
      actorUserId: auth.session.userId,
      action: "imports.commit",
      resourceType: "import_batch",
      resourceId: effectiveBatchId,
      platform: d.platform,
      summaryTh: `นำเข้าข้อมูล (${batchImportMethod}) ${d.platform}/${accountId}: เพิ่มสินค้า ${insertedProducts}, อัปเดตสินค้า ${updatedProducts}, เพิ่ม SKU ${insertedVariants}, อัปเดต SKU ${updatedVariants}, ข้ามเหมือนเดิม ${skippedIdentical}, ผิดพลาด ${failedRows}`,
      metadata: {
        batchId: effectiveBatchId,
        revisionHash: effectiveRevisionHash,
        chunkIndex: d.chunkIndex,
        totalChunks: d.totalChunks,
      },
    });
  }

  return NextResponse.json({
    ok: true,
    deduplicated: false,
    source: "MANUAL_IMPORT",
    accountId,
    batchId: effectiveBatchId,
    revisionHash: effectiveRevisionHash,
    chunkIndex: d.chunkIndex,
    totalChunks: d.totalChunks,
    insertedProducts,
    updatedProducts,
    insertedVariants,
    updatedVariants,
    // Alias keys matching UI AddProductModal onCommitted contract (#36)
    addedProducts: insertedProducts,
    addedSkus: insertedVariants,
    updatedSkus: updatedVariants,
    // Legacy compatibility keys
    productsCommitted: insertedProducts + updatedProducts,
    variantsCommitted: insertedVariants + updatedVariants,
    skippedIdentical,
    duplicateSkipped: skippedIdentical,
    failedRows,
    importedProductPks,
    errors,
    issues: evaluation.issues,
    messageTh: `บันทึกสำเร็จ: เพิ่มสินค้า ${insertedProducts}, อัปเดตสินค้า ${updatedProducts}, เพิ่ม SKU ${insertedVariants}, อัปเดต SKU ${updatedVariants} (ข้ามเหมือนเดิม ${skippedIdentical}, ผิดพลาด ${failedRows})`,
  });
}
