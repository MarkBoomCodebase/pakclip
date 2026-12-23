"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, RefreshCw, X } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import { assessProductReadiness, simulateProfitability } from "@/lib/domain/commission";
import type { CalculatorScenarioDTO } from "@/server/providers/types";
import { SourceBadge } from "@/components/source-badge";
import { CommissionCalculator } from "./detail/commission-calculator";
import { ProductIntelligenceTabs } from "./detail/product-intelligence-tabs";
import { ProductDecisionBanner, ProductSummaryCard } from "./detail/product-summary-card";
import {
  DEFAULT_CALCULATOR_DRAFT,
  parseCalculatorDraftStrict,
  syncCalculatorDraftWithVariant,
  type AmbiguousProductCandidate,
  type CalculatorDraft,
  type ProductDetailData,
  type ProductDetailRecord,
  type VariantRow,
} from "./detail/types";

interface DetailActionAlert {
  kind: "error" | "success";
  messageTh: string;
  retryKind?: "start_brief" | "save_product";
  actionLink?: { href: string; label: string };
}

export function ProductDetailView({
  platform,
  productId,
  initialVariantId,
  initialSkuId,
}: {
  platform: PlatformId;
  productId: string;
  initialVariantId?: string | null;
  initialSkuId?: string | null;
}) {
  const router = useRouter();
  const [data, setData] = useState<ProductDetailData | null>(null);
  const [ambiguousCandidates, setAmbiguousCandidates] = useState<AmbiguousProductCandidate[] | null>(
    null
  );
  const [scenarios, setScenarios] = useState<CalculatorScenarioDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorTh, setErrorTh] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [calcDraft, setCalcDraft] = useState<CalculatorDraft>(DEFAULT_CALCULATOR_DRAFT);
  const [creatingBrief, setCreatingBrief] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [actionAlert, setActionAlert] = useState<DetailActionAlert | null>(null);

  const loadScenarios = useCallback(
    async (prodPk: string, variantPk?: string | null) => {
      try {
        const qs = new URLSearchParams({ productPk: prodPk });
        if (variantPk) qs.set("variantPk", variantPk);
        const res = await fetch(`/api/scenarios?${qs.toString()}`);
        if (!res.ok) return;
        const json = (await res.json()) as { scenarios?: CalculatorScenarioDTO[] };
        setScenarios(json.scenarios || []);
      } catch {
        // Non-blocking
      }
    },
    []
  );

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ platform });
    if (initialVariantId) qs.set("variantId", initialVariantId);
    if (initialSkuId) qs.set("skuId", initialSkuId);

    fetch(`/api/catalog/products/${encodeURIComponent(productId)}?${qs.toString()}`, {
      signal: ctrl.signal,
    })
      .then(async (r) => {
        const json = (await r.json().catch(() => ({}))) as ProductDetailData & {
          messageTh?: string;
          ambiguous?: boolean;
          candidates?: AmbiguousProductCandidate[];
        };
        if (r.status === 409 && json.ambiguous && json.candidates) {
          return { ambiguous: true as const, candidates: json.candidates, messageTh: json.messageTh };
        }
        if (!r.ok) {
          throw new Error(json.messageTh || "ไม่พบสินค้านี้ในพื้นที่บัญชีปัจจุบัน");
        }
        return { ambiguous: false as const, payload: json };
      })
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res.ambiguous) {
          setAmbiguousCandidates(res.candidates);
          setErrorTh(res.messageTh || "พบสินค้ามากกว่า 1 รายการที่ใช้รหัสเดียวกัน กรุณาเลือกรายการที่ต้องการ");
          return;
        }
        const json = res.payload;
        setAmbiguousCandidates(null);
        setErrorTh(null);
        setData(json);
        setScenarios(json.scenarios || []);

        // Strictly honor ?variantId=, ?skuId=, or API matchedVariantId — NEVER blindly pick variants[0] when matched variant exists!
        const preferred =
          (initialVariantId ? json.variants.find((v) => v.id === initialVariantId) : null) ??
          (initialSkuId ? json.variants.find((v) => v.skuId === initialSkuId) : null) ??
          (json.matchedVariantId
            ? json.variants.find((v) => v.id === json.matchedVariantId)
            : null) ??
          json.variants[0] ??
          null;

        if (preferred) {
          setSelectedVariantId(preferred.id);
          setCalcDraft((prev) => syncCalculatorDraftWithVariant(prev, preferred));
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted || (err as Error).name === "AbortError") return;
        setErrorTh((err as Error).message || "โหลดรายละเอียดสินค้าไม่สำเร็จ");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => {
      ctrl.abort();
    };
  }, [platform, productId, initialVariantId, initialSkuId]);

  const activeVariant = useMemo(
    () => data?.variants.find((v) => v.id === selectedVariantId) ?? data?.variants[0] ?? null,
    [data, selectedVariantId]
  );

  const parsedCalc = useMemo(
    () => parseCalculatorDraftStrict(calcDraft, activeVariant),
    [calcDraft, activeVariant]
  );

  const simResult = useMemo(
    () => simulateProfitability(parsedCalc.simulationInput),
    [parsedCalc.simulationInput]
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
    setActionAlert(null);
  }, []);

  const handlePatchCalcDraft = useCallback((patch: Partial<CalculatorDraft>) => {
    setCalcDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetCalcToSource = useCallback(() => {
    if (!activeVariant) return;
    setCalcDraft((prev) => syncCalculatorDraftWithVariant(prev, activeVariant));
  }, [activeVariant]);

  const handleProductUpdated = useCallback((updated: Partial<ProductDetailRecord>) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            product: {
              ...prev.product,
              ...updated,
            },
          }
        : prev
    );
  }, []);

  const handleStartBrief = useCallback(async () => {
    if (!data) return;

    // Validate strict satang inputs before calling POST /api/projects (T05: preserve 0 and 500.49!)
    if (
      parsedCalc.fieldErrors.fixedCostBaht ||
      parsedCalc.fieldErrors.varCostBaht ||
      parsedCalc.fieldErrors.targetOrders ||
      parsedCalc.fixedCostSatang === null ||
      parsedCalc.variableCostSatang === null ||
      parsedCalc.targetOrdersInt === null
    ) {
      setActionAlert({
        kind: "error",
        messageTh:
          parsedCalc.fieldErrors.fixedCostBaht ||
          parsedCalc.fieldErrors.varCostBaht ||
          parsedCalc.fieldErrors.targetOrders ||
          "กรุณาตรวจสอบช่องต้นทุนและจำนวนออเดอร์ให้ถูกต้องก่อนสร้างบรีฟ",
      });
      return;
    }

    setCreatingBrief(true);
    setActionAlert(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          productPk: data.product.id,
          accountId: data.product.accountId,
          variantId: activeVariant?.id,
          skuId: activeVariant?.skuId,
          durationSec: 30,
          tone: "demo",
          // T05: Exact integer satang (0 stays 0, 500.49 -> 50049 satang — NEVER `|| 500`!)
          fixedCostSatang: parsedCalc.fixedCostSatang,
          variableCostSatang: parsedCalc.variableCostSatang,
          targetOrders: parsedCalc.targetOrdersInt,
          budgetThb: Math.round(parsedCalc.fixedCostSatang / 100),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        studioUrl?: string;
        messageTh?: string;
      };
      if (!res.ok || !json.studioUrl) {
        // T16: Preserve all user inputs and show clear Thai error + Retry — NEVER navigate away!
        setActionAlert({
          kind: "error",
          messageTh:
            json.messageTh ||
            `สร้างบรีฟไม่สำเร็จ (HTTP ${res.status}) ข้อมูลที่กรอกไว้ทั้งหมดยังคงอยู่`,
          retryKind: "start_brief",
        });
        return;
      }
      router.push(json.studioUrl);
    } catch {
      setActionAlert({
        kind: "error",
        messageTh: "ไม่สามารถเชื่อมต่อเพื่อสร้างบรีฟได้ ข้อมูลที่กรอกไว้ทั้งหมดยังคงอยู่",
        retryKind: "start_brief",
      });
    } finally {
      setCreatingBrief(false);
    }
  }, [data, platform, activeVariant, parsedCalc, router]);

  const handleSaveProduct = useCallback(async () => {
    if (!data) return;
    setSavingProduct(true);
    setActionAlert(null);
    try {
      const res = await fetch("/api/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_item",
          platform,
          productPk: data.product.id,
          variantId: activeVariant?.id,
          skuId: activeVariant?.skuId,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        // T16: Strict HTTP check — show Thai error + Retry, NEVER navigate away or lose calculator state!
        setActionAlert({
          kind: "error",
          messageTh:
            json.messageTh ||
            `บันทึกลงคลังเก็บไอเดียไม่สำเร็จ (HTTP ${res.status}) ค่าที่กรอกในเครื่องคำนวณยังคงอยู่`,
          retryKind: "save_product",
        });
        return;
      }
      setActionAlert({
        kind: "success",
        messageTh: `บันทึก "${data.product.title}"${activeVariant ? ` (รุ่น ${activeVariant.skuId})` : ""} ลงคลังเก็บไอเดียแล้ว`,
        actionLink: { href: `/${platform}/saved`, label: "เปิดหน้าเก็บไอเดีย" },
      });
    } catch {
      setActionAlert({
        kind: "error",
        messageTh: "ไม่สามารถเชื่อมต่อเพื่อบันทึกลงคลังได้ ค่าที่กรอกในเครื่องคำนวณยังคงอยู่",
        retryKind: "save_product",
      });
    } finally {
      setSavingProduct(false);
    }
  }, [data, platform, activeVariant]);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1480px] p-5 space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-[var(--pk-surface-subtle)]" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="h-24 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
          <div className="h-24 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
          <div className="h-24 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 h-96 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
          <div className="lg:col-span-8 h-96 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
        </div>
      </div>
    );
  }

  if (ambiguousCandidates && ambiguousCandidates.length > 0) {
    return (
      <div className="mx-auto max-w-2xl p-6 space-y-4">
        <div className="rounded-xl border border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] p-4 text-xs text-[var(--pk-warning)]">
          <p className="font-bold text-sm">{errorTh}</p>
          <p className="mt-1">
            ระบบป้องกันการเปิดข้อมูลข้ามบัญชีหรือข้ามแหล่ง กรุณาเลือกรายการที่ต้องการเปิด:
          </p>
        </div>
        <div className="space-y-2">
          {ambiguousCandidates.map((c) => {
            const pk = c.productPk || c.id || c.externalProductId;
            return (
              <Link
                key={pk}
                href={`/${platform}/products/${encodeURIComponent(pk)}`}
                className="block rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 hover:border-[var(--pk-accent)] transition-colors"
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <SourceBadge source={c.source} importMethod={c.importMethod} />
                  <span className="font-mono text-[11px] text-[var(--pk-text-muted)]">
                    บัญชี: {c.accountId}
                  </span>
                </div>
                <p className="font-bold text-sm text-[var(--pk-text)]">{c.title}</p>
                <p className="text-xs text-[var(--pk-text-muted)]">
                  ร้าน: {c.shopName} • ID: {c.externalProductId}
                </p>
              </Link>
            );
          })}
        </div>
        <Link
          href={`/${platform}/products`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pk-accent)] hover:underline"
        >
          <ArrowLeft className="size-4" /> กลับไปหน้าค้นหาสินค้า
        </Link>
      </div>
    );
  }

  if (errorTh || !data) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p className="text-base font-bold text-[var(--pk-danger)]">{errorTh || "ไม่พบสินค้า"}</p>
        <Link
          href={`/${platform}/products`}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)] min-h-[44px]"
        >
          <ArrowLeft className="size-4" /> กลับไปหน้าค้นหาสินค้า
        </Link>
      </div>
    );
  }

  const { product, variants, snapshots, priceHistory = [], evidence, projects, savedEntry } = data;

  return (
    <div className="mx-auto max-w-[1480px] px-3 sm:px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/${platform}/products`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:text-[var(--pk-accent)] min-h-[36px]"
        >
          <ArrowLeft className="size-4" /> กลับไปตารางสินค้า {PLATFORM_META[platform].label}
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--pk-text-muted)]">
          <Clock className="size-3.5" />
          ข้อมูล ณ วันที่: {(product.observedAt || product.dataAsOf || "").slice(0, 10)} • บัญชี{" "}
          <span className="font-mono text-[var(--pk-text-secondary)]">{product.accountId}</span>
        </div>
      </div>

      {/* Action Error / Success Banner (T16) */}
      {actionAlert && (
        <div
          role={actionAlert.kind === "error" ? "alert" : "status"}
          data-testid={
            actionAlert.kind === "error" ? "detail-action-error" : "detail-action-success"
          }
          className={`mb-4 rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            actionAlert.kind === "error"
              ? "border-[var(--pk-danger)]/40 bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
              : "border-[var(--pk-success)]/40 bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {actionAlert.kind === "error" ? (
              <AlertCircle className="size-4 shrink-0" />
            ) : (
              <CheckCircle2 className="size-4 shrink-0" />
            )}
            <span>{actionAlert.messageTh}</span>
          </div>
          <div className="flex items-center gap-2">
            {actionAlert.retryKind && (
              <button
                type="button"
                data-testid="detail-action-retry-btn"
                onClick={() => {
                  if (actionAlert.retryKind === "start_brief") void handleStartBrief();
                  else if (actionAlert.retryKind === "save_product") void handleSaveProduct();
                }}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--pk-surface)] border border-[var(--pk-danger)]/40 px-3 py-1.5 font-semibold text-[var(--pk-danger)] cursor-pointer min-h-[36px]"
              >
                <RefreshCw className="size-3.5" /> ลองใหม่
              </button>
            )}
            {actionAlert.actionLink && (
              <Link
                href={actionAlert.actionLink.href}
                className="rounded-md bg-[var(--pk-accent)] px-3 py-1.5 font-semibold text-[var(--pk-on-accent)] min-h-[36px] inline-flex items-center"
              >
                {actionAlert.actionLink.label}
              </Link>
            )}
            <button
              type="button"
              onClick={() => setActionAlert(null)}
              aria-label="ปิดข้อความ"
              className="rounded p-1 hover:opacity-75 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* First Fold: 3 Hero Metrics + "ดูวิธีคิด" */}
      <ProductDecisionBanner
        product={product}
        activeVariant={activeVariant}
        simResult={simResult}
        readiness={readiness}
        isUserModified={parsedCalc.isUserModified}
        modifiedFields={parsedCalc.modifiedFields}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <ProductSummaryCard
          platform={platform}
          product={product}
          variants={variants}
          activeVariant={activeVariant}
          savedEntry={savedEntry}
          creatingBrief={creatingBrief}
          savingProduct={savingProduct}
          onSelectVariant={handleSelectVariant}
          onStartBrief={() => void handleStartBrief()}
          onSaveProduct={() => void handleSaveProduct()}
          onProductUpdated={handleProductUpdated}
        />

        <div className="lg:col-span-8 space-y-5 min-w-0">
          <CommissionCalculator
            platform={platform}
            productPk={product.id}
            activeVariant={activeVariant}
            draft={calcDraft}
            parsed={parsedCalc}
            result={simResult}
            scenarios={scenarios}
            onChange={handlePatchCalcDraft}
            onResetToSource={handleResetCalcToSource}
            onScenariosChanged={() => void loadScenarios(product.id, activeVariant?.id)}
          />

          <ProductIntelligenceTabs
            platform={platform}
            product={product}
            variants={variants}
            activeVariantId={activeVariant?.id || ""}
            snapshots={snapshots}
            priceHistory={priceHistory}
            evidence={evidence}
            projects={projects}
            readiness={readiness}
            onSelectVariant={handleSelectVariant}
          />
        </div>
      </div>
    </div>
  );
}
