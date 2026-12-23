# ปักคลิป (PakClip) — แพลตฟอร์มครีเอเตอร์ Affiliate ประเทศไทย

เว็บแอปพลิเคชันระดับ SaaS ภาษาไทยเต็มรูปแบบสำหรับครีเอเตอร์ Affiliate ในประเทศไทย ครอบคลุมตั้งแต่การค้นหาสินค้า **TikTok Shop** และ **Shopee** (แยกพื้นที่และสิทธิ์รายแพลตฟอร์มอย่างเคร่งครัด), คำนวณค่าคอมมิชชันสุทธิและจุดคุ้มทุน, สร้างบรีฟและ Shot List ภาษาไทย 3 มุมเล่าเรื่อง, อัปโหลดคลิปและพรีวิว 9:16 พร้อมแนวขอบปลอดภัย, ตรวจสอบก่อนโพสต์และส่งออกชุดพร้อมปักตะกร้า, ปฏิทินงาน, รายงานผลงาน ไปจนถึง **Cloudflare Free Plan Cost Guard**

> **สถานะปัจจุบัน (ออนไลน์บน Cloudflare Workers Free + D1 — ฿0/เดือน):**
> - **Live URL:** **`https://pakclip-app.pulse-arcade.workers.dev`** (พาเข้า `/tiktok_shop/products` อัตโนมัติ)
> - **GitHub Private Repo:** `https://github.com/MarkBoomCodebase/pakclip`
> - **Cloudflare D1:** `pakclip-db` (`e9c73cad-863e-45bc-867f-720e9e3ace35`, APAC — 29 ตารางจาก `0001_init.sql` + `0002_media_chunks.sql`)
> - **ขนาด Worker Bundle:** `1.69 MiB` gzipped (`1,726.18 KiB` / `8,267.19 KiB` uncompressed — ต่ำกว่าเพดาน Free Plan `3 MiB`)
> - ใช้งานได้ครบทุกหน้าจอด้วยข้อมูลจำลอง (**Demo — 30 สินค้า / 34 SKU ต่อค่าย**), การนำเข้า **CSV ของผู้ใช้เอง (`MANUAL_IMPORT`)**, โหมด **Sandbox Adapter**, อัปโหลดสื่อผ่าน D1 `media_chunks` BLOB (`<= 4 MB`, ไม่เปิด R2 / ไม่เปิด Billing) และชุดส่งออก **Manual Handoff (.ZIP)** โดย **`allowLiveExternalPublish = false` (ไม่เปิดการโพสต์คลิปจริงภายนอก)**

---

## PAKCLIP — Free 4-Systems Upgrade (`฿0` API Cost • Offline Local OCR)

อัปเกรดชุดใช้งานฟรีบนเครื่อง (`APP_CONFIG.freeOfflineMode = true`) ให้ครีเอเตอร์เตรียมสินค้า ค้นหา เปรียบเทียบ คำนวณความคุ้มค่า และส่งเข้า Studio เดิมได้ครบจบโดยไม่ต้องใช้ Shopee/TikTok Open API, OpenAI/Gemini API Key หรือ Cloud OCR:

- **System 01 — Bulk Import (`ไฟล์ / วางตาราง`):** รองรับ CSV (UTF-8 มี/ไม่มี BOM, คงสัญญา 19 คอลัมน์), TSV, Excel `.xlsx` หลายชีต (`fflate` บนเครื่อง ไม่รันสูตร/macro), คัดลอกวางจาก Excel/Google Sheets, Mapping Presets, ตัวเลือกหน่วยอัตราคอมฯ `0.12` (`percent` vs `ratio`), ตารางตรวจแก้ Virtualized 10,000 แถว, ประวัติการนำเข้า และประวัติราคา
- **System 02 — Screenshot Import (`รูปแคป`):** อ่าน OCR ภาษาไทย+อังกฤษ (`tha+eng`) ด้วย `tesseract.js@7.0.0` + WASM + โมเดลในเครื่อง (`/ocr/*`) ผ่าน Web Worker บนเบราว์เซอร์ **100% ออฟไลน์ ไม่ส่งรูปออกนอกเครื่อง** พร้อมคิวหลายรูป หมุน 90° ครอป ปรับความชัด ไฮไลต์ตำแหน่งคำ (`bbox`) และป้าย `"กรุณาตรวจ"`
- **System 03 — Quick Import (`ลิงก์ / กรอกเอง`):** วางรหัสสินค้า 6–25 หลัก, ลิงก์เต็ม Shopee/TikTok Shop, ข้อความแชร์ หรือหลายบรรทัดแบบออฟไลน์ (ไม่ fetch/scrape), จัดการลิงก์สั้นอย่างปลอดภัย, บันทึกร่างแยกจากคลัง และรวมข้อมูลหลายแหล่ง (ลิงก์ + รูปแคป + ตาราง) ในสินค้าเดียวกัน
- **System 04 — Smart Calculator:** 3 ตัวเลขเด่นหน้าแรก (`ราคา`, `คอมฯ/ออเดอร์`, `จุดคุ้มทุน`), แยกฐานสุทธิ vs สมมติฐาน, รองรับต้นทุน `0` และเศษสตางค์เต็มจำนวน (`satang`/`bps`), เป้า `10/30/100` ออเดอร์ + กำไรเป้าหมาย `G` + ROI, บันทึกและเทียบฉากจำลอง (`/api/scenarios`), เทียบทุก SKU และเทียบสินค้า 2–4 ชิ้น ก่อนส่งค่าเข้า Studio เดิมทันที

### คำสั่งเริ่มรันบนเครื่องแบบเร็ว (Windows PowerShell)

```powershell
Set-Location 'c:\Users\mark\Desktop\Databasket\app'
npm ci
npm run prepare:ocr   # เตรียมไฟล์ OCR ภาษาไทย+อังกฤษลง app\public\ocr\ สำหรับโหมดออฟไลน์
npm run build
npm run start         # เปิดใช้งานที่ http://127.0.0.1:3000
```

- **คู่มือการใช้งานและสำรองข้อมูลฉบับเต็ม (Windows PowerShell):** [docs/USER-GUIDE-FREE-TH.md](docs/USER-GUIDE-FREE-TH.md)
- **แผนผังโมดูลและตารางค้นหาไฟล์สำหรับนักพัฒนา:** [docs/MODULE-MAP.md](docs/MODULE-MAP.md)
- **ไฟล์ตัวอย่างพร้อมทดลองนำเข้า (`examples/`):**
  - [examples/sample-shopee-a.csv](examples/sample-shopee-a.csv) — ตาราง Shopee ตัวอย่าง A (UTF-8 BOM, 1 สินค้า 2 SKU, รหัส 19 หลัก)
  - [examples/sample-multi-sheet.xlsx](examples/sample-multi-sheet.xlsx) — Excel `.xlsx` หลายชีต (`ShopeeFeed` หัวคอลัมน์ไทย + เซลล์ `%` และ `SummaryNotes`)
  - [examples/sample-ocr-b.png](examples/sample-ocr-b.png) และชุดภาพทดสอบใน `examples/ocr-fixtures/` (`sample-ocr-b.png`, `sample-ocr-rotated.png`, `sample-ocr-blurry.png`, `sample-ocr-multi.png`)

---

## โครงสร้างโปรเจกต์

```text
Databasket/
├── app/                         # เว็บแอป Next.js 16 (App Router + TypeScript strict + Tailwind v4)
│   ├── scripts/                 # prepare-ocr-assets.mjs (เตรียม OCR ออฟไลน์) และ generate-test-fixtures.mjs
│   ├── src/
│   │   ├── app/                 # หน้าจอทั้ง 8 กลุ่ม (S01–S08), /login และ API Route Handlers 34 เส้นทาง
│   │   ├── components/          # UI Components แยกตามโมดูล (AppShell, Products/Import/Explorer/Detail, Studio, Publish, Settings)
│   │   ├── lib/                 # Pure Domain Logic (commission, url-resolver, csv-import, xlsx-parser, ocr-parser, import-draft, studio, publish) + browser/ocr-worker
│   │   └── server/              # SQLite/D1 client + migrations (0001–0003, 34 ตาราง), AES-256-GCM crypto, Session Auth, Provider Adapters
│   ├── tests/                   # Vitest (unit + integration) และ Playwright E2E + Axe Accessibility
│   ├── wrangler.jsonc           # โครง Cloudflare Workers + D1 + Observability (Free Plan ฿0, ไม่มี R2)
│   └── .env.example             # รายชื่อตัวแปรสภาพแวดล้อมเปล่า (ไม่มีความลับ)
├── docs/
│   ├── USER-GUIDE-FREE-TH.md    # คู่มือใช้งานโหมดฟรี 4 ระบบ, เตรียม OCR ออฟไลน์, สำรอง/กู้คืน SQLite (Windows PowerShell)
│   ├── MODULE-MAP.md            # แผนผังโมดูล PakClip + ตาราง "จะแก้ฟีเจอร์นี้ต้องไปไฟล์ไหน?" (ไทย + อังกฤษ)
│   ├── research/kalodata/       # ตารางการสำรวจ UX หน้าสาธารณะ (observed / proposed / unavailable)
│   └── provider-matrix.md       # ตารางสัญญา API ทางการ TikTok Shop & Shopee + สถานะสิทธิ์
├── examples/                    # ไฟล์ตัวอย่าง CSV/XLSX/ภาพ OCR สังเคราะห์ (sample-shopee-a.csv, sample-multi-sheet.xlsx, sample-ocr-b.png, ocr-fixtures/) และชุด Demo
├── licenses/                    # ใบอนุญาต MIT จากต้นทาง
└── replica/                     # recon.md, architecture.md, features.csv, parity.md, bugs.md, build-log.md, design/, clone-screens/
```

---

## โครงสร้างโมดูล (Modular Architecture)

โค้ดทั้งหมดถูกแยกเป็นโมดูลย่อยที่มีขอบเขตหน้าที่ชัดเจนและมี barrel export (`index.ts` / `adapters.ts` / `script-generator.ts` / `seed.ts`) เพื่อให้ค้นหาและแก้ไขฟีเจอร์ได้ง่ายโดยไม่กระทบส่วนอื่น ดูรายละเอียดและตาราง **"จะแก้ฟีเจอร์นี้ต้องไปไฟล์ไหน?"** ฉบับเต็มได้ที่ **[docs/MODULE-MAP.md](docs/MODULE-MAP.md)**:

- **Products UI (`app/src/components/products/`):** แยก `product-explorer.tsx` → `explorer/` (`use-explorer-catalog`, `toolbar`, `filters`, `table` 10k virtualized, `grid`, `compare-drawer`, `types`) และ `product-detail-view.tsx` → `detail/` (`product-summary-card`, `commission-calculator`, `product-intelligence-tabs`, `types`)
- **AI Content Studio & Publish UI (`app/src/components/studio/`, `app/src/components/publish/`):** แยกหน้า Studio (`script-editor-pane`, `storyboard-pane`, `media-upload-pane`, `teleprompter-modal`, `export-pack-bar`) และหน้า Publish (`freshness-verify-card`, `compliance-checklist`, `manual-handoff-panel`, `status-tracker-card`)
- **Domain Engine (`app/src/lib/domain/`):** แยกตรรกะธุรกิจบริสุทธิ์ (`commission`, `url-resolver`, `csv-import`, `publish-engine`, และ `studio/{types,templates,storyboard,exporters}`)
- **Server Providers (`app/src/server/providers/`):** แยก `capability.ts`, `catalog-query.ts` (chunked `<=80` IN params), `tiktok-shop-adapter.ts`, `shopee-adapter.ts` พร้อม barrel `adapters.ts` และ `index.ts`
- **Database / D1 & Seed (`app/src/server/db/`):** แยก `client.ts` (รองรับทั้ง Cloudflare D1 และ local `node:sqlite`), `seed.ts` (orchestrator), `seed-fixtures.ts`, และ `seed-benchmark.ts` (batched multi-row insert `<=95` params/query, Zero `node:fs`)

---

## ความต้องการของเครื่อง (Windows PowerShell)

- **Node.js 24+** (ทดสอบจริงบน `Node.js v24.12.0` พร้อม `node:sqlite` ในตัว — ไม่ต้องติดตั้ง C++ Build Tools)
- **npm 11+**
- **Python 3** (สำหรับสคริปต์ตรวจ contrast และ parity ใน `.agents/skills/`)

---

## วิธีติดตั้ง เริ่มรัน และหยุดระบบ (Windows PowerShell)

### 1. ติดตั้งแพ็กเกจและเตรียมไฟล์ OCR ออฟไลน์ (ครั้งแรก)
```powershell
Set-Location 'c:\Users\mark\Desktop\Databasket\app'
npm ci
npm run prepare:ocr
```

### 2. เริ่มรันในโหมดพัฒนา (Dev) หรือโหมด Production Preview
```powershell
# โหมดพัฒนา (Hot Reload)
Set-Location 'c:\Users\mark\Desktop\Databasket\app'
npm run dev

# หรือบิลด์และรันโหมด Production Preview (แนะนำสำหรับการทดสอบประสิทธิภาพ)
Set-Location 'c:\Users\mark\Desktop\Databasket\app'
npm run build
npx next start -H 127.0.0.1 -p 3000
```

เปิดเบราว์เซอร์ไปที่: **`http://127.0.0.1:3000`** (จะพาเข้าสู่ `/tiktok_shop/products` ทันที)

### 3. หยุดเซิร์ฟเวอร์
กด `Ctrl + C` ในหน้าต่าง PowerShell ที่รันเซิร์ฟเวอร์อยู่

### 4. รันชุดตรวจสอบและทดสอบทั้งหมด
```powershell
Set-Location 'c:\Users\mark\Desktop\Databasket\app'

# ตรวจ ESLint + TypeScript Strict + Production Build
npm run check

# รัน Unit + Integration Tests (14 กรณี ครอบคลุม TC 01–18, 10,000 แถว, Cost Guard, Workspace Isolation)
npm run test:unit

# รัน Playwright E2E + Axe Accessibility + Responsive 360–1920px (ต้องเปิดเซิร์ฟเวอร์ที่พอร์ต 3000 ก่อน)
npm run test:e2e
```

---

## บัญชีทดสอบแยก Workspace ในเครื่อง

ระบบเตรียม 2 Workspace แยกข้อมูลกันอย่างเด็ดขาด (เก็บ Session ด้วย HttpOnly Cookie):

| Workspace | อีเมล | รหัสผ่านทดสอบ | ใช้ทดสอบ |
|---|---|---|---|
| **Workspace A (บัญชีหลัก)** | `creator@pakclip.local` | `pakclip-demo-2026` | ใช้งานหลัก มีสินค้า Demo ครบทั้ง TikTok Shop และ Shopee (auto-login ค่าเริ่มต้นในเครื่อง) |
| **Workspace B (แยกสิทธิ์)** | `agency-b@pakclip.local` | `pakclip-demo-b` | ทดสอบความปลอดภัยข้าม Workspace (เปิดงาน/ไฟล์สื่อ/ส่งออกของ A จะถูกปฏิเสธ `403`) |

---

## เส้นทางหลักที่ทดสอบใช้งานได้จริงทันที (ไม่ต้องมี API Key)

1. เข้า `http://127.0.0.1:3000` → พิมพ์ค้นหา **`พัดลม`** ในหน้า Product Explorer
2. คลิก **`พัดลมพกพา`** (`9010000000000000001`) → เลือก SKU **`FAN-W`** (สีขาว)
3. ตรวจเครื่องคำนวณจุดคุ้มทุน: ราคา 399 / ฐาน 349 / คอมฯ 12% / ทุน 500 → ได้ **41.88 บาท/ออเดอร์** และ **คุ้มทุนที่ 12 ออเดอร์** (ลองเปลี่ยนเพดานเป็น 30 บาท → อัปเดตเป็น **17 ออเดอร์** ทันที)
4. กด **`สร้างบรีฟคลิป`** → เปิด **AI Content Studio** พร้อมสคริปต์ 30 วินาทีและ 3 มุมเล่าเรื่องภาษาไทย (ฟรีด้วย Template ไม่เสียค่า API)
5. ล็อกช็อตที่ 1, ทดลองกด **`เขียนใหม่เฉพาะช็อต`** ในช็อตที่ 3, ดู Version Diff/Rollback หรือเปิดโหมดอ่านหน้ากล้อง (Teleprompter)
6. อัปโหลดไฟล์วิดีโอจริง (รองรับ Chunked Resume & >10 MB + ตรวจ SHA-256), พรีวิวแนวตั้ง 9:16 พร้อมแนวขอบปลอดภัย, จับภาพปก `.jpg`
7. กด **`ตรวจและลงคลิป`** → เลือกบัญชีปลายทาง (ทดลองสลับระหว่างบัญชี `ค้นหาอย่างเดียว` เพื่อได้ปุ่ม **`ส่งไปลงเอง (MANUAL_HANDOFF)`** หรือบัญชี `Demo Sandbox` เพื่อทดสอบ `Timeout → UNKNOWN → Reconcile → PUBLISHED + VERIFIED`)
8. กด **`ดาวน์โหลดชุด ZIP`** เพื่อรับไฟล์คลิปจริง + บรีฟ `.txt` + Shot List `.csv` + ซับ `.srt`/`.vtt` + การ์ดข้อมูลสินค้า + ขั้นตอนปักตะกร้าแยกตามแพลตฟอร์ม

---

## งบประมาณและการควบคุมต้นทุน (Cloudflare Free Plan — ฿0/เดือน)

- **ระบบออนไลน์ปัจจุบัน (Cloudflare Free Plan — ฿0/เดือน, ไม่เปิด Billing, ไม่เปิด R2):**
  - **Live URL:** `https://pakclip-app.pulse-arcade.workers.dev` (Worker `pakclip-app`, `@opennextjs/cloudflare@1.21.2`, `compatibility_date: 2026-12-17`)
  - **Worker Bundle:** `8,267.19 KiB` uncompressed / **`1,726.18 KiB` (`1.69 MiB`) gzipped** (ผ่านเพดาน Free Plan `<= 3 MiB` compressed)
  - **D1 Database:** `pakclip-db` (`e9c73cad-863e-45bc-867f-720e9e3ace35`, APAC — 29 ตาราง, Auto-seed 30 สินค้า / 34 SKU ต่อค่าย, เก็บไฟล์สื่อผ่านตาราง `media_chunks` BLOB `<= 4 MB` โดยไม่ต้องเปิด R2)
  - **Observability & Secrets:** เปิด Workers Logs + Traces ใน `wrangler.jsonc` และตั้งค่าความลับ `PAKCLIP_SESSION_SECRET` / `PAKCLIP_ENCRYPTION_KEY` แบบเข้ารหัสผ่าน `wrangler secret put` (ไม่มีความลับในโค้ดหรือไฟล์ตั้งค่า)
  - **ขีดจำกัด Free Plan:** Workers Free `100,000 req/day`, CPU `10 ms/req`, RAM `128 MB`; D1 Free `5,000,000 rows_read/day`, `100,000 rows_written/day`, `500 MB/DB`
  - **ความปลอดภัย:** `allowLiveExternalPublish = false` (ไม่โพสต์คลิปจริงภายนอก)
- **การรันในเครื่อง (Local SQLite — ฿0):** รองรับ `node:sqlite` อัตโนมัติผ่าน `npm run dev` หรือ `npm run build` + `npm run start` (`runtimeMode: "sqlite"`) และทดสอบบน Cloudflare `workerd` ในเครื่องผ่าน `npx opennextjs-cloudflare build` + `npx wrangler dev` (`runtimeMode: "d1"`)
- **Cost Guard ในแอป (`/settings/usage`):**
  - วัด `rows_read` / `rows_written` / `api_requests` จริงรายวันตามเวลาไทย (`runtimeMode: "d1"` บน Cloudflare / `"sqlite"` ในเครื่อง)
  - แจ้งเตือนที่ **70%** และหยุดงานพื้นหลังที่ไม่จำเป็นอัตโนมัติที่ **85%** (โดยยังเปิดทางให้ถอนสิทธิ์เชื่อมต่อและลบสำเนาข้อมูลได้เสมอ)
  - ตรวจสอบ `EXPLAIN QUERY PLAN` บนทุกการค้นหาหลัก และใช้ Virtualized Table สำหรับข้อมูล 10,000 แถว

---

## รายการ API Key และสิทธิ์ที่ยังจำเป็นต้องขอเพื่อเปิดโหมด Live

ดูรายละเอียด Endpoint, Scope และเอกสารทางการฉบับเต็มใน [docs/provider-matrix.md](docs/provider-matrix.md):

1. **TikTok Shop ประเทศไทย (Partner Center — Creator Affiliate & Shoppable Video)**
   - ตัวแปรใน `.env.local`: `TIKTOK_SHOP_APP_KEY`, `TIKTOK_SHOP_APP_SECRET`, `TIKTOK_SHOP_REDIRECT_URI`, `TIKTOK_SHOP_WEBHOOK_SECRET`
   - สิทธิ์ที่ต้องขออนุมัติ: Whitelist Creator API ผ่าน Partner Manager, OAuth scopes `creator.affiliate_collaboration.read` (ค้นหา/โชว์เคส) และ `creator.video.write` (อัปโหลด/Precheck/โพสต์ Shoppable Video) — แยกขาดจาก Seller token
2. **Shopee Affiliate ประเทศไทย (KOL Open API)**
   - ตัวแปรใน `.env.local`: `SHOPEE_AFFILIATE_APP_ID`, `SHOPEE_AFFILIATE_SECRET`
   - สิทธิ์: เข้าถึง `productOfferV2` ของตลาดไทย หรือ Product Feed URL ที่พาร์ทเนอร์มีสิทธิ์ใช้
3. **Shopee Video Management OpenAPI (ประเทศไทย)**
   - ตัวแปรใน `.env.local`: `SHOPEE_VIDEO_PARTNER_ID`, `SHOPEE_VIDEO_PARTNER_KEY`, `SHOPEE_VIDEO_REDIRECT_URI`, `SHOPEE_VIDEO_WEBHOOK_SECRET`
   - สิทธิ์: แอปประเภท **Shopee Video Management**, `auth_type=user` ลงนามด้วย `user_id` (ห้ามใช้ `shop_id`), การยินยอมข้อกำหนดโดยเจ้าของบัญชีครีเอเตอร์ และการรองรับ `aigc_label` ตามประกาศ 1554
4. **AI Provider เสริม (ไม่บังคับ):** `PAKCLIP_AI_PROVIDER` + `OPENAI_API_KEY` หรือ `GEMINI_API_KEY` (ค่าเริ่มต้นปิดไว้เพื่อไม่ให้ส่งข้อมูลออกโดยพลการ)
5. **Cloudflare R2 (เมื่อขึ้น Production):** `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
