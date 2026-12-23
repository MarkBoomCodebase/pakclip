import { PLATFORM_META, type PlatformId } from "@/lib/config";

export interface ResolvedCatalogQuery {
  ok: boolean;
  kind:
    | "product_id"
    | "short_link_needs_full"
    | "wrong_platform"
    | "disallowed_domain"
    | "invalid_input";
  productId?: string;
  shopId?: string | null;
  detectedPlatform?: PlatformId;
  cleanProductUrl?: string | null;
  rawUrl?: string | null;
  isAffiliateUrl?: boolean;
  isSafeExternalUrl?: boolean;
  messageTh: string;
  remediationTh?: string;
}

export interface ExtractedInputEntry {
  rawToken: string;
  lineNumber: number;
  resolved: ResolvedCatalogQuery;
}

const PURE_DIGITS_REGEX = /^\d+$/;
const CANONICAL_PRODUCT_ID_REGEX = /^\d{6,25}$/;
const CANONICAL_SHOPEE_SHOP_ID_REGEX = /^\d{1,20}$/;
const MIN_ID_LENGTH = 6;
const MAX_ID_LENGTH = 25;
const SCIENTIFIC_ID_REGEX = /^\d+(?:\.\d+)?[eE]\+\d+$/;

const AFFILIATE_QUERY_KEYS = new Set([
  "af_siteid",
  "uls_trackid",
  "aff_short_key",
  "affiliate_id",
  "affiliate",
  "kol_id",
  "creator_id",
  "smtt",
  "sub_id",
  "sub_id1",
]);

function isExactAllowedHost(host: string, allowedList: string[]): boolean {
  const normalized = host.toLowerCase().replace(/\.$/, "");
  return allowedList.some((domain) => normalized === domain.toLowerCase());
}

function validateNumericId(id: string): { ok: true; id: string } | { ok: false; reasonTh: string } {
  if (!PURE_DIGITS_REGEX.test(id)) {
    return { ok: false, reasonTh: `รหัสสินค้า "${id}" ต้องเป็นตัวเลขเท่านั้น` };
  }
  if (id.length < MIN_ID_LENGTH) {
    return {
      ok: false,
      reasonTh: `รหัสสินค้า "${id}" สั้นเกินไป (ต้องยาว ${MIN_ID_LENGTH}–${MAX_ID_LENGTH} หลัก)`,
    };
  }
  if (id.length > MAX_ID_LENGTH) {
    return {
      ok: false,
      reasonTh: `รหัสสินค้า "${id}" ยาวเกิน ${MAX_ID_LENGTH} หลัก (${id.length} หลัก) ระบบไม่อนุญาตให้ตัดเลขอัตโนมัติ`,
    };
  }
  return { ok: true, id };
}

function detectIsAffiliateUrl(parsed: URL): boolean {
  for (const [key, value] of parsed.searchParams.entries()) {
    const lk = key.toLowerCase();
    const lv = value.toLowerCase();
    if (AFFILIATE_QUERY_KEYS.has(lk)) return true;
    if (lk === "utm_medium" && (lv.includes("affiliate") || lv.includes("kol"))) return true;
    if (lk === "utm_source" && lv.includes("affiliate")) return true;
  }
  if (/\/affiliate\b/i.test(parsed.pathname)) return true;
  return false;
}

function buildSafeOriginPath(parsed: URL): string {
  const cleanHost = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const portSuffix = parsed.port ? `:${parsed.port}` : "";
  return `${parsed.protocol}//${cleanHost}${portSuffix}${parsed.pathname}`;
}

function getQueryValuesCaseInsensitive(parsed: URL, keys: string[]): string[] {
  const wanted = new Set(keys.map((k) => k.toLowerCase()));
  const found: string[] = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    if (wanted.has(k.toLowerCase())) {
      const trimmed = v.trim();
      if (trimmed) found.push(trimmed);
    }
  }
  return found;
}

/**
 * Builds a deterministic canonical product URL strictly from verified numeric IDs.
 * Never guesses or fabricates IDs:
 * - Only accepts valid 6–25 digit numeric externalProductId.
 * - Shopee requires valid numeric shopId (1–20 digits); returns null otherwise.
 * - TikTok Shop returns https://shop.tiktok.com/view/product/${externalProductId}.
 */
export function buildCanonicalProductUrl(
  platform: PlatformId,
  externalProductId: string,
  shopId?: string | null
): string | null {
  const extId = typeof externalProductId === "string" ? externalProductId.trim() : "";
  if (!CANONICAL_PRODUCT_ID_REGEX.test(extId)) {
    return null;
  }

  if (platform === "shopee") {
    const sid = typeof shopId === "string" ? shopId.trim() : "";
    if (!CANONICAL_SHOPEE_SHOP_ID_REGEX.test(sid)) {
      return null;
    }
    return `https://shopee.co.th/product/${sid}/${extId}`;
  }

  if (platform === "tiktok_shop") {
    return `https://shop.tiktok.com/view/product/${extId}`;
  }

  return null;
}

/**
 * Strictly validates an external product or affiliate URL for a specific platform
 * using the domain allowlist & resolveProductInput (zero network calls).
 * Rejects bare IDs, non-http(s) schemes, embedded credentials, spoofed domains, and wrong-platform URLs.
 */
export function validateProductExternalUrl(
  rawUrl: string,
  platform: PlatformId
):
  | { ok: true; url: string; resolved: ResolvedCatalogQuery }
  | { ok: false; kind: ResolvedCatalogQuery["kind"]; messageTh: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000 || /[\s<>]/.test(trimmed)) {
    return {
      ok: false,
      kind: "invalid_input",
      messageTh: "รูปแบบลิงก์ URL ไม่ถูกต้อง (ต้องเป็นลิงก์ https:// ที่ไม่มีช่องว่างหรืออักขระต้องห้าม)",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      kind: "invalid_input",
      messageTh: "รูปแบบลิงก์ URL ไม่ถูกต้อง (ต้องขึ้นต้นด้วย https://)",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      kind: "disallowed_domain",
      messageTh: "รองรับเฉพาะลิงก์ https:// หรือ http:// ของแพลตฟอร์มที่อนุญาตเท่านั้น",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      kind: "disallowed_domain",
      messageTh: "ปฏิเสธลิงก์ที่มีข้อมูลยืนยันตัวตนฝังอยู่ใน URL เพื่อความปลอดภัย",
    };
  }

  const resolved = resolveProductInput(trimmed, platform);
  if (!resolved.isSafeExternalUrl) {
    return {
      ok: false,
      kind: resolved.kind,
      messageTh: resolved.messageTh,
    };
  }

  return { ok: true, url: trimmed, resolved };
}

/**
 * Returns a safe, platform-allowlisted http(s) URL for user-clicked external links
 * (`target="_blank" rel="noopener noreferrer"`), or null if unsafe/spoofed/wrong-platform.
 * Preserves affiliate query parameters on valid affiliate links.
 */
export function getSafeExternalProductUrl(
  rawUrl: string | null | undefined,
  platform: PlatformId
): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const check = validateProductExternalUrl(rawUrl.trim(), platform);
  if (!check.ok) return null;
  return check.url;
}

/**
 * Detects which supported platform a URL belongs to, if any.
 */
export function detectPlatformFromUrl(rawUrl: string): PlatformId | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");

  for (const platform of ["shopee", "tiktok_shop"] as const) {
    const meta = PLATFORM_META[platform];
    if (isExactAllowedHost(host, meta.allowedDomains) || isExactAllowedHost(host, meta.shortDomains)) {
      return platform;
    }
  }
  return null;
}

/**
 * SSRF-safe allowlist parser (Spec §06 / T12).
 * Never fetches, redirects, or connects to external URLs.
 * Preserves 6–25 digit numeric IDs strictly as strings and rejects overlong (>25) IDs,
 * spoofed domains, embedded credentials, conflicting IDs, and TikTok video URLs.
 */
export function resolveProductInput(
  rawInput: string,
  expectedPlatform: PlatformId
): ResolvedCatalogQuery {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      kind: "invalid_input",
      isSafeExternalUrl: false,
      messageTh: "กรุณาวางลิงก์สินค้าหรือกรอกรหัสสินค้า",
    };
  }

  // Reject scientific notation IDs early with clear guidance
  if (SCIENTIFIC_ID_REGEX.test(trimmed)) {
    return {
      ok: false,
      kind: "invalid_input",
      isSafeExternalUrl: false,
      messageTh: `รหัสสินค้า "${trimmed}" อยู่ในรูปแบบเลขย่อทางวิทยาศาสตร์ (Excel precision loss)`,
      remediationTh: "กรุณาคัดลอกรหัสสินค้าเต็มเป็นข้อความจากต้นทาง ห้ามใช้ค่าที่ถูกปัดเลขแล้ว",
    };
  }

  // Direct numeric product ID (strictly 6–25 digits; NEVER truncate >= 26 digits)
  if (PURE_DIGITS_REGEX.test(trimmed)) {
    const check = validateNumericId(trimmed);
    if (!check.ok) {
      return {
        ok: false,
        kind: "invalid_input",
        isSafeExternalUrl: false,
        messageTh: check.reasonTh,
        remediationTh: "ตรวจสอบรหัสสินค้าให้ครบถ้วน (6–25 หลัก) หรือวางลิงก์หน้าสินค้าเต็ม",
      };
    }
    return {
      ok: true,
      kind: "product_id",
      productId: check.id,
      shopId: null,
      detectedPlatform: expectedPlatform,
      cleanProductUrl: null,
      rawUrl: null,
      isAffiliateUrl: false,
      isSafeExternalUrl: false,
      messageTh: `พบรหัสสินค้า ${check.id} สำหรับ ${PLATFORM_META[expectedPlatform].label}`,
    };
  }

  // Parse as URL; if rawInput is Thai share text containing a single http(s) URL, extract that URL
  let urlCandidate = trimmed;
  let parsed: URL;
  try {
    parsed = new URL(urlCandidate);
  } catch {
    const embeddedUrls = trimmed.match(/https?:\/\/[^\s<>"'()[\]{}]+/gi);
    if (embeddedUrls && embeddedUrls.length === 1) {
      urlCandidate = embeddedUrls[0].replace(/[.,;!?]+$/, "");
      try {
        parsed = new URL(urlCandidate);
      } catch {
        return {
          ok: false,
          kind: "invalid_input",
          isSafeExternalUrl: false,
          messageTh: "รูปแบบไม่ใช่รหัสสินค้าตัวเลขหรือลิงก์ URL ที่ถูกต้อง",
          remediationTh: "วางลิงก์สินค้าเต็มจากแอป/เว็บ หรือกรอกรหัสสินค้าเป็นตัวเลขโดยตรง",
        };
      }
    } else {
      return {
        ok: false,
        kind: "invalid_input",
        isSafeExternalUrl: false,
        messageTh: "รูปแบบไม่ใช่รหัสสินค้าตัวเลขหรือลิงก์ URL ที่ถูกต้อง",
        remediationTh: "วางลิงก์สินค้าเต็มจากแอป/เว็บ หรือกรอกรหัสสินค้าเป็นตัวเลขโดยตรง",
      };
    }
  }

  // Strictly require http(s) protocol
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      kind: "disallowed_domain",
      isSafeExternalUrl: false,
      messageTh: "รองรับเฉพาะลิงก์ https:// หรือ http:// ของแพลตฟอร์มที่อนุญาตเท่านั้น",
    };
  }

  // Reject URLs with embedded credentials (user:pass@host)
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      kind: "disallowed_domain",
      isSafeExternalUrl: false,
      messageTh: "ปฏิเสธลิงก์ที่มีข้อมูลยืนยันตัวตนฝังอยู่ใน URL เพื่อความปลอดภัย",
      remediationTh: "คัดลอกลิงก์หน้าสินค้าปกติที่ไม่มีชื่อผู้ใช้หรือรหัสผ่านฝังอยู่",
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const otherPlatform: PlatformId = expectedPlatform === "tiktok_shop" ? "shopee" : "tiktok_shop";
  const otherMeta = PLATFORM_META[otherPlatform];
  const expectedMeta = PLATFORM_META[expectedPlatform];

  // Check if host belongs to the OTHER supported platform
  if (
    isExactAllowedHost(host, otherMeta.allowedDomains) ||
    isExactAllowedHost(host, otherMeta.shortDomains)
  ) {
    return {
      ok: false,
      kind: "wrong_platform",
      detectedPlatform: otherPlatform,
      rawUrl: urlCandidate,
      isSafeExternalUrl: false,
      messageTh: `ลิงก์นี้เป็นของ ${otherMeta.label} แต่ตอนนี้คุณอยู่ในพื้นที่ ${expectedMeta.label}`,
      remediationTh: `กรุณาสลับแพลตฟอร์มด้านบนเป็น ${otherMeta.label} ก่อนวางลิงก์นี้ เพื่อป้องกันข้อมูลปนข้ามค่าย`,
    };
  }

  // Short links: NEVER fetch/redirect automatically; return safe sanitized short link for user click
  if (isExactAllowedHost(host, expectedMeta.shortDomains)) {
    const cleanShortUrl = buildSafeOriginPath(parsed);
    return {
      ok: false,
      kind: "short_link_needs_full",
      detectedPlatform: expectedPlatform,
      shopId: null,
      cleanProductUrl: cleanShortUrl,
      rawUrl: urlCandidate,
      isAffiliateUrl: detectIsAffiliateUrl(parsed),
      isSafeExternalUrl: true,
      messageTh: `กรุณาวางลิงก์เต็มหรือรหัสสินค้า (ลิงก์สั้น ${host} ไม่สามารถยืนยันรหัสสินค้าได้โดยตรง และระบบไม่เชื่อมต่อปลายทางอัตโนมัติ)`,
      remediationTh:
        "กดเปิดลิงก์ในแท็บใหม่ด้วยตนเองเพื่อคัดลอกลิงก์เต็ม หรือคัดลอกรหัสสินค้ามาวางโดยตรง",
    };
  }

  // Strict allowlist check — rejects spoofed domains like shopee.co.th.evil.com or IP literals
  if (!isExactAllowedHost(host, expectedMeta.allowedDomains)) {
    return {
      ok: false,
      kind: "disallowed_domain",
      isSafeExternalUrl: false,
      messageTh: `โดเมน ${host} ไม่อยู่ในรายการที่อนุญาตสำหรับ ${expectedMeta.label}`,
      remediationTh: `อนุญาตเฉพาะโดเมนทางการ: ${expectedMeta.allowedDomains.join(", ")}`,
    };
  }

  const isAffiliateUrl = detectIsAffiliateUrl(parsed);

  if (expectedPlatform === "tiktok_shop") {
    // Reject TikTok video URLs explicitly (NO generic numeric fallback!)
    if (/\/(?:@[^/]+\/)?video\/\d+/i.test(parsed.pathname)) {
      return {
        ok: false,
        kind: "invalid_input",
        detectedPlatform: "tiktok_shop",
        rawUrl: urlCandidate,
        isSafeExternalUrl: false,
        messageTh: "ลิงก์นี้เป็นลิงก์วิดีโอ TikTok ไม่ใช่ลิงก์หน้าสินค้า TikTok Shop",
        remediationTh: "กรุณาวางลิงก์หน้าสินค้าเต็ม (เช่น /view/product/... หรือ /pdp/...) หรือกรอกรหัสสินค้าโดยตรง",
      };
    }

    const candidateIds: string[] = [];
    let fromPath = false;

    const pathMatch =
      parsed.pathname.match(/\/view\/product\/(\d+)(?:\/|$)/i) ||
      parsed.pathname.match(/\/product\/(\d+)(?:\/|$)/i) ||
      parsed.pathname.match(/\/(?:shop\/)?pdp\/[^/]+\/(\d+)(?:\/|$)/i);

    if (pathMatch?.[1]) {
      candidateIds.push(pathMatch[1]);
      fromPath = true;
    }

    const queryIds = getQueryValuesCaseInsensitive(parsed, ["product_id"]);
    for (const qid of queryIds) {
      candidateIds.push(qid);
    }

    if (candidateIds.length === 0) {
      return {
        ok: false,
        kind: "invalid_input",
        detectedPlatform: "tiktok_shop",
        rawUrl: urlCandidate,
        isSafeExternalUrl: false,
        messageTh: "ไม่พบรหัสสินค้าในลิงก์ TikTok Shop นี้",
        remediationTh: "ตรวจสอบว่าเป็นลิงก์หน้ารายละเอียดสินค้าเต็ม หรือวางรหัสสินค้าตัวเลขโดยตรง",
      };
    }

    // Validate EVERY candidate ID (prevents silent truncation & invalid values)
    for (const cid of candidateIds) {
      const v = validateNumericId(cid);
      if (!v.ok) {
        return {
          ok: false,
          kind: "invalid_input",
          detectedPlatform: "tiktok_shop",
          rawUrl: urlCandidate,
          isSafeExternalUrl: false,
          messageTh: v.reasonTh,
          remediationTh: "ตรวจสอบลิงก์หน้าสินค้าเต็มหรือคัดลอกรหัสสินค้า 6–25 หลักโดยตรง",
        };
      }
    }

    const uniqueIds = Array.from(new Set(candidateIds));
    if (uniqueIds.length > 1) {
      return {
        ok: false,
        kind: "invalid_input",
        detectedPlatform: "tiktok_shop",
        rawUrl: urlCandidate,
        isSafeExternalUrl: false,
        messageTh: `พบพารามิเตอร์รหัสสินค้าขัดแย้งกันในลิงก์เดียวกัน (${uniqueIds.join(" vs ")})`,
        remediationTh: "กรุณาตรวจสอบลิงก์ต้นทางหรือวางรหัสสินค้าที่ต้องการเพียงรหัสเดียว",
      };
    }

    const productId = uniqueIds[0];
    const cleanProductUrl = fromPath
      ? buildSafeOriginPath(parsed)
      : `https://shop.tiktok.com/view/product/${productId}`;

    return {
      ok: true,
      kind: "product_id",
      productId,
      shopId: null,
      detectedPlatform: "tiktok_shop",
      cleanProductUrl,
      rawUrl: urlCandidate,
      isAffiliateUrl,
      isSafeExternalUrl: true,
      messageTh: `แยกรหัสสินค้า TikTok Shop: ${productId}`,
    };
  }

  // Shopee TH extraction
  const candidateIds: string[] = [];
  const candidateShopIds: string[] = [];
  let pathShopId: string | null = null;
  let pathItemId: string | null = null;

  const productPathMatch = parsed.pathname.match(/\/product\/(\d+)\/(\d+)(?:\/|$)/i);
  if (productPathMatch) {
    pathShopId = productPathMatch[1];
    pathItemId = productPathMatch[2];
    candidateShopIds.push(pathShopId);
    candidateIds.push(pathItemId);
  }

  const slugPathMatch = parsed.pathname.match(/-i\.(\d+)\.(\d+)(?:\/|$)/i);
  if (slugPathMatch) {
    pathShopId = slugPathMatch[1];
    pathItemId = slugPathMatch[2];
    candidateShopIds.push(pathShopId);
    candidateIds.push(pathItemId);
  }

  const queryItemIds = getQueryValuesCaseInsensitive(parsed, [
    "itemId",
    "itemid",
    "item_id",
    "product_id",
  ]);
  for (const qid of queryItemIds) {
    candidateIds.push(qid);
  }

  const queryShopIds = getQueryValuesCaseInsensitive(parsed, ["shopId", "shopid", "shop_id"]);
  for (const sid of queryShopIds) {
    if (PURE_DIGITS_REGEX.test(sid)) {
      candidateShopIds.push(sid);
    }
  }

  if (candidateIds.length === 0) {
    return {
      ok: false,
      kind: "invalid_input",
      detectedPlatform: "shopee",
      rawUrl: urlCandidate,
      isSafeExternalUrl: false,
      messageTh: "ไม่พบรหัสสินค้าในลิงก์ Shopee นี้",
      remediationTh: "ตรวจสอบว่าเป็นลิงก์หน้ารายละเอียดสินค้าเต็ม หรือวางรหัสสินค้าตัวเลขโดยตรง",
    };
  }

  for (const cid of candidateIds) {
    const v = validateNumericId(cid);
    if (!v.ok) {
      return {
        ok: false,
        kind: "invalid_input",
        detectedPlatform: "shopee",
        rawUrl: urlCandidate,
        isSafeExternalUrl: false,
        messageTh: v.reasonTh,
        remediationTh: "ตรวจสอบลิงก์หน้าสินค้าเต็มหรือคัดลอกรหัสสินค้า 6–25 หลักโดยตรง",
      };
    }
  }

  const uniqueIds = Array.from(new Set(candidateIds));
  if (uniqueIds.length > 1) {
    return {
      ok: false,
      kind: "invalid_input",
      detectedPlatform: "shopee",
      rawUrl: urlCandidate,
      isSafeExternalUrl: false,
      messageTh: `พบพารามิเตอร์รหัสสินค้าขัดแย้งกันในลิงก์เดียวกัน (${uniqueIds.join(" vs ")})`,
      remediationTh: "กรุณาตรวจสอบลิงก์ต้นทางหรือวางรหัสสินค้าที่ต้องการเพียงรหัสเดียว",
    };
  }

  const uniqueShopIds = Array.from(new Set(candidateShopIds));
  if (uniqueShopIds.length > 1) {
    return {
      ok: false,
      kind: "invalid_input",
      detectedPlatform: "shopee",
      rawUrl: urlCandidate,
      isSafeExternalUrl: false,
      messageTh: `พบรหัสร้านค้า (shopId) ขัดแย้งกันในลิงก์เดียวกัน (${uniqueShopIds.join(" vs ")})`,
      remediationTh: "กรุณาตรวจสอบลิงก์หน้าสินค้าต้นทาง",
    };
  }

  const productId = uniqueIds[0];
  const shopId = uniqueShopIds[0] ?? null;
  const cleanProductUrl = shopId
    ? `https://shopee.co.th/product/${shopId}/${productId}`
    : `${buildSafeOriginPath(parsed)}?item_id=${productId}`;

  return {
    ok: true,
    kind: "product_id",
    productId,
    shopId,
    detectedPlatform: "shopee",
    cleanProductUrl,
    rawUrl: urlCandidate,
    isAffiliateUrl,
    isSafeExternalUrl: true,
    messageTh: shopId
      ? `แยกรหัสสินค้า Shopee: ${productId} (ร้าน ${shopId})`
      : `แยกรหัสสินค้า Shopee: ${productId}`,
  };
}

/**
 * Extracts URLs and/or standalone numeric product IDs from multi-line paste or Thai share text (Spec §06).
 * When expectedPlatform is passed, resolves every token against that platform (flagging wrong-platform items).
 * When expectedPlatform is omitted, auto-detects platform from URL host when possible.
 */
export function extractUrlsOrIdsFromText(
  rawText: string,
  expectedPlatform?: PlatformId
): ExtractedInputEntry[] {
  const entries: ExtractedInputEntry[] = [];
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const line = lines[i].trim();
    if (!line) continue;

    // 1. Check for URLs (including non-http schemes like ftp:// or javascript: pasted explicitly)
    const urlMatches = line.match(/(?:https?|ftp|file|javascript):\/\/[^\s<>"'()[\]{}]+|javascript:[^\s]+/gi);
    if (urlMatches && urlMatches.length > 0) {
      for (const rawMatch of urlMatches) {
        const cleaned = rawMatch.replace(/[.,;!?]+$/, "");
        const targetPlat = expectedPlatform ?? detectPlatformFromUrl(cleaned) ?? "shopee";
        entries.push({
          rawToken: cleaned,
          lineNumber,
          resolved: resolveProductInput(cleaned, targetPlat),
        });
      }
      continue;
    }

    // 2. Check for standalone pure numeric IDs or scientific notation IDs on the line
    const tokenMatches = line.match(/\b\d+(?:\.\d+)?[eE]\+\d+\b|\b\d{6,}\b/g);
    if (tokenMatches && tokenMatches.length > 0) {
      for (const token of tokenMatches) {
        const targetPlat = expectedPlatform ?? "shopee";
        entries.push({
          rawToken: token,
          lineNumber,
          resolved: resolveProductInput(token, targetPlat),
        });
      }
      continue;
    }

    // 3. If line looks like a single token (e.g. malformed URL or short ID), still report it
    if (!/\s/.test(line)) {
      const targetPlat = expectedPlatform ?? "shopee";
      entries.push({
        rawToken: line,
        lineNumber,
        resolved: resolveProductInput(line, targetPlat),
      });
    }
  }

  return entries;
}
