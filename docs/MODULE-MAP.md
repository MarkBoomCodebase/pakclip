# แผนผังโมดูล PakClip (Module Map & Developer Guide)

เอกสารคู่มือสำหรับนักพัฒนา (ไทย + อังกฤษ) อธิบายโครงสร้างโมดูลของ **ปักคลิป (PakClip)** หลังแยกโค้ดแบบ **Modular / Deep-Module Architecture** เพื่อให้แก้ฟีเจอร์, เพิ่มแพลตฟอร์ม, หรือตรวจสอบบั๊กได้อย่างรวดเร็วโดยไม่กระทบส่วนอื่น

> **กฎสถาปัตยกรรมหลัก (Architecture Guardrails)**
> 1. **Platform Isolation:** แยกพื้นที่และข้อมูลระหว่าง `tiktok_shop` และ `shopee` ทุกเลเยอร์ (URL route `/[platform]/...`, SQL `WHERE workspace_id = ? AND platform = ?`, และ Provider Adapter แยกค่าย)
> 2. **Cloudflare Workers Free + D1 Safety (฿0/เดือน):** ห้ามใช้ `node:fs` ในโค้ด runtime ฝั่งเซิร์ฟเวอร์, จำกัด `IN (...) <= 80` params, จำกัด multi-row `INSERT <= 95` params/query, ห้ามส่ง raw SQL `BEGIN`/`COMMIT` (ใช้ `db.batch()` เสมอ), และแปลง `undefined -> null` ทุกครั้งก่อน bind
> 3. **Barrel Re-exports:** ไฟล์หลัก (`adapters.ts`, `script-generator.ts`, `seed.ts`, และ `index.ts` ของแต่ละโมดูล) ทำหน้าที่เป็น public API boundary เพื่อให้ API routes และชุดทดสอบเรียกใช้ได้เสถียร

---

## 1. ตารางค้นหาด่วน: "จะแก้ฟีเจอร์นี้ต้องไปไฟล์ไหน?" (Quick-Edit Lookup)

| อยากแก้ไข / เพิ่มฟีเจอร์อะไร? | ไปที่ไฟล์หลัก (Primary Path) | ไฟล์ที่เกี่ยวข้อง (Related) |
|---|---|---|
| แถบค้นหา, วางลิงก์ TikTok/Shopee หรือเลข 19 หลัก | `app/src/components/products/explorer/explorer-toolbar.tsx` | `app/src/lib/domain/url-resolver.ts`, `app/src/app/api/catalog/resolve/route.ts` |
| ตัวกรองราคา/คอมฯ/หมวดหมู่/Preset และ Saved Search | `app/src/components/products/explorer/explorer-filters.tsx` | `app/src/server/providers/catalog-query.ts` |
| ตารางสินค้า 10,000 แถว (Virtualized) และปุ่ม 2-Click สร้างบรีฟ | `app/src/components/products/explorer/explorer-table.tsx` | `app/src/components/products/product-explorer.tsx` |
| มุมมองการ์ดสินค้า (Grid View) | `app/src/components/products/explorer/explorer-grid.tsx` | `app/src/components/products/explorer/types.ts` |
| ลิ้นชักเทียบสินค้า 2–4 รายการ (Compare Drawer) | `app/src/components/products/explorer/compare-drawer.tsx` | `app/src/components/products/compare-drawer.tsx` |
| นำเข้าไฟล์ CSV ของผู้ใช้ (`MANUAL_IMPORT`) | `app/src/components/products/csv-import-modal.tsx` | `app/src/lib/domain/csv-import.ts`, `app/src/app/api/imports/` |
| เครื่องคำนวณค่าคอมฯ สุทธิ & จุดคุ้มทุน (Break-Even) | `app/src/components/products/detail/commission-calculator.tsx` | `app/src/lib/domain/commission.ts` |
| แท็บข้อมูลเชิงลึกสินค้า + กราฟแนวโน้ม ECharts | `app/src/components/products/detail/product-intelligence-tabs.tsx` | `app/src/components/lazy-trend-chart.tsx` |
| การ์ดสรุปสินค้า & ตัวเลือก SKU หน้า Detail | `app/src/components/products/detail/product-summary-card.tsx` | `app/src/components/products/product-detail-view.tsx` |
| เทมเพลตสคริปต์ไทย 3 มุม & ตรวจคำเสี่ยง/โฆษณาเกินจริง | `app/src/lib/domain/studio/templates.ts` | `app/src/components/studio/script-editor-pane.tsx` |
| สร้าง Shot List 30s/45s/60s & เขียนใหม่เฉพาะช็อต | `app/src/lib/domain/studio/storyboard.ts` | `app/src/components/studio/storyboard-pane.tsx` |
| ตัวส่งออก `.srt`, `.vtt`, `.txt`, `.csv`, แคปชัน Hand-off | `app/src/lib/domain/studio/exporters.ts` | `app/src/components/studio/export-pack-bar.tsx`, `app/src/app/api/projects/[id]/export/route.ts` |
| อัปโหลดวิดีโอ Chunked + SHA-256 + พรีวิว 9:16 + จับภาพปก | `app/src/components/studio/media-upload-pane.tsx` | `app/src/app/api/media/` (`init`, `chunk`, `complete`, `[id]`) |
| โหมดอ่านสคริปต์หน้ากล้อง (Teleprompter) | `app/src/components/studio/teleprompter-modal.tsx` | `app/src/components/studio/studio-workspace.tsx` |
| เช็กราคา/สต๊อกสดก่อนโพสต์ (Pre-Publish Freshness) | `app/src/components/publish/freshness-verify-card.tsx` | `app/src/server/providers/catalog-query.ts`, `app/src/app/api/publications/validate/route.ts` |
| เช็กลิสต์ก่อนโพสต์ (AI/AIGC, สต๊อก, สิทธิ์ปักตะกร้า) | `app/src/components/publish/compliance-checklist.tsx` | `app/src/lib/domain/publish-engine.ts` |
| ปุ่มโพสต์ API vs ส่งออกโพสต์เอง (Manual Handoff) | `app/src/components/publish/manual-handoff-panel.tsx` | `app/src/app/api/publications/confirm/route.ts` |
| สถานะแยก คลิป vs ตะกร้า & `UNKNOWN -> Reconcile` | `app/src/components/publish/status-tracker-card.tsx` | `app/src/app/api/publications/[id]/route.ts` |
| บอร์ดสินค้าที่บันทึก / คอลเลกชัน / แจ้งเตือนราคาเปลี่ยน | `app/src/components/saved/saved-board.tsx` | `app/src/app/api/saved/route.ts` |
| ปฏิทินงานถ่ายและแจ้งเตือนเวลาไทย | `app/src/components/calendar/calendar-view.tsx` | `app/src/app/api/calendar/route.ts` |
| รายงานผลงาน, GMV, คอมฯ รออนุมัติ/ยืนยัน/คืนสินค้า | `app/src/components/results/results-view.tsx` | `app/src/app/api/results/route.ts` |
| หน้าสำรวจข้ามหมวด (Explore) | `app/src/components/explore/explore-view.tsx` | `app/src/app/api/explore/route.ts` |
| ตั้งค่าการเชื่อมต่อบัญชี & Capability Matrix | `app/src/components/settings/connections-view.tsx` | `app/src/server/providers/capability.ts`, `app/src/app/api/connections/` |
| Cloudflare Cost Guard (70%/85%) & ปุ่ม Seed 10,000 แถว | `app/src/components/settings/usage-view.tsx` | `app/src/server/db/client.ts`, `app/src/server/db/seed-benchmark.ts` |
| เชื่อมต่อ API จริงของ TikTok Shop (OAuth / Video / Cart) | `app/src/server/providers/tiktok-shop-adapter.ts` | `docs/provider-matrix.md`, `app/src/server/providers/capability.ts` |
| เชื่อมต่อ API จริงของ Shopee Affiliate / Video | `app/src/server/providers/shopee-adapter.ts` | `docs/provider-matrix.md`, `app/src/server/providers/capability.ts` |
| แก้ข้อมูล Demo Seed (30 สินค้า, บัญชี, คิวงาน, ผลลัพธ์) | `app/src/server/db/seed-fixtures.ts` | `app/src/server/db/demo-data.ts`, `app/src/server/db/seed.ts` |
| แก้ Schema ฐานข้อมูล (D1 Migrations + Local SQLite) | `app/src/server/db/migrations/` + `app/src/server/db/schema-sql.ts` | `app/src/server/db/client.ts` |
| แก้ Auth Session, Workspace Isolation, AES-256-GCM | `app/src/server/auth/session.ts` | `app/src/server/crypto.ts` |

---

## 2. รายละเอียดแต่ละโมดูล (Module Breakdown)

### 2.1 Products Module (`app/src/components/products/`)
จัดการหน้าค้นหาสินค้า (S01 Product Explorer) และหน้ารายละเอียดสินค้าพร้อมเครื่องคำนวณจุดคุ้มทุน (S02 Product Detail)
- `product-explorer.tsx` — Orchestrator ของหน้า Product Explorer (ประสาน state, API fetch, preset, URL resolve, compare)
- `explorer/types.ts` — ชนิดข้อมูลตัวกรอง, คอลัมน์, Saved Search และ view mode
- `explorer/use-explorer-catalog.ts` — Custom hook จัดการ state ตัวกรอง, URL search params, โหลดแคตตาล็อกแบบแบ่งหน้า, Saved Search และสร้างบรีฟด่วน
- `explorer/explorer-toolbar.tsx` — ช่องค้นหา, ตัวแปลงลิงก์ TikTok/Shopee & รหัส 19 หลัก, เรียงลำดับ, สลับ Table/Grid, ปุ่มนำเข้า CSV
- `explorer/explorer-filters.tsx` — ตัวกรองหมวดหมู่, ช่วงราคา/คอมฯ, แหล่งที่มา (`DEMO`/`MANUAL_IMPORT`), Preset และ Saved Searches
- `explorer/explorer-table.tsx` — ตารางความเร็วสูงด้วย TanStack Table v8 + `@tanstack/react-virtual` (รองรับ 10,000 แถว) พร้อมปุ่ม 2-Click `สร้างบรีฟ`
- `explorer/explorer-grid.tsx` — มุมมองการ์ดแบบ Responsive
- `explorer/compare-drawer.tsx` — เปรียบเทียบสินค้า 2–4 รายการแบบเคียงข้างกัน (ร่วมกับ `compare-drawer.tsx`)
- `csv-import-modal.tsx` — หน้าต่างอัปโหลด, พรีวิวข้อผิดพลาดรายแถว, และยืนยันนำเข้าไฟล์ CSV
- `product-detail-view.tsx` — Orchestrator ของหน้า Product Detail
- `detail/types.ts` — ชนิดข้อมูลรายละเอียดสินค้า, SKU, และ snapshots
- `detail/product-summary-card.tsx` — การ์ดสรุปสินค้าแบบ Sticky, เลือก SKU, ป้ายสถานะแหล่งข้อมูล/สต๊อก/ปักตะกร้า และปุ่มเริ่มสร้างบรีฟ
- `detail/commission-calculator.tsx` — เครื่องคำนวณค่าคอมฯ สุทธิ (บาท/ออเดอร์), เพดานคอมฯ (`cap_policy`), และจำนวนออเดอร์คุ้มทุนแบบเรียลไทม์
- `detail/product-intelligence-tabs.tsx` — 5 แท็บวิเคราะห์สินค้าพร้อมกราฟ ECharts แบบ lazy-load (`components/lazy-trend-chart.tsx`)
- `index.ts` — Barrel export ของโมดูล Products

### 2.2 AI Content Studio Module (`app/src/components/studio/`)
จัดการหน้าสตูดิโอบรีฟ, สคริปต์, สตอรีบอร์ด, อัปโหลดคลิป, และส่งออกไฟล์ (S04 / S05)
- `studio-workspace.tsx` — Orchestrator เชื่อมโหลดโปรเจกต์, บันทึกเวอร์ชัน, และเชื่อมต่อพาเนลย่อย
- `types.ts` — ชนิดข้อมูลโปรเจกต์, เวอร์ชันสคริปต์, สตอรีบอร์ด, และไฟล์สื่อ
- `script-editor-pane.tsx` — ตัวเลือกสคริปต์ภาษาไทย 3 มุม, แก้ Hook/Body/CTA, คำเตือนคำเสี่ยง, ประวัติเวอร์ชัน/Diff/Rollback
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
- `saved/saved-board.tsx` — บอร์ดสินค้าที่บันทึก, คอลเลกชัน, สถานะตัวอย่างสินค้า, และแจ้งเตือนราคา/คอมฯ เปลี่ยน (S03)
- `calendar/calendar-view.tsx` — ปฏิทินแผนถ่ายและโพสต์ในเขตเวลาไทย `Asia/Bangkok` (S07)
- `results/results-view.tsx` — รายงานผลงาน GMV / คอมฯ ประมาณการ / รออนุมัติ / ยืนยัน / คืนสินค้า และ ROI (S08)
- `app-shell.tsx` — โครง Layout หลัก, เมนูด้านข้าง, ตัวสลับแพลตฟอร์ม TikTok Shop / Shopee, และเมนูผู้ใช้
- `lazy-trend-chart.tsx` — กราฟแนวโน้ม ECharts โหลดแบบ Dynamic เพื่อลดขนาด Bundle
- `source-badge.tsx` — ป้ายกำกับแหล่งข้อมูล (`DEMO`, `MANUAL_IMPORT`, `LIVE`) อย่างโปร่งใส
- `theme-provider.tsx` & `ui/button.tsx` — ธีม Light/Dark และปุ่มมาตรฐาน

### 2.5 Settings & Cost Guard Module (`app/src/components/settings/`)
- `connections-view.tsx` — จัดการการเชื่อมต่อบัญชี OAuth, ดูตาราง Capability Grants รายสิทธิ์ (9 สิทธิ์), และถอนสิทธิ์/ลบสำเนาข้อมูล
- `usage-view.tsx` — แดชบอร์ด **Cloudflare Free Plan Cost Guard** (แสดง `rows_read`, `rows_written`, `api_requests`, เตือนที่ 70%, หยุดงานพื้นหลังที่ 85%) พร้อมปุ่มสร้างข้อมูลทดสอบ 10,000 แถว

### 2.6 Pure Domain Engine (`app/src/lib/`)
ตรรกะธุรกิจบริสุทธิ์ ไม่มีผลข้างเคียงฐานข้อมูล ทดสอบด้วย Vitest ได้โดยตรง:
- `lib/config.ts` — ค่าตั้งต้นระบบ, ข้อมูลแพลตฟอร์ม, โดเมนที่อนุญาต (SSRF allowlist), ขีดจำกัด Cloudflare Free Plan, และธง `allowLiveExternalPublish`
- `lib/utils.ts` — ยูทิลิตี้จัดรูปแบบและรวม class Tailwind (`cn`)
- `lib/domain/commission.ts` — คำนวณค่าคอมฯ ด้วยหน่วยสตางค์ (integer satang) และ basis points (`bps`) เพื่อกันทศนิยมคลาดเคลื่อน + คำนวณ Break-Even
- `lib/domain/url-resolver.ts` — แยกรหัสสินค้า 19 หลักและตรวจสอบโดเมน TikTok Shop / Shopee โดยไม่ดึง URL ภายนอก (SSRF-safe)
- `lib/domain/csv-import.ts` — พาร์สและตรวจความถูกต้องของ CSV นำเข้า พร้อมตรวจการปนข้ามแพลตฟอร์ม
- `lib/domain/publish-engine.ts` — กฎตรวจก่อนโพสต์, แฮช Payload อนุมัติ (`computeApprovalPayloadHash`), Idempotency Key, และประเมินสถานะตะกร้า (`VERIFIED` / `UNVERIFIED` / `MISMATCH`)
- `lib/domain/script-generator.ts` — Barrel re-export ของ Studio Domain Engine เพื่อคงความเข้ากันได้ 100%
- `lib/domain/studio/types.ts` — ชนิดข้อมูลสคริปต์, ช็อต, และคำเตือนความเสี่ยง
- `lib/domain/studio/templates.ts` — เทมเพลตสคริปต์ภาษาไทย 3 มุมเล่าเรื่อง + ตัวตรวจคำต้องห้าม/โฆษณาเกินจริง
- `lib/domain/studio/storyboard.ts` — ตัวสร้าง Shot List (30s / 45s / 60s) และตัวเขียนใหม่เฉพาะช็อต
- `lib/domain/studio/exporters.ts` — ตัวสร้างไฟล์ `.srt`, `.vtt`, `.txt`, `.csv` และแคปชันสำหรับ Manual Handoff

### 2.7 Server Providers (`app/src/server/providers/`)
ชั้นเชื่อมต่อแพลตฟอร์มแบบ Pluggable Adapter (พร้อมเสียบ Live API ในอนาคตโดยไม่แก้ Route/UI):
- `types.ts` — สัญญาอินเทอร์เฟซ (`CatalogProvider`, `MediaProvider`, `Publisher`, `PerformanceProvider`, `CapabilityName`)
- `capability.ts` — ตรวจสิทธิ์รายความสามารถ (`checkConnectionCapability`), นโยบายการโพสต์จริง (`isLiveExternalPublishAllowed`, `assertMediaUploadPolicy`), และความพร้อมของ Token (`checkConnectionReadiness`)
- `catalog-query.ts` — ค้นหาสินค้าใน D1/SQLite (`searchLocalCatalog`), โหลด SKU แบบแบ่งชุด `<= 80` พารามิเตอร์ (`loadVariantsByProductIds`), ตรวจความสดใหม่สินค้า (`verifyLocalProductFreshness`), และแปลงลิงก์/รหัส 19 หลักในขอบเขต Workspace (`resolveCatalogProductInput`)
- `tiktok-shop-adapter.ts` — `TikTokShopCreatorAdapter` (รองรับ Direct vs `chunked_large` >10 MB, Precheck, Publish, Reconcile)
- `shopee-adapter.ts` — `ShopeeVideoAndAffiliateAdapter` (รองรับ `user_id` flow, `aigc_label`, Publish, Reconcile)
- `adapters.ts` — Barrel re-export 100% ของสัญลักษณ์เดิม + factory `getPlatformAdapter(platform)`
- `index.ts` — Barrel หลักของโมดูล `providers`

### 2.8 Database / D1, Auth & Crypto Layer (`app/src/server/`)
- `db/client.ts` — ตัวเชื่อมต่อฐานข้อมูลแบบคู่ (**Cloudflare D1** บน Workers + **Node 24 `node:sqlite`** บนเครื่อง), แบ่งชุด `batch()` อัตโนมัติ, แปลง `undefined -> null`, เก็บสถิติ `recordUsage` / `getCostGuardStatus`, รัน `explainQueryPlan`, และบันทึก `writeAuditEvent`
- `db/migrations/0001_init.sql` — สคีมา 28 ตารางหลัก + ดัชนีเพิ่มความเร็วการค้นหา 10,000 แถว
- `db/migrations/0002_media_chunks.sql` — ตารางที่ 29 (`media_chunks` BLOB) สำหรับอัปโหลดไฟล์สื่อ <= 4 MB บน D1 โดยไม่ต้องเปิด R2
- `db/schema-sql.ts` — สคีมาแบบฝังในโค้ดสำหรับ auto-init SQLite ในเครื่อง (ไม่ต้องอ่านไฟล์จากดิสก์ใน runtime)
- `db/demo-data.ts` — ข้อมูล CSV จำลอง 30 สินค้า / 34 SKU ต่อแพลตฟอร์มแบบฝังในโค้ด (Zero `node:fs`)
- `db/seed.ts` — Orchestrator แบบกระชับสำหรับ `ensureSeeded()`, `resetSeedFlagForTests()`, และ re-export `seedBenchmarkRows`
- `db/seed-fixtures.ts` — ชุดข้อมูลจำลอง Workspace A/B, บัญชี, สิทธิ์ 9 รายการ, สินค้า Demo, คอลเลกชัน, ปฏิทิน, และรายงานผลงาน
- `db/seed-benchmark.ts` — ตัวสร้างข้อมูล Benchmark สูงสุด 10,000 แถวด้วย multi-row `INSERT` ไม่เกิน 95 พารามิเตอร์/คิวรี (`D1_MAX_INSERT_PARAMS = 95`)
- `auth/session.ts` — จัดการ Session ผ่าน HttpOnly Cookie (`requireAuth`) และบังคับการแยกสิทธิ์ข้าม Workspace (`assertWorkspaceOwnership` -> `403`)
- `crypto.ts` — เข้ารหัส Token ด้วย AES-256-GCM, แฮชรหัสผ่าน, ลงนาม/ตรวจลายเซ็น Webhook HMAC, และตัดข้อมูลลับก่อนลง Log (`redactForLog`)

### 2.9 App Router Pages & API Routes (`app/src/app/`)

**หน้าจอ (Pages — 12 เส้นทาง):**
- `/` → redirect ไป `/tiktok_shop/products`
- `/login` → เข้าสู่ระบบ / สลับ Workspace A & B
- `/[platform]/products` (S01), `/[platform]/products/[id]` (S02)
- `/[platform]/saved` (S03), `/[platform]/studio/[projectId]` (S04/S05), `/[platform]/publish/[projectId]` (S06)
- `/[platform]/calendar` (S07), `/[platform]/results` (S08)
- `/explore`, `/settings/connections`, `/settings/usage`

**API Route Handlers (30 เส้นทาง แบ่ง 10 กลุ่ม):**
1. **Auth (3):** `/api/auth/login`, `/api/auth/logout`, `/api/auth/session`
2. **Catalog (3):** `/api/catalog/search`, `/api/catalog/resolve`, `/api/catalog/products/[id]`
3. **CSV Imports (2):** `/api/imports/preview`, `/api/imports/commit`
4. **Workspace Views (5):** `/api/explore`, `/api/saved`, `/api/saved-searches`, `/api/calendar`, `/api/results`
5. **Studio Projects (4):** `/api/projects`, `/api/projects/[id]`, `/api/projects/[id]/briefs`, `/api/projects/[id]/export`
6. **Chunked Media (4):** `/api/media/init`, `/api/media/chunk`, `/api/media/complete`, `/api/media/[id]`
7. **Publications (3):** `/api/publications/validate`, `/api/publications/confirm`, `/api/publications/[id]`
8. **Connections (4):** `/api/connections`, `/api/connections/[provider]/start`, `/api/connections/[provider]/callback`, `/api/connections/[provider]/manage`
9. **Cost Guard & Benchmark (1):** `/api/usage`
10. **Webhooks (1):** `/api/webhooks/[provider]`

---

## 3. ผังการไหลของข้อมูล (High-Level Data Flow)

```mermaid
flowchart LR
  UI["Next.js UI Modules\n(products / studio / publish / settings)"] --> API["API Route Handlers\n(app/src/app/api/*)"]
  API --> AUTH["Auth & Workspace Guard\n(server/auth/session.ts)"]
  API --> DOM["Pure Domain Engine\n(lib/domain/*)"]
  API --> PROV["Server Providers\n(capability / catalog-query / adapters)"]
  PROV --> DB["D1 / Local SQLite Client\n(server/db/client.ts)"]
  DB --> SEED["Modular Seed Layer\n(seed.ts -> seed-fixtures + seed-benchmark)"]
```
