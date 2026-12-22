import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, recordUsage } from "@/server/db/client";
import { previewCsvImport } from "@/lib/domain/csv-import";

const previewSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  accountId: z.string().min(1).optional(),
  rawCsv: z.string().min(1).max(5 * 1024 * 1024),
  mapping: z.record(z.string(), z.string()).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = previewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "ไฟล์ CSV ว่างหรือใหญ่เกิน 5 MB" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const existingRows = await db.all<{ external_product_id: string; sku_id: string }>(
    `SELECT p.external_product_id, v.sku_id
     FROM products p
     JOIN variants v ON v.product_pk = p.id
     WHERE p.workspace_id = ? AND p.platform = ? AND p.source = 'MANUAL_IMPORT'`,
    auth.session.workspaceId,
    parsed.data.platform
  );

  const existingKeys = new Set(existingRows.map((r) => `${r.external_product_id}::${r.sku_id}`));
  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(existingRows.length, 1) });

  const preview = previewCsvImport({
    rawCsv: parsed.data.rawCsv,
    targetPlatform: parsed.data.platform,
    mapping: parsed.data.mapping,
    existingKeys,
  });

  return NextResponse.json({
    ...preview,
    sourceLabelTh: "ไฟล์ของฉัน (MANUAL_IMPORT — จะไม่ถูกผสมเป็นข้อมูล API จริง)",
  });
}
