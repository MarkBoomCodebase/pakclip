# สถาปัตยกรรมเริ่มต้นของปักคลิป

เป็นแบบเสนอของแอปใหม่ ต้องให้ Antigravity เขียน migrations และตัวเชื่อมตามสิทธิ์จริง อ้างอิงหัวข้อ 04–08 ใน Master Prompt

## ความสัมพันธ์ข้อมูล

- Workspace มีสมาชิกตาม role และเชื่อมได้หลาย Connection หนึ่ง Connection ผูกกับ provider, app, role, region, externalAccountId ให้ token ที่เข้ารหัสไม่ออกจาก server
- สินค้าหนึ่งตัวมีหลาย Variant เก็บ ID เป็น string ตั้งคีย์ตาม workspace, platform, account และ externalProductId ราคากับค่าคอมฯ ผูกบัญชีและเวลาที่ตรวจ ไม่เก็บ snapshot เมื่อไม่มีสิทธิ์
- Project อ้างถึงสินค้าที่เลือก มี ScriptVersion และ Shot หลายชุด MediaAsset ต้องมีเจ้าของ ประเภทสิทธิ์ ตรวจไฟล์และ checksum ก่อนใช้ เก็บไฟล์แยกจาก DB
- PublicationJob ผูก revision ของงานและไฟล์ที่อนุมัติ คนอนุมัติ วันเวลา ปลายทาง และรหัสสินค้า สร้าง unique index ป้องกันส่งซ้ำ พร้อม PublicationEvent ที่ dedup ตาม provider กับ event ID
- รายงานเก็บ metric, unit, currency, provider timezone, window, observedAt, attribution, status และ source ให้ null แตกต่างจาก 0 ทำดัชนีตาม scope และ sort key ของแต่ละหน้า
- ตั้งอายุข้อมูลและสิทธิ์รายฟิลด์สำหรับ display, retention, combine, export, AI และ publish ค่าเริ่มต้นสำหรับสิทธิ์ที่ไม่ทราบคือปิด เอกสารและการอนุมัติจริงของผู้ให้บริการเป็นข้อกำหนดสูงสุดของ connector

## API ภายในแอปที่เสนอ

| วิธีเรียก | สัญญา | ตรวจพิเศษ |
|---|---|---|
| GET /api/connections | บัญชีและ capability รายค่าย | ไม่ส่ง token ต่อ |
| POST /api/connections/{provider}/start | รับ URL อนุญาตและ state | ผูก workspace และ redirect ที่ลงทะเบียน |
| GET /api/connections/{provider}/callback | ตรวจ state แลก code และบันทึกบัญชี | ป้องกัน replay และห้ามเขียน code ลง log |
| POST /api/catalog/search | ขอบเขต ตัวกรอง cursor | scope ต่อบัญชี ยกเลิกผลเก่า |
| POST /api/catalog/resolve | URL ที่รองรับหรือ ID | แยกรหัสในระบบและตรวจซ้ำผ่าน provider |
| POST /api/imports/preview หรือ /commit | นำเข้ารายการที่มีสิทธิ์ | ตรวจคอลัมน์ หน่วย และซ้ำก่อนเขียน |
| POST /api/projects | สินค้า รุ่น และข้อมูลที่เลือก | ตรวจความเป็นเจ้าของ |
| POST /api/projects/{id}/briefs | Template หรือ AI ตามคำขอ | ตรวจหลักฐานและค่าใช้จ่าย |
| POST /api/media/init หรือ /complete | ลงทะเบียนไฟล์และตรวจผล | พื้นที่ส่วนตัว ขนาดและชนิดไฟล์ อายุ URL |
| POST /api/publications/validate | ตรวจไฟล์ สินค้า บัญชีและป้าย | เป็น read-only ต่อการโพสต์ |
| POST /api/publications/confirm | สร้างงานจาก revision ที่ผู้ใช้ยืนยัน | ตรวจซ้ำและใช้ idempotency key |
| GET /api/publications/{id} | สถานะคลิปและตะกร้าแยกกัน | หากผลไม่ชัดเจนให้ reconcile |
| POST /api/webhooks/{provider} | รับเหตุการณ์ | ตรวจลายเซ็นจาก raw body ตามคู่มือก่อนประมวลผล |
| POST /api/projects/{id}/export | เตรียมแพ็กเกจโพสต์เอง | จำกัดไฟล์และฟิลด์ที่มีสิทธิ์ |

## ลำดับการทำงาน

ใช้แอป Next.js หนึ่งตัวกับฐาน D1 และที่เก็บไฟล์ส่วนตัว แยก process งานที่ใช้เวลานานเมื่อจำเป็น งานที่รับแล้วต้องอยู่รอดหลัง restart ใช้ transactional outbox หรือ queue ที่มี lease และ unique key ทำ local ก่อน ใช้ API fixture สำหรับการส่งทดสอบโดยไม่ออกไปโพสต์จริง ตั้งการอนุญาตและการระงับการเชื่อมต่อก่อนเปิดบัญชีจริง

สำหรับ Cloudflare ตรวจขนาด bundle และความเข้ากันได้ของ OpenNext กับ workerd วัด CPU และแถวจริง หากแผนฟรีรองรับไม่ได้ ให้เสนอแยก static frontend และ Worker API พร้อมแสดงงบก่อนเปลี่ยนแผน ไม่มีการเปิดบิลอัตโนมัติ
