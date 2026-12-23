import React from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { ProductDetailView } from "@/components/products/product-detail-view";

export default async function PlatformProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ platform: string; id: string }>;
  searchParams: Promise<{ variantId?: string; skuId?: string }>;
}) {
  const { platform, id } = await params;
  const sp = await searchParams;
  if (!isValidPlatform(platform)) {
    notFound();
  }

  return (
    <AppShell platform={platform}>
      <ProductDetailView
        platform={platform}
        productId={id}
        initialVariantId={sp.variantId ?? null}
        initialSkuId={sp.skuId ?? null}
      />
    </AppShell>
  );
}
