# รายงานบั๊กและการแก้ไข (PakClip QA Log)

บันทึกเฉพาะบั๊กที่พบจริงระหว่างการทดสอบและตรวจสอบซ้ำหลังแก้ไขแล้ว ไม่มีบั๊กระดับ S1 หรือ S2 ค้างอยู่

## BUG-001 (S2 — แก้ไขและยืนยันแล้ว)
- **อาการ:** เมื่อ `recordUsage` ดันการใช้งานแตะ 85% (`alertLevel === "paused_85"`), ฟังก์ชันตรวจสอบ `!status.backgroundJobsPaused` ซึ่งถูกคำนวณเป็น `true` จาก `alertLevel` อยู่แล้ว ทำให้ไม่บันทึก `background_jobs_paused = 1` ลงตาราง `workspaces` ใน SQLite
- **การตรวจพบ:** `tests/integration/backend-security.test.ts` (TC-18)
- **การแก้ไข:** แก้ไข `app/src/server/db/client.ts` ให้สั่ง `UPDATE workspaces SET background_jobs_paused = 1 WHERE id = ? AND background_jobs_paused = 0` ทันทีเมื่อ `alertLevel === "paused_85"`
- **ผลยืนยัน:** ผ่าน `npm run test:unit` (14/14 passed)

## BUG-002 (S2 — แก้ไขและยืนยันแล้ว)
- **อาการ:** Axe WCAG 2.2 AA ตรวจพบ `aria-prohibited-attr` (serious) บน `<div>` ที่มี `aria-label` โดยไม่ได้ระบุ `role="img"` ใน `ProductThumbnail` และ `LazyTrendChart`
- **การตรวจพบ:** `tests/e2e/pakclip.spec.ts` (`@axe-core/playwright`)
- **การแก้ไข:** เพิ่ม `role="img"` ใน `app/src/components/source-badge.tsx` และ `app/src/components/lazy-trend-chart.tsx`
- **ผลยืนยัน:** Axe scan ผ่านด้วย 0 critical และ 0 serious violations

## BUG-003 (S3 — แก้ไขและยืนยันแล้ว)
- **อาการ:** เมื่อผู้ใช้ทดสอบวางลิงก์ผิดแพลตฟอร์มในช่องตรวจลิงก์ (`/api/catalog/resolve`) เซิร์ฟเวอร์คืน HTTP 422 ทำให้เบราว์เซอร์พิมพ์ `Failed to load resource: 422` ใน DevTools console
- **การตรวจพบ:** `tests/e2e/pakclip.spec.ts` (zero console error gate)
- **การแก้ไข:** ปรับ `app/src/app/api/catalog/resolve/route.ts` ให้คืนผลลัพธ์การตรวจแบบ structured `{ ok: false, kind, messageTh, remediationTh }` ด้วย HTTP 200 สำหรับเคสตรวจลิงก์ของฝั่งผู้ใช้
- **ผลยืนยัน:** 0 console errors ตลอดการรัน E2E ทั้ง 3 suites

## BUG-004 (S3/S4 — แก้ไขและยืนยันแล้ว)
- **อาการ:** จากการตรวจภาพหน้าจอจริง (`S02-products-desktop-light.png` ที่ 1440×900 และ `S06-publish-desktop-light.png`):
  1. ผลรวมความกว้างคอลัมน์ในตาราง S02 กว้างกว่าพื้นที่ด้านขวาของแผงกรองเล็กน้อย ทำให้ปุ่ม `สร้างบรีฟ` ถูกตัดไปอยู่ทางขวาต้องเลื่อนตาราง
  2. แคปชันยาวใน `script-generator.ts` พิมพ์คำซ้ำว่า `รุ่นรุ่นสีขาว`
- **การตรวจพบ:** การตรวจภาพหน้าจอด้วยสายตา (`read_file` บน PNG จริง)
- **การแก้ไข:** ปรับความกว้างคอลัมน์ใน `app/src/components/products/product-explorer.tsx` ให้แสดงครบทุกคอลัมน์รวมปุ่ม `สร้างบรีฟ` ภายใน 1440px และแก้คำซ้ำใน `app/src/lib/domain/script-generator.ts`
- **ผลยืนยัน:** รีบิลด์ รัน Unit + E2E ซ้ำ และตรวจภาพหน้าจอใหม่เรียบร้อย
