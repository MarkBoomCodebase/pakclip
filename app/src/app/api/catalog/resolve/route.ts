import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { resolveProductInput } from "@/lib/domain/url-resolver";
import { getDb, recordUsage } from "@/server/db/client";

const resolveSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  input: z.string().max(1500),
  accountId: z.string().max(120).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลคำขอไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = resolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "กรุณาระบุลิงก์หรือรหัสสินค้า" },
      { status: 400 }
    );
  }

  const { platform, input, accountId } = parsed.data;
  // Strictly offline local allowlist parse — ZERO outbound HTTP requests or redirects!
  const resolved = resolveProductInput(input, platform);
  if (!resolved.ok || !resolved.productId) {
    return NextResponse.json(
      {
        ok: false,
        kind: resolved.kind,
        productId: null,
        shopId: resolved.shopId ?? null,
        cleanProductUrl: resolved.cleanProductUrl ?? null,
        rawUrl: resolved.rawUrl ?? null,
        isAffiliateUrl: Boolean(resolved.isAffiliateUrl),
        isSafeExternalUrl: Boolean(resolved.isSafeExternalUrl),
        detectedPlatform: resolved.detectedPlatform ?? null,
        messageTh: resolved.messageTh,
        remediationTh: resolved.remediationTh ?? null,
        localMatches: [],
      },
      { status: 200 }
    );
  }

  const db = await getDb();
  const where: string[] = [
    "workspace_id = ?",
    "platform = ?",
    "external_product_id = ?",
  ];
  const args: unknown[] = [auth.session.workspaceId, platform, resolved.productId];
  if (accountId && accountId !== "all") {
    where.push("account_id = ?");
    args.push(accountId);
  }

  // Never LIMIT 1 across accounts/sources — fetch up to 10 local matches in scope
  const rows = await db.all<Record<string, unknown>>(
    `SELECT id, external_product_id, account_id, source, import_method, title, shop_name,
            observed_at, min_price_satang, max_price_satang, max_commission_bps
     FROM products
     WHERE ${where.join(" AND ")}
     ORDER BY updated_at DESC
     LIMIT 10`,
    ...args
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });

  const localMatches = rows.map((r) => ({
    productPk: String(r.id),
    externalProductId: String(r.external_product_id),
    accountId: String(r.account_id),
    source: String(r.source),
    importMethod: r.import_method ? String(r.import_method) : null,
    title: String(r.title),
    shopName: String(r.shop_name),
    observedAt: String(r.observed_at),
    minPriceSatang: r.min_price_satang === null ? null : Number(r.min_price_satang),
    maxPriceSatang: r.max_price_satang === null ? null : Number(r.max_price_satang),
    maxCommissionBps: r.max_commission_bps === null ? null : Number(r.max_commission_bps),
  }));

  if (localMatches.length === 0) {
    return NextResponse.json(
      {
        ok: true,
        foundInCatalog: false,
        kind: "not_found_in_scope",
        productId: resolved.productId,
        shopId: resolved.shopId ?? null,
        cleanProductUrl: resolved.cleanProductUrl ?? null,
        rawUrl: resolved.rawUrl ?? null,
        isAffiliateUrl: Boolean(resolved.isAffiliateUrl),
        isSafeExternalUrl: Boolean(resolved.isSafeExternalUrl),
        detectedPlatform: resolved.detectedPlatform ?? platform,
        messageTh: `แยกรหัสสินค้า ${resolved.productId} ได้สำเร็จ แต่ยังไม่พบในคลังของบัญชีปัจจุบัน (ระบบจะไม่ดึงข้อมูลจากภายนอกหรือสร้างสินค้าปลอม)`,
        remediationTh:
          "เพิ่มสินค้านี้เข้าร่างเพื่อกรอกรายละเอียด แนบรูปแคป หรือนำเข้าไฟล์ CSV/XLSX",
        localMatches: [],
      },
      { status: 200 }
    );
  }

  const exactSingle = localMatches.length === 1 ? localMatches[0] : null;

  return NextResponse.json({
    ok: true,
    foundInCatalog: true,
    kind: "product_id",
    productId: resolved.productId,
    shopId: resolved.shopId ?? null,
    cleanProductUrl: resolved.cleanProductUrl ?? null,
    rawUrl: resolved.rawUrl ?? null,
    isAffiliateUrl: Boolean(resolved.isAffiliateUrl),
    isSafeExternalUrl: Boolean(resolved.isSafeExternalUrl),
    detectedPlatform: resolved.detectedPlatform ?? platform,
    platform,
    ambiguous: localMatches.length > 1,
    productPk: exactSingle?.productPk ?? undefined,
    accountId: exactSingle?.accountId ?? undefined,
    title: exactSingle?.title ?? undefined,
    shopName: exactSingle?.shopName ?? undefined,
    source: exactSingle?.source ?? undefined,
    messageTh: exactSingle
      ? `พบสินค้า "${exactSingle.title}" (${exactSingle.externalProductId}) ในคลังปัจจุบัน`
      : `พบรหัสสินค้า ${resolved.productId} จำนวน ${localMatches.length} รายการในขอบเขตนี้ กรุณาเลือกรายการที่ต้องการ`,
    remediationTh: exactSingle ? null : "เลือกรายการที่ตรงกับบัญชีและแหล่งข้อมูลที่ต้องการเปิดหรือแก้ไข",
    localMatches,
  });
}
