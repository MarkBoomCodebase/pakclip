---
title: สรุป 4 ระบบฟรี + รูปสินค้าและลิงก์ในเครื่อง
domain: engineering
category: architecture
status: active
platform: both
source: "app/src/components/products/import/ & app/src/lib/domain/"
updated: 2026-12-23
tags:
  - engineering/systems
  - pakclip/free-4-systems
aliases:
  - 4 ระบบฟรี PakClip
---

# สรุป 4 ระบบฟรี + รูปสินค้าและลิงก์ในเครื่อง

ทั้ง 3 ทางเข้าของการนำเข้าสินค้าถูกเชื่อมผ่าน **Schema ร่างกลางเดียว (`ImportDraftRow`)** ใน `app/src/lib/domain/import-draft.ts` และหน้า **ตรวจสอบ-ยืนยันร่วมกัน (`import-review-table.tsx`)**

---

## System 01 — Bulk Import (`ไฟล์ / วางตาราง`)
- รองรับ `.csv` (UTF-8 / BOM 19 คอลัมน์), `.tsv`, วางเซลล์จาก Excel / Google Sheets และ `.xlsx` หลาย Sheet ผ่าน `xlsx-parser.ts` (สร้างบน `fflate@0.8.4` MIT)
- **ความปลอดภัยของ XLSX**: ตรวจ zip-bomb ก่อนคลายบีบอัด (15 MB compressed / 80 MB uncompressed / 500k cells), ปฏิเสธ `.xls` เก่าและไฟล์ล็อกพร้อมวิธีคัดลอกวาง, ไม่รันสูตร/macro, ตรวจ `numFmt` ของ `%` เพื่อไม่ให้ `0.12` ถูกคูณ 100 ซ้ำ
- **ตัวเลือกหน่วย `0.12`**: สลับชัดระหว่าง `percent` (`0.12%`) กับ `ratio` (`12%`) ไม่เดาจากขนาดค่า
- **Chunked Commit**: แบ่งชุดละ 500 แถวด้วย `batchId` + `revisionHash` เดียวกัน รองรับ **10,000+ แถว** ใน `~2.58–3.00s` พร้อมยกเลิกและทำต่อได้

## System 02 — Screenshot Import (`รูปแคป OCR ออฟไลน์`)
- ใช้ `tesseract.js@7.0.0` (Apache-2.0) + `tesseract.js-core@7.0.0` + `@tesseract.js-data/tha@1.0.0` (MIT) + `@tesseract.js-data/eng@1.0.0` (MIT)
- เตรียมไฟล์ออฟไลน์ผ่าน `npm run prepare:ocr` (`app/scripts/prepare-ocr-assets.mjs`) ลง `app/public/ocr/` (`workerPath: "/ocr/worker.min.js"`, `corePath: "/ocr/core"`, `langPath: "/ocr/lang"`, `gzip: true`, `workerBlobURL: false`) — **0 external network requests** ในโหมดตัดเน็ต (T11)
- รองรับคิวหลายภาพ, `Ctrl+V`/`Cmd+V`, หมุน 90°, ครอป, ปรับความชัด, ไฮไลต์กรอบข้อความจริง (`bbox`), และแยกส่วนลด `35% OFF` / ยอดขาย `1.2K` ออกจากการคำนวณ
- **ความเป็นส่วนตัว**: ไม่ส่งภาพแคปทั้งหน้าขึ้นเซิร์ฟเวอร์ — หากผู้ใช้ต้องการรูปสินค้าต้องเลือกกรอบครอปและติ๊กยืนยันสิทธิ์ก่อนบันทึกเฉพาะกรอบที่ครอป

## System 03 — Quick Import (`ลิงก์ / กรอกเอง`)
- ตัวแยก URL เดียว (`url-resolver.ts`) รองรับ Shopee (`/product/{shopId}/{itemId}`, `-i.{shopId}.{itemId}`, query params) และ TikTok (`/view/product/{id}`, `/product/{id}`, `/pdp/{slug}/{id}`, `product_id`)
- ปฏิเสธ URL วิดีโอทั่วไป, โดเมนปลอม, credentials ใน URL, พารามิเตอร์ขัดแย้ง และรหัสยาวเกิน 25 หลัก; ไม่ fetch หน้าเว็บภายนอก
- รองรับ **รวมหลายแหล่งในร่างเดียว** (วางลิงก์ → แนบรูปแคป OCR → เก็บ provenance รายช่อง ไม่ทับช่องที่ผู้ใช้แก้ → บันทึกร่างแยกใน `import_drafts`)

## System 04 — Smart Calculator
- แกนคำนวณเดียวใน `commission.ts` (`simulateProfitability`, `calculateSkuCommissionRange`, `calculateEligibleBaseFromDeductions`, `calculateConversionMetrics`)
- แสดง **3 ตัวเลขเด่น** บนหน้ารายละเอียดสินค้า (**ราคา / คอมฯ ประมาณต่อออเดอร์ / ขายกี่ออเดอร์ถึงคืนทุน**), ปุ่มเร็ว `10/30/100`, บันทึกฉากจำลอง (`/api/scenarios`), และส่ง `fixedCostSatang` ตรงทุกสตางค์เข้า Studio — ดูวิธีใช้ใน [[break-even-decision-guide]]

## ระบบเสริม — รูปสินค้าในเครื่อง & ลิงก์เชื่อมไปยังสินค้า
- **รูปสินค้าในเครื่อง (`0004_product_images.sql`)**: อัปโหลดผ่าน `POST /api/products/images` (ตรวจ magic bytes PNG/JPEG/WebP, `<= 2 MB`, ต้องยืนยันสิทธิ์) เสิร์ฟผ่าน `GET /api/products/images/[id]` พร้อมแยกสิทธิ์ Workspace (`403` ข้าม Workspace) และแสดงใน `ProductThumbnail` ทุกหน้า
- **ลิงก์สินค้า & ลิงก์ Affiliate**: แยก `sourceUrl` กับ `affiliateUrl` ออกจากกัน, แก้ไขได้ทันทีบน Product Detail (`PATCH /api/catalog/products/[id]` ตรวจ allowlist), มีปุ่ม **เปิดสินค้า** และ **คัดลอก Affiliate** บนตาราง/การ์ด/Saved/Explore

## เชื่อมโยงที่เกี่ยวข้อง

- [[architecture-overview|สถาปัตยกรรมภาพรวม]]
- [[database-and-migrations|โครงสร้างตารางและ Migrations]]
- [[bug-lessons-and-invariants|บทเรียนบั๊กจริงที่แก้แล้ว]]
