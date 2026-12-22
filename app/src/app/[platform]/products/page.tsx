import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { ProductExplorer } from "@/components/products/product-explorer";

export default async function PlatformProductsPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform } = await params;
  if (!isValidPlatform(platform)) {
    notFound();
  }

  return (
    <AppShell platform={platform}>
      <Suspense fallback={<div className="p-6 text-sm text-[var(--pk-text-muted)]">กำลังโหลดหน้าค้นหาสินค้า...</div>}>
        <ProductExplorer platform={platform} />
      </Suspense>
    </AppShell>
  );
}
