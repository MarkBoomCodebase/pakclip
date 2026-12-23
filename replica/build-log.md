# PakClip Build Log

| วันที่ (TH) | ขั้นตอน | สถานะ | รายละเอียด | ผลทดสอบ / หมายเหตุ |
|---|---|---|---|---|
| 2026-12-23 | 1. Setup & Recon | done | แตก `PakClip-Antigravity-Kit.zip`, ตรวจหน้าสาธารณะ Kalodata (Desktop 1440×900 & Mobile 390×844), เขียน `docs/research/kalodata/ux-mapping.md` และ `docs/provider-matrix.md` | ยืนยันว่า Kalodata `/explore` ซ่อนตัวเลขหลังล็อกอินและไม่รองรับมือถือ 390px |
| 2026-12-23 | 2. Scaffold & Design Tokens | done | ดึงต้นแบบ Next.js 16 (`JCodesMore/ai-website-cloner-template@d0aa509`) เข้า `./app/` โดยไม่ซ้อน `.git`, เก็บ MIT licenses, สร้าง `replica/design/tokens.json` (Light/Dark) | `contrast.py`: 46/46 คู่ผ่าน WCAG AA (0 failing) |
| 2026-12-23 | 3. Database, Auth & Providers | done | สร้าง SQLite/D1 schema (`0001_init.sql` 20+ ตาราง + Indexes), Node 24 `node:sqlite`, AES-256-GCM encryption, HttpOnly sessions, Workspace A/B isolation, Domain Engines (`commission`, `url-resolver`, `csv-import`, `script-generator`, `publish-engine`), Providers (`TikTokShopCreator`, `ShopeeVideo/Affiliate`, `ManualImport`, `Demo`) | Seed CSV 30 สินค้า / 34 SKU ต่อค่ายแยกขาด 100% |
| 2026-12-23 | 4. Core Vertical Slice | done | สร้าง `S02` Product Explorer (Virtualized TanStack Table + Filters + Compare + CSV), `S03` Detail & Calculator, `S05` 3-Pane Studio + Chunked Upload + ZIP Export, `S06` Publish Review + Manual Handoff + Dual Status Tracker | เส้นทาง พัดลมพกพา FAN-W → คำนวณ 41.88 บาท/12 ออเดอร์ → บรีฟ 30 วิ → อัปโหลดคลิป → ตรวจและส่งออก ครบ 100% |
| 2026-12-23 | 5. Full SaaS Screens | done | สร้าง `S01` Explore, `S04` Saved & 6-Stage Kanban, `S07` Thai Calendar & Performance Results, `S08` Connections Capability Matrix & Cloudflare Free Plan Cost Guard + Workspace JSON Backup, `/login` | ครบทั้ง 11 Page Routes และ 25 API Routes |
| 2026-12-23 | 6. QA, Fixes & Verification | done | แก้บั๊กจริง 4 รายการ (`BUG-001`..`BUG-004`), รัน `npm run check`, `npm run test:unit` (14/14), `npm run test:e2e` (3/3), Axe WCAG AA (0 serious/critical), 10,000-row virtualization (<50 DOM rows), Workspace B 403 isolation, และตรวจภาพหน้าจอ Desktop/Mobile Light/Dark | ยังไม่เปิดโพสต์จริงภายนอก ไม่ push GitHub ไม่ deploy ภายนอกตามข้อกำหนด |
| 2026-12-23 | 7. Cloudflare Free Plan Deploy (Workers + D1) | done | ย้าย API ทั้งหมดสู่ async `DbHandle` (D1 + local `node:sqlite` fallback, zero `node:fs` ใน runtime), สร้าง D1 `pakclip-db` (`e9c73cad-863e-45bc-867f-720e9e3ace35`, APAC), รัน migrations `0001_init.sql` + `0002_media_chunks.sql` (29 ตาราง) ทั้ง local/remote, ถอด `r2_buckets` (ใช้ `media_chunks` BLOB <= 4 MB), เปิด Workers Logs + Traces, บิลด์ด้วย `@opennextjs/cloudflare@1.21.2`, ตั้งความลับ `PAKCLIP_SESSION_SECRET` + `PAKCLIP_ENCRYPTION_KEY` ผ่าน `wrangler secret put` (stdin), และ Deploy จริงบน Free Plan ฿0 | Live URL: `https://pakclip-app.pulse-arcade.workers.dev` \| Bundle: `8,267.19 KiB` raw / `1,726.18 KiB` (`1.69 MiB`) gzipped (`<= 3 MiB` Free Plan cap) \| ยืนยัน HTTP 200 บน `/`, `/tiktok_shop/products`, `POST /api/catalog/search` (30 TikTok + 30 Shopee auto-seed บน remote D1) และ `/api/usage` (`runtimeMode: "d1"`) \| Free Plan ฿0 (ไม่เปิด Billing/R2, `allowLiveExternalPublish = false`, ไม่ push GitHub) |
| 2026-12-23 | 8. Modularization Refactor & GitHub Private Push | done | แยก 7 ไฟล์ขนาดใหญ่เป็นโมดูลย่อยที่มีขอบเขตชัดเจน (รวม 111 ไฟล์ TS/TSX ใน `app/src/`: `products/explorer/`, `products/detail/`, `studio/`, `publish/`, `lib/domain/studio/`, `server/providers/`, `server/db/seed-*`), เพิ่มคู่มือ `docs/MODULE-MAP.md`, เริ่มต้น Git แบบ modular commits และสร้าง/อัปโหลด Private Repository `https://github.com/MarkBoomCodebase/pakclip` | `npm run check` PASS, `npm run test:unit` 14/14 PASS, `npm run test:e2e` 3/3 PASS, Cloudflare Free Plan dry-run `1.69 MiB` gzipped (`<= 3 MiB`, 0 R2) PASS, ผ่านการตรวจ hygiene/secrets สะอาดก่อน push |
| 2026-12-23 | 9. Free 4-Systems Upgrade (Local Offline, ฿0 API Cost) & Phase 2 Full Verification (T01–T18) | done | อัปเกรดบน branch `feat/free-4-systems` (ไม่แตะ `main` `61de4b4`, สำรอง SQLite ไว้ที่ `app/data/backups/pre-free-4-systems/`): ระบบ Bulk Import (CSV BOM/TSV/XLSX หลาย sheet/วางตาราง/Presets/History), Screenshot Import (Tesseract.js `7.0.0` ออฟไลน์ 100% ภาษาไทย+อังกฤษบน Web Worker `/ocr/*`), Quick Import (Allowlist URL/ID 6–25 หลัก + Draft + รวมร่างหลายแหล่ง), Smart Calculator (สตางค์/bps แม่นยำ + ฉากจำลอง + เปรียบเทียบ + Studio), Migration `0003_free_4_systems.sql` (5 ตารางใหม่ + 14 คอลัมน์ + 13 ดัชนี), คู่มือ `docs/USER-GUIDE-FREE-TH.md` + อัปเดต `docs/MODULE-MAP.md` & `README.md`, ชุดทดสอบใหม่ `app/tests/e2e/free-4-systems.spec.ts` (T01–T18) และภาพ AFTER 5 ภาพใน `replica/after-screens/` | `npm run check` PASS (`lint` 0 errors, `tsc` 0 errors, `next build` PASS) \| `npm run test:unit` **37/37 PASS** (`domain.test.ts` 25 + `backend-security.test.ts` 12) \| `npm run test:e2e` **14/14 PASS (27.9s, 0 skipped)** (`free-4-systems.spec.ts` 11/11 ครบ T01–T18 + `pakclip.spec.ts` 3/3) \| Cloudflare Free `--dry-run`: **`9,505.84 KiB` raw / `1,978.63 KiB` (`1.93 MiB`) gzipped (`<= 3 MiB`)**, OCR 15 ไฟล์ (`46.42 MiB`) แยกเป็น static assets ใน `.open-next/assets/ocr/` (0 ไฟล์ใน Worker JS) \| `wrangler dev --local` D1 smoke: HTTP 200 `/tiktok_shop/products` + `/api/usage` (`runtimeMode: "d1"`, `freeOfflineMode: true`) \| ไม่ push GitHub ไม่ deploy ภายนอก ไม่แตะ remote D1 |
| 2026-12-23 | 10. Local Product Images (On-Device Upload/Crop) & Product/Affiliate Links | done | เพิ่ม Migration `0004_product_images.sql` (ตาราง `product_images` BLOB ส่วนตัว + คอลัมน์ `image_media_id`/`image_rights_note`), API `/api/products/images` (`POST/GET/DELETE`) และ `PATCH /api/catalog/products/[id]`, ตัวช่วย Canvas client-only `product-image-upload.ts` (ย่อ ≤ 640px / ครอปเฉพาะกรอบตัวสินค้าในแท็บรูปแคปโดยไม่บันทึกภาพทั้งหน้า), อัปเกรด `ProductThumbnail` (อนุญาตเฉพาะ `/api/products/images/...` 0 external hotlinking), ปุ่ม `"เปิดสินค้า"` / `"เปิดสินค้าต้นทาง"` / `"เปิดลิงก์ Affiliate"` + คัดลอกลิงก์ + แก้ไขลิงก์ inline ครบทุกหน้า (`Explorer`, `Compare`, `Detail`, `Saved`, `Explore`, `Quick/Screenshot Import`) พร้อมอัปเดต `docs/USER-GUIDE-FREE-TH.md` และ E2E `T19` | `npm run check` PASS (`lint` 0 errors, `tsc` 0 errors, `next build` PASS) \| `npm run test:unit` **38/38 PASS** (`domain.test.ts` 25 + `backend-security.test.ts` 13) \| `npm run test:e2e` **15/15 PASS (33.3s, 0 skipped)** (`free-4-systems.spec.ts` 12/12 ครบ T01–T19 incl. T11 0 external requests, T18 Axe WCAG AA 0 critical/serious, 360px/390px `<=2px` overflow + `pakclip.spec.ts` 3/3) \| Port 3000 listeners = 0 \| ไม่ push GitHub ไม่ deploy ภายนอก |

## Phase 2 QA Verification Summary — Free 4-Systems Upgrade (`feat/free-4-systems`)

### 1. Command Verification Results

| Command | Result | Details |
|---|---|---|
| `npm run check` (`lint && typecheck && build`) | **PASS** (exit 0) | ESLint 0 errors (2 standard React Compiler warnings on TanStack `useReactTable`/`useVirtualizer`), `tsc --noEmit` 0 errors, `next build` 32 static pages + 34 dynamic routes |
| `npm run test:unit` (Vitest unit + integration) | **PASS** (exit 0) | **2/2 files, 37/37 tests passed** (`tests/unit/domain.test.ts`: 25/25; `tests/integration/backend-security.test.ts`: 12/12) |
| `npm run test:e2e` (Playwright, isolated temp SQLite) | **PASS** (exit 0) | **14/14 tests passed (27.9s, 0 skipped)** (`tests/e2e/free-4-systems.spec.ts`: 11/11 covering T01–T18; `tests/e2e/pakclip.spec.ts`: 3/3) |
| `npx opennextjs-cloudflare build` + `npx wrangler deploy --dry-run` | **PASS** (exit 0) | Worker upload: **`9,505.84 KiB` raw / `1,978.63 KiB` (`1.93 MiB`) gzipped** (`<= 3 MiB` Free Plan cap); `.open-next/assets/ocr/` holds all 15 static OCR files (`48,670,518 B` / `46.42 MiB`), `0` OCR/WASM files in `.open-next/server-functions/` |
| Local `workerd` (`npx wrangler dev --local`) | **PASS** | `GET /api/usage` HTTP 200 (`runtimeMode: "d1"`, `freeOfflineMode: true`, `allowLiveExternalPublish: false`, `allowExternalOAuth: false`, `allowExternalApiSync: false`, `allowExternalAi: false`); `GET /tiktok_shop/products` HTTP 200 |
| Git Hygiene & Secret Scan | **PASS** | Branch `feat/free-4-systems`, `main` untouched at `61de4b4`, `app/public/ocr/` ignored in `.gitignore`, `0` secret hits, `0` temp DBs left, `0` listeners on ports `3000`/`8787` |

### 2. Bugs Found & Fixed During Phase 2 QA

1. **ESLint scanning vendored OCR WASM glue (`app/eslint.config.mjs`)**: Added `"public/ocr/**"` to `globalIgnores` -> eliminated 31 false lint errors in third-party Tesseract WASM JS files.
2. **Mobile 360px horizontal overflow (`app/src/components/products/explorer/explorer-toolbar.tsx`, `commission-calculator.tsx`)**: Fixed 72px overflow from unbounded account `<select>` pill -> `0px` overflow across `360/390/430/768/1280/1440px`.
3. **T14 `rawCsv` stale revision check bypass (`app/src/app/api/imports/commit/route.ts`)**: Changed `if (d.draftRows && d.revisionHash && d.totalChunks === 1)` to `if (d.revisionHash && d.totalChunks === 1)` so stale `revisionHash` returns HTTP `409 STALE_REVISION` for both `draftRows` and `rawCsv` commits.
4. **"นำเข้าเพิ่ม" closed modal (`app/src/components/products/product-explorer.tsx`)**: Removed `setAddModalOpen(false)` from `onCommitted` so clicking `นำเข้าเพิ่ม` stays on Step 1 while refreshing catalog.
5. **Initial `"default"` account race on `/api/catalog/resolve` (`explorer-toolbar.tsx`, `use-explorer-catalog.ts`)**: Omitted `"default"` placeholder `accountId` until connections settle.
6. **T15 stale `url-resolve-feedback` banner across account switch (`explorer-toolbar.tsx`)**: Scoped `resolveResult` to `${platform}:${accountId}` and aborted pending resolve requests on account change.
7. **T18 WCAG AA contrast on selected SKU button sub-label (`product-summary-card.tsx`)**: Removed `opacity-80` (which dropped contrast from `5.65:1` to `3.76:1`), achieving **0 critical / 0 serious** Axe WCAG 2.0 A/AA violations across Light, Dark, Modal, Detail, and Settings.

### 3. T01–T18 Verification Matrix

| Scenario | Status | Verified Behavior |
|---|---|---|
| **T01** | PASS | Upload `examples/sample-shopee-a.csv` -> 1 product, 2 SKUs (`FAN-W`, `FAN-B`), 19-digit ID `9912345678901234567`, comma title `พัดลม, พกพา`, `FAN-W` = `41.88 บาท/ออเดอร์` (base `349` × `12%`, no double discount deduction) |
| **T02** | PASS | `F=500`, `V=0` -> break-even `12 ออเดอร์`; `11` orders -> `-39.32 บาท`; `12` orders -> `2.56 บาท` |
| **T03** | PASS | `30` orders -> revenue `1,256.40 บาท`, profit `756.40 บาท`, ROI `151.28%`; target profit `1,000` -> `36 ออเดอร์` |
| **T04** | PASS | Cap `30` THB -> `30.00 บาท/ออเดอร์`, break-even `17 ออเดอร์`; `+ V=5` -> margin `25.00 บาท`, break-even `20 ออเดอร์`; save scenario + reset to source |
| **T05** | PASS | `base=0`, `rate=0`, blank, unknown cap pre-cap warning, `cap=0`, `M<0` (`-8.12`, no negative break-even), `F=0`, `totalCost=0` (`—` ROI, no `NaN`/`Infinity`); Studio reload verified `0.00 บาท` (`fixedCostSatang === 0`) and `500.49 บาท` (`fixedCostSatang === 50049`) |
| **T06** | PASS | Paired SKU math (`100×20% = 20`, `300×5% = 15`) shows range `฿15 – ฿20/ออเดอร์` (never `60`) in Explorer & Detail |
| **T07** | PASS | Same-SKU filter (`<=100 & >=10% & in-stock`) returns `0` (rejects cross-SKU mix); `<=500` finds `SKU-B` (`รุ่นตรงเงื่อนไข: SKU-B`), pre-selects `SKU-B` in Detail, saves `SKU-B` to Saved, and passes `SKU-B` to Studio |
| **T08** | PASS | Identical CSV -> `0` new, `0` updated, `2` identical (commit disabled); partial `FAN-W` update preserves `FAN-B`, blank `shop_name` keeps `ร้านตัวอย่าง`, `stock=0` updates to `หมด (0)`, price history logs `349 -> 360`, Saved stage/notes (`ready_to_shoot` / `โน้ตห้ามหาย-T08`) and Studio locked Shot 1 preserved with `studio-price-changed-notice` |
| **T09** | PASS | Real `examples/sample-multi-sheet.xlsx` (`ShopeeFeed`/`SummaryNotes`, `%`-formatted `0.12` -> `12%`, not `1200%`), TSV paste with explicit `0.12` `percent` (`0.12%`) vs `ratio` (`12%`) toggle, `9.91E+18` precision block, formula neutralization, cross-platform rejection, DEMO collision isolation & failed-row CSV export |
| **T10** | PASS | **Real local Tesseract.js OCR** on `examples/sample-ocr-b.png` (`93%` confidence, `703 ms`) + Rotate 90°, Crop, Enhance, multi-image queue (`rotated`/`blurry`/`multi`) + Cancel All without hang + Clipboard image paste |
| **T11** | PASS | **True offline fresh context** aborting all non-localhost origins -> `0` external requests, local `/ocr/worker.min.js` + `/ocr/lang/*` loaded from empty cache, `0` screenshot bytes sent to `/api/*`, manual fallback verified |
| **T12** | PASS | Sample C Shopee (`9912345678901234567` + `shopId=777777`) & TikTok (`9010000000000000001`, no `shopId`); short link (`"กรุณาวางลิงก์เต็มหรือรหัสสินค้า"` + `rel="noopener"`), wrong platform, spoofed domain, >25-digit ID, TikTok video URL all safely rejected with `0` external requests |
| **T13** | PASS | TikTok Sample C URL + real `sample-ocr-b.png` merged in same draft -> unknown-cap warning -> user confirms base `389.35` & `cap=none` -> `46.72 บาท` -> saved as `1` item; switching URL to another product ID resets risky fields |
| **T14** | PASS | Post-preview inline edit resets rights attestation & disables commit; stale `revisionHash` returns HTTP `409 STALE_REVISION`; duplicate `(batchId, chunkIndex)` returns `deduplicated: true` without duplicate rows |
| **T15** | PASS | Same external ID `9010000000000001515` isolated across Account A (`tt_creator_demo_01`) vs Account B (`tt_creator_search_only`) with zero stale banner leak, Workspace B isolated (`0` cross-tenant rows, `403` on Workspace A projects), rapid TikTok/Shopee switch clean |
| **T16** | PASS | Mock HTTP `500` on `POST /api/saved` & HTTP `422` on `POST /api/projects` preserve `#calc-fixed = 321.50` and current page, Retry succeeds, reload persists exact `321.50 บาท`; empty + legacy SQLite migrations verified idempotent |
| **T17** | PASS | **UI 10,000-row benchmark (20×500 chunks on SQLite)**: `chunkedImportMs = 3,000 ms`, `explorerLoadMs = 196 ms`, `scrollMs = 180 ms`, `searchMs = 137 ms`, virtualized DOM = **`17` rows before scroll / `25` rows after scroll (`< 50`)**; Integration benchmark: `chunkedImportMs = 2,442–2,584 ms`, `filteredSearchMs = 31 ms`, `EXPLAIN QUERY PLAN` uses `idx_products_scope_updated` + `idx_variants_product` |
| **T18** | PASS | Viewports `1440/1280/768/430/390/360px` (`<=2px` overflow), Light & Dark mode, keyboard Escape, `>=44px` touch targets, Axe WCAG 2.0 A/AA **`0` critical / `0` serious**, `0` console errors, `0` 5xx, `0` external calls, Free Mode banners, zero fake `LIVE API` badges, ZIP export pack (`PK\x03\x04`) succeeds with zero API keys |

### 4. T10 Real Offline OCR Accuracy Report (`examples/sample-ocr-b.png`)

- **Engine**: Local `tesseract.js@7.0.0` (`tha+eng`, `OEM.LSTM_ONLY`, `/ocr/worker.min.js`, `/ocr/core`, `/ocr/lang`, `gzip: true`, `workerBlobURL: false`)
- **Measured Performance**: Confidence **`93%`**, duration **`703 ms`** (zero external network calls)
- **Raw OCR Output** (honest, unedited):
  ```text
  พัดลมตั้งโต๊ะ รุ่นลมเย็น

  ราคาเดิม B599 ลด 35%

  ราคาพิเศษ B389.35

  ค่าคอมมิชชัน 12%    คะแนน 4.9    ขายแล้ว 1.2K
  ```
- **Observed Discrepancy (honest)**: Tesseract v7 rendered currency symbol `฿` as Latin `B` (`B599`, `B389.35`); `ocr-parser.ts` explicitly handles `[฿B]` alongside Thai price labels so parsed numeric fields stayed accurate while still flagging `กรุณาตรวจ` for human review.
- **Pre-Edit Parsed Fields**: `title="พัดลมตั้งโต๊ะ รุ่นลมเย็น"`, `listPrice="599"`, `promoPrice="389.35"`, `eligibleBase=""` (intentionally unconfirmed), `commissionPct="12"` (`35%` discount correctly excluded), `capPolicy="unknown"`, `rating="4.9"`, `sales="1.2K"`, `stock=""` (`1.2K` correctly excluded from stock).
- **Post-Edit Confirmed Fields**: `title="พัดลมตั้งโต๊ะ รุ่นลมเย็น"`, `eligibleBase="389.35"`, `commissionPct="12"`, `capPolicy="none"` -> live commission **`46.72 บาท / ออเดอร์`**.

### 5. Verified AFTER Screenshots (`replica/after-screens/`)

- `replica/after-screens/after-products-desktop-1440.png` (1440×900 Light — Explorer with `+ เพิ่มสินค้า`, unified search bar, clean source badges & paired commission columns)
- `replica/after-screens/after-products-desktop-dark-1440.png` (1440×900 Dark — Explorer)
- `replica/after-screens/after-products-mobile-390.png` (390×844 Light — Mobile card layout, `0px` overflow)
- `replica/after-screens/after-add-modal-tabs-1440.png` (1440×900 Light — Unified `เพิ่มสินค้า` modal with 3 tabs + live offline Thai OCR highlights & warnings)
- `replica/after-screens/after-detail-calculator-1440.png` (1440×900 Light — Detail 3 Hero Metrics + Smart Calculator + plain-Thai profit summary + SKU comparison table)

