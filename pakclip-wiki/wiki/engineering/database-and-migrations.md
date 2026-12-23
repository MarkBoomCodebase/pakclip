---
title: ฐานข้อมูล Migrations (0001–0004) และการสำรองกู้คืน
domain: engineering
category: database
status: active
platform: system
source: "app/src/server/db/client.ts & app/src/server/db/migrations/"
updated: 2026-12-23
tags:
  - engineering/database
  - sqlite
  - cloudflare-d1
aliases:
  - Database Migrations
---

# ฐานข้อมูล Migrations (0001–0004) และการสำรองกู้คืน

PakClip ใช้ **Dual-Driver `DbHandle`** (`app/src/server/db/client.ts`) ที่เลือกฐานข้อมูลอัตโนมัติตามสภาพแวดล้อม:
- **Local (`next start` / `next dev` / Vitest / Playwright)**: ใช้ `node:sqlite` (`app/data/pakclip.sqlite` หรือ `PAKCLIP_LOCAL_DB_PATH`) พร้อม auto-upgrade idempotent
- **Cloudflare Workers (`workerd`)**: ใช้ Cloudflare D1 (`pakclip-db`) ผ่าน sync `getCloudflareContext()`

---

## รายการ Migrations ทั้งหมด (`app/src/server/db/migrations/`)

| ลำดับ | ไฟล์ | สิ่งที่เพิ่ม / เปลี่ยนแปลง |
|---|---|---|
| `0001` | `0001_init.sql` | โครงฐานหลัก 28 ตาราง (workspaces, users, connections, products, variants, collection_items, creative_projects, media_assets, publications, usage_counters, audit_events) |
| `0002` | `0002_media_chunks.sql` | ตาราง `media_chunks` เก็บ binary BLOB ของคลิปทดสอบบน D1 Free เมื่อยังไม่เปิด R2 (`<= 4 MB`) |
| `0003` | `0003_free_4_systems.sql` | เพิ่ม 5 ตาราง (`import_batches`, `import_drafts`, `import_mapping_presets`, `product_price_history`, `calculator_scenarios`), 14 คอลัมน์ใหม่ (`fixed_cost_satang`, `import_method`, `source_url`, `affiliate_url`, `provenance_json` ฯลฯ) และ 13 ดัชนี |
| `0004` | `0004_product_images.sql` | ตาราง `product_images` (BLOB รูปสินค้าในเครื่องแยกสิทธิ์ Workspace) และคอลัมน์ `products.image_media_id`, `products.image_rights_note` |

> [!warning] กฎเหล็กของ Cloudflare D1 ที่ต้องยึดตลอด
> - ห้ามใช้คำสั่ง SQL `BEGIN TRANSACTION` / `COMMIT` / `ROLLBACK` บน D1 — ใช้ `runInTransaction(db, statements)` ซึ่งแบ่ง `<= 80` statements/batch บน D1 และใช้ `BEGIN IMMEDIATE / COMMIT` บน SQLite
> - จำกัด bound parameters **`<= 95` พารามิเตอร์ต่อ 1 คำสั่ง SQL** (chunk `IN (...)` ที่ `<= 75–80` เสมอ)
> - ห้ามส่ง `undefined` เป็น parameter (แปลงเป็น `null`)
> - ห้ามใช้ `INSERT OR REPLACE` กับ `products`/`variants` เพราะจะไป trigger FK cascade ลบงานใน `collection_items` และ `creative_projects`

---

## คำสั่งสำรองและกู้คืนบน Windows PowerShell

```powershell
# สำรองไฟล์ SQLite (ควรหยุดเซิร์ฟเวอร์ก่อนคัดลอกเพื่อให้ไฟล์ WAL สมบูรณ์)
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupDir = "c:\Users\mark\Desktop\Databasket\app\data\backups\manual-$stamp"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
Copy-Item "c:\Users\mark\Desktop\Databasket\app\data\pakclip.sqlite*" $backupDir -Force
```

- สามารถกดดาวน์โหลด **JSON Backup เฉพาะ Workspace** (ปลอดข้อมูลลับ) ได้จากหน้า `/settings/usage` ตลอดเวลา
- ทดสอบ migration บน D1 จำลองในเครื่องเท่านั้น: `npx wrangler d1 migrations apply pakclip-db --local` (ห้ามรัน `--remote` โดยไม่มีคำสั่ง!)

## เชื่อมโยงที่เกี่ยวข้อง

- [[architecture-overview|สถาปัตยกรรมภาพรวม]]
- [[bug-lessons-and-invariants|บทเรียน O(N²) Query Planner และกฎป้องกันข้อมูลเสีย]]
