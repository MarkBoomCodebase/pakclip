"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Contrast,
  Crop,
  Eye,
  ImagePlus,
  Layers,
  Link2,
  Loader2,
  RotateCw,
  Save,
  ShieldCheck,
  Sparkles,
  SquareX,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  OcrQueueController,
  validateOcrImageFile,
  type NormalizedCropRect,
  type OcrPreprocessOptions,
  type OcrQueueItem,
} from "@/lib/browser/ocr-worker";
import {
  parseOcrScreenshotText,
  type OcrExtractionResult,
} from "@/lib/domain/ocr-parser";
import {
  createEmptyImportDraftRow,
  type ImportDraftRow,
} from "@/lib/domain/import-draft";
import {
  calculateCommissionAndBreakEven,
  formatThbPreciseFromSatang,
  parseBahtInputStrict,
  parsePercentInputStrict,
  type CapPolicy,
} from "@/lib/domain/commission";
import { resolveProductInput } from "@/lib/domain/url-resolver";
import {
  cropImageElementToBlob,
  uploadProductImage,
} from "@/lib/browser/product-image-upload";

interface OcrEditableFieldsState {
  title: string;
  shopName: string;
  productIdOrUrl: string;
  externalProductId: string;
  shopId: string;
  sourceUrl: string;
  listPriceBaht: string;
  promoPriceBaht: string;
  eligibleBaseBaht: string;
  eligibleBaseIsAssumption: boolean;
  commissionPct: string;
  commissionFixedBaht: string;
  capPolicy: CapPolicy;
  capBaht: string;
  rating: string;
  reviewCount: string;
  salesCountText: string;
  stock: string;
  editedKeys: Record<string, boolean>;
}

function satangToInputString(satang: number | null | undefined): string {
  if (satang === null || satang === undefined || !Number.isFinite(satang)) return "";
  const baht = satang / 100;
  return baht % 1 === 0 ? String(baht) : baht.toFixed(2).replace(/0$/, "");
}

function bpsToInputString(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "";
  const pct = bps / 100;
  return pct % 1 === 0 ? String(pct) : pct.toFixed(2).replace(/0$/, "");
}

function createEmptyEditableForm(): OcrEditableFieldsState {
  return {
    title: "",
    shopName: "",
    productIdOrUrl: "",
    externalProductId: "",
    shopId: "",
    sourceUrl: "",
    listPriceBaht: "",
    promoPriceBaht: "",
    eligibleBaseBaht: "",
    eligibleBaseIsAssumption: false,
    commissionPct: "",
    commissionFixedBaht: "",
    capPolicy: "unknown",
    capBaht: "",
    rating: "",
    reviewCount: "",
    salesCountText: "",
    stock: "",
    editedKeys: {},
  };
}

function editableFormFromExtraction(ext: OcrExtractionResult): OcrEditableFieldsState {
  const f = ext.extracted;
  return {
    title: f.title ?? "",
    shopName: f.shopName ?? "",
    productIdOrUrl: f.detectedUrl ?? f.detectedProductId ?? "",
    externalProductId: f.detectedProductId ?? "",
    shopId: f.detectedShopId ?? "",
    sourceUrl: f.detectedUrl ?? "",
    listPriceBaht: satangToInputString(f.listPriceSatang),
    promoPriceBaht: satangToInputString(f.promoPriceSatang),
    eligibleBaseBaht: "", // NEVER inferred automatically without user assumption!
    eligibleBaseIsAssumption: false,
    commissionPct: bpsToInputString(f.commissionBps),
    commissionFixedBaht: satangToInputString(f.commissionFixedSatang),
    capPolicy: "unknown",
    capBaht: "",
    rating: f.rating !== null ? String(f.rating) : "",
    reviewCount: f.reviewCount !== null ? String(f.reviewCount) : "",
    salesCountText: f.salesCountText ?? "",
    stock: "", // NEVER filled from salesCountText!
    editedKeys: {},
  };
}

const CROP_PRESETS: Array<{ labelTh: string; crop: NormalizedCropRect | null }> = [
  { labelTh: "ทั้งภาพ", crop: null },
  { labelTh: "กรอบรูปสินค้า (มุมซ้ายบน)", crop: { x: 0.04, y: 0.04, width: 0.42, height: 0.42 } },
  { labelTh: "ครึ่งบน (ชื่อสินค้า)", crop: { x: 0, y: 0, width: 1, height: 0.5 } },
  { labelTh: "ครึ่งล่าง (ราคา/คอมฯ)", crop: { x: 0, y: 0.45, width: 1, height: 0.55 } },
  { labelTh: "ฝั่งซ้าย (สินค้า 1)", crop: { x: 0, y: 0, width: 0.52, height: 1 } },
  { labelTh: "ฝั่งขวา (สินค้า 2)", crop: { x: 0.48, y: 0, width: 0.52, height: 1 } },
];

export interface ScreenshotImportTabProps {
  platform: PlatformId;
  accountId: string;
  activeDraft: ImportDraftRow | null;
  onInputMutated: () => void;
  onMergeIntoActiveDraft: (incoming: ImportDraftRow) => {
    ok: boolean;
    messageTh: string;
    conflictsCount: number;
  };
  onAddDraftAndReview: (draft: ImportDraftRow) => void;
  onGoToReview: () => void;
  pasteFilesHandlerRef: React.MutableRefObject<((files: File[]) => void) | null>;
}

export function ScreenshotImportTab({
  platform,
  accountId,
  activeDraft,
  onInputMutated,
  onMergeIntoActiveDraft,
  onAddDraftAndReview,
  onGoToReview,
  pasteFilesHandlerRef,
}: ScreenshotImportTabProps) {
  const queueRef = useRef<OcrQueueController | null>(null);
  const parsedResultRef = useRef<Map<string, unknown>>(new Map());
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const [queueItems, setQueueItems] = useState<OcrQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Per-item preprocess drafts (rotation, crop, enhance) & parsed OCR results
  const [preprocessById, setPreprocessById] = useState<Record<string, OcrPreprocessOptions>>({});
  const [extractionById, setExtractionById] = useState<Record<string, OcrExtractionResult>>({});
  const [formById, setFormById] = useState<Record<string, OcrEditableFieldsState>>({});

  // Interactive crop & highlight UI toggles
  const [cropMode, setCropMode] = useState(false);
  const [showHighlights, setShowHighlights] = useState(true);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [rawTextOpen, setRawTextOpen] = useState(false);

  // Action feedback
  const [actionFeedback, setActionFeedback] = useState<{
    type: "ok" | "warn" | "err";
    text: string;
  } | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  // Cropped-only local product image state (NEVER uploads full screenshots!)
  const [croppedImageById, setCroppedImageById] = useState<
    Record<string, { imageId: string; imageUrl: string; width: number; height: number } | null>
  >({});
  const [cropRightsConfirmed, setCropRightsConfirmed] = useState(false);
  const [savingCroppedImage, setSavingCroppedImage] = useState(false);
  const [cropImageFeedback, setCropImageFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const platformRef = useRef(platform);
  useEffect(() => {
    platformRef.current = platform;
  }, [platform]);

  // Initialize single OcrQueueController & guarantee clean worker termination on unmount
  useEffect(() => {
    const controller = new OcrQueueController();
    queueRef.current = controller;

    const unsubscribe = controller.subscribe((items) => {
      setQueueItems(items);

      // Parse newly finished real OCR results without triggering extra effects
      for (const it of items) {
        if (it.status === "done" && it.result && parsedResultRef.current.get(it.id) !== it.result) {
          parsedResultRef.current.set(it.id, it.result);
          const extracted = parseOcrScreenshotText({
            rawText: it.result.text,
            words: it.result.words,
            platform: platformRef.current,
          });
          setExtractionById((prev) => ({ ...prev, [it.id]: extracted }));
          setFormById((prev) => ({
            ...prev,
            [it.id]: editableFormFromExtraction(extracted),
          }));
        } else if (
          (it.status === "error" || it.status === "cancelled") &&
          !parsedResultRef.current.has(it.id)
        ) {
          setFormById((prev) =>
            prev[it.id] ? prev : { ...prev, [it.id]: createEmptyEditableForm() }
          );
        }
      }
    });

    return () => {
      unsubscribe();
      void controller.dispose();
      queueRef.current = null;
    };
  }, []);

  const handleFilesAdded = useCallback(
    async (files: FileList | File[]) => {
      setUploadError(null);
      setActionFeedback(null);
      const list = Array.from(files);
      if (list.length === 0) return;

      const controller = queueRef.current;
      if (!controller) return;

      const errors: string[] = [];
      let lastAddedId: string | null = null;

      for (const file of list) {
        const validation = await validateOcrImageFile(file);
        if (!validation.ok) {
          errors.push(`${file.name || "รูปภาพ"}: ${validation.errorTh ?? "ไฟล์ไม่รองรับ"}`);
          continue;
        }
        const initialPreprocess: OcrPreprocessOptions = {
          rotationDeg: 0,
          crop: null,
          enhance: false,
        };
        const id = controller.enqueue(file, file.name, initialPreprocess);
        setPreprocessById((prev) => ({ ...prev, [id]: initialPreprocess }));
        setFormById((prev) => ({ ...prev, [id]: createEmptyEditableForm() }));
        lastAddedId = id;
      }

      if (lastAddedId) {
        setSelectedId((prev) => prev ?? lastAddedId);
        onInputMutated();
      }
      if (errors.length > 0) {
        setUploadError(errors.join(" • "));
      }
    },
    [onInputMutated]
  );

  // Register paste handler for modal-level Ctrl+V / Cmd+V pasted images
  useEffect(() => {
    pasteFilesHandlerRef.current = (files: File[]) => {
      void handleFilesAdded(files);
    };
    return () => {
      pasteFilesHandlerRef.current = null;
    };
  }, [pasteFilesHandlerRef, handleFilesAdded]);

  const selectedItem = useMemo(() => {
    if (queueItems.length === 0) return null;
    return queueItems.find((it) => it.id === selectedId) ?? queueItems[0];
  }, [queueItems, selectedId]);

  const activePreprocess: OcrPreprocessOptions = useMemo(() => {
    if (!selectedItem) return { rotationDeg: 0, crop: null, enhance: false };
    return (
      preprocessById[selectedItem.id] ??
      selectedItem.preprocess ?? { rotationDeg: 0, crop: null, enhance: false }
    );
  }, [selectedItem, preprocessById]);

  const activeExtraction = selectedItem ? extractionById[selectedItem.id] ?? null : null;
  const activeForm = selectedItem
    ? formById[selectedItem.id] ?? createEmptyEditableForm()
    : createEmptyEditableForm();
  const activeCroppedImage = selectedItem ? croppedImageById[selectedItem.id] ?? null : null;
  const hasPartialCrop = Boolean(
    activePreprocess.crop &&
      !(
        activePreprocess.crop.x <= 0.01 &&
        activePreprocess.crop.y <= 0.01 &&
        activePreprocess.crop.width >= 0.98 &&
        activePreprocess.crop.height >= 0.98
      )
  );

  const preprocessDiffersFromLastRun = useMemo(() => {
    if (!selectedItem) return false;
    return JSON.stringify(activePreprocess) !== JSON.stringify(selectedItem.preprocess);
  }, [selectedItem, activePreprocess]);

  // Draw rotated (and optionally grayscale-enhanced) preview onto Canvas strictly in browser
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !selectedItem) return;

    let cancelled = false;
    const objectUrl = URL.createObjectURL(selectedItem.file);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const deg = activePreprocess.rotationDeg ?? 0;
      const swap = deg === 90 || deg === 270;
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const drawW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const drawH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const outW = swap ? drawH : drawW;
      const outH = swap ? drawW : drawH;

      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.save();
      if (activePreprocess.enhance) {
        ctx.filter = "grayscale(100%) contrast(140%)";
      }
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    };
    img.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedItem, activePreprocess.rotationDeg, activePreprocess.enhance]);

  const updateSelectedPreprocess = (patch: Partial<OcrPreprocessOptions>) => {
    if (!selectedItem) return;
    setPreprocessById((prev) => ({
      ...prev,
      [selectedItem.id]: {
        ...(prev[selectedItem.id] ?? selectedItem.preprocess),
        ...patch,
      },
    }));
  };

  const handleRerunOcr = () => {
    if (!selectedItem || !queueRef.current) return;
    setActionFeedback(null);
    queueRef.current.rerun(selectedItem.id, activePreprocess);
    onInputMutated();
  };

  const handleSaveCroppedProductImage = async () => {
    if (!selectedItem) return;
    if (!cropRightsConfirmed) {
      setCropImageFeedback({
        type: "err",
        text: "กรุณายืนยันสิทธิ์การใช้งานเฉพาะกรอบภาพสินค้าที่ครอปก่อนบันทึก",
      });
      return;
    }
    if (!activePreprocess.crop || !hasPartialCrop) {
      setCropImageFeedback({
        type: "err",
        text: "กรุณาลากกรอบหรือเลือกบริเวณที่จะครอปเฉพาะสินค้า (ไม่บันทึกภาพแคปทั้งหน้าจอ)",
      });
      return;
    }

    setSavingCroppedImage(true);
    setCropImageFeedback(null);
    const objectUrl = URL.createObjectURL(selectedItem.file);
    try {
      const cropped = await cropImageElementToBlob(
        objectUrl,
        activePreprocess.crop,
        activePreprocess.rotationDeg ?? 0,
        640
      );
      const uploaded = await uploadProductImage({
        blob: cropped.blob,
        filename: cropped.filename,
        rightsConfirmed: true,
        rightsType: "user_cropped",
        width: cropped.width,
        height: cropped.height,
      });
      setCroppedImageById((prev) => ({
        ...prev,
        [selectedItem.id]: {
          imageId: uploaded.imageId,
          imageUrl: uploaded.imageUrl,
          width: cropped.width,
          height: cropped.height,
        },
      }));
      setCropImageFeedback({
        type: "ok",
        text: `บันทึกเฉพาะกรอบที่ครอปเป็นรูปสินค้าแล้ว (${cropped.width}×${cropped.height}px) — จะแนบไปกับร่างสินค้า`,
      });
      onInputMutated();
    } catch (err) {
      setCropImageFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "บันทึกรูปจากกรอบที่ครอปไม่สำเร็จ",
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
      setSavingCroppedImage(false);
    }
  };

  const handleRemoveCroppedProductImage = async () => {
    if (!selectedItem || !activeCroppedImage) return;
    const imageIdToRemove = activeCroppedImage.imageId;
    setCroppedImageById((prev) => ({ ...prev, [selectedItem.id]: null }));
    setCropImageFeedback(null);
    try {
      await fetch(`/api/products/images/${encodeURIComponent(imageIdToRemove)}`, {
        method: "DELETE",
      });
    } catch {
      // Best-effort cleanup
    }
    onInputMutated();
  };

  const updateFormField = <K extends keyof OcrEditableFieldsState>(
    field: K,
    value: OcrEditableFieldsState[K],
    provenanceKey?: string
  ) => {
    if (!selectedItem) return;
    setFormById((prev) => {
      const current = prev[selectedItem.id] ?? createEmptyEditableForm();
      const nextEdited = provenanceKey
        ? { ...current.editedKeys, [provenanceKey]: true }
        : current.editedKeys;
      return {
        ...prev,
        [selectedItem.id]: {
          ...current,
          [field]: value,
          editedKeys: nextEdited,
        },
      };
    });
    onInputMutated();
  };

  const handleProductIdOrUrlChange = (raw: string) => {
    if (!selectedItem) return;
    const trimmed = raw.trim();
    const resolved = trimmed ? resolveProductInput(trimmed, platform) : null;
    setFormById((prev) => {
      const current = prev[selectedItem.id] ?? createEmptyEditableForm();
      return {
        ...prev,
        [selectedItem.id]: {
          ...current,
          productIdOrUrl: raw,
          externalProductId:
            resolved?.ok && resolved.productId
              ? resolved.productId
              : /^\d{6,25}$/.test(trimmed)
                ? trimmed
                : current.externalProductId && !trimmed
                  ? ""
                  : current.externalProductId,
          shopId: resolved?.ok && resolved.shopId ? resolved.shopId : current.shopId,
          sourceUrl:
            resolved?.ok && resolved.cleanProductUrl
              ? resolved.cleanProductUrl
              : current.sourceUrl,
          editedKeys: { ...current.editedKeys, externalProductId: true },
        },
      };
    });
    onInputMutated();
  };

  // Interactive pointer crop drag handlers on canvas overlay
  const getNormalizedPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = previewContainerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropMode || !selectedItem) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = pt;
    updateSelectedPreprocess({
      crop: { x: pt.x, y: pt.y, width: 0.05, height: 0.05 },
    });
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropMode || !dragStartRef.current) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    const start = dragStartRef.current;
    const x = Math.min(start.x, pt.x);
    const y = Math.min(start.y, pt.y);
    const width = Math.max(0.05, Math.abs(pt.x - start.x));
    const height = Math.max(0.05, Math.abs(pt.y - start.y));
    updateSelectedPreprocess({
      crop: {
        x,
        y,
        width: Math.min(1 - x, width),
        height: Math.min(1 - y, height),
      },
    });
  };

  const handleCropPointerUp = () => {
    dragStartRef.current = null;
  };

  // Live commission calculation preview while user reviews OCR values
  const liveCommissionPreview = useMemo(() => {
    const baseParse = parseBahtInputStrict(activeForm.eligibleBaseBaht, { allowEmpty: true });
    const rateParse = parsePercentInputStrict(activeForm.commissionPct, { allowEmpty: true });
    const capParse = parseBahtInputStrict(activeForm.capBaht, { allowEmpty: true });
    const listParse = parseBahtInputStrict(activeForm.listPriceBaht, { allowEmpty: true });
    const fixedCommParse = parseBahtInputStrict(activeForm.commissionFixedBaht, { allowEmpty: true });

    const calc = calculateCommissionAndBreakEven({
      listPriceSatang: listParse.ok ? listParse.satang : null,
      eligibleBaseSatang: baseParse.ok ? baseParse.satang : null,
      commissionBps: rateParse.ok ? rateParse.bps : null,
      capPolicy: activeForm.capPolicy,
      capSatang: activeForm.capPolicy === "capped" && capParse.ok ? capParse.satang : null,
      fixedCostSatang: 0,
      variableCostPerOrderSatang: 0,
    });

    return {
      calc,
      fixedCommSatang: fixedCommParse.ok ? fixedCommParse.satang : null,
    };
  }, [activeForm]);

  const buildDraftFromCurrentForm = useCallback((): {
    draft: ImportDraftRow | null;
    errorTh?: string;
  } => {
    const listParse = parseBahtInputStrict(activeForm.listPriceBaht, {
      allowEmpty: true,
      labelTh: "ราคาเต็ม",
    });
    if (!listParse.ok) return { draft: null, errorTh: listParse.errorTh ?? "ราคาเต็มไม่ถูกต้อง" };

    const promoParse = parseBahtInputStrict(activeForm.promoPriceBaht, {
      allowEmpty: true,
      labelTh: "ราคาโปร",
    });
    if (!promoParse.ok) return { draft: null, errorTh: promoParse.errorTh ?? "ราคาโปรไม่ถูกต้อง" };

    const baseParse = parseBahtInputStrict(activeForm.eligibleBaseBaht, {
      allowEmpty: true,
      labelTh: "ฐานคิดค่าคอมฯ",
    });
    if (!baseParse.ok) return { draft: null, errorTh: baseParse.errorTh ?? "ฐานคิดค่าคอมฯ ไม่ถูกต้อง" };

    const rateParse = parsePercentInputStrict(activeForm.commissionPct, {
      allowEmpty: true,
      labelTh: "อัตราค่าคอมฯ (%)",
    });
    if (!rateParse.ok) return { draft: null, errorTh: rateParse.errorTh ?? "อัตราค่าคอมฯ ไม่ถูกต้อง" };

    const fixedCommParse = parseBahtInputStrict(activeForm.commissionFixedBaht, {
      allowEmpty: true,
      labelTh: "ค่าคอมฯ ต่อชิ้น (บาท)",
    });
    if (!fixedCommParse.ok) {
      return { draft: null, errorTh: fixedCommParse.errorTh ?? "ค่าคอมฯ ต่อชิ้นไม่ถูกต้อง" };
    }

    const capParse = parseBahtInputStrict(activeForm.capBaht, {
      allowEmpty: true,
      labelTh: "เพดานค่าคอมฯ (บาท)",
    });
    if (!capParse.ok) return { draft: null, errorTh: capParse.errorTh ?? "เพดานค่าคอมฯ ไม่ถูกต้อง" };
    if (activeForm.capPolicy === "capped" && capParse.satang === null) {
      return {
        draft: null,
        errorTh: "เมื่อเลือกนโยบายเพดานแบบ 'มีเพดาน' กรุณากรอกจำนวนเพดาน (บาท) รองรับ 0 ได้",
      };
    }

    let stockVal: number | null = null;
    if (activeForm.stock.trim() !== "") {
      if (!/^\d+$/.test(activeForm.stock.trim())) {
        return { draft: null, errorTh: "สต๊อกต้องเป็นจำนวนเต็มไม่ติดลบ" };
      }
      stockVal = parseInt(activeForm.stock.trim(), 10);
    }

    let ratingVal: number | null = null;
    if (activeForm.rating.trim() !== "") {
      const n = Number(activeForm.rating.trim());
      if (!Number.isFinite(n) || n < 0 || n > 5) {
        return { draft: null, errorTh: "คะแนนต้องอยู่ระหว่าง 0 ถึง 5" };
      }
      ratingVal = Math.round(n * 100) / 100;
    }

    let reviewVal: number | null = null;
    if (activeForm.reviewCount.trim() !== "") {
      if (!/^\d+$/.test(activeForm.reviewCount.trim())) {
        return { draft: null, errorTh: "จำนวนรีวิวต้องเป็นจำนวนเต็มไม่ติดลบ" };
      }
      reviewVal = parseInt(activeForm.reviewCount.trim(), 10);
    }

    // Resolve externalProductId if user typed a URL or ID directly
    let extId = activeForm.externalProductId.trim() || null;
    let shopId = activeForm.shopId.trim() || null;
    let sourceUrl = activeForm.sourceUrl.trim() || null;
    const rawIdOrUrl = activeForm.productIdOrUrl.trim();
    if (rawIdOrUrl) {
      const resolved = resolveProductInput(rawIdOrUrl, platform);
      if (resolved.ok && resolved.productId) {
        extId = resolved.productId;
        shopId = resolved.shopId ?? shopId;
        sourceUrl = resolved.cleanProductUrl ?? sourceUrl;
      } else if (/^\d{6,25}$/.test(rawIdOrUrl)) {
        extId = rawIdOrUrl;
      }
    }

    const observedAt = new Date().toISOString();
    const baseDraft = createEmptyImportDraftRow({
      platform,
      importMethod: "screenshot",
      observedAt,
    });

    baseDraft.externalProductId = extId;
    baseDraft.shopId = shopId;
    baseDraft.shopName = activeForm.shopName.trim() || null;
    baseDraft.title = activeForm.title.trim() || null;
    baseDraft.skuId = null;
    baseDraft.isProductLevel = true;
    baseDraft.listPriceSatang = listParse.satang;
    baseDraft.promoPriceSatang = promoParse.satang;
    baseDraft.eligibleBaseSatang = baseParse.satang;
    baseDraft.priceRangeMinSatang = activeExtraction?.extracted.priceRangeMinSatang ?? null;
    baseDraft.priceRangeMaxSatang = activeExtraction?.extracted.priceRangeMaxSatang ?? null;
    baseDraft.commissionBps = rateParse.bps;
    baseDraft.commissionFixedSatang = fixedCommParse.satang;
    baseDraft.capPolicy = activeForm.capPolicy;
    baseDraft.capSatang = activeForm.capPolicy === "capped" ? capParse.satang : null;
    baseDraft.stock = stockVal;
    baseDraft.rating = ratingVal;
    baseDraft.reviewCount = reviewVal;
    baseDraft.salesCountText = activeForm.salesCountText.trim() || null;
    baseDraft.sourceUrl = sourceUrl;

    if (activeCroppedImage) {
      baseDraft.imageMediaId = activeCroppedImage.imageId;
      baseDraft.imagePreviewUrl = activeCroppedImage.imageUrl;
      baseDraft.provenance.imageMediaId = {
        sourceMethod: "screenshot",
        userEdited: true,
        confirmed: true,
        observedAt,
      };
    }

    // Preserve ONLY confirmed text provenance & real OCR evidence — NEVER raw screenshot image bytes!
    const evMap = activeExtraction?.fieldEvidence ?? {};
    const fieldValues: Record<string, unknown> = {
      externalProductId: baseDraft.externalProductId,
      shopName: baseDraft.shopName,
      title: baseDraft.title,
      listPriceSatang: baseDraft.listPriceSatang,
      promoPriceSatang: baseDraft.promoPriceSatang,
      eligibleBaseSatang: baseDraft.eligibleBaseSatang,
      commissionBps: baseDraft.commissionBps,
      commissionFixedSatang: baseDraft.commissionFixedSatang,
      capPolicy: baseDraft.capPolicy,
      capSatang: baseDraft.capSatang,
      stock: baseDraft.stock,
      rating: baseDraft.rating,
      reviewCount: baseDraft.reviewCount,
      salesCountText: baseDraft.salesCountText,
    };

    for (const [k, v] of Object.entries(fieldValues)) {
      if (v === null || v === undefined || v === "" || (k === "capPolicy" && v === "unknown")) {
        continue;
      }
      const ev = evMap[k];
      const wasEdited = Boolean(activeForm.editedKeys[k]);
      baseDraft.provenance[k] = {
        sourceMethod: wasEdited ? "manual" : "screenshot",
        rawText: ev?.matchedText,
        confidence: wasEdited ? null : (ev?.confidence ?? null),
        bbox: wasEdited ? null : (ev?.bbox ?? null),
        userEdited: wasEdited,
        confirmed: true,
        observedAt,
      };
    }

    const unconfirmed: string[] = [];
    if (!baseDraft.externalProductId) unconfirmed.push("externalProductId");
    if (!baseDraft.title) unconfirmed.push("title");
    if (baseDraft.eligibleBaseSatang === null) unconfirmed.push("eligibleBaseSatang");
    if (baseDraft.capPolicy === "unknown") unconfirmed.push("capPolicy");
    baseDraft.unconfirmedFields = unconfirmed;

    return { draft: baseDraft };
  }, [activeForm, activeExtraction, activeCroppedImage, platform]);

  const handleMergeClick = () => {
    const { draft, errorTh } = buildDraftFromCurrentForm();
    if (!draft) {
      setActionFeedback({ type: "err", text: errorTh ?? "ข้อมูลไม่ถูกต้อง" });
      return;
    }
    const res = onMergeIntoActiveDraft(draft);
    setActionFeedback({
      type: res.ok ? (res.conflictsCount > 0 ? "warn" : "ok") : "err",
      text: res.messageTh,
    });
  };

  const handleSendToReviewClick = () => {
    const { draft, errorTh } = buildDraftFromCurrentForm();
    if (!draft) {
      setActionFeedback({ type: "err", text: errorTh ?? "ข้อมูลไม่ถูกต้อง" });
      return;
    }
    onAddDraftAndReview(draft);
  };

  const handleSaveAsIncompleteDraft = async () => {
    const { draft, errorTh } = buildDraftFromCurrentForm();
    if (!draft) {
      setActionFeedback({ type: "err", text: errorTh ?? "ข้อมูลไม่ถูกต้อง" });
      return;
    }
    setSavingDraft(true);
    setActionFeedback(null);
    try {
      // Strictly send ONLY structured text fields — NEVER any screenshot image data!
      const res = await fetch("/api/imports/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          accountId,
          title: draft.title || draft.externalProductId || "ร่างจากรูปแคป",
          rows: [draft],
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setActionFeedback({ type: "err", text: data.messageTh || "บันทึกร่างไม่สำเร็จ" });
        return;
      }
      setActionFeedback({
        type: "ok",
        text: "บันทึกร่างแยกจากคลังสินค้าแล้ว (เฉพาะข้อความที่ยืนยัน ไม่ส่งรูปแคปเข้าเซิร์ฟเวอร์)",
      });
    } catch {
      setActionFeedback({ type: "err", text: "ไม่สามารถบันทึกร่างได้ในขณะนี้" });
    } finally {
      setSavingDraft(false);
    }
  };

  const renderConfidenceBadge = (fieldKey: string) => {
    if (activeForm.editedKeys[fieldKey]) {
      return (
        <span className="rounded bg-[var(--pk-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-accent)]">
          ผู้ใช้ยืนยันแล้ว
        </span>
      );
    }
    const ev = activeExtraction?.fieldEvidence[fieldKey];
    if (!ev) return null;
    if (ev.needsReview || ev.confidence === null) {
      return (
        <span
          data-testid={`ocr-badge-${fieldKey}`}
          className="rounded bg-[var(--pk-warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-warning)]"
        >
          กรุณาตรวจ{ev.confidence !== null ? ` (${ev.confidence}%)` : ""}
        </span>
      );
    }
    return (
      <span
        data-testid={`ocr-badge-${fieldKey}`}
        className="rounded bg-[var(--pk-success-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-success)]"
      >
        OCR {ev.confidence}%
      </span>
    );
  };

  const hasActiveQueueJobs = queueItems.some(
    (it) => it.status === "queued" || it.status === "running"
  );

  // Real highlight boxes from Tesseract word bboxes (ONLY when real coords exist and preprocess unchanged)
  const highlightBoxes = useMemo(() => {
    if (!showHighlights || !selectedItem?.result || !activeExtraction || preprocessDiffersFromLastRun) {
      return [];
    }
    const w = selectedItem.result.processedWidth;
    const h = selectedItem.result.processedHeight;
    if (!w || !h) return [];

    return Object.entries(activeExtraction.fieldEvidence)
      .filter(([, ev]) => Boolean(ev.bbox))
      .map(([field, ev]) => ({
        field,
        bbox: ev.bbox!,
        leftPct: (ev.bbox!.x0 / w) * 100,
        topPct: (ev.bbox!.y0 / h) * 100,
        widthPct: Math.max(1, ((ev.bbox!.x1 - ev.bbox!.x0) / w) * 100),
        heightPct: Math.max(1, ((ev.bbox!.y1 - ev.bbox!.y0) / h) * 100),
      }));
  }, [showHighlights, selectedItem, activeExtraction, preprocessDiffersFromLastRun]);

  return (
    <div className="space-y-4">
      {/* Privacy & 100% Local Offline OCR Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--pk-accent)]/30 bg-[var(--pk-accent-soft)]/50 p-3 text-xs text-[var(--pk-text-secondary)]">
        <ShieldCheck className="size-4 shrink-0 mt-0.5 text-[var(--pk-accent)]" aria-hidden="true" />
        <div>
          <p className="font-bold text-[var(--pk-text)]">
            อ่านรูปแคปด้วย OCR บนอุปกรณ์ของคุณ 100% (ภาษาไทย + อังกฤษ ทำงานออฟไลน์ได้)
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--pk-text-muted)]">
            ภาพหน้าจอจะอยู่บนเครื่องเท่านั้น ไม่ส่งขึ้นเซิร์ฟเวอร์ ไม่เก็บรูปใน log หรือ analytics และบันทึกเฉพาะช่องข้อมูลที่ผู้ใช้ตรวจยืนยันแล้ว (ภาพแคปไม่ได้ให้สิทธิ์ใช้ในคลิปโดยอัตโนมัติ)
          </p>
        </div>
      </div>

      {/* Active Draft Link Banner (T13 Cross-Tab Enrichment) */}
      {activeDraft && (
        <div
          data-testid="screenshot-linked-draft-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pk-info)]/30 bg-[var(--pk-info-soft)] p-3 text-xs text-[var(--pk-info)]"
        >
          <div className="flex items-center gap-2">
            <Link2 className="size-4 shrink-0" aria-hidden="true" />
            <span>
              เชื่อมกับร่างสินค้าอยู่:{" "}
              <strong className="font-mono">
                {activeDraft.externalProductId ?? "(ยังไม่มีรหัส)"}
              </strong>
              {activeDraft.title ? ` • ${activeDraft.title}` : ""} — อ่านรูปแคปแล้วกด{" "}
              <strong>&ldquo;รวมเข้าร่างสินค้าที่เลือกอยู่&rdquo;</strong> เพื่อรวมเป็น 1 รายการ
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToReview}
            className="rounded-md border border-current px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
          >
            ดูร่างในขั้นตรวจ
          </button>
        </div>
      )}

      {/* Upload / Drag-and-drop / Mobile Picker */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) {
            void handleFilesAdded(e.dataTransfer.files);
          }
        }}
        className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
          dragActive
            ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)]/50"
            : "border-[var(--pk-border-input)] bg-[var(--pk-surface-subtle)]/40"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]">
              <ImagePlus className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--pk-text)]">
                เลือกรูปแคปหน้าจอสินค้า (PNG, JPEG, WebP) หรือวางด้วย Ctrl+V / Cmd+V
              </p>
              <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">
                เลือกพร้อมกันหลายรูปได้ ระบบจะเข้าคิวอ่านทีละรูปด้วย Web Worker เดียวเพื่อประหยัดหน่วยความจำ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer">
              <Upload className="size-4" aria-hidden="true" />
              เลือกรูปจากเครื่อง / มือถือ
              <input
                data-testid="screenshot-file-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleFilesAdded(e.target.files);
                  }
                  e.target.value = "";
                }}
                className="sr-only"
              />
            </label>

            {hasActiveQueueJobs && (
              <button
                type="button"
                data-testid="ocr-cancel-all-btn"
                onClick={() => queueRef.current?.cancelAll()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--pk-danger)] bg-[var(--pk-danger-soft)] px-3 py-2 text-xs font-semibold text-[var(--pk-danger)] cursor-pointer"
              >
                <SquareX className="size-4" aria-hidden="true" />
                ยกเลิกคิวทั้งหมด
              </button>
            )}
          </div>
        </div>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--pk-danger)] flex items-center gap-2"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>{uploadError}</span>
        </div>
      )}

      {/* Multi-Image Queue Strip */}
      {queueItems.length > 0 && (
        <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--pk-text)]">
              คิวรูปภาพ ({queueItems.length} รูป)
            </span>
            <span className="text-[11px] text-[var(--pk-text-muted)]">
              คลิกเลือกรูปเพื่อหมุน ครอป ปรับความชัด และตรวจค่าที่อ่านได้
            </span>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {queueItems.map((item, idx) => {
              const isSelected = selectedItem?.id === item.id;
              return (
                <div
                  key={item.id}
                  data-testid={`ocr-queue-item-${idx}`}
                  className={`min-w-[200px] max-w-[240px] shrink-0 rounded-lg border p-2.5 text-xs transition-colors ${
                    isSelected
                      ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)]/40"
                      : "border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <p className="truncate font-semibold text-[var(--pk-text)]">
                        {idx + 1}. {item.fileName}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--pk-text-muted)] flex items-center gap-1">
                        {item.status === "running" && (
                          <Loader2 className="size-3 animate-spin text-[var(--pk-accent)]" />
                        )}
                        {item.status === "done" && (
                          <CheckCircle2 className="size-3 text-[var(--pk-success)]" />
                        )}
                        {item.status === "error" && (
                          <XCircle className="size-3 text-[var(--pk-danger)]" />
                        )}
                        <span className="truncate">{item.statusLabelTh}</span>
                      </p>
                    </button>

                    <div className="flex items-center gap-1">
                      {(item.status === "queued" || item.status === "running") && (
                        <button
                          type="button"
                          onClick={() => queueRef.current?.cancelItem(item.id)}
                          aria-label={`ยกเลิกอ่านภาพ ${item.fileName}`}
                          title="ยกเลิก"
                          className="rounded p-1 text-[var(--pk-warning)] hover:bg-[var(--pk-warning-soft)] cursor-pointer"
                        >
                          <SquareX className="size-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          queueRef.current?.remove(item.id);
                          if (selectedId === item.id) {
                            setSelectedId(null);
                          }
                        }}
                        aria-label={`ลบรูป ${item.fileName}`}
                        title="ลบรูป"
                        className="rounded p-1 text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Per-image progress bar */}
                  {(item.status === "running" || item.status === "queued") && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--pk-border)]">
                      <div
                        className="h-full bg-[var(--pk-accent)] transition-all"
                        style={{ width: `${Math.max(8, Math.round(item.progress * 100))}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Side-by-Side Preview + Editable Parsed Fields */}
      {selectedItem && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Column: Image Canvas, Rotate, Crop, Enhance, Word Highlights, Raw Text */}
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3 space-y-3">
              {/* Image Toolbar */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="ocr-rotate-btn"
                  onClick={() => {
                    const nextDeg = (((activePreprocess.rotationDeg ?? 0) + 90) % 360) as
                      | 0
                      | 90
                      | 180
                      | 270;
                    updateSelectedPreprocess({ rotationDeg: nextDeg });
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer"
                >
                  <RotateCw className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
                  หมุน 90° ({activePreprocess.rotationDeg ?? 0}°)
                </button>

                <button
                  type="button"
                  data-testid="ocr-crop-toggle-btn"
                  aria-pressed={cropMode}
                  onClick={() => setCropMode((v) => !v)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    cropMode || activePreprocess.crop
                      ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
                      : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text)]"
                  }`}
                >
                  <Crop className="size-3.5" aria-hidden="true" />
                  ครอปพื้นที่
                </button>

                <button
                  type="button"
                  data-testid="ocr-enhance-toggle"
                  aria-pressed={Boolean(activePreprocess.enhance)}
                  onClick={() =>
                    updateSelectedPreprocess({ enhance: !activePreprocess.enhance })
                  }
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    activePreprocess.enhance
                      ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)]"
                      : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text)]"
                  }`}
                >
                  <Contrast className="size-3.5" aria-hidden="true" />
                  ปรับชัด/ขาวดำ
                </button>

                <button
                  type="button"
                  data-testid="ocr-rerun-btn"
                  onClick={handleRerunOcr}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    preprocessDiffersFromLastRun
                      ? "bg-[var(--pk-accent)] text-[var(--pk-on-accent)] hover:bg-[var(--pk-accent-hover)]"
                      : "border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] text-[var(--pk-text)] hover:border-[var(--pk-accent)]"
                  }`}
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  อ่าน OCR ใหม่
                </button>
              </div>

              {/* Crop Presets & Accessible Sliders */}
              {(cropMode || activePreprocess.crop) && (
                <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-2.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-semibold text-[var(--pk-text)]">
                      ลากกรอบบนภาพหรือเลือกบริเวณ (เหมาะกับภาพที่มีหลายสินค้า)
                    </span>
                    {activePreprocess.crop && (
                      <button
                        type="button"
                        onClick={() => updateSelectedPreprocess({ crop: null })}
                        className="text-[11px] font-semibold text-[var(--pk-danger)] underline cursor-pointer"
                      >
                        รีเซ็ตครอป
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CROP_PRESETS.map((preset) => (
                      <button
                        key={preset.labelTh}
                        type="button"
                        onClick={() => updateSelectedPreprocess({ crop: preset.crop })}
                        className="rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-medium text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
                      >
                        {preset.labelTh}
                      </button>
                    ))}
                  </div>
                  {activePreprocess.crop && (
                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                      <label className="flex flex-col gap-0.5">
                        <span>ซ้าย ({Math.round(activePreprocess.crop.x * 100)}%)</span>
                        <input
                          type="range"
                          min={0}
                          max={90}
                          value={Math.round(activePreprocess.crop.x * 100)}
                          onChange={(e) => {
                            const x = Number(e.target.value) / 100;
                            const c = activePreprocess.crop!;
                            updateSelectedPreprocess({
                              crop: { ...c, x, width: Math.min(c.width, 1 - x) },
                            });
                          }}
                          className="accent-[var(--pk-accent)]"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span>บน ({Math.round(activePreprocess.crop.y * 100)}%)</span>
                        <input
                          type="range"
                          min={0}
                          max={90}
                          value={Math.round(activePreprocess.crop.y * 100)}
                          onChange={(e) => {
                            const y = Number(e.target.value) / 100;
                            const c = activePreprocess.crop!;
                            updateSelectedPreprocess({
                              crop: { ...c, y, height: Math.min(c.height, 1 - y) },
                            });
                          }}
                          className="accent-[var(--pk-accent)]"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span>กว้าง ({Math.round(activePreprocess.crop.width * 100)}%)</span>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={Math.round(activePreprocess.crop.width * 100)}
                          onChange={(e) => {
                            const w = Number(e.target.value) / 100;
                            const c = activePreprocess.crop!;
                            updateSelectedPreprocess({
                              crop: { ...c, width: Math.min(w, 1 - c.x) },
                            });
                          }}
                          className="accent-[var(--pk-accent)]"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span>สูง ({Math.round(activePreprocess.crop.height * 100)}%)</span>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={Math.round(activePreprocess.crop.height * 100)}
                          onChange={(e) => {
                            const h = Number(e.target.value) / 100;
                            const c = activePreprocess.crop!;
                            updateSelectedPreprocess({
                              crop: { ...c, height: Math.min(h, 1 - c.y) },
                            });
                          }}
                          className="accent-[var(--pk-accent)]"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* Canvas Preview + Crop Overlay + Real Word Bbox Highlights */}
              <div
                ref={previewContainerRef}
                onPointerDown={handleCropPointerDown}
                onPointerMove={handleCropPointerMove}
                onPointerUp={handleCropPointerUp}
                className={`relative overflow-hidden rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] select-none ${
                  cropMode ? "cursor-crosshair touch-none" : ""
                }`}
              >
                <canvas
                  ref={previewCanvasRef}
                  aria-label={`ตัวอย่างภาพแคป ${selectedItem.fileName}`}
                  className="block w-full h-auto max-h-[380px] object-contain mx-auto"
                />

                {/* Real OCR Word Highlight Boxes */}
                {highlightBoxes.map((hb) => {
                  const isFocused = focusedField === hb.field;
                  return (
                    <div
                      key={hb.field}
                      style={{
                        left: `${hb.leftPct}%`,
                        top: `${hb.topPct}%`,
                        width: `${hb.widthPct}%`,
                        height: `${hb.heightPct}%`,
                      }}
                      title={hb.field}
                      className={`pointer-events-none absolute rounded border transition-all ${
                        isFocused
                          ? "border-2 border-[var(--pk-accent)] bg-[var(--pk-accent)]/25 z-20"
                          : "border-[var(--pk-info)]/70 bg-[var(--pk-info)]/10 z-10"
                      }`}
                    />
                  );
                })}

                {/* Active Crop Box Overlay */}
                {activePreprocess.crop && (
                  <div
                    style={{
                      left: `${activePreprocess.crop.x * 100}%`,
                      top: `${activePreprocess.crop.y * 100}%`,
                      width: `${activePreprocess.crop.width * 100}%`,
                      height: `${activePreprocess.crop.height * 100}%`,
                    }}
                    className="pointer-events-none absolute border-2 border-dashed border-[var(--pk-warning)] bg-[var(--pk-warning)]/15 z-30"
                  />
                )}
              </div>

              {/* OCR Status + Highlight Toggle + Collapsible Raw OCR Text */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--pk-text-muted)]">
                <div>
                  {selectedItem.status === "done" && selectedItem.result ? (
                    <span data-testid="ocr-result-meta">
                      ความมั่นใจเฉลี่ย OCR:{" "}
                      <strong className="text-[var(--pk-text)]">
                        {Math.round(selectedItem.result.confidence)}%
                      </strong>{" "}
                      ({selectedItem.result.durationMs} ms)
                    </span>
                  ) : (
                    <span>{selectedItem.statusLabelTh}</span>
                  )}
                </div>

                {highlightBoxes.length > 0 && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showHighlights}
                      onChange={(e) => setShowHighlights(e.target.checked)}
                      className="accent-[var(--pk-accent)]"
                    />
                    <Eye className="size-3" aria-hidden="true" />
                    <span>ไฮไลต์ตำแหน่งข้อความจริง ({highlightBoxes.length})</span>
                  </label>
                )}
              </div>

              {selectedItem.status === "error" && (
                <div
                  role="alert"
                  className="rounded-lg bg-[var(--pk-danger-soft)] p-2.5 text-xs text-[var(--pk-danger)]"
                >
                  <p className="font-bold">{selectedItem.errorTh || "อ่านข้อความจากภาพไม่สำเร็จ"}</p>
                  <p className="mt-0.5 text-[var(--pk-text-secondary)]">
                    ลองหมุนภาพ ครอปเฉพาะบริเวณข้อความ หรือเปิดโหมดปรับชัดแล้วกด &ldquo;อ่าน OCR ใหม่&rdquo; — หรือกรอกข้อมูลในช่องด้านขวาต่อได้ทันที (ระบบไม่สลับไปใช้บริการออนไลน์)
                  </p>
                </div>
              )}

              {/* Save Cropped Region Only as Local Product Image */}
              <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-2.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-[var(--pk-text)] flex items-center gap-1.5">
                    <ImagePlus className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
                    รูปสินค้าจากกรอบที่ครอป (เก็บเฉพาะในเครื่อง)
                  </span>
                  {!hasPartialCrop && (
                    <button
                      type="button"
                      data-testid="ocr-select-product-crop-btn"
                      onClick={() => {
                        setCropMode(true);
                        updateSelectedPreprocess({
                          crop: { x: 0.04, y: 0.04, width: 0.42, height: 0.42 },
                        });
                      }}
                      className="text-[11px] font-semibold text-[var(--pk-accent)] underline cursor-pointer"
                    >
                      เลือกกรอบครอปภาพสินค้า
                    </button>
                  )}
                </div>

                {activeCroppedImage ? (
                  <div className="flex items-center justify-between gap-2.5 rounded-lg border border-[var(--pk-success)]/30 bg-[var(--pk-surface)] p-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeCroppedImage.imageUrl}
                        alt="ตัวอย่างรูปสินค้าที่ครอปแล้ว"
                        data-testid="ocr-cropped-image-preview"
                        className="size-12 rounded-md border border-[var(--pk-border)] object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--pk-success)] truncate">
                          แนบรูปที่ครอปกับร่างแล้ว
                        </p>
                        <p className="text-[11px] text-[var(--pk-text-muted)] tabular-nums">
                          {activeCroppedImage.width}×{activeCroppedImage.height}px • เฉพาะกรอบที่ครอป
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="ocr-remove-cropped-image-btn"
                      onClick={() => void handleRemoveCroppedProductImage()}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-[var(--pk-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-danger)] hover:border-[var(--pk-danger)] cursor-pointer shrink-0"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      ลบรูป
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--pk-text-muted)]">
                    {hasPartialCrop
                      ? "พร้อมบันทึกเฉพาะบริเวณในกรอบเส้นประเป็นรูปสินค้า (ย่อขนาดอัตโนมัติ ≤ 640px)"
                      : "กด \"ครอปพื้นที่\" แล้วลากกรอบเฉพาะตัวสินค้าก่อน เพื่อไม่บันทึกภาพแคปทั้งหน้าจอ"}
                  </p>
                )}

                <label className="flex items-start gap-2 text-[11px] text-[var(--pk-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="ocr-crop-rights-checkbox"
                    checked={cropRightsConfirmed}
                    onChange={(e) => setCropRightsConfirmed(e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-[var(--pk-accent)]"
                  />
                  <span>
                    ฉันมีสิทธิ์ใช้เฉพาะกรอบภาพสินค้าที่ครอปนี้ในเครื่อง (ไม่บันทึกภาพแคปทั้งหน้า)
                  </span>
                </label>

                <button
                  type="button"
                  data-testid="ocr-save-cropped-image-btn"
                  disabled={!cropRightsConfirmed || !hasPartialCrop || savingCroppedImage}
                  onClick={() => void handleSaveCroppedProductImage()}
                  className="w-full inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--pk-accent)] hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {savingCroppedImage ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Crop className="size-3.5" aria-hidden="true" />
                  )}
                  {savingCroppedImage
                    ? "กำลังครอปและบันทึก..."
                    : "บันทึกกรอบที่ครอปเป็นรูปสินค้า"}
                </button>

                {cropImageFeedback && (
                  <p
                    role={cropImageFeedback.type === "err" ? "alert" : "status"}
                    className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
                      cropImageFeedback.type === "err"
                        ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                        : "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                    }`}
                  >
                    {cropImageFeedback.text}
                  </p>
                )}
              </div>

              {/* Collapsible Raw OCR Text */}
              <div className="border-t border-[var(--pk-border)] pt-2">
                <button
                  type="button"
                  data-testid="toggle-ocr-raw-text-btn"
                  onClick={() => setRawTextOpen((v) => !v)}
                  className="flex w-full min-h-[34px] items-center justify-between text-xs font-semibold text-[var(--pk-text-secondary)] cursor-pointer"
                >
                  <span>ข้อความดิบที่ OCR อ่านได้ (แยกจากค่าที่ตีความ)</span>
                  {rawTextOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                </button>
                {rawTextOpen && (
                  <pre
                    data-testid="ocr-raw-text"
                    className="mt-1.5 max-h-40 overflow-auto rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] p-2.5 font-mono text-[11px] whitespace-pre-wrap text-[var(--pk-text)]"
                  >
                    {selectedItem.result?.text?.trim() || "(ยังไม่มีข้อความดิบจาก OCR)"}
                  </pre>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Editable Parsed Fields, Warnings, Live Commission, Actions */}
          <div className="lg:col-span-7 space-y-3">
            {/* Context Safety Warnings (e.g., 35% OFF ignored from commission, 1.2K ignored from stock, no Product ID) */}
            {activeExtraction && (activeExtraction.warnings.length > 0 || activeExtraction.extracted.salesCountText) && (
              <div
                role="status"
                data-testid="ocr-context-warnings"
                className="rounded-xl border border-[var(--pk-warning)]/30 bg-[var(--pk-warning-soft)] p-3 text-xs text-[var(--pk-warning)] space-y-1"
              >
                {activeExtraction.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{w}</span>
                  </div>
                ))}
                {activeExtraction.extracted.salesCountText && (
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      ตรวจพบยอดขาย &ldquo;{activeExtraction.extracted.salesCountText}&rdquo; แยกเก็บเป็นข้อความยอดขาย ไม่นำมาใส่เป็นจำนวนสต๊อกคงเหลือ
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Editable Fields Form */}
            <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pk-border)] pb-2">
                <h3 className="text-xs font-bold text-[var(--pk-text)]">
                  ตรวจและแก้ไขข้อมูลที่อ่านได้ ({PLATFORM_META[platform].label})
                </h3>
                <span className="text-[11px] text-[var(--pk-text-muted)]">
                  กรุณาตรวจตัวเลข ราคา และรหัสสินค้าทุกครั้งก่อนบันทึก
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {/* Title */}
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ocr-field-title" className="font-semibold text-[var(--pk-text-secondary)]">
                      ชื่อสินค้า *
                    </label>
                    {renderConfidenceBadge("title")}
                  </div>
                  <input
                    id="ocr-field-title"
                    data-testid="ocr-input-title"
                    type="text"
                    value={activeForm.title}
                    onFocus={() => setFocusedField("title")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => updateFormField("title", e.target.value, "title")}
                    placeholder="เช่น พัดลมตั้งโต๊ะ รุ่นลมเย็น"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
                  />
                </div>

                {/* Product ID / URL */}
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ocr-field-id" className="font-semibold text-[var(--pk-text-secondary)]">
                      รหัสสินค้าหรือลิงก์เต็ม (จำเป็นเมื่อบันทึกเข้าคลัง)
                    </label>
                    {renderConfidenceBadge("externalProductId")}
                  </div>
                  <input
                    id="ocr-field-id"
                    data-testid="ocr-input-product-id"
                    type="text"
                    value={activeForm.productIdOrUrl}
                    onFocus={() => setFocusedField("externalProductId")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => handleProductIdOrUrlChange(e.target.value)}
                    placeholder="วางลิงก์สินค้าเต็ม หรือกรอกรหัส 6–25 หลัก (หรือรวมเข้าร่างจากแท็บลิงก์)"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 font-mono text-xs text-[var(--pk-text)]"
                  />
                  {activeForm.externalProductId && (
                    <p className="mt-0.5 text-[11px] text-[var(--pk-success)] font-mono">
                      รหัสสินค้าที่ตรวจได้: {activeForm.externalProductId}
                      {activeForm.shopId ? ` (ร้าน ${activeForm.shopId})` : ""}
                    </p>
                  )}
                </div>

                {/* Shop Name */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ocr-field-shop" className="font-semibold text-[var(--pk-text-secondary)]">
                      ชื่อร้านค้า
                    </label>
                    {renderConfidenceBadge("shopName")}
                  </div>
                  <input
                    id="ocr-field-shop"
                    type="text"
                    value={activeForm.shopName}
                    onFocus={() => setFocusedField("shopName")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => updateFormField("shopName", e.target.value, "shopName")}
                    placeholder="ชื่อร้าน"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
                  />
                </div>

                {/* List Price */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ocr-field-list-price" className="font-semibold text-[var(--pk-text-secondary)]">
                      ราคาเต็ม (บาท)
                    </label>
                    {renderConfidenceBadge("listPriceSatang")}
                  </div>
                  <input
                    id="ocr-field-list-price"
                    data-testid="ocr-input-list-price"
                    type="text"
                    inputMode="decimal"
                    value={activeForm.listPriceBaht}
                    onFocus={() => setFocusedField("listPriceSatang")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) =>
                      updateFormField("listPriceBaht", e.target.value, "listPriceSatang")
                    }
                    placeholder="เช่น 599"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
                  />
                </div>

                {/* Promo Price */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ocr-field-promo-price" className="font-semibold text-[var(--pk-text-secondary)]">
                      ราคาโปร / ราคาพิเศษ (บาท)
                    </label>
                    {renderConfidenceBadge("promoPriceSatang")}
                  </div>
                  <input
                    id="ocr-field-promo-price"
                    data-testid="ocr-input-promo-price"
                    type="text"
                    inputMode="decimal"
                    value={activeForm.promoPriceBaht}
                    onFocus={() => setFocusedField("promoPriceSatang")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) =>
                      updateFormField("promoPriceBaht", e.target.value, "promoPriceSatang")
                    }
                    placeholder="เช่น 389.35"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
                  />
                </div>

                {/* Eligible Base (Explicit User Assumption) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ocr-field-base" className="font-semibold text-[var(--pk-text-secondary)]">
                      ฐานคิดค่าคอมฯ สุทธิ (บาท)
                    </label>
                    {activeForm.eligibleBaseIsAssumption ? (
                      <span className="rounded bg-[var(--pk-info-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-info)]">
                        สมมติฐาน
                      </span>
                    ) : (
                      <span className="rounded bg-[var(--pk-warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pk-warning)]">
                        กรุณาตรวจ
                      </span>
                    )}
                  </div>
                  <input
                    id="ocr-field-base"
                    data-testid="ocr-input-eligible-base"
                    type="text"
                    inputMode="decimal"
                    value={activeForm.eligibleBaseBaht}
                    onChange={(e) => {
                      updateFormField("eligibleBaseBaht", e.target.value, "eligibleBaseSatang");
                    }}
                    placeholder="กรอกฐานสุทธิ หรือกดใช้ราคาโปรด้านล่าง"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
                  />
                  {(activeForm.promoPriceBaht || activeForm.listPriceBaht) && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {activeForm.promoPriceBaht && (
                        <button
                          type="button"
                          onClick={() => {
                            updateFormField(
                              "eligibleBaseBaht",
                              activeForm.promoPriceBaht,
                              "eligibleBaseSatang"
                            );
                            updateFormField("eligibleBaseIsAssumption", true);
                          }}
                          className="rounded border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pk-accent)] cursor-pointer"
                        >
                          ลองใช้ราคาโปร (฿{activeForm.promoPriceBaht}) เป็นสมมติฐาน
                        </button>
                      )}
                      {activeForm.listPriceBaht && (
                        <button
                          type="button"
                          onClick={() => {
                            updateFormField(
                              "eligibleBaseBaht",
                              activeForm.listPriceBaht,
                              "eligibleBaseSatang"
                            );
                            updateFormField("eligibleBaseIsAssumption", true);
                          }}
                          className="rounded border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pk-text-secondary)] cursor-pointer"
                        >
                          ลองใช้ราคาเต็ม (฿{activeForm.listPriceBaht})
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Commission % */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ocr-field-comm-pct" className="font-semibold text-[var(--pk-text-secondary)]">
                      อัตราค่าคอมฯ (%)
                    </label>
                    {renderConfidenceBadge("commissionBps")}
                  </div>
                  <input
                    id="ocr-field-comm-pct"
                    data-testid="ocr-input-commission-pct"
                    type="text"
                    inputMode="decimal"
                    value={activeForm.commissionPct}
                    onFocus={() => setFocusedField("commissionBps")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) =>
                      updateFormField("commissionPct", e.target.value, "commissionBps")
                    }
                    placeholder="เช่น 12 (ไม่นำส่วนลด % มาใส่)"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
                  />
                </div>

                {/* Cap Policy & Cap THB */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="ocr-field-cap-policy" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                      เพดานค่าคอมฯ
                    </label>
                    <select
                      id="ocr-field-cap-policy"
                      data-testid="ocr-select-cap-policy"
                      value={activeForm.capPolicy}
                      onChange={(e) =>
                        updateFormField("capPolicy", e.target.value as CapPolicy, "capPolicy")
                      }
                      className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2 py-2 text-xs text-[var(--pk-text)]"
                    >
                      <option value="unknown">ไม่ทราบเพดาน</option>
                      <option value="none">ไม่มีเพดาน</option>
                      <option value="capped">มีเพดาน (ระบุบาท)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ocr-field-cap-baht" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                      เพดาน (บาท)
                    </label>
                    <input
                      id="ocr-field-cap-baht"
                      type="text"
                      inputMode="decimal"
                      disabled={activeForm.capPolicy !== "capped"}
                      value={activeForm.capBaht}
                      onChange={(e) => updateFormField("capBaht", e.target.value, "capSatang")}
                      placeholder={activeForm.capPolicy === "capped" ? "เช่น 30" : "—"}
                      className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-2 text-right tabular-nums text-xs text-[var(--pk-text)] disabled:opacity-50"
                    />
                  </div>
                </div>

                {/* Rating, Sales Count Text, Fixed Commission, Stock */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="ocr-field-rating" className="font-semibold text-[var(--pk-text-secondary)]">
                        คะแนน
                      </label>
                      {renderConfidenceBadge("rating")}
                    </div>
                    <input
                      id="ocr-field-rating"
                      type="text"
                      inputMode="decimal"
                      value={activeForm.rating}
                      onFocus={() => setFocusedField("rating")}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) => updateFormField("rating", e.target.value, "rating")}
                      placeholder="เช่น 4.9"
                      className="w-full min-h-[40px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-right tabular-nums text-xs text-[var(--pk-text)]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="ocr-field-sales" className="font-semibold text-[var(--pk-text-secondary)]">
                        ยอดขายที่เห็น
                      </label>
                      {renderConfidenceBadge("salesCountText")}
                    </div>
                    <input
                      id="ocr-field-sales"
                      data-testid="ocr-input-sales"
                      type="text"
                      value={activeForm.salesCountText}
                      onFocus={() => setFocusedField("salesCountText")}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) =>
                        updateFormField("salesCountText", e.target.value, "salesCountText")
                      }
                      placeholder="เช่น 1.2K"
                      className="w-full min-h-[40px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs text-[var(--pk-text)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="ocr-field-fixed-comm" className="font-semibold text-[var(--pk-text-secondary)]">
                        คอมฯ ตรง (บาท/ชิ้น)
                      </label>
                      {renderConfidenceBadge("commissionFixedSatang")}
                    </div>
                    <input
                      id="ocr-field-fixed-comm"
                      type="text"
                      inputMode="decimal"
                      value={activeForm.commissionFixedBaht}
                      onFocus={() => setFocusedField("commissionFixedSatang")}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) =>
                        updateFormField(
                          "commissionFixedBaht",
                          e.target.value,
                          "commissionFixedSatang"
                        )
                      }
                      placeholder="ถ้าภาพบอก ฿/ชิ้น"
                      className="w-full min-h-[40px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-right tabular-nums text-xs text-[var(--pk-text)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="ocr-field-stock" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
                      สต๊อกคงเหลือ (กรอกเอง)
                    </label>
                    <input
                      id="ocr-field-stock"
                      data-testid="ocr-input-stock"
                      type="text"
                      inputMode="numeric"
                      value={activeForm.stock}
                      onChange={(e) => updateFormField("stock", e.target.value, "stock")}
                      placeholder="เว้นว่างหากไม่ทราบ"
                      className="w-full min-h-[40px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-right tabular-nums text-xs text-[var(--pk-text)]"
                    />
                  </div>
                </div>
              </div>

              {/* Live Commission Estimate Strip */}
              <div
                data-testid="ocr-live-commission"
                className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/60 p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--pk-text-secondary)]">
                    ประมาณการค่าคอมฯ ต่อออเดอร์:
                  </span>
                  {liveCommissionPreview.calc.effectiveCommissionSatang !== null ? (
                    <strong className="tabular-nums text-sm text-[var(--pk-accent)]">
                      {formatThbPreciseFromSatang(
                        liveCommissionPreview.calc.effectiveCommissionSatang
                      )}{" "}
                      / ออเดอร์
                    </strong>
                  ) : liveCommissionPreview.calc.preCapCommissionSatang !== null ? (
                    <strong className="tabular-nums text-[var(--pk-warning)]">
                      ก่อนจำกัดเพดาน{" "}
                      {formatThbPreciseFromSatang(
                        liveCommissionPreview.calc.preCapCommissionSatang
                      )}{" "}
                      (ยังไม่ยืนยันยอดสุทธิ)
                    </strong>
                  ) : liveCommissionPreview.fixedCommSatang !== null ? (
                    <strong className="tabular-nums text-[var(--pk-accent)]">
                      {formatThbPreciseFromSatang(liveCommissionPreview.fixedCommSatang)} / ชิ้น (ตามภาพ)
                    </strong>
                  ) : (
                    <span className="text-[var(--pk-text-muted)]">ยังคำนวณไม่ได้</span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[var(--pk-text-muted)]">
                  {liveCommissionPreview.calc.reasonTh}
                </p>
              </div>

              {actionFeedback && (
                <div
                  role="status"
                  className={`rounded-lg px-3 py-2 text-xs font-medium flex items-center gap-2 ${
                    actionFeedback.type === "err"
                      ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                      : actionFeedback.type === "warn"
                        ? "bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
                        : "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                  }`}
                >
                  {actionFeedback.type === "ok" ? (
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{actionFeedback.text}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={() => void handleSaveAsIncompleteDraft()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer disabled:opacity-50"
                >
                  {savingDraft ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
                  )}
                  บันทึกร่างไว้ก่อน
                </button>

                {activeDraft && (
                  <button
                    type="button"
                    data-testid="merge-ocr-to-active-draft-btn"
                    onClick={handleMergeClick}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--pk-info)] px-4 py-2 text-xs font-bold text-white hover:opacity-90 cursor-pointer"
                  >
                    <Layers className="size-4" aria-hidden="true" />
                    รวมเข้าร่างสินค้าที่เลือกอยู่
                  </button>
                )}

                <button
                  type="button"
                  data-testid="ocr-send-to-review-btn"
                  onClick={handleSendToReviewClick}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-2 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer"
                >
                  ส่งเข้าตารางตรวจสอบ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
