"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clock } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  assessProductReadiness,
  calculateCommissionAndBreakEven,
} from "@/lib/domain/commission";
import { CommissionCalculator } from "./detail/commission-calculator";
import { ProductIntelligenceTabs } from "./detail/product-intelligence-tabs";
import { ProductDecisionBanner, ProductSummaryCard } from "./detail/product-summary-card";
import {
  DEFAULT_CALCULATOR_DRAFT,
  buildCommissionInput,
  syncCalculatorDraftWithVariant,
  type CalculatorDraft,
  type ProductDetailData,
  type VariantRow,
} from "./detail/types";

export function ProductDetailView({
  platform,
  productId,
}: {
  platform: PlatformId;
  productId: string;
}) {
  const router = useRouter();
  const [data, setData] = useState<ProductDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorTh, setErrorTh] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [calcDraft, setCalcDraft] = useState<CalculatorDraft>(DEFAULT_CALCULATOR_DRAFT);
  const [creatingBrief, setCreatingBrief] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/catalog/products/${encodeURIComponent(productId)}?platform=${platform}`)
      .then(async (r) => {
        const json = (await r.json()) as ProductDetailData & { messageTh?: string };
        if (!r.ok) throw new Error(json.messageTh || "ไม่พบสินค้านี้");
        return json;
      })
      .then((json: ProductDetailData) => {
        if (!active) return;
        setData(json);
        const first = json.variants[0];
        if (first) {
          setSelectedVariantId(first.id);
          setCalcDraft((prev) => syncCalculatorDraftWithVariant(prev, first));
        }
      })
      .catch((err) => {
        if (active) setErrorTh((err as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [platform, productId]);

  const activeVariant = useMemo(
    () => data?.variants.find((v) => v.id === selectedVariantId) ?? data?.variants[0] ?? null,
    [data, selectedVariantId]
  );

  const calcResult = useMemo(
    () => calculateCommissionAndBreakEven(buildCommissionInput(calcDraft, activeVariant)),
    [activeVariant, calcDraft]
  );

  const readiness = useMemo(() => {
    if (!activeVariant || !data) return null;
    return assessProductReadiness({
      canAttach: activeVariant.canAttach,
      stock: activeVariant.stock,
      eligibleBaseSatang: activeVariant.eligibleBaseSatang,
      commissionBps: activeVariant.commissionBps,
      capPolicy: activeVariant.capPolicy,
      hasDemoIdea: Boolean(data.product.demoShotIdea),
      hasSample: data.savedEntry?.hasSample,
    });
  }, [activeVariant, data]);

  const handleSelectVariant = useCallback((variant: VariantRow) => {
    setSelectedVariantId(variant.id);
    setCalcDraft((prev) => syncCalculatorDraftWithVariant(prev, variant));
  }, []);

  const handlePatchCalcDraft = useCallback((patch: Partial<CalculatorDraft>) => {
    setCalcDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleStartBrief = useCallback(async () => {
    if (!data) return;
    setCreatingBrief(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          productPk: data.product.id,
          variantId: activeVariant?.id,
          skuId: activeVariant?.skuId,
          durationSec: 30,
          tone: "demo",
          budgetThb: Math.round(Number(calcDraft.fixedCostBaht) || 500),
        }),
      });
      const json = (await res.json()) as { studioUrl?: string };
      if (res.ok && json.studioUrl) {
        router.push(json.studioUrl);
      }
    } finally {
      setCreatingBrief(false);
    }
  }, [data, platform, activeVariant, calcDraft.fixedCostBaht, router]);

  const handleSaveProduct = useCallback(async () => {
    if (!data) return;
    await fetch("/api/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_item",
        platform,
        productPk: data.product.id,
      }),
    });
    router.push(`/${platform}/saved`);
  }, [data, platform, router]);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] p-5 space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-[var(--pk-surface-subtle)]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 h-96 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
          <div className="lg:col-span-8 h-96 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
        </div>
      </div>
    );
  }

  if (errorTh || !data) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p className="text-base font-bold text-[var(--pk-danger)]">{errorTh || "ไม่พบสินค้า"}</p>
        <Link
          href={`/${platform}/products`}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)]"
        >
          <ArrowLeft className="size-4" /> กลับไปหน้าค้นหาสินค้า
        </Link>
      </div>
    );
  }

  const { product, variants, snapshots, evidence, projects, savedEntry } = data;

  return (
    <div className="mx-auto max-w-[1480px] px-3 sm:px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/${platform}/products`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:text-[var(--pk-accent)]"
        >
          <ArrowLeft className="size-4" /> กลับไปตารางสินค้า {PLATFORM_META[platform].label}
        </Link>
        <div className="flex items-center gap-2 text-xs text-[var(--pk-text-muted)]">
          <Clock className="size-3.5" />
          ซิงก์ข้อมูลล่าสุด: {product.dataAsOf} ({product.source})
        </div>
      </div>

      <ProductDecisionBanner
        product={product}
        activeVariant={activeVariant}
        calcResult={calcResult}
        readiness={readiness}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <ProductSummaryCard
          platform={platform}
          product={product}
          variants={variants}
          activeVariant={activeVariant}
          savedEntry={savedEntry}
          creatingBrief={creatingBrief}
          onSelectVariant={handleSelectVariant}
          onStartBrief={handleStartBrief}
          onSaveProduct={handleSaveProduct}
        />

        <div className="lg:col-span-8 space-y-5">
          <CommissionCalculator
            draft={calcDraft}
            result={calcResult}
            onChange={handlePatchCalcDraft}
          />

          <ProductIntelligenceTabs
            platform={platform}
            product={product}
            variants={variants}
            snapshots={snapshots}
            evidence={evidence}
            projects={projects}
            readiness={readiness}
          />
        </div>
      </div>
    </div>
  );
}
