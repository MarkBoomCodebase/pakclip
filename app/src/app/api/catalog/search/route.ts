import { NextResponse } from "next/server";
import { z } from "zod";
import { isValidPlatform } from "@/lib/config";
import { requireAuth } from "@/server/auth/session";
import { searchLocalCatalog } from "@/server/providers/catalog-query";

const searchSchema = z.object({
  platform: z.enum(["tiktok_shop", "shopee"]),
  accountId: z.string().max(120).optional(),
  defaultToActiveAccount: z.boolean().optional(),
  source: z.string().max(40).optional(),
  importMethod: z.string().max(40).optional(),
  query: z.string().max(200).optional(),
  skuQuery: z.string().max(120).optional(),
  category: z.string().max(100).optional(),
  minPriceBaht: z.number().nonnegative().optional(),
  maxPriceBaht: z.number().nonnegative().optional(),
  minCommissionPct: z.number().min(0).max(100).optional(),
  maxCommissionPct: z.number().min(0).max(100).optional(),
  minCommissionBaht: z.number().nonnegative().optional(),
  inStockOnly: z.boolean().optional(),
  attachableOnly: z.boolean().optional(),
  freeSampleOnly: z.boolean().optional(),
  preset: z.enum(["demo_3s", "faceless", "high_commission", "budget_500", "has_sample"]).optional(),
  sortBy: z
    .enum([
      "est_commission_desc",
      "commission_pct_desc",
      "price_asc",
      "price_desc",
      "video_sales_desc",
      "growth_desc",
      "updated_desc",
    ])
    .optional(),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = searchSchema.safeParse(body);
    if (!parsed.success || !isValidPlatform(parsed.data.platform)) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", messageTh: "พารามิเตอร์ค้นหาไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const result = await searchLocalCatalog({
      workspaceId: auth.session.workspaceId,
      platform: d.platform,
      accountId: d.accountId || undefined,
      defaultToActiveAccount: d.defaultToActiveAccount,
      source: d.source || undefined,
      importMethod: d.importMethod || undefined,
      query: d.query,
      skuQuery: d.skuQuery,
      category: d.category,
      minPriceSatang: d.minPriceBaht !== undefined ? Math.round(d.minPriceBaht * 100) : undefined,
      maxPriceSatang: d.maxPriceBaht !== undefined ? Math.round(d.maxPriceBaht * 100) : undefined,
      minCommissionBps:
        d.minCommissionPct !== undefined ? Math.round(d.minCommissionPct * 100) : undefined,
      maxCommissionBps:
        d.maxCommissionPct !== undefined ? Math.round(d.maxCommissionPct * 100) : undefined,
      minCommissionSatang:
        d.minCommissionBaht !== undefined ? Math.round(d.minCommissionBaht * 100) : undefined,
      inStockOnly: d.inStockOnly,
      attachableOnly: d.attachableOnly,
      freeSampleOnly: d.freeSampleOnly,
      preset: d.preset,
      sortBy: d.sortBy,
      cursor: d.cursor,
      limit: d.limit,
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "SEARCH_FAILED", messageTh: "ไม่สามารถค้นหาสินค้าได้ในขณะนี้" },
      { status: 500 }
    );
  }
}
