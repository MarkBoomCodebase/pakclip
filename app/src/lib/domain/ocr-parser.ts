import type { PlatformId } from "@/lib/config";
import { normalizeThaiNumerals, stripHtmlAndScripts } from "@/lib/domain/csv-import";
import {
  createEmptyImportDraftRow,
  type ImportDraftRow,
  type OcrBbox,
} from "@/lib/domain/import-draft";
import { extractUrlsOrIdsFromText } from "@/lib/domain/url-resolver";

export interface OcrWordEvidence {
  text: string;
  confidence: number; // Real 0..100 score from Tesseract
  bbox?: OcrBbox;
}

export interface OcrParseInput {
  rawText: string;
  words?: OcrWordEvidence[];
  platform: PlatformId;
  observedAt?: string;
  rowId?: string;
}

export interface OcrFieldEvidence {
  matchedText: string;
  confidence: number | null; // null if no real word-level evidence; NEVER fabricated
  bbox: OcrBbox | null;
  needsReview: boolean;
  labelTh: string;
}

export interface OcrExtractedFields {
  title: string | null;
  shopName: string | null;
  listPriceSatang: number | null;
  promoPriceSatang: number | null;
  priceRangeMinSatang: number | null;
  priceRangeMaxSatang: number | null;
  discountPct: number | null;
  commissionBps: number | null;
  commissionFixedSatang: number | null;
  rating: number | null;
  reviewCount: number | null;
  salesCountText: string | null;
  detectedProductId: string | null;
  detectedShopId: string | null;
  detectedUrl: string | null;
}

export interface OcrExtractionResult {
  rawText: string;
  draft: ImportDraftRow;
  extracted: OcrExtractedFields;
  fieldEvidence: Record<string, OcrFieldEvidence>;
  unconfirmedFields: string[];
  warnings: string[];
}

const LOW_CONFIDENCE_THRESHOLD = 75;

function parseBahtStringToSatang(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const [intPart, fracPart = ""] = cleaned.split(".");
  const whole = Number(intPart);
  if (!Number.isSafeInteger(whole) || whole < 0) return null;
  const frac = parseInt(fracPart.padEnd(2, "0").slice(0, 2), 10);
  const satang = whole * 100 + frac;
  return Number.isSafeInteger(satang) ? satang : null;
}

function parseCompactCount(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*([KkMm])?$/);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const unit = m[2]?.toLowerCase();
  if (unit === "k") return Math.round(base * 1_000);
  if (unit === "m") return Math.round(base * 1_000_000);
  return Math.round(base);
}

/**
 * Matches real Tesseract word evidence for a matched phrase to compute genuine confidence & bbox.
 * Never fabricates confidence scores when word evidence is absent.
 */
function resolveWordEvidence(
  matchedText: string,
  words: OcrWordEvidence[] | undefined,
  forceNeedsReview = false
): OcrFieldEvidence {
  if (!words || words.length === 0 || !matchedText.trim()) {
    return {
      matchedText: matchedText.trim(),
      confidence: null,
      bbox: null,
      needsReview: true,
      labelTh: "กรุณาตรวจ",
    };
  }

  const normalizedTokens = normalizeThaiNumerals(matchedText)
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}%฿.]+|[^\p{L}\p{N}%฿.]+$/gu, ""))
    .filter(Boolean);

  const matchedWords: OcrWordEvidence[] = [];
  for (const w of words) {
    const wt = normalizeThaiNumerals(w.text)
      .toLowerCase()
      .replace(/^[^\p{L}\p{N}%฿.]+|[^\p{L}\p{N}%฿.]+$/gu, "");
    if (!wt) continue;
    if (
      normalizedTokens.some((tok) => wt === tok || wt.includes(tok) || (tok.length >= 2 && tok.includes(wt)))
    ) {
      matchedWords.push(w);
    }
  }

  if (matchedWords.length === 0) {
    return {
      matchedText: matchedText.trim(),
      confidence: null,
      bbox: null,
      needsReview: true,
      labelTh: "กรุณาตรวจ",
    };
  }

  const avgConf = Math.round(
    matchedWords.reduce((sum, w) => sum + w.confidence, 0) / matchedWords.length
  );

  let unionBbox: OcrBbox | null = null;
  for (const w of matchedWords) {
    if (!w.bbox) continue;
    if (!unionBbox) {
      unionBbox = { ...w.bbox };
    } else {
      unionBbox = {
        x0: Math.min(unionBbox.x0, w.bbox.x0),
        y0: Math.min(unionBbox.y0, w.bbox.y0),
        x1: Math.max(unionBbox.x1, w.bbox.x1),
        y1: Math.max(unionBbox.y1, w.bbox.y1),
      };
    }
  }

  const needsReview = forceNeedsReview || avgConf < LOW_CONFIDENCE_THRESHOLD;
  return {
    matchedText: matchedText.trim(),
    confidence: avgConf,
    bbox: unionBbox,
    needsReview,
    labelTh: needsReview ? "กรุณาตรวจ" : `ความมั่นใจ OCR ${avgConf}%`,
  };
}

function isMetadataLine(line: string): boolean {
  return /^(?:ราคา|ลด|ส่วนลด|ค่าคอม|คอมฯ|commission|คะแนน|rating|★|⭐|ขายแล้ว|sold|ร้าน|shop|store|https?:\/\/|[฿B]\s*\d|\d+\s*%\s*off|-\s*\d+\s*%)/i.test(
    line.trim()
  );
}

/**
 * Pure context-aware Thai/English OCR text parser (Spec §05 / T10).
 * Key safety & context guarantees:
 * - Accepts both ฿ and B (Tesseract v7 reads ฿599 / ฿389.35 as B599 / B389.35) + Thai price labels.
 * - "ลด 35%" / "35% OFF" / "-35%" is strictly DISCOUNT, NEVER commission.
 * - "ค่าคอมมิชชัน 12%" / "คอมฯ 12%" / "Commission 12%" -> commissionBps = 1200.
 * - "฿42 ต่อชิ้น" / "B42/ชิ้น" -> commissionFixedSatang = 4200, NEVER 42%.
 * - "คะแนน 4.9" / "★ 4.9" -> rating = 4.9, NEVER price or stock.
 * - "ขายแล้ว 1.2K" / "Sold 1.2K" -> salesCountText = "1.2K", NEVER stock (stock stays null).
 * - Price ranges ("฿199 - ฿299") stay as range (priceRangeMinSatang / priceRangeMaxSatang).
 * - NEVER infers eligibleBaseSatang automatically (always leaves null + in unconfirmedFields).
 * - Confidence & bbox come strictly from real Tesseract word evidence (never fabricated).
 */
export function parseOcrScreenshotText(input: OcrParseInput): OcrExtractionResult {
  const observedAt = input.observedAt ?? new Date().toISOString();
  const rawText = input.rawText ?? "";
  const cleanedText = normalizeThaiNumerals(stripHtmlAndScripts(rawText)).replace(/\r\n/g, "\n");
  const lines = cleanedText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const fieldEvidence: Record<string, OcrFieldEvidence> = {};
  const warnings: string[] = [];

  // 1. Detect URL or explicitly labeled Product ID
  let detectedProductId: string | null = null;
  let detectedShopId: string | null = null;
  let detectedUrl: string | null = null;

  const urlCandidates = extractUrlsOrIdsFromText(cleanedText, input.platform);
  for (const entry of urlCandidates) {
    if (entry.resolved.ok && entry.resolved.productId && entry.resolved.cleanProductUrl) {
      detectedProductId = entry.resolved.productId;
      detectedShopId = entry.resolved.shopId ?? null;
      detectedUrl = entry.resolved.cleanProductUrl;
      fieldEvidence.externalProductId = resolveWordEvidence(entry.rawToken, input.words, true);
      break;
    }
  }

  if (!detectedProductId) {
    const labeledIdMatch = cleanedText.match(
      /(?:รหัสสินค้า|product\s*id|item\s*id)\s*[:：#]?\s*(\d{6,25})\b/i
    );
    if (labeledIdMatch) {
      detectedProductId = labeledIdMatch[1];
      fieldEvidence.externalProductId = resolveWordEvidence(labeledIdMatch[0], input.words, true);
    }
  }

  // 2. Discount extraction (STRICTLY separated from commission!)
  let discountPct: number | null = null;
  const discountMatch =
    cleanedText.match(/(?:ลด(?:ราคา)?|ส่วนลด|ประหยัด|discount)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i) ||
    cleanedText.match(/(\d+(?:\.\d+)?)\s*%\s*off\b/i) ||
    cleanedText.match(/(?:^|\s)-\s*(\d+(?:\.\d+)?)\s*%/);
  if (discountMatch) {
    const val = Number(discountMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 100) {
      discountPct = val;
    }
  }

  // 3. Commission Fixed THB per piece/order (e.g. "฿42 ต่อชิ้น", "B42/ชิ้น", "ค่าคอมฯ ฿42") — NEVER parsed as %!
  let commissionFixedSatang: number | null = null;
  let commissionFixedSpan = "";
  const fixedCommMatch =
    cleanedText.match(
      /(?:ค่าคอม(?:มิชชัน)?|คอม(?:ฯ)?|commission|รับค่าคอม)\s*[:：]?\s*(?:[฿B]\s*)(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?:\s*บาท)?(?:\s*(?:\/|ต่อ)\s*(?:ชิ้น|ออเดอร์|order|unit))?/i
    ) ||
    cleanedText.match(
      /(?:^|[\s(])(?:[฿B]\s*)(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:บาท)?\s*(?:\/|ต่อ)\s*(?:ชิ้น|ออเดอร์|order|unit)/i
    ) ||
    cleanedText.match(
      /(?:^|[\s(])(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*บาท\s*(?:\/|ต่อ)\s*(?:ชิ้น|ออเดอร์|order|unit)/i
    );

  if (fixedCommMatch) {
    const parsedFixed = parseBahtStringToSatang(fixedCommMatch[1]);
    if (parsedFixed !== null) {
      commissionFixedSatang = parsedFixed;
      commissionFixedSpan = fixedCommMatch[0];
      fieldEvidence.commissionFixedSatang = resolveWordEvidence(fixedCommMatch[0], input.words, true);
    }
  }

  // 4. Commission Percentage (requires explicit commission context; NEVER matches discount % or unlabeled %)
  let commissionBps: number | null = null;
  const commPctMatch = cleanedText.match(
    /(?:ค่าคอม(?:มิชชัน)?|คอม(?:ฯ)?|เรต(?:ค่า)?คอม(?:ฯ)?|commission(?:\s*rate)?)\s*[:：]?\s*(?:สูงสุด\s*)?(\d+(?:\.\d{1,2})?)\s*%/i
  );
  if (commPctMatch) {
    const pct = Number(commPctMatch[1]);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      commissionBps = Math.round(pct * 100);
      fieldEvidence.commissionBps = resolveWordEvidence(commPctMatch[0], input.words, true);
    }
  }

  // 5. Price Range (e.g. "฿199 - ฿299" or "B199 – B299") — keep as range, DO NOT pick base!
  let priceRangeMinSatang: number | null = null;
  let priceRangeMaxSatang: number | null = null;
  const rangeMatch = cleanedText.match(
    /(?:(?:ราคา\s*)?[฿B]\s*)(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:-|–|—|~|ถึง)\s*(?:[฿B]\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?:\s*บาท)?/i
  );
  if (rangeMatch) {
    const a = parseBahtStringToSatang(rangeMatch[1]);
    const b = parseBahtStringToSatang(rangeMatch[2]);
    if (a !== null && b !== null) {
      priceRangeMinSatang = Math.min(a, b);
      priceRangeMaxSatang = Math.max(a, b);
      fieldEvidence.priceRangeMinSatang = resolveWordEvidence(rangeMatch[0], input.words, true);
      fieldEvidence.priceRangeMaxSatang = fieldEvidence.priceRangeMinSatang;
      warnings.push("ตรวจพบช่วงราคา — ระบบเก็บเป็นช่วงราคาไว้จนกว่าผู้ใช้จะเลือกรุ่นและฐานคำนวณเอง");
    }
  }

  // 6. Labeled List Price & Promo Price (accepts ฿ or Tesseract's B + Thai/English labels)
  let listPriceSatang: number | null = null;
  let promoPriceSatang: number | null = null;

  const listMatch = cleanedText.match(
    /(?:ราคาเดิม|ราคาเต็ม|ราคาป้าย|ราคาปกติ|original\s*price|list\s*price)\s*[:：]?\s*(?:[฿B]\s*|THB\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?:\s*บาท)?/i
  );
  if (listMatch) {
    const val = parseBahtStringToSatang(listMatch[1]);
    if (val !== null) {
      listPriceSatang = val;
      fieldEvidence.listPriceSatang = resolveWordEvidence(listMatch[0], input.words, true);
    }
  }

  const promoMatch = cleanedText.match(
    /(?:ราคาพิเศษ|ราคาโปร(?:โมชัน)?|ราคาขาย|ราคาลด|flash\s*sale|sale\s*price|promo\s*price)\s*[:：]?\s*(?:[฿B]\s*|THB\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?:\s*บาท)?/i
  );
  if (promoMatch) {
    const val = parseBahtStringToSatang(promoMatch[1]);
    if (val !== null) {
      promoPriceSatang = val;
      fieldEvidence.promoPriceSatang = resolveWordEvidence(promoMatch[0], input.words, true);
    }
  }

  // Fallback for generic labeled "ราคา ฿xxx" or standalone currency tokens when no range/labeled price found
  if (listPriceSatang === null && promoPriceSatang === null && priceRangeMinSatang === null) {
    const textWithoutFixedComm = commissionFixedSpan
      ? cleanedText.replace(commissionFixedSpan, " ")
      : cleanedText;

    const genericLabelMatch = textWithoutFixedComm.match(
      /(?:^|\s)ราคา\s*[:：]?\s*(?:[฿B]\s*|THB\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?:\s*บาท)?/i
    );
    if (genericLabelMatch) {
      const val = parseBahtStringToSatang(genericLabelMatch[1]);
      if (val !== null) {
        listPriceSatang = val;
        fieldEvidence.listPriceSatang = resolveWordEvidence(genericLabelMatch[0], input.words, true);
      }
    } else {
      const standalonePrices: Array<{ satang: number; raw: string }> = [];
      const priceRe = /(?:^|[\s:(])(?:฿\s*|B(?=\s*\d))(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:\/|ต่อ)\s*(?:ชิ้น|ออเดอร์))/g;
      let pm: RegExpExecArray | null;
      while ((pm = priceRe.exec(textWithoutFixedComm)) !== null) {
        const satang = parseBahtStringToSatang(pm[1]);
        if (satang !== null) {
          standalonePrices.push({ satang, raw: pm[0].trim() });
        }
      }
      if (standalonePrices.length === 1) {
        listPriceSatang = standalonePrices[0].satang;
        fieldEvidence.listPriceSatang = resolveWordEvidence(standalonePrices[0].raw, input.words, true);
      } else if (standalonePrices.length >= 2) {
        const sorted = [...standalonePrices].sort((a, b) => b.satang - a.satang);
        listPriceSatang = sorted[0].satang;
        promoPriceSatang = sorted[sorted.length - 1].satang;
        fieldEvidence.listPriceSatang = resolveWordEvidence(sorted[0].raw, input.words, true);
        fieldEvidence.promoPriceSatang = resolveWordEvidence(sorted[sorted.length - 1].raw, input.words, true);
      }
    }
  }

  // 7. Rating & Reviews (NEVER price or stock!)
  let rating: number | null = null;
  const ratingMatch = cleanedText.match(
    /(?:คะแนน|เรตติ้ง|rating|★|⭐)\s*[:：]?\s*([0-5](?:\.\d{1,2})?)(?:\s*\/\s*5)?/i
  );
  if (ratingMatch) {
    const r = Number(ratingMatch[1]);
    if (Number.isFinite(r) && r >= 0 && r <= 5) {
      rating = r;
      fieldEvidence.rating = resolveWordEvidence(ratingMatch[0], input.words, false);
    }
  }

  let reviewCount: number | null = null;
  const reviewMatch =
    cleanedText.match(/(\d+(?:,\d{3})*(?:\.\d+)?\s*[KkMm]?)\s*(?:รีวิว|reviews?|ความคิดเห็น)/i) ||
    cleanedText.match(/(?:รีวิว|reviews?)\s*[:：]?\s*(\d+(?:,\d{3})*(?:\.\d+)?\s*[KkMm]?)/i);
  if (reviewMatch) {
    const parsedRev = parseCompactCount(reviewMatch[1]);
    if (parsedRev !== null) {
      reviewCount = parsedRev;
      fieldEvidence.reviewCount = resolveWordEvidence(reviewMatch[0], input.words, false);
    }
  }

  // 8. Sales Count Text ("ขายแล้ว 1.2K" / "Sold 1.2K") — STRICTLY salesCountText, NEVER stock!
  let salesCountText: string | null = null;
  const salesMatch = cleanedText.match(
    /(?:ขายแล้ว|ขายได้|ยอดขาย|sold)\s*[:：]?\s*(\d+(?:,\d{3})*(?:\.\d+)?\s*[KkMm+]?)/i
  );
  if (salesMatch) {
    salesCountText = salesMatch[1].replace(/\s+/g, "").trim();
    fieldEvidence.salesCountText = resolveWordEvidence(salesMatch[0], input.words, false);
  }

  // 9. Shop Name
  let shopName: string | null = null;
  const shopMatch = cleanedText.match(/(?:ชื่อร้าน(?:ค้า)?|ร้าน(?:ค้า)?|shop|store|ผู้ขาย)\s*[:：]\s*([^\n|]+)/i);
  if (shopMatch) {
    shopName = shopMatch[1].trim() || null;
    if (shopName) {
      fieldEvidence.shopName = resolveWordEvidence(shopMatch[0], input.words, true);
    }
  }

  // 10. Product Title (first non-metadata descriptive line)
  let title: string | null = null;
  for (const line of lines) {
    if (isMetadataLine(line)) continue;
    // Skip lines that are just pure numbers or short symbols
    if (/^[\d.,\s%฿B/-]+$/.test(line)) continue;
    if (line.length >= 3) {
      title = line;
      fieldEvidence.title = resolveWordEvidence(line, input.words, false);
      break;
    }
  }

  // Build unified ImportDraftRow (eligibleBaseSatang MUST remain null, capPolicy MUST remain "unknown", stock stays null)
  const draft = createEmptyImportDraftRow({
    platform: input.platform,
    importMethod: "screenshot",
    observedAt,
    rowId: input.rowId,
  });

  draft.externalProductId = detectedProductId;
  draft.shopId = detectedShopId;
  draft.shopName = shopName;
  draft.title = title;
  draft.listPriceSatang = listPriceSatang;
  draft.promoPriceSatang = promoPriceSatang;
  draft.eligibleBaseSatang = null; // NEVER inferred without user assumption!
  draft.priceRangeMinSatang = priceRangeMinSatang;
  draft.priceRangeMaxSatang = priceRangeMaxSatang;
  draft.commissionBps = commissionBps;
  draft.commissionFixedSatang = commissionFixedSatang;
  draft.capPolicy = "unknown";
  draft.capSatang = null;
  draft.stock = null; // NEVER filled from salesCountText!
  draft.canAttach = "unknown";
  draft.rating = rating;
  draft.reviewCount = reviewCount;
  draft.salesCountText = salesCountText;
  draft.sourceUrl = detectedUrl;
  draft.isProductLevel = true;
  draft.rawValues = { ocr_raw_text: rawText };

  // Record provenance with real evidence (confirmed: false until user reviews!)
  for (const [field, ev] of Object.entries(fieldEvidence)) {
    draft.provenance[field] = {
      sourceMethod: "screenshot",
      rawText: ev.matchedText,
      confidence: ev.confidence,
      bbox: ev.bbox,
      userEdited: false,
      confirmed: false,
      observedAt,
    };
  }

  const unconfirmedSet = new Set<string>(["eligibleBaseSatang", "capPolicy"]);
  if (!detectedProductId) {
    unconfirmedSet.add("externalProductId");
    warnings.push("ภาพนี้ไม่มีรหัสสินค้า — กรุณาวางลิงก์เต็มหรือกรอกรหัสสินค้าก่อนบันทึกเข้าคลัง");
  }
  if (!title) {
    unconfirmedSet.add("title");
  }
  for (const [field, ev] of Object.entries(fieldEvidence)) {
    if (ev.needsReview) unconfirmedSet.add(field);
  }
  if (discountPct !== null) {
    warnings.push(`ตรวจพบส่วนลด ${discountPct}% แยกออกจากอัตราค่าคอมมิชชันแล้ว`);
  }
  warnings.push("ยังไม่ยืนยันฐานคิดค่าคอมมิชชันสุทธิและเพดาน — กรุณาตรวจและเลือกสมมติฐานก่อนคำนวณกำไร");

  const unconfirmedFields = Array.from(unconfirmedSet).sort();
  draft.unconfirmedFields = unconfirmedFields;

  return {
    rawText,
    draft,
    extracted: {
      title,
      shopName,
      listPriceSatang,
      promoPriceSatang,
      priceRangeMinSatang,
      priceRangeMaxSatang,
      discountPct,
      commissionBps,
      commissionFixedSatang,
      rating,
      reviewCount,
      salesCountText,
      detectedProductId,
      detectedShopId,
      detectedUrl,
    },
    fieldEvidence,
    unconfirmedFields,
    warnings,
  };
}
