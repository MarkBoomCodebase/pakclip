import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";
import {
  evaluateImportDraftRows,
  type CsvValidationIssue,
} from "@/lib/domain/csv-import";
import {
  computeDraftRevision,
  type ImportDraftRow,
  type ImportMethod,
} from "@/lib/domain/import-draft";
import {
  buildDraftRowsFromRawTabular,
  loadExistingCatalogRecordsForIds,
  resolveImportAccountId,
  sanitizeIncomingDraftRow,
} from "@/app/api/imports/_import-helpers";

const previewSchema = z
  .object({
    platform: z.enum(["tiktok_shop", "shopee"]),
    accountId: z.string().min(1).max(120).optional(),
    rawCsv: z.string().min(1).max(5 * 1024 * 1024).optional(),
    mapping: z.record(z.string(), z.string()).optional(),
    commissionUnitMode: z.enum(["percent", "ratio"]).optional(),
    headerRowIndex: z.number().int().min(0).max(100).optional(),
    sheetName: z.string().max(120).optional(),
    importMethod: z.enum(["file", "screenshot", "link", "manual"]).optional(),
    fileName: z.string().max(255).nullable().optional(),
    draftRows: z.array(z.record(z.string(), z.unknown())).max(15_000).optional(),
  })
  .refine((d) => Boolean(d.rawCsv) || Boolean(d.draftRows && d.draftRows.length > 0), {
    message: "กรุณาระบุข้อมูล rawCsv หรือ draftRows อย่างน้อย 1 รายการ",
  });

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

  const parsed = previewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "VALIDATION_ERROR",
        messageTh:
          parsed.error.issues[0]?.message || "ไฟล์ข้อมูลว่าง ใหญ่เกิน 5 MB หรือข้อมูลไม่ถูกต้อง",
      },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = await getDb();
  const accountId = await resolveImportAccountId(auth.session.workspaceId, d.platform, d.accountId);
  const unitMode = d.commissionUnitMode ?? "percent";
  const headerRowIndex = d.headerRowIndex ?? 0;
  const defaultMethod: ImportMethod = d.importMethod ?? "file";

  let headers: string[] = [];
  let rows: ImportDraftRow[] = [];
  let parseIssuesByRowId: Record<string, CsvValidationIssue[]> = {};
  let autoWarnings: string[] = [];

  if (d.draftRows && d.draftRows.length > 0) {
    rows = d.draftRows.map((raw, idx) =>
      sanitizeIncomingDraftRow(raw, d.platform, idx, defaultMethod)
    );
  } else if (d.rawCsv) {
    const built = buildDraftRowsFromRawTabular({
      rawCsv: d.rawCsv,
      targetPlatform: d.platform,
      mapping: d.mapping,
      commissionUnitMode: unitMode,
      headerRowIndex,
      importMethod: defaultMethod,
    });
    headers = built.headers;
    rows = built.rows;
    parseIssuesByRowId = built.parseIssuesByRowId;
    autoWarnings = built.autoWarnings;
  }

  const incomingExtIds = rows
    .map((r) => r.externalProductId)
    .filter((id): id is string => Boolean(id && id.trim()));

  const existingLookup = await loadExistingCatalogRecordsForIds(db, {
    workspaceId: auth.session.workspaceId,
    platform: d.platform,
    accountId,
    externalProductIds: incomingExtIds,
  });

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(existingLookup.rowsRead, 1) });

  const evaluation = evaluateImportDraftRows({
    rows,
    targetPlatform: d.platform,
    existingRecords: existingLookup.existingRecords,
    demoProductIds: existingLookup.demoProductIds,
    parseIssuesByRowId,
  });

  const revisionHash = computeDraftRevision(rows, {
    platform: d.platform,
    accountId,
    unitMode,
    sheetName: d.sheetName ?? "",
    headerRowIndex,
  });

  // Backwards-compatible legacy arrays alongside the upgraded evaluated rows
  const validRows = evaluation.rows
    .filter((er) => er.status === "new" || er.status === "update")
    .map((er) => ({
      lineNumber: er.row.lineNumber ?? 1,
      externalProductId: er.row.externalProductId ?? "",
      shopId: er.row.shopId ?? "UNKNOWN-SHOP",
      shopName: er.row.shopName ?? "ร้านไม่ระบุชื่อ",
      title: er.row.title ?? "",
      category: er.row.category ?? "ทั่วไป",
      skuId: er.row.skuId ?? "",
      variantName: er.row.variantName ?? (er.row.isProductLevel ? "ระดับสินค้า" : "มาตรฐาน"),
      currency: er.row.currency || "THB",
      listPriceSatang: er.row.listPriceSatang,
      eligibleBaseSatang: er.row.eligibleBaseSatang,
      commissionBps: er.row.commissionBps,
      capPolicy: er.row.capPolicy,
      capSatang: er.row.capSatang,
      stock: er.row.stock,
      canAttach: er.row.canAttach,
      demoShotIdea: er.row.demoShotIdea,
      rowPlatform: er.row.platform,
      rowSource: "MANUAL_IMPORT",
    }));

  const duplicateRows = evaluation.rows
    .filter((er) => er.status === "in_file_duplicate" || er.status === "identical")
    .map((er) => ({
      lineNumber: er.row.lineNumber ?? 1,
      externalProductId: er.row.externalProductId ?? "",
      skuId: er.row.skuId ?? "",
      reasonTh: er.reasonTh,
    }));

  return NextResponse.json({
    ok: true,
    revisionHash,
    accountId,
    platform: d.platform,
    fileName: d.fileName ?? null,
    headers,
    totalRows: evaluation.summary.total,
    summary: {
      total: evaluation.summary.total,
      newCount: evaluation.summary.newCount,
      updateCount: evaluation.summary.updateCount,
      identicalCount: evaluation.summary.identicalCount,
      conflictCount: evaluation.summary.conflictCount,
      duplicateInFileCount: evaluation.summary.inFileDuplicateCount,
      inFileDuplicateCount: evaluation.summary.inFileDuplicateCount,
      invalidCount: evaluation.summary.invalidCount,
      commitEligibleCount: evaluation.summary.commitEligibleCount,
      demoCollisionCount: evaluation.summary.demoCollisionCount,
    },
    rows: evaluation.rows,
    validRows,
    duplicateRows,
    issues: evaluation.issues,
    warnings: autoWarnings,
    sourceLabelTh: "สินค้าของฉัน (MANUAL_IMPORT — ข้อมูลจากผู้ใช้บนเครื่อง ไม่ใช่ API สด)",
  });
}
