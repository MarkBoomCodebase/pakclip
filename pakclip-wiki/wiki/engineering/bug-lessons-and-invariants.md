---
title: บทเรียนบั๊กจริงและกฎห้ามละเมิด (Invariants)
domain: engineering
category: invariant
status: active
platform: system
source: "replica/build-log.md & tests/e2e/free-4-systems.spec.ts"
updated: 2026-12-23
tags:
  - engineering/invariant
  - engineering/bugs
aliases:
  - Engineering Invariants
  - บทเรียนบั๊ก PakClip
---

# บทเรียนบั๊กจริงและกฎห้ามละเมิด (Invariants)

หน้านี้สรุปบั๊กจริงที่เคยเจอและแก้แล้วใน PakClip เพื่อ **ป้องกันไม่ให้เผลอสร้างบั๊กเดิมซ้ำ** ในรอบแก้ไขครั้งถัดไป

---

## 1. การคำนวณเงินและสตางค์ (T05, T06)
- **ห้ามใช้ `Number(x) || 500` หรือ `Math.round(baht)`**: เคยทำให้กรอกต้นทุน `0` กลายเป็น `500` และ `500.49` ถูกปัดหายเศษสตางค์ → ต้องใช้ `parseBahtInputStrict` และเก็บ `fixed_cost_satang` เป็นจำนวนเต็มสตางค์ (`0` = `0`, `500.49` = `50049`)
- **ห้ามคำนวณช่วงคอมฯ ข้าม SKU**: ห้ามเอา `max(price) * max(rate)` ของคนละรุ่น ต้องคำนวณ `(eligible_base * rate)` ของแต่ละ SKU ก่อนแล้วค่อยหา min–max (`calculateSkuCommissionRange`)

## 2. ฐานข้อมูล การค้นหา และ Upsert (T07, T08, T14, T17)
- **Same-SKU `EXISTS` และดัชนี SQLite**: การใส่เงื่อนไขซ้ำซ้อน (`v.workspace_id/platform/account_id`) ใน correlated `EXISTS` เคยหลอก SQLite query planner ให้ทำ full scan O(N²) ใช้เวลา `44,966 ms` บน 10,000 แถว → ตัดเงื่อนไขซ้ำให้ใช้ `idx_variants_product (product_pk=?)` ลดเหลือ **`31 ms`**
- **ห้ามสร้าง SKU `"DEFAULT"` ปลอม**: หากไฟล์/รูปไม่มี SKU ให้เก็บเป็นระดับสินค้า (`is_product_level = 1`) แทน
- **ห้ามใช้ `getCloudflareContext({ async: true })` ตอนรัน `next start` ในเครื่อง**: เพราะ `@opennextjs/cloudflare` จะไปปลุก Miniflare (`workerd`) ขึ้นมาแทน SQLite → ใช้ sync `getCloudflareContext()` และข้ามเมื่อมี `PAKCLIP_LOCAL_DB_PATH` หรือ `VITEST=true`
- **ตรวจ `revisionHash` ทั้ง `draftRows` และ `rawCsv`**: เคยตรวจเฉพาะ `draftRows` ทำให้ `rawCsv` ที่มี hash เก่าหลุดผ่าน 200 แทนที่จะคืน `409 STALE_REVISION`

## 3. Local OCR และ URL Allowlist (T10, T11, T12)
- **Tesseract v7 อ่าน `฿` เป็น `B`**: จากการทดสอบภาพไทยจริง (`sample-ocr-b.png`, ความมั่นใจ 93%) Tesseract v7 อ่าน `฿599`/`฿389.35` เป็น `B599`/`B389.35` → `ocr-parser.ts` รองรับ `[฿B]\s*` คู่กับคำว่า `ราคาเดิม`/`ราคาพิเศษ` และยังต้องให้ผู้ใช้ตรวจแก้ก่อนบันทึกเสมอ
- **ห้ามใช้ regex จับเลข 12–25 หลักแบบหลวมใน URL**: เคยไปหยิบเลขวิดีโอ TikTok (`/@user/video/...`) มาเป็นรหัสสินค้า และเคยตัดเลขเกิน 25 หลักแทนที่จะปฏิเสธ
- **ESLint ต้อง ignore `public/ocr/**`**: ไม่อย่างนั้น `npm run lint` จะสแกนไฟล์ minified WASM ของ Tesseract แล้วฟ้อง error

## 4. UI / Isolation / Accessibility (T15, T16, T18)
- **ล้างผลตรวจลิงก์เมื่อสลับบัญชี (`explorer-toolbar.tsx`)**: เคยทำให้ผลลัพธ์ตรวจลิงก์ของบัญชี A ค้างอยู่บนหน้าจอบัญชี B → ผูก state กับ `scopeKey = "${platform}:${accountId}"` และ `AbortController`
- **ปุ่ม “นำเข้าเพิ่ม” ห้ามปิด Modal**: `onCommitted` ใน `product-explorer.tsx` ต้องรีเฟรชคลังโดยไม่ปิด modal เพื่อให้ผู้ใช้เริ่มนำเข้ารอบใหม่ได้ทันที
- **จอ 360px ห้ามเกินขอบ (`<= 2px`)**: `<select>` เลือกบัญชีที่มีชื่อยาวต้องมี `min-w-0 max-w-[calc(100vw-6rem)] truncate`
- **WCAG AA Contrast (`>= 4.5:1`)**: ห้ามใส่ `opacity-80` บนป้ายสีรองบนพื้นสีอ่อน (เคยลด contrast เหลือ `3.76:1` จนไม่ผ่าน Axe)
- **React 19 ESLint (`set-state-in-effect`)**: ใน `ProductThumbnail` ให้เก็บ `failedUrl` แล้วเทียบ `failedUrl === imageUrl` แทนการใช้ `useEffect` รีเซ็ต state

## เชื่อมโยงที่เกี่ยวข้อง

- [[architecture-overview|สถาปัตยกรรมภาพรวม]]
- [[four-free-systems|รายละเอียด 4 ระบบฟรี]]
- [[database-and-migrations|Migrations และข้อจำกัด D1]]
