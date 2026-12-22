## Parity: 95.7 / 100

features 95.7  (9 counted, must-haves 5 of 5 done)

## By area, weakest first
- S03                           88.9  (4 features)
- S01                          100.0  (1 features)
- S02                          100.0  (4 features)

## Missing, in build order
- [should] S03: ประวัติราคาและรีวิวบน Shopee, partial  (ทดสอบผ่านบนเครื่องในโหมด Demo/CSV — รอสิทธิ์ Shopee Affiliate Open API TH สำหรับข้อมูล Live)

## Left out on purpose (not scored)
- ฐานข้อมูลจริงและแบรนด์ของเว็บตัวอย่าง: K8 แยกออกจากขอบเขตอย่างตั้งใจ ใช้ข้อมูลที่มีสิทธิ์และสร้างแบรนด์ ปักคลิป (PakClip) เอง

## Yours, not in the original (not scored)
- เลือกงานที่จะถ่ายจากงบและอุปกรณ์
- วางลิงก์หรือใช้ ID ยาวและตรวจค่าย
- อ่านไฟล์ CSV พร้อมจับคู่คอลัมน์และตรวจซ้ำ
- ตรวจ SKU และคำนวณคอมฯ หลังส่วนลดและจุดคุ้มทุน
- ย้ายงานระหว่างขั้นและแจ้งข้อมูลที่เปลี่ยน
- สร้างบรีฟจากข้อมูลที่ยืนยันแล้วและมุมเล่า 3 แบบ
- แก้เฉพาะช็อตและย้อนเวอร์ชัน
- อัปโหลดคลิปและดูเฟรมจริงแนวตั้ง
- ส่งออกสคริปต์ซับและชุดพร้อมโพสต์เอง
- โพสต์ TikTok Shop พร้อมป้ายสินค้า
- โพสต์ Shopee Video พร้อมรายการสินค้า
- แยกตรวจสถานะคลิปกับสถานะตะกร้า
- ป้องกันส่งซ้ำและตรวจงานเดิมเมื่อไม่ทราบผล
- ปฏิทินและรายงานเฉพาะคลิปที่ได้รับสิทธิ์
- ควบคุมสิทธิ์รายบัญชีและถอนการเชื่อมต่อ
- ตรวจโควตาและหยุดงานก่อนงบหมด

---

## การแยกสถานะความพร้อมตามข้อเท็จจริง (ไม่รวมสถานะจำลองเป็นผลจริง)

| หมวดสถานะ | รายการ |
|---|---|
| **ทดสอบผ่านบนเครื่อง (Local Demo / Manual CSV / Sandbox)** | ครบทั้ง 8 กลุ่มหน้าจอ (`S01`–`S08`), `/login`, 25 API Routes, คำนวณจุดคุ้มทุน FAN-W (`41.88 บาท / 12 ออเดอร์`, เพดาน 30 → `17 ออเดอร์`), สร้างบรีฟ 30 วิ 3 มุม, ล็อกช็อต & ย้อนเวอร์ชัน, อัปโหลดคลิปแบบ Chunked + SHA-256, ส่งออก `.txt/.csv/.srt/.vtt/.zip`, Manual Handoff + แยกสถานะคลิป/ตะกร้า, ป้องกันส่งซ้ำ (`idempotency_key`), Timeout → `UNKNOWN` → Reconcile, Monotonic HMAC Webhook, แยก Workspace A/B (`403`), Virtualized Table 10,000 แถว (`< 50` DOM rows), และ Cloudflare Free Cost Guard (`70%/85%`) |
| **รอสิทธิ์ (Waiting for Live Credentials / Partner Approval)** | การเชื่อมต่อ OAuth จริงและการดึง/โพสต์ข้อมูล Live บน TikTok Shop Partner Center (TH), Shopee Affiliate Open API (TH), Shopee Video Management OpenAPI (TH), และ AI Provider เสริม (เมื่อผู้ใช้ต้องการเปิด) |
| **ยืนยันจริงบนแพลตฟอร์มภายนอก (Live Verified)** | **ยังไม่มี (0 รายการ)** — ปิดการโพสต์จริงภายนอก ไม่ Push GitHub และไม่ Deploy ภายนอกในรอบนี้ตามคำสั่ง |
