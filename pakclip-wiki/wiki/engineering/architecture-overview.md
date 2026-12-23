---
title: สถาปัตยกรรมภาพรวม PakClip (Free Offline & Cloudflare D1)
domain: engineering
category: architecture
status: active
platform: system
source: "docs/MODULE-MAP.md & app/package.json & replica/build-log.md"
updated: 2026-12-23
tags:
  - engineering/architecture
  - pakclip
aliases:
  - PakClip Architecture
---

# สถาปัตยกรรมภาพรวม PakClip

> [!important] หลักการ Zero Additional Cost (`฿0`)
> - ทำงานได้ครบในเครื่อง (`localhost`) ด้วย **Node >= 24 + Next.js 16.5.3 + SQLite (`node:sqlite`)**
> - **ไม่เรียก** Shopee Open API, TikTok Shop API, OpenAI/Gemini API, Cloud OCR หรือบริการ scraping ภายนอกในเส้นทาง Free Mode (`APP_CONFIG.freeOfflineMode = true`, `APP_CONFIG.allowLiveExternalPublish = false`)
> - รักษาโครงสร้าง adapter และโทเคนเดิมไว้ในฐานข้อมูล (ปิดใช้งานชั่วคราว) เพื่อเปิดต่อยอดเมื่อมี API Key ในอนาคต
> - รองรับ **Cloudflare Workers Free Plan + D1** (`1.93 MiB` gzipped `<= 3 MiB` Free Plan cap; ไฟล์ OCR อยู่ที่ static assets `.open-next/assets/ocr/` ไม่เข้า Worker JS)

---

## โครงสร้างชั้นโค้ดหลัก (`app/src/`)

| ชั้นงาน | โฟลเดอร์หลัก | หน้าที่และขอบเขต (Seam) |
|---|---|---|
| **Domain Engine (Pure TS)** | `app/src/lib/domain/` | สูตรคำนวณสตางค์ (`commission.ts`), parser (`csv-import.ts`, `xlsx-parser.ts`, `ocr-parser.ts`, `url-resolver.ts`), ร่างกลาง (`import-draft.ts`), สคริปต์ (`studio/*`) — ทดสอบแยกได้ 100% |
| **Browser-Only Helpers** | `app/src/lib/browser/` | `ocr-worker.ts` (Tesseract.js v7 + WASM จาก `/ocr/*` ในเครื่องเท่านั้น) และ `product-image-upload.ts` (ย่อ/ครอปภาพสินค้าบน Canvas) — ห้าม import ฝั่ง server |
| **Server & Database** | `app/src/server/db/` | Dual-driver `DbHandle` (`client.ts`) สลับอัตโนมัติระหว่าง Cloudflare D1 และ local `node:sqlite` + Migrations `0001`–`0004` |
| **Server Providers** | `app/src/server/providers/` | `catalog-query.ts` (same-SKU `EXISTS`, per-SKU min/max, `matchedVariantId`), `capability.ts` (Free Local Mode), และ adapters ของ TikTok/Shopee |
| **API Routes (35+ เส้นทาง)** | `app/src/app/api/` | ตรวจ session, workspace, account, platform isolation และ allowlist ทุกเส้นทาง; ไม่มี `node:fs` ใน runtime |
| **Modular UI** | `app/src/components/` | แยกเป็นโมดูลย่อย (`products/explorer/`, `products/detail/`, `products/import/`, `studio/`, `publish/`, `saved/`, `settings/`) |

---

## แผนที่โมดูลและเอกสารอ้างอิงในโปรเจกต์

- แผนที่ไฟล์เต็มและตาราง *"จะแก้ฟีเจอร์นี้ต้องไปไฟล์ไหน?"*: `docs/MODULE-MAP.md`
- คู่มือติดตั้ง/รัน/สำรองข้อมูลภาษาไทยบน Windows PowerShell: `docs/USER-GUIDE-FREE-TH.md`
- บันทึกการสร้างและผลทดสอบทั้งหมด: `replica/build-log.md`

## เชื่อมโยงที่เกี่ยวข้อง

- [[four-free-systems|รายละเอียด 4 ระบบฟรี + รูปและลิงก์สินค้า]]
- [[database-and-migrations|โครงสร้างฐานข้อมูลและ Migrations 0001–0004]]
- [[bug-lessons-and-invariants|บทเรียนบั๊กจริงและกฎห้ามละเมิด]]
