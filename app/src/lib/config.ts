export const APP_CONFIG = {
  brandTh: process.env.NEXT_PUBLIC_APP_NAME || "ปักคลิป",
  brandEn: "PakClip",
  taglineTh: "ค้นหาสินค้า สร้างบรีฟ และตรวจคลิปปักตะกร้าสำหรับครีเอเตอร์ไทย",
  locale: "th-TH",
  currency: "THB",
  currencySymbol: "฿",
  timezone: "Asia/Bangkok",
  referenceDateIso: "2026-12-23",
  supportedPlatforms: ["tiktok_shop", "shopee"] as const,
  freeOfflineMode: true, // Free local mode: disables external OAuth/API/AI calls in import, calc & studio flows
  allowLiveExternalPublish: false, // Disabled in local preview/testing round per spec
  cloudflareFreeLimits: {
    d1RowsReadPerDay: 5_000_000,
    d1RowsWrittenPerDay: 100_000,
    d1StorageBytes: 500 * 1024 * 1024, // 500 MB per DB on Free Plan
    workersRequestsPerDay: 100_000,
    workersCpuMsPerRequest: 10,
    r2StorageBytes: 10 * 1024 * 1024 * 1024, // 10 GB
    r2ClassAOpsPerMonth: 1_000_000,
    r2ClassBOpsPerMonth: 10_000_000,
    warnThresholdPct: 70,
    pauseThresholdPct: 85,
  },
} as const;

export type PlatformId = (typeof APP_CONFIG.supportedPlatforms)[number];

export function isValidPlatform(value: string): value is PlatformId {
  return value === "tiktok_shop" || value === "shopee";
}

export const PLATFORM_META: Record<
  PlatformId,
  {
    id: PlatformId;
    label: string;
    shortLabel: string;
    market: "TH";
    allowedDomains: string[];
    shortDomains: string[];
    manualAttachSteps: string[];
    ctaConstraintTh: string;
  }
> = {
  tiktok_shop: {
    id: "tiktok_shop",
    label: "TikTok Shop",
    shortLabel: "TikTok",
    market: "TH",
    allowedDomains: ["shop.tiktok.com", "www.tiktok.com", "tiktok.com", "m.tiktok.com"],
    shortDomains: ["vt.tiktok.com", "vm.tiktok.com"],
    manualAttachSteps: [
      "เปิดแอป TikTok ด้วยบัญชีครีเอเตอร์ปลายทางที่เลือกไว้",
      "อัปโหลดไฟล์วิดีโอจริงที่ส่งออก (ไม่ใช้ไฟล์พรีวิว)",
      "แตะ แก้ไขคลิป → เพิ่มลิงก์ → สินค้า",
      "เลือกสินค้าจากโชว์เคสโดยตรวจรหัสสินค้าและชื่อร้านให้ตรงชุดส่งออก",
      "ตั้งชื่อป้ายตะกร้า (ไม่เกิน 30 ตัวอักษร ไม่มีอักขระพิเศษหรืออีโมจิ)",
      "ตรวจตะกร้าบนหน้าแก้ไขให้ขึ้นครบ ระบุป้าย AI ตามจริง แล้วกดโพสต์",
      "คัดลอกลิงก์คลิปหลังโพสต์กลับมาวางใน ปักคลิป เพื่อแยกบันทึกสถานะโพสต์และการตรวจตะกร้า",
    ],
    ctaConstraintTh: "ป้ายสินค้าต้องยาวไม่เกิน 30 ตัวอักษร ไม่มีเครื่องหมายวรรคตอนหรืออีโมจิ และห้ามแนบสินค้าประมูลอย่างเดียว",
  },
  shopee: {
    id: "shopee",
    label: "Shopee",
    shortLabel: "Shopee",
    market: "TH",
    allowedDomains: ["shopee.co.th", "www.shopee.co.th", "mall.shopee.co.th"],
    shortDomains: ["s.shopee.co.th", "shp.ee"],
    manualAttachSteps: [
      "เปิดแอป Shopee ด้วยบัญชี Affiliate / Shopee Video ปลายทางที่ลงทะเบียนไว้",
      "ไปที่แท็บ Shopee Video → ปุ่ม + → อัปโหลดวิดีโอจากไฟล์ที่ส่งออก",
      "วางแคปชันที่ตรวจแล้ว (ห้ามใส่ CTA ชวนออกนอก Shopee) และเลือกเฟรมปก",
      "แตะ เพิ่มสินค้า → ค้นหาจากรหัสสินค้า/ลิงก์ในชุดส่งออก และตรวจชื่อร้านให้ตรงกัน",
      "ตรวจตัวเลือกเปิดเผยเนื้อหา AI (AIGC label ตามประกาศ 1554) ให้ตรงความจริง",
      "ตรวจร่างทั้งหมดก่อนกดโพสต์ (ร่างแก้ไขรายละเอียดบางส่วนได้ก่อนโพสต์เท่านั้น)",
      "คัดลอกลิงก์ Shopee Video กลับมาวางใน ปักคลิป เพื่อบันทึกสถานะและตรวจสอบสินค้าที่ผูก",
    ],
    ctaConstraintTh: "ห้ามใส่ CTA ชวนผู้ซื้อออกนอก Shopee และต้องยืนยันป้าย AI (aigc_label) ตามประกาศ 1554 ทุกครั้ง",
  },
};
