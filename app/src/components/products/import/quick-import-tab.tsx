"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  ImagePlus,
  Info,
  Link2,
  Loader2,
  Save,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";
import {
  buildCanonicalProductUrl,
  extractUrlsOrIdsFromText,
  getSafeExternalProductUrl,
  type ExtractedInputEntry,
} from "@/lib/domain/url-resolver";
import {
  resizeImageToLocalBlob,
  uploadProductImage,
} from "@/lib/browser/product-image-upload";
import { ProductThumbnail } from "@/components/source-badge";
import {
  applyUserDraftEdit,
  createEmptyImportDraftRow,
  mergeDraftRows,
  resolveDraftConflict,
  type ImportDraftRow,
} from "@/lib/domain/import-draft";
import {
  calculateCommissionAndBreakEven,
  formatThbPreciseFromSatang,
  parseBahtInputStrict,
  parsePercentInputStrict,
  type CapPolicy,
} from "@/lib/domain/commission";
import {
  DRAFT_FIELD_LABEL_TH,
  formatDraftValueTh,
  formatThaiDateTime,
  IMPORT_METHOD_LABEL_TH,
  type LocalResolveMatch,
  type ResolveCatalogApiResponse,
  type SavedImportDraftItem,
} from "./types";

interface ResolvedQuickItem {
  entry: ExtractedInputEntry;
  localMatches: LocalResolveMatch[];
  checkingLocal: boolean;
  apiMessageTh?: string;
}

function satangToInput(satang: number | null | undefined): string {
  if (satang === null || satang === undefined || !Number.isFinite(satang)) return "";
  const baht = satang / 100;
  return baht % 1 === 0 ? String(baht) : baht.toFixed(2).replace(/0$/, "");
}

function bpsToInput(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "";
  const pct = bps / 100;
  return pct % 1 === 0 ? String(pct) : pct.toFixed(2).replace(/0$/, "");
}

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

function normalizeSavedDraftItem(
  raw: Record<string, unknown>,
  fallbackPlatform: PlatformId,
  fallbackAccountId: string
): SavedImportDraftItem | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  let rows: ImportDraftRow[] = [];
  if (Array.isArray(raw.rows)) {
    rows = raw.rows as ImportDraftRow[];
  } else if (typeof raw.payload_json === "string") {
    try {
      const parsed = JSON.parse(raw.payload_json) as unknown;
      if (Array.isArray(parsed)) rows = parsed as ImportDraftRow[];
      else if (parsed && typeof parsed === "object" && Array.isArray((parsed as { rows?: unknown }).rows)) {
        rows = (parsed as { rows: ImportDraftRow[] }).rows;
      }
    } catch {
      rows = [];
    }
  } else if (raw.payload && typeof raw.payload === "object") {
    const p = raw.payload as { rows?: unknown };
    if (Array.isArray(p.rows)) rows = p.rows as ImportDraftRow[];
  }
  return {
    id,
    platform:
      raw.platform === "shopee" || raw.platform === "tiktok_shop"
        ? raw.platform
        : fallbackPlatform,
    accountId: String(raw.accountId ?? raw.account_id ?? fallbackAccountId),
    title: typeof raw.title === "string" ? raw.title : null,
    revision: String(raw.revision ?? ""),
    status: String(raw.status ?? "draft"),
    rows,
    createdAt: String(raw.createdAt ?? raw.created_at ?? ""),
    updatedAt: String(raw.updatedAt ?? raw.updated_at ?? ""),
  };
}

export interface QuickImportTabProps {
  platform: PlatformId;
  accountId: string;
  activeDraft: ImportDraftRow | null;
  activeDraftSyncVersion: number;
  onUpsertActiveDraft: (nextDraft: ImportDraftRow, bumpSyncVersion?: boolean) => void;
  onAddMultipleDraftsAndReview: (rows: ImportDraftRow[]) => void;
  onAttachScreenshotToDraft: (draft: ImportDraftRow) => void;
  onSendDraftToReview: (draft: ImportDraftRow) => void;
  onOpenProduct?: (productPk: string, variantId?: string | null) => void;
  pasteTextHandlerRef: React.MutableRefObject<((text: string) => void) | null>;
}

export function QuickImportTab({
  platform,
  accountId,
  activeDraft,
  activeDraftSyncVersion,
  onUpsertActiveDraft,
  onAddMultipleDraftsAndReview,
  onAttachScreenshotToDraft,
  onSendDraftToReview,
  onOpenProduct,
  pasteTextHandlerRef,
}: QuickImportTabProps) {
  const [rawInput, setRawInput] = useState("");
  const [resolvedItems, setResolvedItems] = useState<ResolvedQuickItem[]>([]);
  const [resolving, setResolving] = useState(false);
  const [mergeNotice, setMergeNotice] = useState<{
    type: "info" | "warn" | "ok" | "err";
    text: string;
  } | null>(null);

  // Local raw string state for numeric inputs (allows typing "500." or invalid text cleanly)
  const [numericInputsState, setNumericInputsState] = useState<{
    version: number;
    values: Record<string, string>;
    errors: Record<string, string | null>;
  }>({ version: -1, values: {}, errors: {} });

  // Saved Drafts state
  const [savedDraftsOpen, setSavedDraftsOpen] = useState(false);
  const [savedDraftsTick, setSavedDraftsTick] = useState(0);
  const [savedDraftsState, setSavedDraftsState] = useState<{
    settledKey: string | null;
    items: SavedImportDraftItem[];
  }>({ settledKey: null, items: [] });
  const [savingDraft, setSavingDraft] = useState(false);
  const [copiedWrongPlatform, setCopiedWrongPlatform] = useState(false);
  const [imageRightsConfirmed, setImageRightsConfirmed] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUploadFeedback, setImageUploadFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [copiedLinkKind, setCopiedLinkKind] = useState<"source" | "affiliate" | null>(null);

  const resolveAbortRef = useRef<AbortController | null>(null);

  const currentDraft: ImportDraftRow = useMemo(() => {
    if (activeDraft && activeDraft.platform === platform) {
      return activeDraft;
    }
    return createEmptyImportDraftRow({
      platform,
      importMethod: "manual",
      rowId: `quick_${platform}_active`,
    });
  }, [activeDraft, platform]);

  const numericMap = useMemo(() => {
    if (numericInputsState.version === activeDraftSyncVersion) {
      return numericInputsState.values;
    }
    return {};
  }, [numericInputsState, activeDraftSyncVersion]);

  const numericErrors = useMemo(() => {
    if (numericInputsState.version === activeDraftSyncVersion) {
      return numericInputsState.errors;
    }
    return {};
  }, [numericInputsState, activeDraftSyncVersion]);

  const getNumericDisplay = (key: string, fallback: string) =>
    key in numericMap ? numericMap[key] : fallback;

  const setNumericFieldState = (key: string, rawVal: string, errorTh: string | null) => {
    setNumericInputsState((prev) => {
      const baseValues = prev.version === activeDraftSyncVersion ? prev.values : {};
      const baseErrors = prev.version === activeDraftSyncVersion ? prev.errors : {};
      return {
        version: activeDraftSyncVersion,
        values: { ...baseValues, [key]: rawVal },
        errors: { ...baseErrors, [key]: errorTh },
      };
    });
  };

  useEffect(() => {
    return () => {
      resolveAbortRef.current?.abort();
    };
  }, []);

  const savedDraftsKey = `${platform}::${accountId}::${savedDraftsTick}`;
  const loadingDrafts = savedDraftsOpen && savedDraftsState.settledKey !== savedDraftsKey;
  const savedDrafts = savedDraftsState.items;

  useEffect(() => {
    if (!savedDraftsOpen) return;
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ platform, accountId });
    fetch(`/api/imports/drafts?${qs.toString()}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("LOAD_FAILED");
        return (await res.json()) as {
          drafts?: Array<Record<string, unknown>>;
          items?: Array<Record<string, unknown>>;
        };
      })
      .then((data) => {
          if (ctrl.signal.aborted) return;
          const list = (data.drafts ?? data.items ?? [])
            .map((r) => normalizeSavedDraftItem(r, platform, accountId))
            .filter((r): r is SavedImportDraftItem => r !== null);
          setSavedDraftsState({ settledKey: savedDraftsKey, items: list });
        }
      )
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setSavedDraftsState((prev) => ({ ...prev, settledKey: savedDraftsKey }));
        }
      });
    return () => {
      ctrl.abort();
    };
  }, [savedDraftsOpen, platform, accountId, savedDraftsKey]);

  // Apply a resolved product link/ID onto the active draft using mergeDraftRows (T13 contamination guard!)
  const applyResolvedEntryToDraft = useCallback(
    (entry: ExtractedInputEntry, localMatch?: LocalResolveMatch) => {
      const r = entry.resolved;
      const observedAt = new Date().toISOString();

      const incoming: Partial<ImportDraftRow> = {
        platform,
        importMethod: r.rawUrl ? "link" : "manual",
        externalProductId: localMatch?.externalProductId ?? r.productId ?? null,
        shopId: localMatch?.shopId ?? r.shopId ?? null,
        shopName: localMatch?.shopName ?? null,
        title: localMatch?.title ?? null,
        category: localMatch?.category ?? null,
        skuId: localMatch?.skuId ?? null,
        variantName: localMatch?.variantName ?? null,
        listPriceSatang: localMatch?.listPriceSatang ?? localMatch?.minPriceSatang ?? null,
        eligibleBaseSatang: localMatch?.eligibleBaseSatang ?? null,
        commissionBps: localMatch?.commissionBps ?? localMatch?.maxCommissionBps ?? null,
        capPolicy: localMatch?.capPolicy ?? "unknown",
        capSatang: localMatch?.capSatang ?? null,
        stock: localMatch?.stock ?? null,
        canAttach: localMatch?.canAttach ?? "unknown",
        sourceUrl: r.cleanProductUrl ?? localMatch?.sourceUrl ?? null,
        affiliateUrl: r.isAffiliateUrl && r.rawUrl ? r.rawUrl : (localMatch?.affiliateUrl ?? null),
        observedAt,
        rawValues: {
          input_token: entry.rawToken,
        },
      };

      const mergeResult = mergeDraftRows(currentDraft, incoming, r.rawUrl ? "link" : "manual", {
        mode: "replace_on_product_change",
        observedAt,
      });

      onUpsertActiveDraft(mergeResult.merged, true);

      if (mergeResult.action === "product_changed_reset") {
        setMergeNotice({
          type: "warn",
          text: mergeResult.reasonTh,
        });
      } else if (mergeResult.conflictsAdded.length > 0) {
        setMergeNotice({
          type: "warn",
          text: mergeResult.reasonTh,
        });
      } else {
        setMergeNotice({
          type: "ok",
          text: localMatch
            ? `โหลดข้อมูลเดิมของ "${localMatch.title}" เข้าร่างเพื่อแก้ไข/อัปเดตแล้ว`
            : `ใส่รหัสสินค้า ${r.productId ?? ""} เข้าร่างแล้ว — กรอกรายละเอียดต่อหรือแนบรูปแคปเพิ่มได้`,
        });
      }
    },
    [currentDraft, onUpsertActiveDraft, platform]
  );

  const runResolveText = useCallback(
    async (textToParse: string) => {
      resolveAbortRef.current?.abort();
      setMergeNotice(null);
      setCopiedWrongPlatform(false);

      if (!textToParse.trim()) {
        setResolvedItems([]);
        return;
      }

      // 1. 100% local allowlist extraction — NEVER sends wrong-platform/spoofed/video URLs to server!
      const extracted = extractUrlsOrIdsFromText(textToParse, platform);
      const initial: ResolvedQuickItem[] = extracted.map((entry) => ({
        entry,
        localMatches: [],
        checkingLocal: entry.resolved.ok && entry.resolved.kind === "product_id",
      }));
      setResolvedItems(initial);

      const validEntries = initial.filter(
        (it) => it.entry.resolved.ok && it.entry.resolved.kind === "product_id"
      );

      if (validEntries.length === 0) {
        return;
      }

      const ctrl = new AbortController();
      resolveAbortRef.current = ctrl;
      setResolving(true);

      try {
        const updated = [...initial];
        // Check local DB matches sequentially/capped to avoid hammering SQLite on multi-line paste
        const toCheck = validEntries.slice(0, 20);

        for (const target of toCheck) {
          if (ctrl.signal.aborted) return;
          const idx = updated.findIndex((u) => u.entry === target.entry);
          try {
            const res = await fetch("/api/catalog/resolve", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: ctrl.signal,
              body: JSON.stringify({
                platform,
                accountId,
                input: target.entry.resolved.productId ?? target.entry.rawToken,
              }),
            });
            const data = (await res.json()) as ResolveCatalogApiResponse;
            if (ctrl.signal.aborted) return;

            let matches: LocalResolveMatch[] = [];
            if (Array.isArray(data.localMatches)) {
              matches = data.localMatches;
            } else if (data.ok && data.productPk && data.productId) {
              matches = [
                {
                  productPk: data.productPk,
                  externalProductId: data.productId,
                  title: data.title ?? data.productId,
                  shopName: data.shopName ?? null,
                  source: data.source ?? "MANUAL_IMPORT",
                },
              ];
            }

            if (idx >= 0) {
              updated[idx] = {
                ...updated[idx],
                localMatches: matches,
                checkingLocal: false,
                apiMessageTh: data.messageTh,
              };
            }
          } catch (err) {
            if (ctrl.signal.aborted || (err as Error).name === "AbortError") return;
            if (idx >= 0) {
              updated[idx] = { ...updated[idx], checkingLocal: false };
            }
          }
        }

        // Mark any beyond 20 as done checking
        for (let i = 0; i < updated.length; i++) {
          if (updated[i].checkingLocal) {
            updated[i] = { ...updated[i], checkingLocal: false };
          }
        }

        if (!ctrl.signal.aborted) {
          setResolvedItems(updated);

          // Auto-apply to active draft if exactly 1 valid item & no existing local match ambiguity
          if (validEntries.length === 1) {
            const single = updated.find(
              (u) => u.entry.resolved.ok && u.entry.resolved.kind === "product_id"
            );
            if (single && single.localMatches.length === 0) {
              applyResolvedEntryToDraft(single.entry);
            }
          }
        }
      } finally {
        if (!ctrl.signal.aborted) {
          setResolving(false);
        }
      }
    },
    [platform, accountId, applyResolvedEntryToDraft]
  );

  // Register paste handler for modal-level Ctrl+V / Cmd+V URL pastes
  useEffect(() => {
    pasteTextHandlerRef.current = (text: string) => {
      setRawInput(text);
      void runResolveText(text);
    };
    return () => {
      pasteTextHandlerRef.current = null;
    };
  }, [pasteTextHandlerRef, runResolveText]);

  const wrongPlatformItems = useMemo(
    () => resolvedItems.filter((it) => it.entry.resolved.kind === "wrong_platform"),
    [resolvedItems]
  );

  const validResolvedItems = useMemo(
    () =>
      resolvedItems.filter(
        (it) => it.entry.resolved.ok && it.entry.resolved.kind === "product_id"
      ),
    [resolvedItems]
  );

  // Live Commission Calculation while typing
  const liveCalc = useMemo(() => {
    return calculateCommissionAndBreakEven({
      listPriceSatang: currentDraft.listPriceSatang,
      eligibleBaseSatang: currentDraft.eligibleBaseSatang,
      commissionBps: currentDraft.commissionBps,
      capPolicy: currentDraft.capPolicy,
      capSatang: currentDraft.capSatang,
      fixedCostSatang: 0,
      variableCostPerOrderSatang: 0,
    });
  }, [currentDraft]);

  const handleFieldTextChange = <
    K extends
      | "externalProductId"
      | "shopId"
      | "shopName"
      | "title"
      | "category"
      | "skuId"
      | "variantName"
      | "sourceUrl"
      | "affiliateUrl"
      | "demoShotIdea",
  >(
    field: K,
    value: string
  ) => {
    const cleaned = value.trim() === "" ? null : value;
    // If user manually switches externalProductId on an already-populated product, guard contamination!
    if (
      field === "externalProductId" &&
      currentDraft.externalProductId &&
      cleaned &&
      cleaned.trim() !== currentDraft.externalProductId.trim() &&
      /^\d{6,25}$/.test(cleaned.trim())
    ) {
      const merged = mergeDraftRows(
        currentDraft,
        { externalProductId: cleaned.trim() },
        "manual",
        { mode: "replace_on_product_change" }
      );
      onUpsertActiveDraft(merged.merged, true);
      if (merged.action === "product_changed_reset") {
        setMergeNotice({ type: "warn", text: merged.reasonTh });
      }
      return;
    }

    const updated = applyUserDraftEdit(currentDraft, field, cleaned);
    onUpsertActiveDraft(updated, false);
  };

  const handleBahtFieldChange = (
    field: "listPriceSatang" | "promoPriceSatang" | "eligibleBaseSatang" | "capSatang",
    labelTh: string,
    rawVal: string
  ) => {
    const parsed = parseBahtInputStrict(rawVal, { allowEmpty: true, labelTh });
    setNumericFieldState(field, rawVal, parsed.ok ? null : parsed.errorTh);
    if (parsed.ok) {
      const updated = applyUserDraftEdit(currentDraft, field, parsed.satang);
      onUpsertActiveDraft(updated, false);
    }
  };

  const handleCommissionPctChange = (rawVal: string) => {
    const parsed = parsePercentInputStrict(rawVal, { allowEmpty: true });
    setNumericFieldState("commissionBps", rawVal, parsed.ok ? null : parsed.errorTh);
    if (parsed.ok) {
      const updated = applyUserDraftEdit(currentDraft, "commissionBps", parsed.bps);
      onUpsertActiveDraft(updated, false);
    }
  };

  const handleStockChange = (rawVal: string) => {
    const trimmed = rawVal.trim();
    if (trimmed === "") {
      setNumericFieldState("stock", rawVal, null);
      onUpsertActiveDraft(applyUserDraftEdit(currentDraft, "stock", null), false);
      return;
    }
    if (!/^\d+$/.test(trimmed)) {
      setNumericFieldState("stock", rawVal, "สต๊อกต้องเป็นจำนวนเต็มไม่ติดลบ (รองรับ 0 ได้)");
      return;
    }
    setNumericFieldState("stock", rawVal, null);
    onUpsertActiveDraft(
      applyUserDraftEdit(currentDraft, "stock", parseInt(trimmed, 10)),
      false
    );
  };

  const handleSaveDraftToServer = async (rowsToSave: ImportDraftRow[], customTitle?: string) => {
    setSavingDraft(true);
    setMergeNotice(null);
    try {
      const first = rowsToSave[0];
      const res = await fetch("/api/imports/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          accountId,
          title:
            customTitle ||
            first?.title ||
            first?.externalProductId ||
            first?.sourceUrl ||
            "ร่างสินค้ายังกรอกไม่ครบ",
          rows: rowsToSave,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { messageTh?: string };
      if (!res.ok) {
        setMergeNotice({ type: "err", text: data.messageTh || "บันทึกร่างไม่สำเร็จ" });
        return;
      }
      setMergeNotice({
        type: "ok",
        text: "บันทึกร่างไว้แล้ว (แยกจากคลังสินค้า — สามารถกลับมาเติมข้อมูลต่อภายหลังได้)",
      });
      if (savedDraftsOpen) {
        setSavedDraftsTick((t) => t + 1);
      }
    } catch {
      setMergeNotice({ type: "err", text: "ไม่สามารถเชื่อมต่อเพื่อบันทึกร่างได้" });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleDeleteSavedDraft = async (id: string) => {
    try {
      const res = await fetch(`/api/imports/drafts?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setSavedDraftsState((prev) => ({
          ...prev,
          items: prev.items.filter((d) => d.id !== id),
        }));
      }
    } catch {
      // ignore
    }
  };

  const handleSaveShortLinkAsDraft = (entry: ExtractedInputEntry) => {
    const shortDraft = createEmptyImportDraftRow({
      platform,
      importMethod: "link",
    });
    shortDraft.sourceUrl = entry.resolved.cleanProductUrl ?? null;
    shortDraft.affiliateUrl =
      entry.resolved.isAffiliateUrl && entry.resolved.rawUrl ? entry.resolved.rawUrl : null;
    shortDraft.rawValues = { short_link: entry.rawToken };
    onUpsertActiveDraft(shortDraft, true);
    void handleSaveDraftToServer([shortDraft], `ลิงก์สั้นรอวางลิงก์เต็ม (${entry.rawToken.slice(0, 32)})`);
  };

  const handleSendAllValidToReview = () => {
    const rows: ImportDraftRow[] = validResolvedItems.map((it, idx) => {
      const m = it.localMatches[0];
      const d = createEmptyImportDraftRow({
        platform,
        importMethod: it.entry.resolved.rawUrl ? "link" : "manual",
        rowId: `quick_batch_${idx}_${it.entry.resolved.productId ?? idx}`,
        lineNumber: it.entry.lineNumber,
      });
      d.externalProductId = m?.externalProductId ?? it.entry.resolved.productId ?? null;
      d.shopId = m?.shopId ?? it.entry.resolved.shopId ?? null;
      d.shopName = m?.shopName ?? null;
      d.title = m?.title ?? null;
      d.sourceUrl = it.entry.resolved.cleanProductUrl ?? m?.sourceUrl ?? null;
      d.affiliateUrl =
        it.entry.resolved.isAffiliateUrl && it.entry.resolved.rawUrl
          ? it.entry.resolved.rawUrl
          : (m?.affiliateUrl ?? null);
      return d;
    });
    onAddMultipleDraftsAndReview(rows);
  };

  const hasNumericErrors = Object.values(numericErrors).some(Boolean);

  const draftImageUrl =
    currentDraft.imagePreviewUrl ||
    (currentDraft.imageMediaId ? `/api/products/images/${currentDraft.imageMediaId}` : null);

  const canonicalUrlSuggestion = useMemo(() => {
    if (!currentDraft.externalProductId) return null;
    return buildCanonicalProductUrl(platform, currentDraft.externalProductId, currentDraft.shopId);
  }, [platform, currentDraft.externalProductId, currentDraft.shopId]);

  const safeDraftSourceUrl = useMemo(
    () => getSafeExternalProductUrl(currentDraft.sourceUrl, platform),
    [currentDraft.sourceUrl, platform]
  );

  const safeDraftAffiliateUrl = useMemo(
    () => getSafeExternalProductUrl(currentDraft.affiliateUrl, platform),
    [currentDraft.affiliateUrl, platform]
  );

  const handleQuickImageFileSelect = async (file: File) => {
    if (!imageRightsConfirmed) {
      setImageUploadFeedback({
        type: "err",
        text: "กรุณาติ๊กยืนยันสิทธิ์การใช้งานรูปภาพก่อนอัปโหลด",
      });
      return;
    }
    setUploadingImage(true);
    setImageUploadFeedback(null);
    try {
      const resized = await resizeImageToLocalBlob(file, 640);
      const uploaded = await uploadProductImage({
        blob: resized.blob,
        filename: resized.filename,
        rightsConfirmed: true,
        rightsType: "user_owned",
        width: resized.width,
        height: resized.height,
      });
      let updated = applyUserDraftEdit(currentDraft, "imageMediaId", uploaded.imageId);
      updated = applyUserDraftEdit(updated, "imagePreviewUrl", uploaded.imageUrl);
      onUpsertActiveDraft(updated, false);
      setImageUploadFeedback({
        type: "ok",
        text: `แนบรูปสินค้าในเครื่องแล้ว (${resized.width}×${resized.height}px)`,
      });
    } catch (err) {
      setImageUploadFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "อัปโหลดรูปสินค้าไม่สำเร็จ",
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleClearQuickImage = () => {
    let updated = applyUserDraftEdit(currentDraft, "imageMediaId", null);
    updated = applyUserDraftEdit(updated, "imagePreviewUrl", null);
    onUpsertActiveDraft(updated, false);
    setImageUploadFeedback(null);
  };

  const handleCopyDraftLink = (kind: "source" | "affiliate", value: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedLinkKind(kind);
      window.setTimeout(() => {
        setCopiedLinkKind((prev) => (prev === kind ? null : prev));
      }, 1800);
    });
  };

  const renderProvenancePill = (field: string) => {
    const prov = currentDraft.provenance[field];
    if (!prov) return null;
    return (
      <span className="rounded bg-[var(--pk-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--pk-text-muted)]">
        {IMPORT_METHOD_LABEL_TH[prov.sourceMethod] ?? prov.sourceMethod}
        {prov.confidence !== null && prov.confidence !== undefined ? ` ${prov.confidence}%` : ""}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Honest Free Local Mode Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--pk-info)]/30 bg-[var(--pk-info-soft)] p-3 text-xs text-[var(--pk-info)]">
        <Info className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-bold">
            ตรวจสอบลิงก์และแยกรหัสสินค้าบนเครื่องเท่านั้น — ไม่มีการดึงราคา/สต๊อกอัตโนมัติจาก Shopee หรือ TikTok
          </p>
          <p className="mt-0.5 text-[11px] opacity-90">
            ข้อมูลทั้งหมดมาจากสิ่งที่คุณวาง กรอกเอง รูปแคป หรือรายการเดิมที่มีสิทธิ์ในบัญชีนี้เท่านั้น เพื่อรักษาโหมดฟรี 0 บาทและไม่แตะปลายทางภายนอก
          </p>
        </div>
      </div>

      {/* Single Large URL / ID / Share Text Input */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-3.5 space-y-2.5">
        <label
          htmlFor="quick-url-input"
          className="block text-xs font-bold text-[var(--pk-text)]"
        >
          วางรหัสสินค้า (6–25 หลัก), ลิงก์สินค้าเต็ม, ข้อความแชร์จากแอป หรือวางหลายบรรทัด ({PLATFORM_META[platform].label})
        </label>
        <textarea
          id="quick-url-input"
          data-testid="quick-url-input"
          rows={3}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              void runResolveText(rawInput);
            }
          }}
          placeholder={
            platform === "shopee"
              ? "เช่น https://shopee.co.th/product/777777/9912345678901234567 หรือรหัสสินค้า 9912345678901234567 (วางได้หลายบรรทัด)"
              : "เช่น https://shop.tiktok.com/view/product/9010000000000000001 หรือรหัสสินค้า 9010000000000000001 (วางได้หลายบรรทัด)"
          }
          className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2.5 font-mono text-xs text-[var(--pk-text)] placeholder:text-[var(--pk-text-muted)]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--pk-text-muted)]">
            กด Ctrl+Enter เพื่อตรวจสอบเร็ว • ตรวจโดเมน allowlist บนเครื่องก่อนทุกครั้ง
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {rawInput && (
              <button
                type="button"
                onClick={() => {
                  setRawInput("");
                  setResolvedItems([]);
                }}
                className="min-h-[40px] rounded-lg border border-[var(--pk-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pk-text-secondary)] cursor-pointer"
              >
                ล้างช่องวาง
              </button>
            )}
            <button
              type="button"
              data-testid="quick-resolve-btn"
              disabled={resolving || !rawInput.trim()}
              onClick={() => void runResolveText(rawInput)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-2 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
            >
              {resolving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Search className="size-4" aria-hidden="true" />
              )}
              ตรวจสอบลิงก์ / รหัสสินค้า
            </button>
          </div>
        </div>

        {/* Per-Item Resolution Feedback List */}
        {resolvedItems.length > 0 && (
          <div data-testid="quick-resolve-results" className="space-y-2 pt-2 border-t border-[var(--pk-border)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--pk-text)]">
                ผลตรวจสอบ ({resolvedItems.length} รายการ)
              </span>
              {validResolvedItems.length > 1 && (
                <button
                  type="button"
                  onClick={handleSendAllValidToReview}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[var(--pk-accent-soft)] px-3 py-1 text-xs font-bold text-[var(--pk-accent)] cursor-pointer"
                >
                  ส่งทั้งหมดที่ผ่าน ({validResolvedItems.length} รายการ) ไปตรวจสอบ
                  <ArrowRight className="size-3.5" />
                </button>
              )}
            </div>

            {resolvedItems.map((item, idx) => {
              const r = item.entry.resolved;
              const isValid = r.ok && r.kind === "product_id";
              const isShort = r.kind === "short_link_needs_full";
              const isWrong = r.kind === "wrong_platform";
              const detectedMeta = r.detectedPlatform ? PLATFORM_META[r.detectedPlatform] : null;

              return (
                <div
                  key={`${item.entry.lineNumber}-${idx}`}
                  data-testid={`quick-resolve-item-${idx}`}
                  className={`rounded-lg border p-3 text-xs space-y-2 ${
                    isValid
                      ? "border-[var(--pk-success)]/30 bg-[var(--pk-success-soft)]/50"
                      : isShort || isWrong
                        ? "border-[var(--pk-warning)]/30 bg-[var(--pk-warning-soft)]"
                        : "border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isValid ? (
                          <CheckCircle2 className="size-4 text-[var(--pk-success)] shrink-0" />
                        ) : isShort || isWrong ? (
                          <AlertTriangle className="size-4 text-[var(--pk-warning)] shrink-0" />
                        ) : (
                          <XCircle className="size-4 text-[var(--pk-danger)] shrink-0" />
                        )}
                        {detectedMeta && (
                          <span className="rounded bg-[var(--pk-surface)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--pk-text)] border border-[var(--pk-border)]">
                            {detectedMeta.label}
                          </span>
                        )}
                        <span className="font-semibold text-[var(--pk-text)]">{r.messageTh}</span>
                      </div>

                      {r.remediationTh && (
                        <p className="text-[11px] text-[var(--pk-text-secondary)]">
                          {r.remediationTh}
                        </p>
                      )}

                      {isValid && r.productId && (
                        <p className="font-mono text-[11px] text-[var(--pk-text-secondary)]">
                          Product ID: <strong>{r.productId}</strong>
                          {r.shopId ? ` • Shop ID: ${r.shopId}` : ""}
                          {r.isAffiliateUrl ? " • ลิงก์ Affiliate" : ""}
                        </p>
                      )}
                    </div>

                    {/* Actions per resolved item */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isValid && (
                        <button
                          type="button"
                          onClick={() => applyResolvedEntryToDraft(item.entry)}
                          className="min-h-[36px] rounded-md bg-[var(--pk-accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                        >
                          โหลดเข้าฟอร์มร่าง
                        </button>
                      )}

                      {isShort && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveShortLinkAsDraft(item.entry)}
                            className="min-h-[36px] rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-text)] cursor-pointer"
                          >
                            บันทึกร่างลิงก์สั้น
                          </button>
                          {r.isSafeExternalUrl && isSafeHttpUrl(r.cleanProductUrl) && (
                            <a
                              href={r.cleanProductUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid="short-link-open-tab"
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md bg-[var(--pk-surface)] border border-[var(--pk-warning)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-warning)] hover:underline"
                            >
                              เปิดลิงก์ในแท็บใหม่
                              <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Existing Local DB Matches (Same Account Scope) */}
                  {item.checkingLocal && (
                    <p className="flex items-center gap-1.5 text-[11px] text-[var(--pk-text-muted)]">
                      <Loader2 className="size-3 animate-spin" />
                      กำลังตรวจหาในคลังสินค้าของบัญชีนี้...
                    </p>
                  )}

                  {!item.checkingLocal && item.localMatches.length > 0 && (
                    <div className="rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2.5 space-y-2">
                      <p className="text-[11px] font-bold text-[var(--pk-accent)]">
                        พบรายการเดิมในบัญชีนี้ ({item.localMatches.length} รายการ):
                      </p>
                      {item.localMatches.map((m) => (
                        <div
                          key={`${m.productPk}-${m.variantId ?? "p"}`}
                          className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pk-border)] pt-2 first:border-t-0 first:pt-0"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--pk-text)] truncate">{m.title}</p>
                            <p className="text-[11px] text-[var(--pk-text-muted)]">
                              {m.shopName ? `${m.shopName} • ` : ""}
                              แหล่ง: {m.source} • ข้อมูล ณ{" "}
                              {m.dataAsOf || formatThaiDateTime(m.observedAt)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {onOpenProduct && (
                              <button
                                type="button"
                                data-testid={`open-existing-product-${m.externalProductId}`}
                                onClick={() => onOpenProduct(m.productPk, m.variantId)}
                                className="min-h-[36px] rounded-md border border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-accent)] cursor-pointer"
                              >
                                เปิดสินค้าเดิม
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid={`edit-existing-product-${m.externalProductId}`}
                              onClick={() => applyResolvedEntryToDraft(item.entry, m)}
                              className="min-h-[36px] rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer"
                            >
                              แก้ไข/อัปเดตร่างนี้
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Separate Batch Helper for Wrong-Platform Items */}
            {wrongPlatformItems.length > 0 && (
              <div className="rounded-lg border border-[var(--pk-warning)]/40 bg-[var(--pk-surface)] p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[var(--pk-warning)]">
                    แยกรายการของแพลตฟอร์มอื่นออกไว้ ({wrongPlatformItems.length} รายการ) — ระบบไม่ส่งข้ามค่าย
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const separated = wrongPlatformItems.map((w) => w.entry.rawToken).join("\n");
                      void navigator.clipboard?.writeText(separated).then(() => {
                        setCopiedWrongPlatform(true);
                      });
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--pk-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-text)] cursor-pointer"
                  >
                    <Copy className="size-3" />
                    {copiedWrongPlatform ? "คัดลอกชุดแยกแล้ว" : "คัดลอกชุดแยกเพื่อไปวางอีกแพลตฟอร์ม"}
                  </button>
                </div>
                <pre className="rounded bg-[var(--pk-surface-subtle)] p-2 font-mono text-[11px] overflow-x-auto text-[var(--pk-text-secondary)]">
                  {wrongPlatformItems.map((w) => w.entry.rawToken).join("\n")}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Merge / Product-Change Reset Notice (T13!) */}
      {mergeNotice && (
        <div
          role="status"
          data-testid="quick-merge-notice"
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-start gap-2 ${
            mergeNotice.type === "err"
              ? "border-[var(--pk-danger)]/30 bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
              : mergeNotice.type === "warn"
                ? "border-[var(--pk-warning)]/30 bg-[var(--pk-warning-soft)] text-[var(--pk-warning)]"
                : mergeNotice.type === "ok"
                  ? "border-[var(--pk-success)]/30 bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
                  : "border-[var(--pk-info)]/30 bg-[var(--pk-info-soft)] text-[var(--pk-info)]"
          }`}
        >
          {mergeNotice.type === "ok" ? (
            <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          )}
          <span>{mergeNotice.text}</span>
        </div>
      )}

      {/* Unresolved Multi-Source Conflicts Chooser (T13!) */}
      {currentDraft.conflicts.filter((c) => !c.chosen).length > 0 && (
        <div
          data-testid="quick-draft-conflicts"
          className="rounded-xl border border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] p-3.5 space-y-2 text-xs"
        >
          <p className="font-bold text-[var(--pk-warning)]">
            พบข้อมูลขัดแย้งกันระหว่างแหล่งข้อมูล กรุณาเลือกค่าที่ต้องการเก็บไว้:
          </p>
          {currentDraft.conflicts
            .filter((c) => !c.chosen)
            .map((conflict) => (
              <div
                key={conflict.field}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2.5"
              >
                <div>
                  <span className="font-bold text-[var(--pk-text)]">
                    {DRAFT_FIELD_LABEL_TH[conflict.field] ?? conflict.field}
                  </span>
                  <div className="mt-0.5 text-[11px] text-[var(--pk-text-secondary)]">
                    ค่าเดิม ({IMPORT_METHOD_LABEL_TH[conflict.existingMethod ?? ""] ?? "เดิม"}):{" "}
                    <strong>{formatDraftValueTh(conflict.field, conflict.existingValue)}</strong>
                    {" • "}
                    ค่าใหม่ ({IMPORT_METHOD_LABEL_TH[conflict.incomingMethod] ?? "ใหม่"}):{" "}
                    <strong>{formatDraftValueTh(conflict.field, conflict.incomingValue)}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpsertActiveDraft(
                        resolveDraftConflict(currentDraft, conflict.field, "existing"),
                        true
                      )
                    }
                    className="min-h-[36px] rounded-md border border-[var(--pk-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-text)] cursor-pointer"
                  >
                    ใช้ค่าเดิม
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpsertActiveDraft(
                        resolveDraftConflict(currentDraft, conflict.field, "incoming"),
                        true
                      )
                    }
                    className="min-h-[36px] rounded-md bg-[var(--pk-accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-on-accent)] cursor-pointer"
                  >
                    ใช้ค่าใหม่
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Full Manual Entry Form (Synchronized with Active Draft) */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pk-border)] pb-2.5">
          <div>
            <h3 className="text-sm font-bold text-[var(--pk-text)] flex items-center gap-2">
              <FileText className="size-4 text-[var(--pk-accent)]" aria-hidden="true" />
              ฟอร์มรายละเอียดสินค้า ({PLATFORM_META[platform].label})
            </h3>
            <p className="text-[11px] text-[var(--pk-text-muted)]">
              บันทึกจริงต้องมีรหัสสินค้าและชื่อสินค้า • หากยังไม่ระบุ SKU ระบบจะเก็บเป็นข้อมูลระดับสินค้าโดยไม่สร้าง SKU ปลอม
            </p>
          </div>
          <button
            type="button"
            data-testid="attach-screenshot-to-draft-btn"
            onClick={() => onAttachScreenshotToDraft(currentDraft)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] px-3.5 py-2 text-xs font-bold text-[var(--pk-accent)] hover:opacity-90 cursor-pointer"
          >
            <Camera className="size-4" aria-hidden="true" />
            แนบรูปแคปเพิ่มเข้าร่างนี้
          </button>
        </div>

        {/* Local On-Device Product Image Picker (Zero External Scraping/Hotlinking) */}
        <div className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <ProductThumbnail
                category={currentDraft.category || "ทั่วไป"}
                title={currentDraft.title || "รูปสินค้า"}
                imageUrl={draftImageUrl}
                size="md"
              />
              <div className="min-w-0">
                <p className="font-bold text-[var(--pk-text)] flex items-center gap-1.5">
                  <ImagePlus className="size-3.5 text-[var(--pk-accent)] shrink-0" aria-hidden="true" />
                  รูปสินค้า (ในเครื่อง — ไม่ดึงจากเว็บ)
                </p>
                <p className="text-[11px] text-[var(--pk-text-muted)]">
                  รองรับ PNG/JPEG/WebP ย่อขนาดบนเครื่องอัตโนมัติ (≤ 640px) เพื่อแสดงในคลังสินค้า
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <label
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  imageRightsConfirmed && !uploadingImage
                    ? "border-[var(--pk-accent)] bg-[var(--pk-accent-soft)] text-[var(--pk-accent)] cursor-pointer hover:opacity-90"
                    : "border-[var(--pk-border)] bg-[var(--pk-surface)] text-[var(--pk-text-muted)] opacity-60 cursor-not-allowed"
                }`}
              >
                {uploadingImage ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ImagePlus className="size-3.5" aria-hidden="true" />
                )}
                {uploadingImage ? "กำลังย่อและบันทึก..." : draftImageUrl ? "เปลี่ยนรูปสินค้า" : "เลือกรูปจากเครื่อง"}
                <input
                  type="file"
                  data-testid="quick-image-file-input"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={!imageRightsConfirmed || uploadingImage}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleQuickImageFileSelect(f);
                    e.target.value = "";
                  }}
                  className="sr-only"
                />
              </label>

              {draftImageUrl && (
                <button
                  type="button"
                  data-testid="quick-clear-image-btn"
                  onClick={handleClearQuickImage}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pk-danger)] hover:border-[var(--pk-danger)] cursor-pointer"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  ล้างรูป
                </button>
              )}
            </div>
          </div>

          <label className="flex items-start gap-2 text-[11px] text-[var(--pk-text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              data-testid="quick-image-rights-checkbox"
              checked={imageRightsConfirmed}
              onChange={(e) => setImageRightsConfirmed(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[var(--pk-accent)]"
            />
            <span>ฉันเป็นเจ้าของหรือมีสิทธิ์ใช้รูปสินค้านี้ในเครื่อง (ไม่ดึงภาพจากเว็บภายนอก)</span>
          </label>

          {imageUploadFeedback && (
            <p
              role={imageUploadFeedback.type === "err" ? "alert" : "status"}
              className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
                imageUploadFeedback.type === "err"
                  ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                  : "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
              }`}
            >
              {imageUploadFeedback.text}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {/* Product ID */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-product-id" className="font-semibold text-[var(--pk-text-secondary)]">
                รหัสสินค้า (ข้อความ 6–25 หลัก) *
              </label>
              {renderProvenancePill("externalProductId")}
            </div>
            <input
              id="q-product-id"
              data-testid="quick-form-product-id"
              type="text"
              value={currentDraft.externalProductId ?? ""}
              onChange={(e) => handleFieldTextChange("externalProductId", e.target.value)}
              placeholder="เช่น 9010000000000000001"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 font-mono text-xs text-[var(--pk-text)]"
            />
          </div>

          {/* Shop ID */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-shop-id" className="font-semibold text-[var(--pk-text-secondary)]">
                รหัสร้านค้า (Shop ID)
              </label>
              {renderProvenancePill("shopId")}
            </div>
            <input
              id="q-shop-id"
              data-testid="quick-form-shop-id"
              type="text"
              value={currentDraft.shopId ?? ""}
              onChange={(e) => handleFieldTextChange("shopId", e.target.value)}
              placeholder="เช่น 777777"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 font-mono text-xs text-[var(--pk-text)]"
            />
          </div>

          {/* Shop Name */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-shop-name" className="font-semibold text-[var(--pk-text-secondary)]">
                ชื่อร้านค้า
              </label>
              {renderProvenancePill("shopName")}
            </div>
            <input
              id="q-shop-name"
              data-testid="quick-form-shop-name"
              type="text"
              value={currentDraft.shopName ?? ""}
              onChange={(e) => handleFieldTextChange("shopName", e.target.value)}
              placeholder="เช่น ร้านตัวอย่าง"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
            />
          </div>

          {/* Title */}
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-title" className="font-semibold text-[var(--pk-text-secondary)]">
                ชื่อสินค้า *
              </label>
              {renderProvenancePill("title")}
            </div>
            <input
              id="q-title"
              data-testid="quick-form-title"
              type="text"
              value={currentDraft.title ?? ""}
              onChange={(e) => handleFieldTextChange("title", e.target.value)}
              placeholder="เช่น พัดลมตั้งโต๊ะ รุ่นลมเย็น"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
            />
          </div>

          {/* Category */}
          <div>
            <label htmlFor="q-category" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              หมวดหมู่
            </label>
            <input
              id="q-category"
              type="text"
              value={currentDraft.category ?? ""}
              onChange={(e) => handleFieldTextChange("category", e.target.value)}
              placeholder="เช่น จัดบ้าน, ครัว, แกดเจ็ต"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
            />
          </div>

          {/* SKU ID */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-sku-id" className="font-semibold text-[var(--pk-text-secondary)]">
                รหัส SKU (เว้นว่าง = ระดับสินค้า)
              </label>
              {currentDraft.isProductLevel && (
                <span className="rounded bg-[var(--pk-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--pk-text-muted)]">
                  ระดับสินค้า
                </span>
              )}
            </div>
            <input
              id="q-sku-id"
              data-testid="quick-form-sku-id"
              type="text"
              value={currentDraft.skuId ?? ""}
              onChange={(e) => handleFieldTextChange("skuId", e.target.value)}
              placeholder="เช่น FAN-W (ถ้ามี)"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 font-mono text-xs text-[var(--pk-text)]"
            />
          </div>

          {/* Variant Name */}
          <div>
            <label htmlFor="q-variant" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              ชื่อรุ่น / สี / ตัวเลือก
            </label>
            <input
              id="q-variant"
              type="text"
              value={currentDraft.variantName ?? ""}
              onChange={(e) => handleFieldTextChange("variantName", e.target.value)}
              placeholder="เช่น สีขาว"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
            />
          </div>

          {/* List Price */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-list-price" className="font-semibold text-[var(--pk-text-secondary)]">
                ราคาเต็ม (บาท)
              </label>
              {renderProvenancePill("listPriceSatang")}
            </div>
            <input
              id="q-list-price"
              data-testid="quick-form-list-price"
              type="text"
              inputMode="decimal"
              value={getNumericDisplay(
                "listPriceSatang",
                satangToInput(currentDraft.listPriceSatang)
              )}
              onChange={(e) =>
                handleBahtFieldChange("listPriceSatang", "ราคาเต็ม", e.target.value)
              }
              placeholder="เช่น 399"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
            />
            {numericErrors.listPriceSatang && (
              <p className="mt-0.5 text-[11px] text-[var(--pk-danger)]">
                {numericErrors.listPriceSatang}
              </p>
            )}
          </div>

          {/* Eligible Base */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-eligible-base" className="font-semibold text-[var(--pk-text-secondary)]">
                ฐานคิดค่าคอมฯ สุทธิ (บาท)
              </label>
              {renderProvenancePill("eligibleBaseSatang")}
            </div>
            <input
              id="q-eligible-base"
              data-testid="quick-form-eligible-base"
              type="text"
              inputMode="decimal"
              value={getNumericDisplay(
                "eligibleBaseSatang",
                satangToInput(currentDraft.eligibleBaseSatang)
              )}
              onChange={(e) =>
                handleBahtFieldChange("eligibleBaseSatang", "ฐานคิดค่าคอมฯ", e.target.value)
              }
              placeholder="เช่น 349"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
            />
            {numericErrors.eligibleBaseSatang && (
              <p className="mt-0.5 text-[11px] text-[var(--pk-danger)]">
                {numericErrors.eligibleBaseSatang}
              </p>
            )}
          </div>

          {/* Commission % */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="q-comm-pct" className="font-semibold text-[var(--pk-text-secondary)]">
                อัตราค่าคอมฯ (%)
              </label>
              {renderProvenancePill("commissionBps")}
            </div>
            <input
              id="q-comm-pct"
              data-testid="quick-form-commission-pct"
              type="text"
              inputMode="decimal"
              value={getNumericDisplay("commissionBps", bpsToInput(currentDraft.commissionBps))}
              onChange={(e) => handleCommissionPctChange(e.target.value)}
              placeholder="เช่น 12"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
            />
            {numericErrors.commissionBps && (
              <p className="mt-0.5 text-[11px] text-[var(--pk-danger)]">
                {numericErrors.commissionBps}
              </p>
            )}
          </div>

          {/* Cap Policy */}
          <div>
            <label htmlFor="q-cap-policy" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              นโยบายเพดานค่าคอมฯ
            </label>
            <select
              id="q-cap-policy"
              data-testid="quick-form-cap-policy"
              value={currentDraft.capPolicy}
              onChange={(e) => {
                const nextPolicy = e.target.value as CapPolicy;
                let updated = applyUserDraftEdit(currentDraft, "capPolicy", nextPolicy);
                if (nextPolicy !== "capped") {
                  updated = applyUserDraftEdit(updated, "capSatang", null);
                }
                onUpsertActiveDraft(updated, false);
              }}
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
            >
              <option value="unknown">ไม่ทราบเพดาน</option>
              <option value="none">ไม่มีเพดาน</option>
              <option value="capped">มีเพดาน (ระบุบาท)</option>
            </select>
          </div>

          {/* Cap THB */}
          <div>
            <label htmlFor="q-cap-thb" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              เพดานค่าคอมฯ (บาท)
            </label>
            <input
              id="q-cap-thb"
              data-testid="quick-form-cap-thb"
              type="text"
              inputMode="decimal"
              disabled={currentDraft.capPolicy !== "capped"}
              value={getNumericDisplay("capSatang", satangToInput(currentDraft.capSatang))}
              onChange={(e) =>
                handleBahtFieldChange("capSatang", "เพดานค่าคอมฯ", e.target.value)
              }
              placeholder={currentDraft.capPolicy === "capped" ? "เช่น 30 (รองรับ 0)" : "—"}
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)] disabled:opacity-50"
            />
            {numericErrors.capSatang && (
              <p className="mt-0.5 text-[11px] text-[var(--pk-danger)]">
                {numericErrors.capSatang}
              </p>
            )}
          </div>

          {/* Stock */}
          <div>
            <label htmlFor="q-stock" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              สต๊อกคงเหลือ (ว่าง ≠ 0)
            </label>
            <input
              id="q-stock"
              data-testid="quick-form-stock"
              type="text"
              inputMode="numeric"
              value={getNumericDisplay(
                "stock",
                currentDraft.stock !== null ? String(currentDraft.stock) : ""
              )}
              onChange={(e) => handleStockChange(e.target.value)}
              placeholder="เว้นว่างหากไม่ทราบ"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-right tabular-nums text-xs text-[var(--pk-text)]"
            />
            {numericErrors.stock && (
              <p className="mt-0.5 text-[11px] text-[var(--pk-danger)]">{numericErrors.stock}</p>
            )}
          </div>

          {/* Can Attach */}
          <div>
            <label htmlFor="q-can-attach" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              สถานะปักตะกร้า (ผู้ใช้บันทึก)
            </label>
            <select
              id="q-can-attach"
              data-testid="quick-form-can-attach"
              value={currentDraft.canAttach}
              onChange={(e) =>
                onUpsertActiveDraft(
                  applyUserDraftEdit(
                    currentDraft,
                    "canAttach",
                    e.target.value as "yes" | "no" | "unknown"
                  ),
                  false
                )
              }
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 text-xs text-[var(--pk-text)]"
            >
              <option value="unknown">รอตรวจในแอป (unknown)</option>
              <option value="yes">ผู้ใช้ระบุว่าปักได้ (yes)</option>
              <option value="no">ปักไม่ได้ (no)</option>
            </select>
          </div>

          {/* Source URL */}
          <div>
            <label htmlFor="q-source-url" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              ลิงก์หน้าสินค้า (สะอาด)
            </label>
            <input
              id="q-source-url"
              data-testid="quick-form-source-url"
              type="url"
              value={currentDraft.sourceUrl ?? ""}
              onChange={(e) => handleFieldTextChange("sourceUrl", e.target.value)}
              placeholder="https://..."
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 font-mono text-xs text-[var(--pk-text)]"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {canonicalUrlSuggestion && !currentDraft.sourceUrl?.trim() && (
                <button
                  type="button"
                  data-testid="quick-build-canonical-url-btn"
                  onClick={() => handleFieldTextChange("sourceUrl", canonicalUrlSuggestion)}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--pk-accent)]/40 bg-[var(--pk-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-accent)] cursor-pointer"
                >
                  <Link2 className="size-3 shrink-0" aria-hidden="true" />
                  สร้างลิงก์มาตรฐานจากรหัส
                </button>
              )}
              {safeDraftSourceUrl && (
                <a
                  href={safeDraftSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="quick-open-source-url-link"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)]"
                >
                  <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                  เปิดลิงก์
                </a>
              )}
              {currentDraft.sourceUrl?.trim() && (
                <button
                  type="button"
                  onClick={() => handleCopyDraftLink("source", currentDraft.sourceUrl!.trim())}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
                >
                  {copiedLinkKind === "source" ? (
                    <Check className="size-3 text-[var(--pk-success)]" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3" aria-hidden="true" />
                  )}
                  {copiedLinkKind === "source" ? "คัดลอกแล้ว" : "คัดลอก"}
                </button>
              )}
            </div>
          </div>

          {/* Affiliate URL */}
          <div>
            <label htmlFor="q-affiliate-url" className="block font-semibold text-[var(--pk-text-secondary)] mb-1">
              ลิงก์ Affiliate ของคุณ (แยกเก็บ)
            </label>
            <input
              id="q-affiliate-url"
              data-testid="quick-form-affiliate-url"
              type="url"
              value={currentDraft.affiliateUrl ?? ""}
              onChange={(e) => handleFieldTextChange("affiliateUrl", e.target.value)}
              placeholder="วางลิงก์ข้อเสนอที่คุณตั้งใจเก็บไว้เอง"
              className="w-full min-h-[42px] rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] px-3 py-2 font-mono text-xs text-[var(--pk-text)]"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {safeDraftAffiliateUrl && (
                <a
                  href={safeDraftAffiliateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="quick-open-affiliate-url-link"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-accent)] hover:border-[var(--pk-accent)]"
                >
                  <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                  เปิดลิงก์
                </a>
              )}
              {currentDraft.affiliateUrl?.trim() && (
                <button
                  type="button"
                  onClick={() => handleCopyDraftLink("affiliate", currentDraft.affiliateUrl!.trim())}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--pk-text-secondary)] hover:border-[var(--pk-accent)] cursor-pointer"
                >
                  {copiedLinkKind === "affiliate" ? (
                    <Check className="size-3 text-[var(--pk-success)]" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3" aria-hidden="true" />
                  )}
                  {copiedLinkKind === "affiliate" ? "คัดลอกแล้ว" : "คัดลอก"}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Live Commission Estimate Strip */}
        <div
          data-testid="quick-live-commission"
          className="rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/60 p-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--pk-text-secondary)]">
              <Sparkles className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
              ประมาณการค่าคอมมิชชันต่อออเดอร์ขณะกรอก:
            </span>
            {liveCalc.effectiveCommissionSatang !== null ? (
              <strong className="tabular-nums text-sm text-[var(--pk-accent)]">
                {formatThbPreciseFromSatang(liveCalc.effectiveCommissionSatang)} / ออเดอร์
              </strong>
            ) : liveCalc.preCapCommissionSatang !== null ? (
              <strong className="tabular-nums text-[var(--pk-warning)]">
                ก่อนจำกัดเพดาน {formatThbPreciseFromSatang(liveCalc.preCapCommissionSatang)}{" "}
                (ไม่ทราบเพดาน — ยังไม่ยืนยันยอดสุทธิ)
              </strong>
            ) : (
              <span className="text-[var(--pk-text-muted)]">ยังคำนวณไม่ได้</span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-[var(--pk-text-muted)]">{liveCalc.reasonTh}</p>
        </div>

        {/* Form Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid="save-draft-btn"
            disabled={savingDraft}
            onClick={() => void handleSaveDraftToServer([currentDraft])}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--pk-text)] hover:border-[var(--pk-accent)] cursor-pointer disabled:opacity-50"
          >
            {savingDraft ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5 text-[var(--pk-accent)]" aria-hidden="true" />
            )}
            บันทึกร่างไว้ก่อน
          </button>

          <button
            type="button"
            data-testid="quick-send-to-review-btn"
            disabled={hasNumericErrors}
            onClick={() => onSendDraftToReview(currentDraft)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-5 py-2 text-xs font-bold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
          >
            ส่งไปตรวจสอบ (ขั้น 2)
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Saved Incomplete Drafts List (Separate from Catalog) */}
      <div className="rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)]">
        <button
          type="button"
          data-testid="toggle-saved-drafts-btn"
          onClick={() => setSavedDraftsOpen((v) => !v)}
          className="flex w-full min-h-[44px] items-center justify-between px-4 py-2.5 text-xs font-bold text-[var(--pk-text)] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Link2 className="size-4 text-[var(--pk-accent)]" aria-hidden="true" />
            ร่างที่บันทึกไว้ (แยกจากคลังสินค้า ยังไม่แสดงในรายการค้นหา)
          </span>
          {savedDraftsOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>

        {savedDraftsOpen && (
          <div className="border-t border-[var(--pk-border)] p-3.5 space-y-2">
            {loadingDrafts ? (
              <div className="flex items-center gap-2 py-3 text-xs text-[var(--pk-text-muted)]">
                <Loader2 className="size-4 animate-spin" />
                กำลังโหลดร่างที่บันทึกไว้...
              </div>
            ) : savedDrafts.length === 0 ? (
              <p className="py-2 text-xs text-[var(--pk-text-muted)]">
                ยังไม่มีร่างที่บันทึกไว้ในบัญชีนี้
              </p>
            ) : (
              <div className="space-y-2">
                {savedDrafts.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/40 p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--pk-text)] truncate">
                        {d.title || "ร่างไม่มีชื่อ"} ({d.rows.length} รายการ)
                      </p>
                      <p className="text-[11px] text-[var(--pk-text-muted)] flex items-center gap-1">
                        <Clock className="size-3" aria-hidden="true" />
                        บันทึกเมื่อ {formatThaiDateTime(d.updatedAt || d.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (d.rows[0]) {
                            onUpsertActiveDraft(d.rows[0], true);
                            setMergeNotice({
                              type: "ok",
                              text: `โหลดร่าง "${d.title || "ไม่มีชื่อ"}" กลับมาแก้ไขต่อแล้ว`,
                            });
                          }
                        }}
                        className="min-h-[36px] rounded-md bg-[var(--pk-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pk-accent)] cursor-pointer"
                      >
                        โหลดมาทำต่อ
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSavedDraft(d.id)}
                        aria-label={`ลบร่าง ${d.title || d.id}`}
                        className="min-h-[36px] rounded-md border border-[var(--pk-border)] p-1.5 text-[var(--pk-text-muted)] hover:text-[var(--pk-danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
