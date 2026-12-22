import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { resolveProductInput } from "@/lib/domain/url-resolver";
import { getDb, recordUsage } from "@/server/db/client";

const resolveSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  input: z.string().max(1000),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const body = await request.json();
  const parsed = resolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", messageTh: "กรุณาระบุลิงก์หรือรหัสสินค้า" },
      { status: 400 }
    );
  }

  const resolved = resolveProductInput(parsed.data.input, parsed.data.platform);
  if (!resolved.ok || !resolved.productId) {
    return NextResponse.json(
      {
        ok: false,
        kind: resolved.kind,
        detectedPlatform: resolved.detectedPlatform,
        messageTh: resolved.messageTh,
        remediationTh: resolved.remediationTh,
      },
      { status: 200 }
    );
  }

  const db = await getDb();
  const product = await db.get<{
    id: string;
    external_product_id: string;
    title: string;
    shop_name: string;
    source: string;
    platform: string;
  }>(
    `SELECT id, external_product_id, title, shop_name, source, platform
     FROM products
     WHERE workspace_id = ? AND platform = ? AND external_product_id = ?
     LIMIT 1`,
    auth.session.workspaceId,
    parsed.data.platform,
    resolved.productId
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: 1 });

  if (!product) {
    return NextResponse.json(
      {
        ok: false,
        kind: "not_found_in_scope",
        productId: resolved.productId,
        messageTh: `แยกรหัสสินค้า ${resolved.productId} ได้สำเร็จ แต่ไม่พบในบัญชีหรือรายการที่มีสิทธิ์ปัจจุบัน (ระบบจะไม่สร้างสินค้าปลอมขึ้นเอง)`,
        remediationTh:
          "เชื่อมต่อ API บัญชีที่มีสิทธิ์ค้นหารหัสนี้ หรือนำเข้าไฟล์ CSV ที่มีสิทธิ์เพื่อเพิ่มรายการสินค้า",
      },
      { status: 200 }
    );
  }

  return NextResponse.json({
    ok: true,
    kind: "product_id",
    productId: product.external_product_id,
    productPk: product.id,
    title: product.title,
    shopName: product.shop_name,
    source: product.source,
    platform: product.platform,
    messageTh: `พบสินค้า "${product.title}" (${product.external_product_id})`,
  });
}
