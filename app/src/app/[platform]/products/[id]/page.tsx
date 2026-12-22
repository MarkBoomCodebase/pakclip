import React from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { ProductDetailView } from "@/components/products/product-detail-view";

export default async function PlatformProductDetailPage({
  params,
}: {
  params: Promise<{ platform: string; id: string }>;
}) {
  const { platform, id } = await params;
  if (!isValidPlatform(platform)) {
    notFound();
  }

  return (
    <AppShell platform={platform}>
      <ProductDetailView platform={platform} productId={id} />
    </AppShell>
  );
}
