---
title: สารบัญหลัก — PakClip LLM Wiki
domain: meta
category: index
status: active
platform: both
source: pakclip-wiki
updated: 2026-12-23
tags:
  - meta/index
  - llm-wiki
---

# สารบัญหลัก — PakClip LLM Wiki

> [!tip] วิธีใช้งานเร็ว
> - เปิดโฟลเดอร์ `pakclip-wiki` ด้วย **Obsidian** เพื่อดู [[pakclip-wiki-map.canvas|แผนภาพคลังความรู้ (Canvas)]] และ [[dashboard.base|ตารางฐานข้อมูลโน้ต (Bases)]]
> - ต้องการป้อนความรู้ใหม่ → โยนไฟล์ลง `raw/` แล้วสั่ง AI ว่า **"Ingest ไฟล์นี้เข้า wiki"** (ดูรายละเอียดใน [[AGENTS]])
> - ดูประวัติการอัปเดตทั้งหมดใน [[log]]

---

## 1. Creator Affiliate Wiki (`wiki/creator/`)

คลังความรู้สำหรับผลิตคลิป Affiliate บน TikTok Shop และ Shopee โดยไม่แต่งตัวเลขและอ้างอิงกติกาจริง:

- [[tiktok-shop-rules|กฎและข้อควรระวัง TikTok Shop Affiliate]] — สรุปเงื่อนไขป้ายตะกร้า (30 ตัวอักษร), ขั้นตอนแนบสินค้าเอง และข้อห้ามสำคัญ
- [[shopee-video-rules|กฎและข้อควรระวัง Shopee Video & Affiliate]] — สรุปกฎห้าม CTA ออกนอกแพลตฟอร์ม, ป้าย AI ประกาศ 1554 และขั้นตอนโพสต์เอง
- [[hook-formulas-3s|คลังสูตร Hook 3 วินาทีและโครงสคริปต์ 30 วิ]] — รวมโครงเปิดคลิป 3 มุมหลักที่สอดคล้องกับเทมเพลตภาษาไทยของ PakClip Studio
- [[break-even-decision-guide|คู่มือตัดสินใจความคุ้มค่าและจุดคุ้มทุนก่อนถ่าย]] — วิธีอ่านค่า `F / C / V / M / N / G / ROI` จาก Smart Calculator เพื่อเลือกสินค้าที่คุ้มเวลาถ่าย

---

## 2. PakClip Engineering Wiki (`wiki/engineering/`)

คลังความรู้ด้านสถาปัตยกรรม โมดูล ฐานข้อมูล และบทเรียนบั๊กจริงของโปรเจกต์ PakClip เพื่อช่วยให้แก้ไขงานรอบถัดไปได้เร็วและไม่ทำของเดิมพัง:

- [[architecture-overview|สถาปัตยกรรมภาพรวม PakClip (Free Offline & Cloudflare D1)]] — โครงสร้าง Next.js 16.5.3, SQLite/D1 dual layer, กฎ ฿0 และขอบเขตระบบ
- [[four-free-systems|สรุป 4 ระบบฟรี + รูปสินค้าและลิงก์ในเครื่อง]] — กลไก Bulk/XLSX, Local Offline Tesseract OCR, Quick Import, Smart Calculator และระบบรูป/ลิงก์สินค้า
- [[database-and-migrations|ฐานข้อมูล Migrations (0001–0004) และการสำรองกู้คืน]] — โครงตาราง 35 ตาราง, ข้อจำกัด D1 Free (`<=80` batch / `<=95` params) และคำสั่ง PowerShell สำรองข้อมูล
- [[bug-lessons-and-invariants|บทเรียนบั๊กจริงและกฎห้ามละเมิด (Invariants)]] — รวมบั๊กสำคัญที่เคยพบและแก้แล้ว (สตางค์ `0`/`500.49`, same-SKU `EXISTS`, `฿`→`B` ใน OCR, stale revision, WCAG AA)

---

## 3. เทมเพลตและเครื่องมือ (`templates/` & Views)

- [[creator-hook-template|เทมเพลตบันทึกสูตร Hook ใหม่]]
- [[postmortem-template|เทมเพลตถอดบทเรียนหลังโพสต์คลิป]]
- [[raw-source-note-template|เทมเพลตบันทึกแหล่งข้อมูลดิบ]]
- [[dashboard.base|Bases Dashboard — มุมมองตารางและ Kanban ทั้งหมด]]
- [[pakclip-wiki-map.canvas|Canvas Map — ผังเชื่อมโยง Raw → Creator & Engineering Wiki]]

---

## มุมมองฐานข้อมูลโน้ตทั้งหมด (Embedded Base)

![[dashboard.base#โน้ตทั้งหมด (All Wiki Notes)]]
