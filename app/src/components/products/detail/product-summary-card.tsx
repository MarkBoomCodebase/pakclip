"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  ImagePlus,
  Info,
  Link2,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { PlatformId } from "@/lib/config";
import { getSafeExternalProductUrl } from "@/lib/domain/url-resolver";
import {
  resizeImageToLocalBlob,
  uploadProductImage,
  type ProductImageRightsType,
} from "@/lib/browser/product-image-upload";
import {
  formatBpsPercent,
  formatThbFromSatang,
  formatThbPreciseFromSatang,
  type ProfitSimulationResult,
  type ReadinessAssessment,
} from "@/lib/domain/commission";
import {
  AttachStatusBadge,
  PlatformBadge,
  ProductThumbnail,
  SourceBadge,
} from "@/components/source-badge";
import type {
  ProductDetailRecord,
  SavedEntryRow,
  VariantRow,
} from "./types";

const RIGHTS_TYPE_LABELS_TH: Record<ProductImageRightsType, string> = {
  user_owned: "รูปที่ถ่ายเอง / เจ้าของสิทธิ์ (ยืนยันสิทธิ์แล้ว)",
  user_cropped: "ครอปจากรูปแคปในเครื่อง (ยืนยันสิทธิ์แล้ว)",
  brand_authorized: "รูปที่ได้รับอนุญาตจากแบรนด์/ร้านค้า (ยืนยันสิทธิ์แล้ว)",
};

export interface ProductSummaryCardProps {
  platform: PlatformId;
  product: ProductDetailRecord;
  variants: VariantRow[];
  activeVariant: VariantRow | null;
  savedEntry: SavedEntryRow | null;
  creatingBrief: boolean;
  savingProduct: boolean;
  onSelectVariant: (variant: VariantRow) => void;
  onStartBrief: () => void;
  onSaveProduct: () => void;
  onProductUpdated: (updated: Partial<ProductDetailRecord>) => void;
}

export function ProductSummaryCard({
  platform,
  product,
  variants,
  activeVariant,
  savedEntry,
  creatingBrief,
  savingProduct,
  onSelectVariant,
  onStartBrief,
  onSaveProduct,
  onProductUpdated,
}: ProductSummaryCardProps) {
  const [imagePanelOpen, setImagePanelOpen] = useState(false);
  const [imageRightsConfirmed, setImageRightsConfirmed] = useState(false);
  const [imageRightsType, setImageRightsType] = useState<ProductImageRightsType>("user_owned");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [deletingImage, setDeletingImage] = useState(false);
  const [imageFeedback, setImageFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [linksEditorOpen, setLinksEditorOpen] = useState(false);
  const [sourceUrlDraft, setSourceUrlDraft] = useState("");
  const [affiliateUrlDraft, setAffiliateUrlDraft] = useState("");
  const [savingLinks, setSavingLinks] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkSuccess, setLinkSuccess] = useState<string | null>(null);
  const [copiedKind, setCopiedKind] = useState<"source" | "affiliate" | null>(null);

  const safeSourceUrl = getSafeExternalProductUrl(product.sourceUrl, platform);
  const safeCanonicalUrl =
    product.source !== "DEMO" ? getSafeExternalProductUrl(product.canonicalUrl, platform) : null;
  const primaryProductUrl = safeSourceUrl ?? safeCanonicalUrl;
  const isCanonicalFallback = !safeSourceUrl && Boolean(safeCanonicalUrl);
  const safeAffiliateUrl = getSafeExternalProductUrl(product.affiliateUrl, platform);

  const handleCopyUrl = (kind: "source" | "affiliate", url: string) => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedKind(kind);
      window.setTimeout(() => {
        setCopiedKind((prev) => (prev === kind ? null : prev));
      }, 1800);
    });
  };

  const handleUploadImageFile = async (file: File) => {
    if (!imageRightsConfirmed) {
      setImageFeedback({
        type: "err",
        text: "กรุณาติ๊กยืนยันสิทธิ์การใช้งานรูปสินค้าก่อนอัปโหลด",
      });
      return;
    }
    setUploadingImage(true);
    setImageFeedback(null);
    try {
      const resized = await resizeImageToLocalBlob(file, 640);
      const uploaded = await uploadProductImage({
        blob: resized.blob,
        filename: resized.filename,
        rightsConfirmed: true,
        rightsType: imageRightsType,
        productPk: product.id,
        width: resized.width,
        height: resized.height,
      });
      onProductUpdated({
        imageMediaId: uploaded.imageId,
        imageUrl: uploaded.imageUrl,
        imageRightsNote: RIGHTS_TYPE_LABELS_TH[imageRightsType],
      });
      setImagePanelOpen(false);
      setImageFeedback({
        type: "ok",
        text: `บันทึกรูปสินค้าในเครื่องแล้ว (${resized.width}×${resized.height}px)`,
      });
    } catch (err) {
      setImageFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "อัปโหลดรูปสินค้าไม่สำเร็จ",
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleDeleteImage = async () => {
    if (!product.imageMediaId) return;
    setDeletingImage(true);
    setImageFeedback(null);
    try {
      const res = await fetch(
        `/api/products/images/${encodeURIComponent(product.imageMediaId)}`,
        { method: "DELETE" }
      );
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; messageTh?: string };
      if (!res.ok) {
        setImageFeedback({
          type: "err",
          text: json.messageTh || `ลบรูปสินค้าไม่สำเร็จ (HTTP ${res.status})`,
        });
        return;
      }
      onProductUpdated({
        imageMediaId: null,
        imageUrl: null,
        imageRightsNote: null,
      });
      setImageFeedback({ type: "ok", text: "ลบรูปสินค้าออกจากเครื่องเรียบร้อยแล้ว" });
    } catch {
      setImageFeedback({ type: "err", text: "ไม่สามารถเชื่อมต่อเพื่อลบรูปสินค้าได้" });
    } finally {
      setDeletingImage(false);
    }
  };

  const handleToggleLinksEditor = () => {
    if (!linksEditorOpen) {
      setSourceUrlDraft(product.sourceUrl ?? "");
      setAffiliateUrlDraft(product.affiliateUrl ?? "");
      setLinkError(null);
      setLinkSuccess(null);
    }
    setLinksEditorOpen((v) => !v);
  };

  const handleSaveLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLinks(true);
    setLinkError(null);
    setLinkSuccess(null);
    try {
      const res = await fetch(`/api/catalog/products/${encodeURIComponent(product.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl: sourceUrlDraft.trim() || null,
          affiliateUrl: affiliateUrlDraft.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        product?: Partial<ProductDetailRecord> | null;
        messageTh?: string;
      };
      if (!res.ok || !json.ok) {
        setLinkError(json.messageTh || `บันทึกลิงก์ไม่สำเร็จ (HTTP ${res.status})`);
        return;
      }
      if (json.product) {
        onProductUpdated(json.product);
      } else {
        onProductUpdated({
          sourceUrl: sourceUrlDraft.trim() || null,
          affiliateUrl: affiliateUrlDraft.trim() || null,
        });
      }
      setLinksEditorOpen(false);
      setLinkSuccess("อัปเดตลิงก์สินค้าเรียบร้อยแล้ว");
    } catch {
      setLinkError("ไม่สามารถเชื่อมต่อเพื่อบันทึกลิงก์สินค้าได้");
    } finally {
      setSavingLinks(false);
    }
  };

  return (
    <aside className="lg:col-span-4 lg:sticky lg:top-[76px] rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs space-y-4">
      <div className="flex flex-col items-center gap-2.5">
        <ProductThumbnail
          category={product.categoryL1}
          title={product.title}
          imageUrl={product.imageUrl}
          size="lg"
        />

        {/* Local Product Image Upload / Delete Controls (Zero External Scraping) */}
        <div className="w-full flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            data-testid="toggle-product-image-upload-btn"
            aria-expanded={imagePanelOpen}
            onClick={() => {
              setImagePanelOpen((v) => !v);
              setImageFeedback(null);
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer"
          >
            <ImagePlus className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
            เพิ่ม/เปลี่ยนรูปสินค้า
          </button>

          {product.imageMediaId && (
            <button
              type="button"
              data-testid="delete-product-image-btn"
              disabled={deletingImage}
              onClick={() => void handleDeleteImage()}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-danger)] hover:border-[var(--pk-danger)] cursor-pointer disabled:opacity-50"
            >
              {deletingImage ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="size-3.5" aria-hidden="true" />
              )}
              ลบรูป
            </button>
          )}
        </div>

        {imagePanelOpen && (
          <div
            data-testid="detail-image-upload-panel"
            className="w-full rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/60 p-3 space-y-2.5 text-xs"
          >
            <p className="font-bold text-[var(--pk-text)]">
              อัปโหลดรูปสินค้าในเครื่อง (ไม่ดึงภาพจากเว็บภายนอก)
            </p>
            <div>
              <label
                htmlFor="detail-image-rights-type"
                className="block text-[11px] font-semibold text-[var(--pk-text-secondary)] mb-1"
              >
                ประเภทสิทธิ์รูปภาพ
              </label>
              <select
                id="detail-image-rights-type"
                value={imageRightsType}
                onChange={(e) => setImageRightsType(e.target.value as ProductImageRightsType)}
                className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-1 text-xs text-[var(--pk-text)]"
              >
                <option value="user_owned">รูปที่ถ่ายเอง / เจ้าของสิทธิ์</option>
                <option value="user_cropped">ครอปจากรูปแคปในเครื่อง</option>
                <option value="brand_authorized">ได้รับอนุญาตจากแบรนด์/ร้านค้า</option>
              </select>
            </div>
            <label className="flex items-start gap-2 text-[11px] text-[var(--pk-text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="detail-image-rights-checkbox"
                checked={imageRightsConfirmed}
                onChange={(e) => setImageRightsConfirmed(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[var(--pk-accent)]"
              />
              <span>ฉันมีสิทธิ์ใช้รูปสินค้านี้ในเครื่อง (ย่อขนาดอัตโนมัติ ≤ 640px)</span>
            </label>
            <label
              className={`w-full inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${
                imageRightsConfirmed && !uploadingImage
                  ? "bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] text-[var(--pk-on-accent)] cursor-pointer"
                  : "border border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-muted)] opacity-60 cursor-not-allowed"
              }`}
            >
              {uploadingImage ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ImagePlus className="size-3.5" aria-hidden="true" />
              )}
              {uploadingImage ? "กำลังย่อและบันทึก..." : "เลือกไฟล์รูป (PNG / JPEG / WebP)"}
              <input
                type="file"
                data-testid="detail-image-file-input"
                accept="image/png,image/jpeg,image/webp"
                disabled={!imageRightsConfirmed || uploadingImage}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadImageFile(f);
                  e.target.value = "";
                }}
                className="sr-only"
              />
            </label>
          </div>
        )}

        {imageFeedback && (
          <p
            role={imageFeedback.type === "err" ? "alert" : "status"}
            data-testid="detail-image-feedback"
            className={`w-full rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
              imageFeedback.type === "err"
                ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                : "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
            }`}
          >
            {imageFeedback.text}
          </p>
        )}
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
          <PlatformBadge platform={platform} />
          <SourceBadge source={product.source} importMethod={product.importMethod} />
          <AttachStatusBadge status={activeVariant?.canAttach || product.attachStatus} compact />
        </div>
        <h1 className="text-lg font-bold text-[var(--pk-text)] break-words">{product.title}</h1>
        <p className="mt-1 text-xs text-[var(--pk-text-muted)]">
          ร้าน: <strong className="text-[var(--pk-text-secondary)]">{product.shopName}</strong> •
          หมวด {product.categoryL1}
        </p>
        <p className="mt-0.5 text-[11px] font-mono text-[var(--pk-text-muted)] break-all">
          รหัสสินค้า: {product.externalProductId}
          {product.shopId ? ` • ร้าน ID: ${product.shopId}` : ""}
        </p>

        {/* Product Links & Affiliate Links Panel */}
        <div className="mt-3 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[var(--pk-text)] flex items-center gap-1.5">
              <Link2 className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
              ลิงก์สินค้าต้นทาง &amp; Affiliate
            </span>
            <button
              type="button"
              data-testid="edit-product-links-btn"
              aria-expanded={linksEditorOpen}
              onClick={handleToggleLinksEditor}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)] cursor-pointer"
            >
              <Edit3 className="size-3 shrink-0" aria-hidden="true" />
              แก้ไข / เพิ่มลิงก์สินค้า
            </button>
          </div>

          {/* Primary Source / Canonical Product Link Row */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--pk-text-secondary)]">
              <span className="font-semibold">ลิงก์หน้าสินค้าต้นทาง</span>
              {isCanonicalFallback && (
                <span className="rounded bg-[var(--pk-surface)] border border-[var(--pk-border)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-text-secondary)]">
                  ลิงก์มาตรฐานจากรหัส
                </span>
              )}
            </div>
            {primaryProductUrl ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={primaryProductUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="open-source-product-link"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)]"
                >
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                  เปิดสินค้าต้นทาง
                </a>
                <button
                  type="button"
                  data-testid="copy-source-product-link-btn"
                  onClick={() => handleCopyUrl("source", primaryProductUrl)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
                >
                  {copiedKind === "source" ? (
                    <Check className="size-3.5 text-[var(--pk-success)]" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  {copiedKind === "source" ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-[var(--pk-text-muted)]">
                ยังไม่มีลิงก์หน้าสินค้าต้นทาง (กด &ldquo;แก้ไข / เพิ่มลิงก์สินค้า&rdquo; เพื่อบันทึก)
              </p>
            )}
          </div>

          {/* Separate Affiliate Link Row */}
          {safeAffiliateUrl && (
            <div className="space-y-1 border-t border-[var(--pk-border)] pt-2">
              <div className="text-[11px] font-semibold text-[var(--pk-text-secondary)]">
                ลิงก์ Affiliate ของคุณ
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={safeAffiliateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="open-affiliate-product-link"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--pk-accent)]/40 bg-[var(--pk-accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-accent)] hover:opacity-90"
                >
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                  เปิดลิงก์ Affiliate
                </a>
                <button
                  type="button"
                  data-testid="copy-affiliate-product-link-btn"
                  onClick={() => handleCopyUrl("affiliate", safeAffiliateUrl)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
                >
                  {copiedKind === "affiliate" ? (
                    <Check className="size-3.5 text-[var(--pk-success)]" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  {copiedKind === "affiliate" ? "คัดลอกแล้ว" : "คัดลอกลิงก์ Affiliate"}
                </button>
              </div>
            </div>
          )}

          {linkSuccess && (
            <p
              role="status"
              data-testid="product-links-success"
              className="rounded-md bg-[var(--pk-success-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--pk-success)]"
            >
              {linkSuccess}
            </p>
          )}

          {/* Inline Link Editor Form (PATCH /api/catalog/products/[id]) */}
          {linksEditorOpen && (
            <form
              noValidate
              data-testid="product-links-editor"
              onSubmit={(e) => void handleSaveLinks(e)}
              className="border-t border-[var(--pk-border)] pt-2.5 space-y-2.5"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label
                    htmlFor="detail-source-url-input"
                    className="text-[11px] font-semibold text-[var(--pk-text-secondary)]"
                  >
                    ลิงก์หน้าสินค้าต้นทาง
                  </label>
                  {product.canonicalUrl && (
                    <button
                      type="button"
                      data-testid="use-canonical-url-btn"
                      onClick={() => setSourceUrlDraft(product.canonicalUrl ?? "")}
                      className="text-[11px] font-semibold text-[var(--pk-accent)] underline cursor-pointer"
                    >
                      ใช้ลิงก์มาตรฐานจากรหัส
                    </button>
                  )}
                </div>
                <input
                  id="detail-source-url-input"
                  data-testid="detail-source-url-input"
                  type="url"
                  value={sourceUrlDraft}
                  onChange={(e) => setSourceUrlDraft(e.target.value)}
                  placeholder={
                    platform === "shopee"
                      ? "https://shopee.co.th/product/..."
                      : "https://shop.tiktok.com/view/product/..."
                  }
                  className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--pk-text)]"
                />
              </div>

              <div>
                <label
                  htmlFor="detail-affiliate-url-input"
                  className="block text-[11px] font-semibold text-[var(--pk-text-secondary)] mb-1"
                >
                  ลิงก์ Affiliate ของคุณ (เว้นว่างเพื่อล้าง)
                </label>
                <input
                  id="detail-affiliate-url-input"
                  data-testid="detail-affiliate-url-input"
                  type="url"
                  value={affiliateUrlDraft}
                  onChange={(e) => setAffiliateUrlDraft(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[38px] rounded-md border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--pk-text)]"
                />
              </div>

              {linkError && (
                <div
                  role="alert"
                  data-testid="product-links-error"
                  className="rounded-md bg-[var(--pk-danger-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--pk-danger)] flex items-start gap-1.5"
                >
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{linkError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLinksEditorOpen(false);
                    setLinkError(null);
                  }}
                  className="min-h-[36px] rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3 py-1 text-xs font-semibold text-[var(--pk-text-secondary)] cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  data-testid="save-product-links-btn"
                  disabled={savingLinks}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3.5 py-1 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
                >
                  {savingLinks && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  บันทึกลิงก์
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* SKU / Variant Selector */}
      <div className="border-t border-[var(--pk-border)] pt-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <label className="text-xs font-bold text-[var(--pk-text)]">
            เลือกตัวเลือก / รุ่น (SKU): {variants.length} ตัวเลือก
          </label>
          {activeVariant?.isProductLevel && (
            <span className="rounded bg-[var(--pk-warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-warning)]">
              ข้อมูลระดับสินค้า
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {variants.map((v) => {
            const selected = v.id === activeVariant?.id;
            return (
              <button
                key={v.id}
                type="button"
                data-testid={`sku-btn-${v.skuId}`}
                onClick={() => onSelectVariant(v)}
                aria-pressed={selected}
                className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer min-h-[44px] ${
                  selected
                    ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)] font-bold"
                    : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text)] hover:border-[var(--pk-accent)]"
                }`}
              >
                <span className="block">{v.variantName}</span>
                <span
                  className={`block font-mono text-[10px] tabular-nums ${
                    selected ? "text-[var(--pk-accent)] font-medium" : "text-[var(--pk-text-secondary)]"
                  }`}
                >
                  {v.skuId} • {formatThbFromSatang(v.listPriceSatang)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected SKU Facts */}
      {activeVariant && (
        <dl className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--pk-surface-subtle)]/70 p-3 text-xs">
          <div>
            <dt className="text-[var(--pk-text-muted)]">ราคาหน้าร้าน</dt>
            <dd className="font-bold tabular-nums text-right">
              {formatThbFromSatang(activeVariant.listPriceSatang)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">ฐานคิดคอมฯ (นำเข้า)</dt>
            <dd className="font-bold tabular-nums text-right">
              {formatThbFromSatang(activeVariant.eligibleBaseSatang)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">เรตคอมฯ / เพดาน</dt>
            <dd className="font-bold tabular-nums text-right">
              {formatBpsPercent(activeVariant.commissionBps)}
              {activeVariant.capPolicy === "capped" && activeVariant.capSatang !== null
                ? ` (เพดาน ${formatThbFromSatang(activeVariant.capSatang)})`
                : activeVariant.capPolicy === "unknown"
                  ? " (ไม่ทราบเพดาน)"
                  : " (ไม่มีเพดาน)"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--pk-text-muted)]">สต๊อก</dt>
            <dd className="font-bold tabular-nums text-right">
              {activeVariant.stock !== null
                ? activeVariant.stock === 0
                  ? "หมด (0)"
                  : `${activeVariant.stock.toLocaleString("th-TH")} ชิ้น`
                : "—"}
            </dd>
          </div>
        </dl>
      )}

      <div className="text-[11px] text-[var(--pk-text-muted)] rounded-md bg-[var(--pk-surface-subtle)]/50 px-2.5 py-2 space-y-0.5">
        <div>
          สิทธิ์รูปภาพสินค้า:{" "}
          <strong className="text-[var(--pk-text-secondary)]">
            {product.imageRightsNote
              ? product.imageRightsNote
              : product.imageRights === "placeholder_only"
                ? "ใช้ภาพจำลองเท่านั้น (ถ่ายฟุตเทจของตนเอง)"
                : product.imageRights}
          </strong>
        </div>
        <div>
          สถานะปักตะกร้าเป็นข้อมูลที่ผู้ใช้บันทึก — สร้างบรีฟและส่งออกไฟล์ไปโพสต์เองในแอปได้ทันที
        </div>
      </div>

      {/* Primary CTAs (>=44px touch targets) */}
      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          data-testid="detail-create-brief-btn"
          disabled={creatingBrief}
          onClick={onStartBrief}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-3 text-sm font-bold text-[var(--pk-on-accent)] shadow-xs cursor-pointer disabled:opacity-50 min-h-[44px]"
        >
          {creatingBrief ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Sparkles className="size-4" />
          )}
          สร้างบรีฟคลิป ({activeVariant?.skuId || "ระดับสินค้า"})
        </button>
        <button
          type="button"
          data-testid="detail-save-product-btn"
          disabled={savingProduct}
          onClick={onSaveProduct}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer disabled:opacity-50 min-h-[44px]"
        >
          {savingProduct ? <Loader2 className="size-4 animate-spin" /> : <Bookmark className="size-4" />}
          {savedEntry ? `บันทึกไว้แล้ว (${savedEntry.collectionName}) — อัปเดต` : "บันทึกไว้ในคลังไอเดีย"}
        </button>
      </div>
    </aside>
  );
}

/**
 * First-fold 3 Hero Metrics + Expandable "ดูวิธีคิด" Formula Panel (Spec §09)
 * 1) ราคา (right-aligned THB)
 * 2) คอมฯ โดยประมาณต่อออเดอร์ (THB/order + % + cap badge)
 * 3) ขายกี่ออเดอร์ถึงคืนทุน (exact break-even or honest Thai status)
 */
export function ProductDecisionBanner({
  product,
  activeVariant,
  simResult,
  readiness,
  isUserModified,
  modifiedFields,
}: {
  product: ProductDetailRecord;
  activeVariant: VariantRow | null;
  simResult: ProfitSimulationResult;
  readiness: ReadinessAssessment | null;
  isUserModified: boolean;
  modifiedFields: string[];
}) {
  const [formulaOpen, setFormulaOpen] = useState(false);

  const observedDate = (activeVariant?.observedAt || product.observedAt || product.dataAsOf || "").slice(
    0,
    10
  );

  return (
    <section aria-label="ตัวเลขสำคัญ 3 ค่า" className="mb-4 space-y-2.5">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Hero 1: ราคา */}
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--pk-text-muted)]">
            <span className="font-semibold">1. ราคา ({activeVariant?.variantName || "สินค้า"})</span>
            {readiness && (
              <span className="rounded-full bg-[var(--pk-surface-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pk-text-secondary)]">
                {readiness.labelTh}
              </span>
            )}
          </div>
          <div className="mt-2 text-right">
            <p
              data-testid="hero-price-value"
              className="text-2xl font-bold tabular-nums text-[var(--pk-text)]"
            >
              {formatThbFromSatang(activeVariant?.listPriceSatang)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--pk-text-muted)] tabular-nums">
              ฐานคิดคอมฯ:{" "}
              {activeVariant?.eligibleBaseSatang !== null &&
              activeVariant?.eligibleBaseSatang !== undefined
                ? formatThbFromSatang(activeVariant.eligibleBaseSatang)
                : "— (ยังไม่ระบุฐานสุทธิ)"}
            </p>
          </div>
        </div>

        {/* Hero 2: คอมฯ โดยประมาณต่อออเดอร์ */}
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--pk-text-muted)]">
            <span className="font-semibold">2. คอมฯ โดยประมาณต่อออเดอร์</span>
            <div className="flex items-center gap-1">
              {isUserModified && (
                <span className="rounded-full bg-[var(--pk-warning-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--pk-warning)]">
                  สมมติฐาน
                </span>
              )}
              {simResult.capApplied && (
                <span className="rounded-full bg-[var(--pk-info-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--pk-info)]">
                  ติดเพดาน
                </span>
              )}
            </div>
          </div>
          <div className="mt-2 text-right">
            <p
              data-testid="detail-est-commission"
              className="text-2xl font-bold tabular-nums text-[var(--pk-accent)]"
            >
              {simResult.effectiveCommissionSatang !== null
                ? `${formatThbPreciseFromSatang(simResult.effectiveCommissionSatang)}/ออเดอร์`
                : "ยังคำนวณไม่ได้"}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--pk-text-muted)] tabular-nums">
              {simResult.effectiveCommissionSatang === null &&
              simResult.preCapCommissionPerOrderSatang !== null
                ? `ก่อนจำกัดเพดาน ${formatThbPreciseFromSatang(simResult.preCapCommissionPerOrderSatang)}/ออเดอร์ (ยังไม่ยืนยันยอดสุทธิ)`
                : `เรตอ้างอิง ${formatBpsPercent(activeVariant?.commissionBps)} • ${
                    simResult.capApplied ? "จำกัดตามเพดาน" : "1 ชิ้น/ออเดอร์"
                  }`}
            </p>
          </div>
        </div>

        {/* Hero 3: ขายกี่ออเดอร์ถึงคืนทุน */}
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--pk-text-muted)]">
            <span className="font-semibold">3. ขายกี่ออเดอร์ถึงคืนทุน</span>
            <span className="font-mono text-[10px]">
              F = {formatThbPreciseFromSatang(simResult.fixedCostSatang)}
            </span>
          </div>
          <div className="mt-2 text-right">
            <p
              data-testid="hero-breakeven-value"
              className={`text-2xl font-bold tabular-nums ${
                simResult.breakEvenOrders !== null
                  ? "text-[var(--pk-text)]"
                  : simResult.status === "not_viable"
                    ? "text-[var(--pk-danger)]"
                    : "text-[var(--pk-warning)]"
              }`}
            >
              {simResult.breakEvenOrders !== null
                ? simResult.breakEvenOrders === 0
                  ? "0 ออเดอร์"
                  : `${simResult.breakEvenOrders.toLocaleString("th-TH")} ออเดอร์`
                : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--pk-text-muted)]">
              {simResult.breakEvenMessageTh}
            </p>
          </div>
        </div>
      </div>

      {/* Formula Disclosure Strip ("ดูวิธีคิด" + Observed Date) */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid="toggle-formula-panel-btn"
            onClick={() => setFormulaOpen((v) => !v)}
            aria-expanded={formulaOpen}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--pk-accent)] hover:underline cursor-pointer min-h-[36px]"
          >
            <Info className="size-4 shrink-0" />
            ดูวิธีคิดและแหล่งที่มาของตัวเลข
            {formulaOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--pk-text-muted)]">
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" />
              วันที่ข้อมูลผู้ใช้: <strong className="font-mono text-[var(--pk-text-secondary)]">{observedDate || "—"}</strong>
            </span>
            <span>•</span>
            <span>{simResult.roundingMethodTh}</span>
          </div>
        </div>

        {formulaOpen && (
          <div
            data-testid="formula-explanation-panel"
            className="mt-2.5 border-t border-[var(--pk-border)] pt-2.5 space-y-1.5 text-[11px] text-[var(--pk-text-secondary)]"
          >
            <p>
              <strong className="text-[var(--pk-text)]">สูตรที่ใช้คำนวณจริง:</strong>{" "}
              {simResult.formulaExplanationTh}
            </p>
            <p>
              <strong className="text-[var(--pk-text)]">สรุปกำไรจำลอง:</strong>{" "}
              {simResult.summarySentenceTh}
            </p>
            <p>
              <strong className="text-[var(--pk-text)]">แหล่งที่มา:</strong> แหล่งหลัก{" "}
              <span className="font-mono">{product.source}</span>
              {product.importMethod ? ` (${product.importMethod})` : ""} •{" "}
              {isUserModified
                ? `มีการแก้ไขสมมติฐานในหน้านี้: ${modifiedFields.join(", ") || "ใช้ราคาป้ายเป็นฐานสมมติฐาน"}`
                : "ใช้ค่าตรงตามที่นำเข้ายังไม่ได้แก้ทับ"}
            </p>
            <p className="text-[var(--pk-text-muted)]">
              หมายเหตุ: ตัวเลขเป็นการประมาณการจากข้อมูลที่ผู้ใช้ป้อน ณ วันที่ {observedDate || "—"} ไม่สามารถยืนยันค่าคอมฯ จริงหรือสิทธิ์ปักแบบเรียลไทม์จากลิงก์ได้
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
