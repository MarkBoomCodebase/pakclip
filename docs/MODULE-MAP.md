# แผนผังโมดูล PakClip (Module Map & Developer Guide)

เอกสารคู่มือสำหรับนักพัฒนา (ไทย + อังกฤษ) อธิบายโครงสร้างโมดูลของ **ปักคลิป (PakClip)** หลังแยกโค้ดแบบ **Modular / Deep-Module Architecture** และอัปเกรด **Free 4-Systems (`฿0` API Cost • Offline Local OCR)** เพื่อให้แก้ฟีเจอร์, เพิ่มแพลตฟอร์ม, หรือตรวจสอบบั๊กได้อย่างรวดเร็วโดยไม่กระทบส่วนอื่น

> **กฎสถาปัตยกรรมหลัก (Architecture Guardrails)**
> 1. **Platform & Account Isolation:** แยกพื้นที่และข้อมูลตาม `workspace_id × platform × account_id` ทุกเลเยอร์ (URL route `/[platform]/...`, SQL scoped queries, และ Provider Adapter แยกค่าย) ห้าม fallback `LIMIT 1` ข้ามบัญชีหรือแหล่งข้อมูล
> 2. **Cloudflare Workers Free + D1 Safety (฿0/เดือน):** ห้ามใช้ `node:fs` ในโค้ด runtime ฝั่งเซิร์ฟเวอร์ (`src/app/api/**`), จำกัด `IN (...) <= 75–80` params, จำกัด multi-row `INSERT <= 95` params/query, จำกัด `d1.batch() <= 80` statements, ห้ามส่ง raw SQL `BEGIN`/`COMMIT` บน D1, และแปลง `undefined -> null` ทุกครั้งก่อน bind
> 3. **Zero-Cost Free Local Mode & Browser-Only OCR:** `APP_CONFIG.freeOfflineMode = true` และ `allowLiveExternalPublish = false` ปิด OAuth/API/AI ภายนอกในเส้นทางนำเข้า-คำนวณ-สร้างบรีฟ (โดยไม่ลบข้อมูลการเชื่อมต่อเดิมในฐาน); ห้ามนำเข้า `app/src/lib/browser/ocr-worker.ts` ฝั่งเซิร์ฟเวอร์ และโหลดไฟล์ OCR เฉพาะจาก `app/public/ocr/` (`npm run prepare:ocr`) โดยไม่เรียก CDN ภายนอก
> 4. **Barrel Re-exports:** ไฟล์หลัก (`adapters.ts`, `script-generator.ts`, `seed.ts`, และ `index.ts` ของแต่ละโมดูล) ทำหน้าที่เป็น public API boundary เพื่อให้ API routes และชุดทดสอบเรียกใช้ได้เสถียร

---

## 1. ตารางค้นหาด่วน: "จะแก้ฟีเจอร์นี้ต้องไปไฟล์ไหน?" (Quick-Edit Lookup)

| อยากแก้ไข / เพิ่มฟีเจอร์อะไร? | ไปที่ไฟล์หลัก (Primary Path) | ไฟล์ที่เกี่ยวข้อง (Related) |
|---|---|---|
| ปุ่ม "เพิ่มสินค้า", โมดอลนำเข้า 3 แท็บ และ `Ctrl+V`/`Cmd+V` Paste Router | `app/src/components/products/import/add-product-modal.tsx` | `app/src/components/products/import/types.ts`, `app/src/components/products/csv-import-modal.tsx` |
| System 01: นำเข้า CSV/TSV/XLSX หลายชีต, วางตาราง, Mapping Presets, หน่วย `0.12`, ประวัตินำเข้า | `app/src/components/products/import/bulk-import-tab.tsx` | `app/src/lib/domain/csv-import.ts`, `app/src/lib/domain/xlsx-parser.ts`, `app/src/app/api/imports/presets/route.ts`, `app/src/app/api/imports/history/route.ts` |
| System 02: อ่านรูปแคป OCR บนเบราว์เซอร์ (คิว, หมุน 90°, ครอป, ปรับชัด, `bbox`) | `app/src/components/products/import/screenshot-import-tab.tsx` | `app/src/lib/browser/ocr-worker.ts`, `app/src/lib/domain/ocr-parser.ts`, `app/scripts/prepare-ocr-assets.mjs` |
| System 03: วางลิงก์/รหัส/หลายบรรทัด, ลิงก์สั้น, บันทึกร่าง, รวมหลายแหล่ง | `app/src/components/products/import/quick-import-tab.tsx` | `app/src/lib/domain/url-resolver.ts`, `app/src/lib/domain/import-draft.ts`, `app/src/app/api/imports/drafts/route.ts`, `app/src/app/api/catalog/resolve/route.ts` |
| ตารางตรวจแก้ก่อนบันทึก 10,000 แถว (Preview, Diff, Conflict, Revision Check, Chunked Commit) | `app/src/components/products/import/import-review-table.tsx` | `app/src/app/api/imports/preview/route.ts`, `app/src/app/api/imports/commit/route.ts`, `app/src/app/api/imports/_import-helpers.ts` |
| แถบค้นหาสินค้า, วางลิงก์ TikTok/Shopee, เลือกบัญชี, ป้ายแหล่งนำเข้า | `app/src/components/products/explorer/explorer-toolbar.tsx` | `app/src/lib/domain/url-resolver.ts`, `app/src/app/api/catalog/resolve/route.ts`, `app/src/components/source-badge.tsx` |
| ตัวกรองราคา/คอมฯ/หมวดหมู่/แหล่งที่มา/Preset และ Saved Search | `app/src/components/products/explorer/explorer-filters.tsx` | `app/src/server/providers/catalog-query.ts`, `app/src/app/api/catalog/search/route.ts` |
| ตารางสินค้า 10,000 แถว (Virtualized), `matchedVariantId` และปุ่ม 2-Click สร้างบรีฟ | `app/src/components/products/explorer/explorer-table.tsx` | `app/src/components/products/product-explorer.tsx`, `app/src/components/products/explorer/use-explorer-catalog.ts` |
| มุมมองการ์ดสินค้า (Grid View บนมือถือ/เดสก์ท็อป) | `app/src/components/products/explorer/explorer-grid.tsx` | `app/src/components/products/explorer/types.ts` |
| ลิ้นชักเทียบสินค้า 2–4 รายการ (Compare Drawer พร้อมเลือก SKU และ `F`/`V`) | `app/src/components/products/explorer/compare-drawer.tsx` | `app/src/components/products/compare-drawer.tsx`, `app/src/lib/domain/commission.ts` |
| System 04: Smart Calculator (3 ตัวเลขเด่น, ฐานสุทธิ vs สมมติฐาน, `F/V/N/G/ROI`, ฉากจำลอง) | `app/src/components/products/detail/commission-calculator.tsx` | `app/src/lib/domain/commission.ts`, `app/src/app/api/scenarios/route.ts`, `app/src/components/products/product-detail-view.tsx` |
| แท็บข้อมูลเชิงลึกสินค้า (เทียบทุก SKU, ประวัติราคา `priceHistory`, Conversion, กราฟ ECharts) | `app/src/components/products/detail/product-intelligence-tabs.tsx` | `app/src/components/lazy-trend-chart.tsx`, `app/src/app/api/catalog/products/[id]/route.ts` |
| การ์ดสรุปสินค้า, ตัวเลือก SKU, ปุ่ม "เปิดสินค้าต้นทาง" ที่ปลอดภัย | `app/src/components/products/detail/product-summary-card.tsx` | `app/src/components/products/detail/types.ts`, `app/src/components/products/product-detail-view.tsx` |
| ป้ายแหล่งข้อมูล (`ไฟล์ / รูปแคป / ลิงก์ / กรอกเอง / จำลอง`) และสถานะปัก | `app/src/components/source-badge.tsx` | `app/src/lib/config.ts` |
| เทมเพลตสคริปต์ไทย 3 มุม, แจ้งเตือนราคาเปลี่ยน (`priceChangedNotice`) & ตรวจคำเสี่ยง | `app/src/lib/domain/studio/templates.ts` | `app/src/components/studio/script-editor-pane.tsx`, `app/src/components/studio/studio-workspace.tsx` |
| สร้าง Shot List 30s/45s/60s & เขียนใหม่เฉพาะช็อต | `app/src/lib/domain/studio/storyboard.ts` | `app/src/components/studio/storyboard-pane.tsx` |
| ตัวส่งออก `.srt`, `.vtt`, `.txt`, `.csv`, แคปชัน Hand-off | `app/src/lib/domain/studio/exporters.ts` | `app/src/components/studio/export-pack-bar.tsx`, `app/src/app/api/projects/[id]/export/route.ts` |
| อัปโหลดวิดีโอ Chunked + SHA-256 + พรีวิว 9:16 + จับภาพปก | `app/src/components/studio/media-upload-pane.tsx` | `app/src/app/api/media/` (`init`, `chunk`, `complete`, `[id]`) |
| โหมดอ่านสคริปต์หน้ากล้อง (Teleprompter) | `app/src/components/studio/teleprompter-modal.tsx` | `app/src/components/studio/studio-workspace.tsx` |
| เช็กราคา/สต๊อกสดก่อนโพสต์ (Pre-Publish Freshness) | `app/src/components/publish/freshness-verify-card.tsx` | `app/src/server/providers/catalog-query.ts`, `app/src/app/api/publications/validate/route.ts` |
| เช็กลิสต์ก่อนโพสต์ (AI/AIGC, สต๊อก, สิทธิ์ปักตะกร้า) | `app/src/components/publish/compliance-checklist.tsx` | `app/src/lib/domain/publish-engine.ts` |
| ปุ่มโพสต์ API vs ส่งออกโพสต์เอง (Manual Handoff) | `app/src/components/publish/manual-handoff-panel.tsx` | `app/src/app/api/publications/confirm/route.ts` |
| สถานะแยก คลิป vs ตะกร้า & `UNKNOWN -> Reconcile` | `app/src/components/publish/status-tracker-card.tsx` | `app/src/app/api/publications/[id]/route.ts` |
| บอร์ดสินค้าที่บันทึก / คอลเลกชัน / แจ้งเตือนราคาเปลี่ยน (รักษารุ่น SKU) | `app/src/components/saved/saved-board.tsx` | `app/src/app/api/saved/route.ts` |
| ปฏิทินงานถ่ายและแจ้งเตือนเวลาไทย | `app/src/components/calendar/calendar-view.tsx` | `app/src/app/api/calendar/route.ts` |
| รายงานผลงาน, GMV, คอมฯ รออนุมัติ/ยืนยัน/คืนสินค้า | `app/src/components/results/results-view.tsx` | `app/src/app/api/results/route.ts` |
| หน้าสำรวจข้ามหมวด (Explore) | `app/src/components/explore/explore-view.tsx` | `app/src/app/api/explore/route.ts` |
| นโยบายโหมดฟรี (`manual_free_mode`), การเชื่อมต่อบัญชี & Capability Matrix | `app/src/components/settings/connections-view.tsx` | `app/src/server/providers/capability.ts`, `app/src/app/api/connections/` |
| Cost Guard (70%/85%), ปุ่มสำรองฐาน JSON (14 ตาราง) & Seed 10,000 แถว | `app/src/components/settings/usage-view.tsx` | `app/src/app/api/usage/route.ts`, `app/src/server/db/client.ts`, `app/src/server/db/seed-benchmark.ts` |
| เชื่อมต่อ API จริงของ TikTok Shop (OAuth / Video / Cart) | `app/src/server/providers/tiktok-shop-adapter.ts` | `docs/provider-matrix.md`, `app/src/server/providers/capability.ts` |
| เชื่อมต่อ API จริงของ Shopee Affiliate / Video | `app/src/server/providers/shopee-adapter.ts` | `docs/provider-matrix.md`, `app/src/server/providers/capability.ts` |
| แก้ข้อมูล Demo Seed (30 สินค้า, บัญชี, คิวงาน, ผลลัพธ์) | `app/src/server/db/seed-fixtures.ts` | `app/src/server/db/demo-data.ts`, `app/src/server/db/seed.ts` |
| แก้ Schema ฐานข้อมูล (D1 Migrations `0001–0003` + Local SQLite Auto-Upgrade) | `app/src/server/db/migrations/` + `app/src/server/db/schema-sql.ts` | `app/src/server/db/client.ts` |
| สคริปต์เตรียมไฟล์ OCR ออฟไลน์ & สร้างไฟล์ทดสอบสังเคราะห์ | `app/scripts/prepare-ocr-assets.mjs` | `app/scripts/generate-test-fixtures.mjs`, `examples/` |
| แก้ Auth Session, Workspace Isolation, AES-256-GCM | `app/src/server/auth/session.ts` | `app/src/server/crypto.ts` |

---

## 2. รายละเอียดแต่ละโมดูล (Module Breakdown)

### 2.1 Products & Unified Import Module (`app/src/components/products/`)
จัดการหน้าค้นหาสินค้า (S01 Product Explorer), หน้าต่างนำเข้าสินค้า 3 ช่องทางร่วมกัน (Unified Add-Product Modal), และหน้ารายละเอียดสินค้าพร้อม Smart Calculator (S02 Product Detail)

**Product Explorer (`explorer/`):**
- `product-explorer.tsx` — Orchestrator ของหน้า Product Explorer (ประสาน state, API fetch, SKU Confirmation Modal เมื่อหลายรุ่นกำกวม, `AddProductModal`, Compare Drawer)
- `explorer/types.ts` — ชนิดข้อมูลตัวกรอง (`importMethod`, `skuQuery`, `accountId`), คอลัมน์, Saved Search และ view mode
- `explorer/use-explorer-catalog.ts` — Custom hook จัดการ state ตัวกรอง, `AbortController`, บันทึก state + ตำแหน่งเลื่อนผ่าน `sessionStorage` แยกตาม `platform + accountId`, รักษา `matchedVariantId` แทนการเลือก `variants[0]` โดยพลการ, และตรวจ HTTP error บน save/batch-save/create-brief โดยไม่ล้างค่าผู้ใช้
- `explorer/explorer-toolbar.tsx` — แถบสถานะแพลตฟอร์ม/บัญชี/ป้ายแหล่งนำเข้า (`ไฟล์ / รูปแคป / ลิงก์ / กรอกเอง / จำลอง`), ปุ่มหลัก **"เพิ่มสินค้า"** + ปุ่มลัด **"นำเข้า CSV"**, และช่อง **"ค้นหาสินค้า หรือวางลิงก์"** (หน่วง 300 ms, Enter, แยกค่ายและจัดการลิงก์สั้นแบบออฟไลน์)
- `explorer/explorer-filters.tsx` — ตัวกรองหลัก (หมวด, ราคา, คอมฯ ขั้นต่ำ, สถานะปัก), ป็อปโอเวอร์ **"เพิ่มเติม"**, ชิปเงื่อนไขที่เลือก, ลิ้นชักกรองบนมือถือ, Preset และ Saved Searches
- `explorer/explorer-table.tsx` — ตารางความเร็วสูงด้วย TanStack Table v8 + `@tanstack/react-virtual` (รองรับ 10,000 แถว) ลิงก์ด้วย internal PK พร้อม `?variantId=...`, แยกสถานะ `"รอตรวจในแอป"` จาก `"สร้างบรีฟได้"`, และปุ่ม 2-Click `สร้างบรีฟ`
- `explorer/explorer-grid.tsx` — มุมมองการ์ดแบบ Responsive (ใช้แทนตารางกว้างบนมือถือ) พร้อมลิงก์ internal PK
- `explorer/compare-drawer.tsx` — เปรียบเทียบสินค้า 2–4 รายการภายในแพลตฟอร์มและบัญชีเดียวกัน (ร่วมกับ `compare-drawer.tsx`) เลือกรุ่น SKU และใส่ต้นทุน `F`/`V` รายชิ้นเพื่อคำนวณเงินเหลือต่อออเดอร์ (`M`) และจุดคุ้มทุนด้วย `simulateProfitability`

**Unified Add-Product Modal (`import/`):**
- `import/types.ts` — ชนิดข้อมูลแท็บ (`file | screenshot | quick`), ขั้นตอน (`select | review | done`), DTO ของ preview/commit/preset/draft/history/resolve และตัวจัดรูปแบบภาษาไทย
- `import/add-product-modal.tsx` — กล่องกว้างบนเดสก์ท็อป (`max-w-6xl`) / เต็มจอบนมือถือ แสดงแพลตฟอร์ม บัญชี และขั้นตอน 3 ขั้นตลอดเวลา, เชื่อมร่างกลาง `ImportDraftRow[]` ร่วมกันทุกแท็บ, Event-driven `paste` router (`Ctrl+V`/`Cmd+V` แยกภาพ/ตาราง/ลิงก์โดยไม่อ่านคลิปบอร์ดเอง), รวมข้อมูลข้ามแท็บด้วย `mergeDraftRows`, และยกเลิก preview ที่ล้าสมัยทันทีเมื่อข้อมูลเปลี่ยน
- `import/bulk-import-tab.tsx` — System 01: อ่าน CSV (UTF-8/BOM), TSV, ข้อความตารางที่วางจาก Excel/Sheets และ `.xlsx` หลายชีต (`parseXlsxWorkbook`), เลือกชีตและแถวหัวตาราง, จับคู่คอลัมน์อัตโนมัติ/ปรับเองพร้อมตัวอย่างค่าจริง, จัดการ Mapping Presets (`/api/imports/presets`), ตัวเลือกหน่วย `0.12` (`percent` vs `ratio`), และแผงประวัติการนำเข้า (`/api/imports/history`)
- `import/screenshot-import-tab.tsx` — System 02: ลากวาง/เลือกหลายภาพ/วางจากคลิปบอร์ดเข้าคิว `OcrQueueController` บนเบราว์เซอร์, หมุน 90°, ครอปเลือกพื้นที่ (ลากกรอบ/พรีเซต/สไลเดอร์), ปรับความชัด (Enhance), อ่าน OCR ใหม่, ยกเลิกรายรูป/ทั้งคิว, แสดงไฮไลต์กรอบคำ (`bbox`), ข้อความดิบ OCR, ป้าย `"กรุณาตรวจ"`, ปุ่ม `"รวมเข้าร่างสินค้าที่เลือกอยู่"`, และคืนหน่วยความจำ worker เมื่อปิด
- `import/quick-import-tab.tsx` — System 03: ช่องเดียวรองรับรหัส 6–25 หลัก, ลิงก์เต็ม, ข้อความแชร์, วางหลายบรรทัด (`extractUrlsOrIdsFromText` + `POST /api/catalog/resolve`), แยกชุดลิงก์ผิดค่าย, ข้อความ `"กรุณาวางลิงก์เต็มหรือรหัสสินค้า"` พร้อมลิงก์ปลอดภัยสำหรับลิงก์สั้น, ตรวจรายการเดิมในบัญชี, ฟอร์มกรอกเองพร้อมพรีวิวคอมฯ ทันที, ปุ่ม `"แนบรูปแคปเพิ่มเข้าร่างนี้"`, และรายการร่างที่บันทึกไว้ (`/api/imports/drafts`)
- `import/import-review-table.tsx` — ขั้นตอน 2 & 3 ร่วมกัน: `POST /api/imports/preview` แบบ `AbortController`, ตาราง Virtualized 10k+ แถวแยกสถานะ `ใหม่ / อัปเดต / เหมือนเดิม / ขัดแย้ง / ซ้ำในไฟล์ / ต้องแก้`, แก้ไขในตารางและเลือกค่าขัดแย้งได้ทันที, `"เลือกเฉพาะแถวที่ผ่าน"`, ส่งออกแถวไม่ผ่านเป็น CSV, ติ๊กยืนยันสิทธิ์ผูก `revisionHash`, บันทึกแบ่งชุดละ 500 แถวพร้อมแถบความคืบหน้า/ยกเลิก/ทำต่อ, และสรุปผลจริง
- `import/index.ts` — Barrel export ของโมดูล Import
- `csv-import-modal.tsx` — Wrapper เพื่อคงความเข้ากันได้กับโค้ด/ทดสอบเดิม (เปิด `AddProductModal` ที่ `initialTab="file"`)

**Product Detail & Smart Calculator (`detail/`):**
- `product-detail-view.tsx` — Orchestrator ของหน้า Product Detail (จัดการ 409 ambiguous-ID candidate selector, โหลด `priceHistory` และ `scenarios`, คำนวณสตางค์/bps แบบเข้มงวดไม่รีเซ็ต `0` เป็น `500`, ส่ง `fixedCostSatang`/`variableCostSatang`/`targetOrders`/`selectedSkuId` เข้า Studio)
- `detail/types.ts` — ชนิดข้อมูลรายละเอียดสินค้า, SKU, `CalculatorDraft`, `ParsedCalculatorInputs` และตัวช่วยแปลงค่าแบบเข้มงวด
- `detail/product-summary-card.tsx` — การ์ดสรุปสินค้าแบบ Sticky, เลือก SKU, ปุ่ม `"เปิดสินค้าต้นทาง"` (เฉพาะลิงก์ที่ผ่าน allowlist + `rel="noopener noreferrer"`), ป้ายสถานะแหล่งข้อมูล/สต๊อก/ปักตะกร้า และปุ่มสร้างบรีฟ/บันทึกคลัง
- `detail/commission-calculator.tsx` — System 04: แสดง 3 ตัวเลขเด่น + `"ดูวิธีคิด"` พร้อมที่มา, ปุ่ม `"ลองคำนวณจากราคานี้ (สมมติฐาน)"` + `"คืนค่าต้นทาง"`, แผงหักส่วนลด/คูปอง/ภาษี (TikTok/Shopee), แบบจำลองกำไร (`F/V/N/10-30-100/G/ROI` + ประโยคสรุปภาษาไทย), และบันทึก/โหลด/เปรียบเทียบฉากจำลอง (`/api/scenarios`)
- `detail/product-intelligence-tabs.tsx` — แท็บวิเคราะห์สินค้า: เปรียบเทียบทุก SKU แบบจับคู่ต่อรุ่น (`calculateSkuCommissionRange`), ตารางประวัติราคาจริง (`product_price_history`) + กราฟแนวโน้ม ECharts แบบ lazy-load, และตัวคำนวณ Conversion (`calculateConversionMetrics`) เฉพาะเมื่อมีข้อมูลจริง
- `index.ts` — Barrel export ของโมดูล Products

### 2.2 AI Content Studio Module (`app/src/components/studio/`)
จัดการหน้าสตูดิโอบรีฟ, สคริปต์, สตอรีบอร์ด, อัปโหลดคลิป, และส่งออกไฟล์ (S04 / S05)
- `studio-workspace.tsx` — Orchestrator เชื่อมโหลดโปรเจกต์, แสดงต้นทุน `fixedCostSatang` แบบสตางค์ตรงจริง, แถบเตือน `priceChangedNotice` เมื่อราคา/เรตเปลี่ยนโดยคงช็อตที่ล็อกไว้, บันทึกเวอร์ชัน, และเชื่อมต่อพาเนลย่อย
- `types.ts` — ชนิดข้อมูลโปรเจกต์ (รวม `fixedCostSatang`, `variableCostSatang`, `targetOrders`, `selectedSkuId`, `priceChangedNotice`), เวอร์ชันสคริปต์, สตอรีบอร์ด, และไฟล์สื่อ
- `script-editor-pane.tsx` — ตัวเลือกสคริปต์ภาษาไทย 3 มุม (เทมเพลตในเครื่องฟรี), แก้ Hook/Body/CTA, คำเตือนคำเสี่ยง, ประวัติเวอร์ชัน/Diff/Rollback
- `storyboard-pane.tsx` — ตาราง Shot List 30s/45s/60s, ปุ่มล็อกช็อต, และเขียนใหม่เฉพาะช็อตเดียว
- `media-upload-pane.tsx` — อัปโหลดวิดีโอ MP4 แบบ Chunked + SHA-256, พรีวิวแนวตั้ง 9:16 พร้อม Safe-Zone Overlay, และจับภาพปก `.jpg`
- `teleprompter-modal.tsx` — หน้าต่างอ่านสคริปต์หน้ากล้อง (ปรับความเร็วและขนาดตัวอักษร)
- `export-pack-bar.tsx` — แถบดาวน์โหลด `.txt`, `.csv`, `.srt`, `.vtt`, ชุด `.zip` และปุ่มไปหน้าตรวจก่อนโพสต์
- `index.ts` — Barrel export ของโมดูล Studio

### 2.3 Publish Review Module (`app/src/components/publish/`)
จัดการหน้าตรวจสอบก่อนโพสต์, ส่งออกโพสต์เอง (Manual Handoff), และติดตามสถานะคลิปแยกจากตะกร้า (S06)
- `publish-review-view.tsx` — Orchestrator ประสานการเรียก `/api/publications/validate`, `confirm`, และ `reconcile`
- `types.ts` — ชนิดข้อมูลผลตรวจความสดใหม่, เช็กลิสต์, และงานเผยแพร่ (`publication_jobs`)
- `freshness-verify-card.tsx` — การ์ดตรวจราคา/คอมฯ/สต๊อกล่าสุดเทียบกับตอนร่างบรีฟ
- `compliance-checklist.tsx` — เช็กลิสต์เงื่อนไขความปลอดภัย (AI Disclosure, Shopee `aigc_label`, สต๊อก, สิทธิ์ปักตะกร้า, ไฟล์วิดีโอ)
- `manual-handoff-panel.tsx` — ปุ่ม CTA หลักตามสิทธิ์บัญชีจริง (API Sandbox Publish หรือ `MANUAL_HANDOFF`) + ช่องวางลิงก์หลังโพสต์เอง
- `status-tracker-card.tsx` — ตัวติดตามสถานะคู่ (**สถานะคลิป** vs **สถานะตะกร้า**) และปุ่ม `Reconcile` เมื่อเกิด `UNKNOWN` (ห้ามส่งซ้ำอัตโนมัติ)
- `index.ts` — Barrel export ของโมดูล Publish

### 2.4 Explore, Saved, Calendar, Results & Shared Shell (`app/src/components/`)
- `explore/explore-view.tsx` — หน้า Explore แนะนำสินค้าแยกแท็บและกรองด่วน
- `saved/saved-board.tsx` — บอร์ดสินค้าที่บันทึก, คอลเลกชัน, สถานะตัวอย่างสินค้า, แจ้งเตือนราคา/คอมฯ เปลี่ยน, และลิงก์เปิดรายละเอียดด้วย internal PK + `variantId` (S03)
- `calendar/calendar-view.tsx` — ปฏิทินแผนถ่ายและโพสต์ในเขตเวลาไทย `Asia/Bangkok` (S07)
- `results/results-view.tsx` — รายงานผลงาน GMV / คอมฯ ประมาณการ / รออนุมัติ / ยืนยัน / คืนสินค้า และ ROI (S08)
- `app-shell.tsx` — โครง Layout หลัก, เมนูด้านข้าง, ตัวสลับแพลตฟอร์ม TikTok Shop / Shopee, และเมนูผู้ใช้
- `lazy-trend-chart.tsx` — กราฟแนวโน้ม ECharts โหลดแบบ Dynamic เพื่อลดขนาด Bundle
- `source-badge.tsx` — ป้ายกำกับแหล่งข้อมูลตามจริง (`ไฟล์ / รูปแคป / ลิงก์ / กรอกเอง / จำลอง`, ไม่มี `LIVE` fallback), สถานะปัก (`ผู้ใช้ระบุว่าปักได้` / `รอตรวจในแอป` / `ปักไม่ได้`), และไอคอนหมวดสำรองเมื่อไม่มีภาพในเครื่อง
- `theme-provider.tsx` & `ui/button.tsx` — ธีม Light/Dark และปุ่มมาตรฐาน

### 2.5 Settings & Cost Guard Module (`app/src/components/settings/`)
- `connections-view.tsx` — แสดงแบนเนอร์โหมดฟรีบนเครื่อง (`฿0.00`), ตารางสิทธิ์รายความสามารถ (9 สิทธิ์ แยกสิทธิ์บนเครื่อง vs สิทธิ์ภายนอกที่พักไว้), และปุ่มถอนสิทธิ์/ลบสำเนาข้อมูลโดยไม่ลบโทเคนเดิม
- `usage-view.tsx` — แดชบอร์ด **โหมดฟรีบนเครื่อง + Cloudflare Free Plan Cost Guard** (`rows_read`, `rows_written`, `api_requests`, เตือน 70%, หยุด 85%), นโยบายปิด AI ภายนอก (`฿0.00`), ปุ่ม **ดาวน์โหลดสำรองฐานข้อมูล (JSON — 14 ตาราง ปลอดข้อมูลลับ)** และปุ่มสร้างข้อมูลทดสอบ 10,000 แถว

### 2.6 Pure Domain Engine & Browser Local OCR (`app/src/lib/`)
ตรรกะธุรกิจบริสุทธิ์ ไม่มีผลข้างเคียงฐานข้อมูล ทดสอบด้วย Vitest ได้โดยตรง (แยก `lib/browser/` ออกชัดเจนสำหรับโค้ดฝั่งเบราว์เซอร์เท่านั้น):
- `lib/config.ts` — ค่าตั้งต้นระบบ, ธง `freeOfflineMode: true` และ `allowLiveExternalPublish: false`, โดเมนที่อนุญาต (`allowedDomains`) และโดเมนลิงก์สั้น (`shortDomains`) ของ TikTok Shop / Shopee, และขีดจำกัด Cloudflare Free Plan
- `lib/utils.ts` — ยูทิลิตี้จัดรูปแบบและรวม class Tailwind (`cn`)
- `lib/domain/import-draft.ts` — **(NEW)** สัญญาร่างกลาง `ImportDraftRow` (รองรับ Browser + Node + D1 ด้วย pure-TS SHA-256) พร้อม `FieldProvenance`, `OcrBbox`, `DraftFieldConflict`, `mergeDraftRows` (รวมข้อมูลหลายแหล่งโดยไม่ทับช่องที่ผู้ใช้แก้และล้างฟิลด์เสี่ยงเมื่อเปลี่ยนรหัสสินค้า), `applyUserDraftEdit`, `resolveDraftConflict`, `isDraftRowCommitReady`, `computeDraftRevision`
- `lib/domain/xlsx-parser.ts` — **(NEW)** ตัวอ่านไฟล์ Excel `.xlsx` (OOXML) ด้วย `fflate` เท่านั้น: ปฏิเสธ `.xls` รุ่นเก่าและไฟล์เข้ารหัส, บังคับขีดจำกัด zip-bomb/ขนาด/แถว/เซลล์ (`XLSX_LIMITS`), ไม่อ่าน/รันสูตรและ external links, ตรวจสไตล์ `%` (`isPercentFormat`), และเตือนรหัส 16+ หลักที่เสี่ยงสูญเสียความแม่นยำใน Excel
- `lib/domain/csv-import.ts` — **(UPGRADED)** คงสัญญา 19 คอลัมน์มาตรฐาน (`PAKCLIP_CSV_HEADERS`) + เพิ่ม `IMPORT_MAPPING_PRESETS` (4 ชุด), `parseTabularText` (CSV/TSV/BOM/header row), `parseCommissionRateToBps` (ตัวเลือกหน่วย `percent` vs `ratio`), `autoDetectColumnMapping` (ไทย/อังกฤษ + กันคอลัมน์ GMV/PII), `tabularRecordsToDraftRows`, `evaluateImportDraftRows` (แยกสถานะ, Diff, DEMO collision, multi-SKU/shop_id guard), `exportPakClipCsv` (UTF-8 BOM + formula neutralization), และ `exportFailedRowsCsv`
- `lib/domain/ocr-parser.ts` — **(NEW)** พาร์เซอร์ข้อความ OCR ไทย+อังกฤษ (`parseOcrScreenshotText`) รองรับทั้ง `฿` และ `B` ของ Tesseract v7, แยกส่วนลด (`ลด 35%`/`35% OFF`), คะแนน (`4.9`), ยอดขาย (`1.2K`), คอมฯ บาท/ชิ้น (`฿42/ชิ้น`) และช่วงราคา ออกจากค่าคอมฯ `%` และสต๊อก, พร้อมเชื่อมความมั่นใจและ `bbox` จากหลักฐานคำจริงเท่านั้น
- `lib/browser/ocr-worker.ts` — **(NEW • `"use client"` เท่านั้น)** ตัวจัดการ Local OCR บนเบราว์เซอร์ (`LOCAL_OCR_WORKER_OPTIONS` ชี้ไป `/ocr/*` 100% ออฟไลน์): ตรวจ magic bytes (`validateOcrImageFile`), หมุน/ครอป/ปรับความชัดบน Canvas (`preprocessImageForOcr`), รัน Web Worker ซ้ำข้ามคิว (`OcrQueueController`, `recognizeImageLocally`, `AbortSignal`), และคืนหน่วยความจำ (`terminateOcrWorker`)
- `lib/domain/url-resolver.ts` — **(UPGRADED)** แยก URL/รหัสสินค้า 6–25 หลักแบบออฟไลน์ (`resolveProductInput`, `extractUrlsOrIdsFromText`, `detectPlatformFromUrl`), ตรวจ allowlist/spoofing/embedded credentials/conflicting IDs, ปฏิเสธ URL วิดีโอทั่วไป, จัดการลิงก์สั้น (`short_link_needs_full`), แยก `shopId` เฉพาะ Shopee เมื่อปรากฏจริง, และทำความสะอาด URL ตัด token/tracking
- `lib/domain/commission.ts` — **(UPGRADED)** แกนคำนวณหน่วยสตางค์และ bps (`calculateCommissionAndBreakEven`, `roundHalfUp`, `mulDivHalfUp`), ตัวตรวจอินพุตเข้มงวด (`parseBahtInputStrict`, `parsePercentInputStrict`), คำนวณฐานสุทธิ TikTok/Shopee (`calculateEligibleBaseFromDeductions`), จำลองกำไร/จุดคุ้มทุน/เป้ากำไร/ROI (`simulateProfitability`), คำนวณช่วงคอมฯ ต่อรุ่นแบบไม่ไขว้ SKU (`calculateSkuCommissionRange`), และคำนวณ Conversion (`calculateConversionMetrics`)
- `lib/domain/publish-engine.ts` — กฎตรวจก่อนโพสต์, แฮช Payload อนุมัติ (`computeApprovalPayloadHash`), Idempotency Key, และประเมินสถานะตะกร้า (`VERIFIED` / `UNVERIFIED` / `MISMATCH`)
- `lib/domain/script-generator.ts` — Barrel re-export ของ Studio Domain Engine (`studio/types.ts`, `studio/templates.ts`, `studio/storyboard.ts`, `studio/exporters.ts`)

### 2.7 Server Providers (`app/src/server/providers/`)
ชั้นเชื่อมต่อแพลตฟอร์มแบบ Pluggable Adapter (พร้อมเสียบ Live API ในอนาคตโดยไม่แก้ Route/UI):
- `types.ts` — สัญญาอินเทอร์เฟซและ DTO ทั้งหมด (`CatalogProductDTO`, `CatalogVariantDTO`, `FieldProvenanceDTO`, `ImportBatchDTO`, `ImportDraftDTO`, `ImportMappingPresetDTO`, `ProductPriceHistoryDTO`, `CalculatorScenarioDTO`, `CapabilityName`)
- `capability.ts` — นโยบายโหมดฟรี (`MANUAL_FREE_MODE_STATUS`, `isFreeLocalMode`, `isLiveExternalPublishAllowed`, `isExternalApiSyncAllowed`, `isExternalAiAllowed`, `assertExternalSyncPolicy`, `getFreeLocalModeSummary`) และตรวจสิทธิ์รายความสามารถ (`checkConnectionCapability`, `checkConnectionReadiness`)
- `catalog-query.ts` — ค้นหาสินค้าใน D1/SQLite (`searchLocalCatalog` รวมทุกตัวกรองระดับ SKU ใน `EXISTS` เดียว + ส่ง `matchedVariantId`), คำนวณสรุประดับสินค้าจาก SKU (`computeVariantEstimatedCommissionSatang`, `recomputeProductSummaryFromVariants`), โหลดสินค้าแบบ PK-first และตรวจความกำกวม 409 (`getLocalProductById`), แปลงลิงก์ในขอบเขตบัญชี (`resolveCatalogProductInput`), โหลด SKU แบบ chunked (`loadVariantsByProductIds`), และตรวจความสดใหม่ (`verifyLocalProductFreshness`)
- `tiktok-shop-adapter.ts` — `TikTokShopCreatorAdapter` (รองรับ Direct vs `chunked_large` >10 MB, Precheck, Publish, Reconcile)
- `shopee-adapter.ts` — `ShopeeVideoAndAffiliateAdapter` (รองรับ `user_id` flow, `aigc_label`, Publish, Reconcile)
- `adapters.ts` — Barrel re-export 100% ของสัญลักษณ์เดิม + factory `getPlatformAdapter(platform)`
- `index.ts` — Barrel หลักของโมดูล `providers`

### 2.8 Database / D1, Auth, Crypto & Build Scripts (`app/src/server/` & `app/scripts/`)
- `server/db/client.ts` — ตัวเชื่อมต่อฐานข้อมูลแบบคู่ (**Cloudflare D1** บน Workers + **Node 24 `node:sqlite`** ในเครื่อง), `ensureLocalSqliteUpgraded(db)` อัปเกรดฐาน SQLite เก่าแบบ idempotent, `runInTransaction`, `chunkStatementsForD1` (`D1_MAX_BATCH_STATEMENTS = 80`, `D1_MAX_BOUND_PARAMS = 95`), แปลง `undefined -> null`, `recordUsage`/`getCostGuardStatus`, `explainQueryPlan`, และ `writeAuditEvent`
- `server/db/migrations/0001_init.sql` — สคีมา 28 ตารางหลัก + ดัชนีเพิ่มความเร็วการค้นหา 10,000 แถว
- `server/db/migrations/0002_media_chunks.sql` — ตารางที่ 29 (`media_chunks` BLOB) สำหรับอัปโหลดไฟล์สื่อ <= 4 MB บน D1 โดยไม่ต้องเปิด R2
- `server/db/migrations/0003_free_4_systems.sql` — **(NEW)** เพิ่ม 5 ตาราง (`import_batches`, `import_drafts`, `import_mapping_presets`, `product_price_history`, `calculator_scenarios` → รวม **34 ตาราง**), 14 คอลัมน์ใหม่บน `products`/`variants`/`creative_projects`, และ 13 ดัชนีสำหรับ scoped lookup, same-SKU filter, history และ scenarios
- `server/db/schema-sql.ts` — สคีมาแบบฝังในโค้ด (`EMBEDDED_SCHEMA_SQL`, `EMBEDDED_0003_TABLES_SQL`, `EMBEDDED_0003_INDEXES_SQL`) ตรงกับ `0001 + 0002 + 0003` 100%
- `server/db/demo-data.ts` — ข้อมูล CSV จำลอง 30 สินค้า / 34 SKU ต่อแพลตฟอร์มแบบฝังในโค้ด (Zero `node:fs`)
- `server/db/seed.ts`, `seed-fixtures.ts`, `seed-benchmark.ts` — Orchestrator และตัวสร้างข้อมูล Demo + Benchmark สูงสุด 10,000 แถว (`D1_MAX_INSERT_PARAMS = 95`)
- `server/auth/session.ts` — จัดการ Session ผ่าน HttpOnly Cookie (`requireAuth`) และบังคับการแยกสิทธิ์ข้าม Workspace (`assertWorkspaceOwnership` -> `403`)
- `server/crypto.ts` — เข้ารหัส Token ด้วย AES-256-GCM, แฮชรหัสผ่าน, ลงนาม/ตรวจลายเซ็น Webhook HMAC, และตัดข้อมูลลับก่อนลง Log (`redactForLog`)
- `app/scripts/prepare-ocr-assets.mjs` — **(NEW)** คัดลอก 15 ไฟล์ OCR (`worker.min.js`, 12 ไฟล์ WASM core, โมเดล `tha`/`eng` `.traineddata.gz`) จาก `node_modules` ลง `app/public/ocr/` (`npm run prepare:ocr`)
- `app/scripts/generate-test-fixtures.mjs` — **(NEW)** สร้างไฟล์ตัวอย่างสังเคราะห์ใน `examples/` (`sample-shopee-a.csv`, `sample-multi-sheet.xlsx`, `sample-ocr-b.png`, `ocr-fixtures/*`)

### 2.9 App Router Pages & API Routes (`app/src/app/`)

**หน้าจอ (Pages — 12 เส้นทาง):**
- `/` → redirect ไป `/tiktok_shop/products`
- `/login` → เข้าสู่ระบบ / สลับ Workspace A & B
- `/[platform]/products` (S01), `/[platform]/products/[id]` (S02)
- `/[platform]/saved` (S03), `/[platform]/studio/[projectId]` (S04/S05), `/[platform]/publish/[projectId]` (S06)
- `/[platform]/calendar` (S07), `/[platform]/results` (S08)
- `/explore`, `/settings/connections`, `/settings/usage`

**API Route Handlers (34 เส้นทาง แบ่ง 11 กลุ่ม + 1 Shared Helper):**
1. **Auth (3):** `/api/auth/login`, `/api/auth/logout`, `/api/auth/session`
2. **Catalog (3):** `/api/catalog/search`, `/api/catalog/resolve`, `/api/catalog/products/[id]` (PK-first + 409 ambiguity + `priceHistory` + `scenarios`)
3. **Unified Imports (5 + helper `_import-helpers.ts`):** `/api/imports/preview`, `/api/imports/commit` (revision check `409`, chunked idempotency, non-destructive upsert, `product_price_history`), `/api/imports/history`, `/api/imports/drafts`, `/api/imports/presets`
4. **Calculator Scenarios (1):** `/api/scenarios` (`GET`/`POST`/`DELETE` พร้อมตรวจตัวเลขเข้มงวด `422`)
5. **Workspace Views (5):** `/api/explore`, `/api/saved`, `/api/saved-searches`, `/api/calendar`, `/api/results`
6. **Studio Projects (4):** `/api/projects`, `/api/projects/[id]`, `/api/projects/[id]/briefs`, `/api/projects/[id]/export`
7. **Chunked Media (4):** `/api/media/init`, `/api/media/chunk`, `/api/media/complete`, `/api/media/[id]`
8. **Publications (3):** `/api/publications/validate`, `/api/publications/confirm`, `/api/publications/[id]`
9. **Connections (4):** `/api/connections`, `/api/connections/[provider]/start`, `/api/connections/[provider]/callback`, `/api/connections/[provider]/manage` (บังคับ Free Local Mode `403` สำหรับ outbound OAuth โดยรักษาข้อมูลเดิมใน DB)
10. **Cost Guard, Backup & Benchmark (1):** `/api/usage` (รวม `?download=backup` 14 ตาราง และบล็อกเปิด AI ภายนอก `403` ในโหมดฟรี)
11. **Webhooks (1):** `/api/webhooks/[provider]`

---

## 3. ผังการไหลของข้อมูล (High-Level Data Flow)

```mermaid
flowchart LR
  OCR["Browser Local OCR\n(public/ocr/* -> lib/browser/ocr-worker.ts -> ocr-parser.ts)"] --> UI
  XLSX["Local File / Table / Link Parsers\n(xlsx-parser / csv-import / url-resolver -> import-draft.ts)"] --> UI
  UI["Next.js UI Modules\n(products/import + explorer + detail + studio + publish + settings)"] --> API["API Route Handlers\n(app/src/app/api/* — 34 routes)"]
  API --> AUTH["Auth & Workspace Guard\n(server/auth/session.ts)"]
  API --> DOM["Pure Domain Engine\n(lib/domain/commission + import + studio + publish)"]
  API --> PROV["Server Providers\n(capability / catalog-query / adapters)"]
  PROV --> DB["D1 / Local SQLite Client\n(server/db/client.ts — 0001..0003)"]
  DB --> SEED["Modular Seed Layer\n(seed.ts -> seed-fixtures + seed-benchmark)"]
```
