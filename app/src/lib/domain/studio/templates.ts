import type { PlatformId } from "@/lib/config";
import { formatThbFromSatang } from "@/lib/domain/commission";
import { buildShotsFromTemplates, buildVoiceoverText } from "./storyboard";
import type {
  BriefInput,
  BuildEvidenceParams,
  ComplianceWarning,
  GeneratedAngleBrief,
  ProductEvidenceItem,
  ShotItem,
  ShotTemplateDraft,
} from "./types";

const PROHIBITED_PATTERNS: Array<{ code: string; regex: RegExp; messageTh: string }> = [
  {
    code: "UNVERIFIED_HEALTH_CLAIM",
    regex: /(รักษาหาย|การันตีหายขาด|ลดน้ำหนักทันที|เห็นผล 100%|การันตีผลลัพธ์)/i,
    messageTh: "พบคำอ้างผลลัพธ์เกินจริงหรือคำอ้างสุขภาพที่ห้ามใช้ กรุณาแก้ไขให้เป็นข้อเท็จจริงที่พิสูจน์ได้",
  },
  {
    code: "FABRICATED_REVIEW",
    regex: /(ใช้มาแล้ว 3 ปีทั้งที่ยังไม่เคยลอง|รีวิวปลอม|ยอดขายอันดับ 1 ของประเทศ)/i,
    messageTh: "ห้ามแต่งประสบการณ์ใช้งานหรืออ้างอันดับที่ไม่มีหลักฐานยืนยัน",
  },
  {
    code: "UNVERIFIED_URGENCY",
    regex: /(เหลือชิ้นสุดท้ายแน่นอน|ลดราคาวันนี้วันเดียวเท่านั้น|หมดแล้วหมดเลยตลอดไป)/i,
    messageTh: "ห้ามแต่งส่วนลดหรือสต๊อกเร่งด่วนโดยไม่มีข้อมูลยืนยันจากแพลตฟอร์ม",
  },
];

const SHOPEE_OFF_PLATFORM_PATTERN =
  /(ทักไลน์|แอดไลน์|line\s*@|ซื้อนอกแอป|ลิงก์หน้าโปรไฟล์|ไปซื้อที่\s*tiktok|dm\s*มาสั่ง)/i;

// TikTok Shop product anchor title: <= 30 chars, no punctuation or emoji
const TIKTOK_FORBIDDEN_ANCHOR_CHARS =
  /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~•·…\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

export function sanitizeProductAnchorTitle(
  rawTitle: string,
  variantName: string,
  platform: PlatformId
): string {
  const combined =
    variantName && variantName !== "มาตรฐาน" ? `${rawTitle} สี${variantName}` : rawTitle;
  if (platform === "tiktok_shop") {
    const cleaned = combined
      .replace(TIKTOK_FORBIDDEN_ANCHOR_CHARS, " ")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned.slice(0, 30).trim();
  }
  return combined.trim().slice(0, 50);
}

export function validateProductAnchorTitle(
  anchorTitle: string,
  platform: PlatformId
): ComplianceWarning[] {
  const warnings: ComplianceWarning[] = [];
  const trimmed = anchorTitle.trim();
  if (!trimmed) {
    warnings.push({
      code: "ANCHOR_EMPTY",
      severity: "error",
      messageTh: "กรุณาระบุชื่อป้ายสินค้า (แยกจากแคปชัน)",
    });
    return warnings;
  }
  if (platform === "tiktok_shop") {
    if (trimmed.length > 30) {
      warnings.push({
        code: "TIKTOK_ANCHOR_TOO_LONG",
        severity: "error",
        messageTh: `ชื่อป้ายสินค้า TikTok Shop ยาว ${trimmed.length} ตัวอักษร (ต้องไม่เกิน 30 ตัวอักษร)`,
      });
    }
    if (TIKTOK_FORBIDDEN_ANCHOR_CHARS.test(trimmed)) {
      warnings.push({
        code: "TIKTOK_ANCHOR_INVALID_CHARS",
        severity: "error",
        messageTh: "ชื่อป้ายสินค้า TikTok Shop ห้ามมีเครื่องหมายวรรคตอนหรืออีโมจิ",
      });
    }
  }
  return warnings;
}

export function buildEvidenceListForProduct(params: BuildEvidenceParams): ProductEvidenceItem[] {
  const items: ProductEvidenceItem[] = [
    {
      id: `ev-title-${params.externalProductId}`,
      kind: "verified_fact",
      label: "ชื่อสินค้าและรุ่น",
      detail: `${params.title} (รุ่น/ตัวเลือก: ${params.variantName}, SKU: ${params.skuId}) จากร้าน ${params.shopName}`,
      sourceRef: `${params.source} • ตรวจล่าสุด ${params.observedAt.slice(0, 10)}`,
      selected: true,
    },
  ];

  if (params.listPriceSatang !== null) {
    items.push({
      id: `ev-price-${params.skuId}`,
      kind: "verified_fact",
      label: "ราคาอ้างอิงปัจจุบัน",
      detail: `ราคาตั้ง ${formatThbFromSatang(params.listPriceSatang)}${
        params.eligibleBaseSatang !== null
          ? ` (ฐานคำนวณคอมฯ ${formatThbFromSatang(params.eligibleBaseSatang)})`
          : ""
      } — ควรเช็กราคาล่าสุดในตะกร้าก่อนซื้อ`,
      sourceRef: `${params.source} • ตรวจล่าสุด ${params.observedAt.slice(0, 10)}`,
      selected: true,
    });
  } else {
    items.push({
      id: `ev-price-missing-${params.skuId}`,
      kind: "needs_test",
      label: "ยังไม่มีราคาอ้างอิง",
      detail: "ไม่พบราคาในรายการ กรุณาตรวจราคาจริงในแอปและหลีกเลี่ยงการพูดตัวเลขราคาในคลิป",
      sourceRef: "ระบบตรวจข้อมูลขาด",
      selected: false,
    });
  }

  if (params.demoShotIdea) {
    items.push({
      id: `ev-demo-${params.skuId}`,
      kind: "demo_idea",
      label: "แนวทางสาธิตให้เห็นด้วยตา",
      detail: params.demoShotIdea,
      sourceRef: "แนวทางสาธิต (ต้องถ่ายทดสอบด้วยตนเอง)",
      selected: true,
    });
  }

  items.push(
    {
      id: `ev-test-size-${params.skuId}`,
      kind: "needs_test",
      label: "ข้อสงสัยที่ต้องถ่ายพิสูจน์เอง",
      detail: `ขนาดจริงเมื่อวางใช้งานบนพื้นที่หมวด "${params.category}", วัสดุจับถือจริง และข้อจำกัดที่พบขณะลองใช้`,
      sourceRef: "รายการตรวจสำหรับครีเอเตอร์",
      selected: true,
    },
    {
      id: `ev-no-claim-${params.skuId}`,
      kind: "prohibited_claim",
      label: "สิ่งที่ห้ามเคลมโดยไม่มีผลวัดจริง",
      detail:
        "ห้ามระบุตัวเลขเดซิเบล ระยะเวลาแบตเตอรี่ ความทนทานเป็นปี ผลลัพธ์สุขภาพ หรือกล่าวอ้างว่าใช้มานานแล้วหากยังไม่ได้ทดสอบจริง",
      sourceRef: "นโยบายความปลอดภัยเนื้อหา ปักคลิป",
      selected: false,
    }
  );

  return items;
}

export function checkShotTimingAndWarnings(
  shots: ShotItem[],
  targetDurationSec: number,
  platform: PlatformId,
  caption: string,
  anchorTitle: string,
  handsOnNotes: string
): ComplianceWarning[] {
  const warnings: ComplianceWarning[] = [];

  if (shots.length === 0) {
    warnings.push({
      code: "NO_SHOTS",
      severity: "error",
      messageTh: "ยังไม่มีรายการช็อตในบรีฟนี้",
    });
    return warnings;
  }

  // Contiguous duration check
  let expectedStart = 0;
  for (const shot of shots) {
    if (shot.startSec !== expectedStart) {
      warnings.push({
        code: "NON_CONTIGUOUS_TIME",
        severity: "warning",
        shotOrder: shot.shotOrder,
        messageTh: `ช็อตที่ ${shot.shotOrder} เริ่มที่ ${shot.startSec} วิ (ควรต่อจาก ${expectedStart} วิ เพื่อให้เวลาต่อเนื่องพอดี)`,
      });
    }
    if (shot.endSec <= shot.startSec) {
      warnings.push({
        code: "INVALID_SHOT_LENGTH",
        severity: "error",
        shotOrder: shot.shotOrder,
        messageTh: `ช็อตที่ ${shot.shotOrder} มีเวลาสิ้นสุดน้อยกว่าหรือเท่ากับเวลาเริ่มต้น`,
      });
    }
    expectedStart = shot.endSec;

    // Speaking length warning (~18 Thai characters per second ceiling for natural delivery)
    const secLen = Math.max(1, shot.endSec - shot.startSec);
    const charBudget = secLen * 18;
    if (shot.spokenLine.trim().length > charBudget) {
      warnings.push({
        code: "SPEECH_TOO_LONG",
        severity: "warning",
        shotOrder: shot.shotOrder,
        messageTh: `ช็อตที่ ${shot.shotOrder} (${secLen} วิ) บทพูดยาว ${shot.spokenLine.trim().length} ตัวอักษร อาจพูดไม่ทัน (แนะนำไม่เกิน ~${charBudget} ตัวอักษร)`,
      });
    }

    // Check prohibited claims in spoken line & on-screen text
    const combinedShot = `${shot.spokenLine} ${shot.onScreenText} ${shot.ctaText}`;
    for (const rule of PROHIBITED_PATTERNS) {
      if (rule.regex.test(combinedShot)) {
        warnings.push({
          code: rule.code,
          severity: "error",
          shotOrder: shot.shotOrder,
          messageTh: `ช็อตที่ ${shot.shotOrder}: ${rule.messageTh}`,
        });
      }
    }
    if (platform === "shopee" && SHOPEE_OFF_PLATFORM_PATTERN.test(combinedShot)) {
      warnings.push({
        code: "SHOPEE_OFF_PLATFORM_CTA",
        severity: "error",
        shotOrder: shot.shotOrder,
        messageTh: `ช็อตที่ ${shot.shotOrder}: Shopee Video ห้ามใส่ CTA ชวนผู้ซื้อออกนอกแอป Shopee`,
      });
    }
  }

  const totalSec = shots[shots.length - 1]?.endSec ?? 0;
  if (totalSec !== targetDurationSec) {
    warnings.push({
      code: "TOTAL_DURATION_MISMATCH",
      severity: "warning",
      messageTh: `เวลารวมทุกช็อตคือ ${totalSec} วินาที ต่างจากเป้าหมาย ${targetDurationSec} วินาที`,
    });
  }

  // Caption checks
  for (const rule of PROHIBITED_PATTERNS) {
    if (rule.regex.test(caption)) {
      warnings.push({
        code: rule.code,
        severity: "error",
        messageTh: `แคปชัน: ${rule.messageTh}`,
      });
    }
  }
  if (platform === "shopee" && SHOPEE_OFF_PLATFORM_PATTERN.test(caption)) {
    warnings.push({
      code: "SHOPEE_OFF_PLATFORM_CTA",
      severity: "error",
      messageTh: "แคปชัน Shopee Video ห้ามชวนผู้ซื้อออกนอกแอป Shopee",
    });
  }

  warnings.push(...validateProductAnchorTitle(anchorTitle, platform));

  if (!handsOnNotes.trim()) {
    warnings.push({
      code: "HANDS_ON_NOT_RECORDED",
      severity: "warning",
      messageTh: "ยังไม่ได้บันทึกสิ่งที่ลองใช้จริง แนะนำถ่ายให้เห็นผลทดสอบด้วยตาแทนการสรุปสเปกที่ยังไม่ได้วัด",
    });
  }

  return warnings;
}

interface AngleContext {
  input: BriefInput;
  variantLabel: string;
  frameRule: string;
  demoIdea: string;
  platformCta: string;
  isPortableFan: boolean;
}

function buildLiveDemoTemplates(ctx: AngleContext): ShotTemplateDraft[] {
  const { input, variantLabel, frameRule, demoIdea, platformCta, isPortableFan } = ctx;
  if (isPortableFan) {
    return [
      {
        spoken: `พัดลมตัวแค่นี้ กระดาษจะขยับไหม ลองให้ดูในช็อตเดียว`,
        visual: `${frameRule} ถ่ายกระดาษเส้นเล็กกับ${input.productTitle} ${variantLabel} ในเฟรมเดียวแล้วแตะสวิตช์`,
        onScreen: "ลองให้ดูในช็อตเดียว",
        proof: "กระดาษและตัวเครื่องอยู่ในเฟรมเดียวกันไม่ตัดต่อ",
      },
      {
        spoken: `เดี๋ยวตั้งบนโต๊ะเดียวกับที่นั่งทำงานจริงเลย ไม่ย้ายตำแหน่ง`,
        visual: `วาง${input.productTitle} บนโต๊ะทำงานแล้วยึดปลายกระดาษด้านหนึ่งที่ระยะคงที่`,
        onScreen: "ยึดปลายกระดาษด้านเดียว",
        proof: "เห็นระยะห่างจริงระหว่างเครื่องกับกระดาษ",
      },
      {
        spoken: `เริ่มจากตอนปิดก่อน ดูที่ปลายกระดาษนะว่านิ่งอยู่แบบนี้`,
        visual: `ถ่ายเครื่องตอนปิด กล้องนิ่งสนิทให้เห็นจุดวางชัดเจน`,
        onScreen: "ปิด",
        proof: "ภาพตอนปิดเครื่องแบบไม่ตัดช็อต",
      },
      {
        spoken: `ทีนี้เปิดเครื่อง ระยะเท่าเดิม ลองดูความต่างที่ปลายกระดาษเลย`,
        visual: `เปิดสวิตช์ทีละระดับที่มีโดยไม่ขยับตำแหน่งกล้องหรือตัวเครื่อง`,
        onScreen: "เปิด • ระยะเดิม",
        proof: "ถ่ายต่อเนื่องให้เห็นการขยับจริงของกระดาษในทุกจังหวะ",
      },
      {
        spoken: `ถ่ายด้านข้างให้ดูพื้นที่บนโต๊ะจริง จะได้กะถูกก่อนวางข้างคีย์บอร์ด`,
        visual: `หมุนกล้องมุมข้างให้เห็นขนาดฐานเมื่อวางเทียบของใช้บนโต๊ะ`,
        onScreen: "ขนาดวางจริงบนโต๊ะ",
        proof: "เทียบขนาดกับคีย์บอร์ดหรือมือจริง ไม่เดาสเปก",
      },
      {
        spoken: platformCta,
        visual: `โชว์${input.productTitle} ${variantLabel} (SKU: ${input.skuId}) ให้ตรงรายการที่ปัก`,
        onScreen: `ดู${variantLabel}ในตะกร้า`,
        proof: "สินค้าในมือตรงรุ่นและสีกับสินค้าที่แนบในตะกร้า",
        cta: platformCta,
      },
    ];
  }

  return [
    {
      spoken: `${input.productTitle} ชิ้นนี้ใช้งานจริงเป็นยังไง เดี๋ยวลองให้ดูในช็อตเดียว`,
      visual: `${frameRule} เปิดเฟรมด้วย${input.productTitle} ${variantLabel} คู่กับจุดใช้งานจริง`,
      onScreen: "ลองให้ดูในช็อตเดียว",
      proof: demoIdea,
    },
    {
      spoken: `ตั้งอุปกรณ์ในมุม${input.category}จริงก่อน จะได้เห็นสภาพก่อนใช้งาน`,
      visual: `ถ่ายมุมกว้างก่อนเริ่มใช้งาน ให้เห็นพื้นที่จริงโดยไม่จัดฉากเกินจริง`,
      onScreen: "สภาพก่อนลองใช้",
      proof: "ภาพก่อนใช้งานแบบไม่ตัดแต่ง",
    },
    {
      spoken: `ลองทำตามขั้นตอนใช้งานจริงตรงนี้เลย: ${demoIdea}`,
      visual: `ถ่ายโคลสอัปมือจับและจังหวะใช้งานจริงแบบช็อตต่อเนื่อง`,
      onScreen: "ลองใช้งานจริง",
      proof: demoIdea,
    },
    {
      spoken: `สังเกตผลที่เห็นด้วยตาตรงนี้เลย ไม่ต้องเดาจากรูปโฆษณา`,
      visual: `ค้างเฟรมหลังใช้งานที่มุมกล้องเดิมเพื่อให้เทียบก่อน–หลังได้ชัด`,
      onScreen: "เทียบก่อน–หลังมุมเดิม",
      proof: "เปรียบเทียบมุมกล้องและแสงเดิม",
    },
    {
      spoken: `หมุนให้ดูขนาดจริงกับข้อสังเกตที่ควรรู้ก่อนตัดสินใจ`,
      visual: `ถ่ายรอบชิ้นงานและขนาดเทียบมือ/พื้นที่จริงในหมวด${input.category}`,
      onScreen: "ขนาดจริง & ข้อสังเกต",
      proof: "ให้เห็นขนาดและวัสดุจริงด้วยตา",
    },
    {
      spoken: platformCta,
      visual: `ชูตัวสินค้า ${variantLabel} (SKU: ${input.skuId}) ตรงกับรายการที่จะปัก`,
      onScreen: "เช็กราคาล่าสุดในตะกร้า",
      proof: "สินค้าตรงรุ่นที่ปักตะกร้า",
      cta: platformCta,
    },
  ];
}

function buildProblemSolutionTemplates(ctx: AngleContext): ShotTemplateDraft[] {
  const { input, variantLabel, frameRule, demoIdea, platformCta } = ctx;
  return [
    {
      spoken: `ใครกำลังจัดมุม${input.category}แล้วติดปัญหานี้อยู่ ลองดูวิธีแก้ด้วย${input.productTitle}`,
      visual: `${frameRule} ถ่ายปัญหาที่เจอบ่อยในมุม${input.category} 1.5 วิ แล้วหยิบ${input.productTitle}เข้าเฟรม`,
      onScreen: `ปัญหาเดิมในมุม${input.category}`,
      proof: "ถ่ายสภาพปัญหาจริงบนพื้นที่ทำงาน/บ้านของคุณ",
    },
    {
      spoken: `ปกติวางของไว้แบบนี้จะรกหรือหยิบยาก เลยลองหยิบ${variantLabel}มาจัดใหม่`,
      visual: `แสดงพื้นที่ก่อนจัดวางและขนาดตัวสินค้าเทียบกับของเดิม`,
      onScreen: "ก่อนจัดวาง",
      proof: "เทียบพื้นที่ก่อนและหลังในเฟรมเดียวกัน",
    },
    {
      spoken: `จุดที่เห็นผลชัดสุดคือตอนลองใช้งานจริงแบบนี้: ${demoIdea}`,
      visual: `สาธิตจุดเด่นหลักในระยะใกล้ เน้นให้เห็นการเคลื่อนไหวหรือการจัดระเบียบชัด`,
      onScreen: "จุดที่ช่วยได้จริง",
      proof: demoIdea,
    },
    {
      spoken: `หลังวางเสร็จพื้นที่ดูเป็นระเบียบขึ้นแค่ไหน ดูจากมุมบนและมุมข้างได้เลย`,
      visual: `แพนช้า ๆ จากมุมบนลงมุมข้างในแสงเดิม`,
      onScreen: "หลังจัดวางจริง",
      proof: "ภาพหลังใช้งานมุมเดิม",
    },
    {
      spoken: `ข้อควรเช็กก่อนกดคือขนาดพื้นที่ของคุณ เพราะรุ่นนี้คือ${variantLabel}`,
      visual: `วางไม้บรรทัดหรือเทียบฝ่ามือเพื่อให้คนดูกะขนาดได้เอง`,
      onScreen: "เช็กขนาดก่อนซื้อ",
      proof: "แสดงสเกลจริงด้วยไม้บรรทัดหรือมือ",
    },
    {
      spoken: platformCta,
      visual: `แสดงตัวสินค้า ${input.productTitle} ${variantLabel} คู่จุดชี้ป้ายสินค้าในโซนปลอดภัย`,
      onScreen: "กดดูรุ่นและราคาในตะกร้า",
      proof: "รุ่นในคลิปตรงกับสินค้าที่ปัก",
      cta: platformCta,
    },
  ];
}

function buildBuyerQaTemplates(ctx: AngleContext): ShotTemplateDraft[] {
  const { input, variantLabel, frameRule, demoIdea, platformCta } = ctx;
  return [
    {
      spoken: `ก่อนกด${input.productTitle} มี 3 อย่างที่คนถามบ่อยที่สุด เดี๋ยวเช็กให้ดูทีละข้อ`,
      visual: `${frameRule} วาง${input.productTitle} กลางเฟรม ขึ้นข้อความ 3 ข้อที่คนสงสัย`,
      onScreen: "3 ข้อต้องรู้ก่อนกด",
      proof: "แสดงสินค้าจริงตั้งแต่ 0–3 วินาทีแรก",
    },
    {
      spoken: `ข้อแรก ใช้งานจริงเป็นยังไง — ลองทำให้ดูสด ๆ เลยตามนี้`,
      visual: `สาธิตตามแนวทาง: ${demoIdea}`,
      onScreen: "1. ทดลองใช้จริง",
      proof: demoIdea,
    },
    {
      spoken: `ข้อสอง ขนาดและวัสดุจับถือจริงเป็นแบบไหน ให้ดูใกล้ ๆ ทุกมุม`,
      visual: `ถ่ายโคลสอัปพื้นผิว ข้อต่อ สวิตช์ หรือจุดประกอบของ${variantLabel}`,
      onScreen: "2. วัสดุและงานประกอบ",
      proof: "ถ่ายใกล้ให้เห็นเนื้องานจริงไม่ใส่ฟิลเตอร์หลอกตา",
    },
    {
      spoken: `ข้อสาม เหมาะกับใคร และข้อจำกัดที่ควรรู้ก่อนสั่งมีอะไรบ้าง`,
      visual: `แสดงสถานการณ์ที่เหมาะและพื้นที่ที่ต้องเผื่อไว้จริง`,
      onScreen: "3. เหมาะกับใคร / ข้อจำกัด",
      proof: "บอกเงื่อนไขตามจริงจากสิ่งที่ทดสอบได้",
    },
    {
      spoken: `สรุปให้ชัดเฉพาะสิ่งที่เห็นในคลิปนี้ ส่วนโปรโมชันและสต๊อกให้เช็กสดในตะกร้า`,
      visual: `วางสินค้าในมุมใช้งานจริงสรุปภาพรวม`,
      onScreen: "เช็กโปรล่าสุดในตะกร้า",
      proof: "ไม่รับประกันราคาคงที่หรือสต๊อกแทนร้านค้า",
    },
    {
      spoken: platformCta,
      visual: `โชว์${input.productTitle} ${variantLabel} ชัดเจน พร้อมเว้นขอบล่างสำหรับปุ่มตะกร้า`,
      onScreen: "ดูรายละเอียดในตะกร้า",
      proof: "สินค้าในเฟรมตรงกับรายการที่แนบ",
      cta: platformCta,
    },
  ];
}

/**
 * Generates 3 distinct Thai creator angles from verified product facts without needing an external AI API key.
 * Adapts dynamically to the product's actual title, variant, category, demo idea, tone, and platform rules.
 */
export function generateThreeAngleBriefs(input: BriefInput): GeneratedAngleBrief[] {
  const selectedEvidence = input.evidence.filter((e) => e.selected && e.kind !== "prohibited_claim");
  const primaryEvIds = selectedEvidence.map((e) => e.id).slice(0, 3);
  const variantLabel =
    input.variantName && input.variantName !== "มาตรฐาน"
      ? `รุ่นสี${input.variantName}`
      : `รุ่นมาตรฐาน`;
  const anchorTitle = sanitizeProductAnchorTitle(
    input.productTitle,
    input.variantName,
    input.platform
  );
  const isFaceless = input.tone === "faceless";
  const frameRule = isFaceless
    ? "เฟรมแนวตั้ง 9:16 เห็นเฉพาะมือและพื้นที่ใช้งานจริง ไม่ต้องถ่ายหน้า"
    : "เฟรมแนวตั้ง 9:16 กล้องนิ่งแสงธรรมชาติ เห็นสินค้าและบริบทใช้งานชัด";
  const demoIdea =
    input.demoShotIdea ||
    `ทดลองใช้งาน${input.productTitle} ในมุมจริงของหมวด${input.category} แบบช็อตต่อเนื่อง`;
  const platformCta =
    input.platform === "tiktok_shop"
      ? `ถ้าสนใจ${variantLabel} กดดูราคาล่าสุดและสต๊อกในตะกร้าด้านล่างได้เลย`
      : `ถ้าสนใจ${variantLabel} กดดูรายการสินค้าที่ปักไว้ใน Shopee Video ได้เลย`;
  const platformTag = input.platform === "tiktok_shop" ? "#TikTokShopไทย" : "#ShopeeVideo";
  const cleanCategoryTag = `#${input.category.replace(/\s+/g, "")}`;
  const cleanTitleTag = `#${input.productTitle.replace(/\s+/g, "").slice(0, 20)}`;
  const isPortableFan = /พัดลม/.test(input.productTitle);

  const testQuestions: string[] = [
    `ขนาดจริงของ${input.productTitle} (${variantLabel}) เมื่อวางเทียบกับของใช้บนพื้นที่${input.category}ใหญ่หรือเล็กแค่ไหน?`,
    `ขั้นตอนใช้งานจริงตามแนวทาง "${demoIdea}" เห็นความแตกต่างชัดในกี่วินาที?`,
    `ข้อจำกัดที่ควรบอกผู้ชมตรง ๆ (เช่น พื้นที่วาง วัสดุ หรือน้ำหนักจับถือ) คืออะไร?`,
  ];
  if (input.listPriceSatang === null) {
    testQuestions.push("ราคาจริงหน้าร้าน ณ วันที่ถ่ายเป็นเท่าไร (ตรวจสอบในตะกร้าก่อนพูดราคา)?");
  }

  const ctx: AngleContext = {
    input,
    variantLabel,
    frameRule,
    demoIdea,
    platformCta,
    isPortableFan,
  };

  const buildAngle = (
    angleKey: GeneratedAngleBrief["angleKey"],
    angleLabel: string,
    templates: ShotTemplateDraft[],
    covers: string[],
    captionShort: string,
    captionLong: string
  ): GeneratedAngleBrief => {
    const shots = buildShotsFromTemplates(angleKey, input.durationSec, templates, primaryEvIds);
    const voiceoverText = buildVoiceoverText(shots);
    const warnings = checkShotTimingAndWarnings(
      shots,
      input.durationSec,
      input.platform,
      captionLong,
      anchorTitle,
      input.handsOnNotes
    );

    return {
      angleKey,
      angleLabel,
      hook0to3Sec: shots[0]?.spokenLine ?? "",
      openingVisual: shots[0]?.visualDirection ?? "",
      coverTitles: covers,
      captionShort,
      captionLong,
      hashtags: [cleanCategoryTag, cleanTitleTag, platformTag, "#รีวิวของใช้จริง"],
      voiceoverText,
      productAnchorTitle: anchorTitle,
      shots,
      complianceWarnings: warnings,
      testQuestions,
    };
  };

  const demoAngle = buildAngle(
    "live_demo_test",
    "มุมที่ 1: สาธิตทดสอบให้เห็นด้วยตา",
    buildLiveDemoTemplates(ctx),
    isPortableFan
      ? ["กระดาษจะขยับไหม", "ลองพัดลมบนโต๊ะจริง", "เปิดเทียบปิดในช็อตเดียว"]
      : [`ลอง${input.productTitle}ให้ดูจริง`, `เทียบก่อน–หลังใช้จริง`, `เช็กขนาดจริงก่อนกดตะกร้า`],
    `ลองใช้งาน ${input.productTitle} (${variantLabel}) แบบไม่ตัดช็อต ให้เห็นผลด้วยตา ลิงก์นี้เป็นลิงก์ Affiliate ผู้แนะนำอาจได้รับค่าคอมมิชชัน`,
    `ทดลอง ${input.productTitle} ${variantLabel} จากร้าน ${input.shopName} ในมุม${input.category}จริง โดยถ่ายต่อเนื่องไม่ขยับตำแหน่งกล้อง ให้ดูทั้งตอนใช้งานและพื้นที่วางจริง (ไม่กล่าวอ้างค่าที่ไม่ได้วัดเอง) ลิงก์นี้เป็นลิงก์ Affiliate ผู้แนะนำอาจได้รับค่าคอมมิชชันจากการซื้อ ${cleanCategoryTag} ${cleanTitleTag} ${platformTag}`
  );

  const problemAngle = buildAngle(
    "problem_solution",
    "มุมที่ 2: แก้ปัญหาในชีวิตจริง",
    buildProblemSolutionTemplates(ctx),
    [`แก้ปัญหามุม${input.category}`, `ก่อน–หลังมี${input.productTitle}`, `ของใช้โต๊ะงบ${input.budgetThb}บาท`],
    `แก้ปัญหามุม${input.category}ด้วย ${input.productTitle} (${variantLabel}) ถ่ายเทียบก่อน–หลังให้ดูจริง #ลิงก์Affiliate`,
    `แชร์วิธีจัดมุม${input.category}ด้วย ${input.productTitle} ${variantLabel} ให้ดูสภาพก่อนและหลังใช้งานจริง พร้อมเทียบขนาดให้กะพื้นที่ได้ก่อนตัดสินใจ หมายเหตุ: ลิงก์สินค้าเป็นลิงก์ Affiliate ผู้แนะนำอาจได้รับค่าคอมมิชชัน ${cleanCategoryTag} ${cleanTitleTag} ${platformTag}`
  );

  const qaAngle = buildAngle(
    "buyer_qa",
    "มุมที่ 3: ตอบข้อสงสัยก่อนตัดสินใจ",
    buildBuyerQaTemplates(ctx),
    [`3 ข้อต้องรู้ก่อนซื้อ`, `เช็กให้ครบก่อนกดตะกร้า`, `${input.productTitle} เหมาะกับใคร`],
    `ตอบ 3 คำถามก่อนกด ${input.productTitle} (${variantLabel}) ให้ดูของจริงทุกมุม มีลิงก์ Affiliate ในตะกร้า`,
    `รวบรวม 3 ข้อสงสัยที่คนมักเช็กก่อนสั่ง ${input.productTitle} ${variantLabel} จากร้าน ${input.shopName} ทั้งการทดลองใช้จริง งานประกอบใกล้ ๆ และข้อจำกัดที่ควรรู้ก่อนตัดสินใจ เช็กราคาและสต๊อกล่าสุดได้ในตะกร้า (ลิงก์ Affiliate) ${cleanCategoryTag} ${cleanTitleTag} ${platformTag}`
  );

  return [demoAngle, problemAngle, qaAngle];
}
