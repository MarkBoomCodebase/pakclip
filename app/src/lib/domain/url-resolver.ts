import { PLATFORM_META, type PlatformId } from "@/lib/config";

export interface ResolvedCatalogQuery {
  ok: boolean;
  kind: "product_id" | "short_link_needs_full" | "wrong_platform" | "disallowed_domain" | "invalid_input";
  productId?: string;
  detectedPlatform?: PlatformId;
  messageTh: string;
  remediationTh?: string;
}

const PURE_ID_REGEX = /^\d{6,25}$/;

/**
 * SSRF-safe allowlist parser. Never fetches arbitrary URLs.
 * Preserves 19-digit IDs strictly as strings.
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
      messageTh: "กรุณาวางลิงก์สินค้าหรือกรอกรหัสสินค้า",
    };
  }

  // Direct numeric product ID (e.g. 19-digit ID)
  if (PURE_ID_REGEX.test(trimmed)) {
    return {
      ok: true,
      kind: "product_id",
      productId: trimmed,
      detectedPlatform: expectedPlatform,
      messageTh: `พบรหัสสินค้า ${trimmed} สำหรับ ${PLATFORM_META[expectedPlatform].label}`,
    };
  }

  // Must be http/https URL if not a pure ID
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      kind: "invalid_input",
      messageTh: "รูปแบบไม่ใช่รหัสสินค้าตัวเลขหรือลิงก์ URL ที่ถูกต้อง",
      remediationTh: "วางลิงก์สินค้าเต็มจากแอป/เว็บ หรือกรอกรหัสสินค้าเป็นตัวเลขโดยตรง",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      kind: "disallowed_domain",
      messageTh: "รองรับเฉพาะลิงก์ https:// หรือ http:// ของแพลตฟอร์มที่อนุญาตเท่านั้น",
    };
  }

  const host = parsed.hostname.toLowerCase();

  // Check if host belongs to another supported platform
  const otherPlatform: PlatformId = expectedPlatform === "tiktok_shop" ? "shopee" : "tiktok_shop";
  const otherMeta = PLATFORM_META[otherPlatform];
  const expectedMeta = PLATFORM_META[expectedPlatform];

  const isHostMatch = (domains: string[]) =>
    domains.some((d) => host === d || host.endsWith(`.${d}`));

  if (isHostMatch(otherMeta.allowedDomains) || isHostMatch(otherMeta.shortDomains)) {
    return {
      ok: false,
      kind: "wrong_platform",
      detectedPlatform: otherPlatform,
      messageTh: `ลิงก์นี้เป็นของ ${otherMeta.label} แต่ตอนนี้คุณอยู่ในพื้นที่ ${expectedMeta.label}`,
      remediationTh: `กรุณาสลับแพลตฟอร์มด้านบนเป็น ${otherMeta.label} ก่อนวางลิงก์นี้ เพื่อป้องกันข้อมูลปนข้ามค่าย`,
    };
  }

  // Short links: never blindly fetch to avoid SSRF
  if (isHostMatch(expectedMeta.shortDomains)) {
    return {
      ok: false,
      kind: "short_link_needs_full",
      detectedPlatform: expectedPlatform,
      messageTh: `ลิงก์สั้น (${host}) ไม่สามารถยืนยันรหัสสินค้าได้โดยตรง (ระบบไม่ดึงหน้าเว็บอิสระเพื่อความปลอดภัย)`,
      remediationTh: `กรุณาเปิดลิงก์ในแอป/เบราว์เซอร์เพื่อคัดลอกลิงก์เต็ม หรือคัดลอกรหัสสินค้ามาวางโดยตรง`,
    };
  }

  if (!isHostMatch(expectedMeta.allowedDomains)) {
    return {
      ok: false,
      kind: "disallowed_domain",
      messageTh: `โดเมน ${host} ไม่อยู่ในรายการที่อนุญาตสำหรับ ${expectedMeta.label}`,
      remediationTh: `อนุญาตเฉพาะโดเมนทางการ: ${expectedMeta.allowedDomains.join(", ")}`,
    };
  }

  // Extract Product ID as string from known official URL patterns
  if (expectedPlatform === "tiktok_shop") {
    // Patterns: /view/product/9010000000000000001 or /pdp/.../9010000000000000001 or ?product_id=...
    const qId = parsed.searchParams.get("product_id");
    if (qId && PURE_ID_REGEX.test(qId)) {
      return {
        ok: true,
        kind: "product_id",
        productId: qId,
        detectedPlatform: "tiktok_shop",
        messageTh: `แยกรหัสสินค้า TikTok Shop: ${qId}`,
      };
    }
    const match =
      parsed.pathname.match(/\/(?:view\/product|product|pdp\/[^/]+)\/(\d{6,25})/i) ||
      parsed.pathname.match(/(\d{12,25})/);
    if (match?.[1]) {
      return {
        ok: true,
        kind: "product_id",
        productId: match[1],
        detectedPlatform: "tiktok_shop",
        messageTh: `แยกรหัสสินค้า TikTok Shop: ${match[1]}`,
      };
    }
  } else {
    // Shopee TH patterns:
    // /product/<shopId>/<itemId>
    // /<slug>-i.<shopId>.<itemId>
    const productMatch = parsed.pathname.match(/\/product\/\d+\/(\d{6,25})/i);
    if (productMatch?.[1]) {
      return {
        ok: true,
        kind: "product_id",
        productId: productMatch[1],
        detectedPlatform: "shopee",
        messageTh: `แยกรหัสสินค้า Shopee: ${productMatch[1]}`,
      };
    }
    const slugMatch = parsed.pathname.match(/-i\.\d+\.(\d{6,25})/i);
    if (slugMatch?.[1]) {
      return {
        ok: true,
        kind: "product_id",
        productId: slugMatch[1],
        detectedPlatform: "shopee",
        messageTh: `แยกรหัสสินค้า Shopee: ${slugMatch[1]}`,
      };
    }
    const qId = parsed.searchParams.get("item_id") || parsed.searchParams.get("product_id");
    if (qId && PURE_ID_REGEX.test(qId)) {
      return {
        ok: true,
        kind: "product_id",
        productId: qId,
        detectedPlatform: "shopee",
        messageTh: `แยกรหัสสินค้า Shopee: ${qId}`,
      };
    }
  }

  return {
    ok: false,
    kind: "invalid_input",
    detectedPlatform: expectedPlatform,
    messageTh: `ไม่พบรหัสสินค้าในลิงก์ ${expectedMeta.label} นี้`,
    remediationTh: "ตรวจสอบว่าเป็นลิงก์หน้ารายละเอียดสินค้าเต็ม หรือวางรหัสสินค้าตัวเลขโดยตรง",
  };
}
