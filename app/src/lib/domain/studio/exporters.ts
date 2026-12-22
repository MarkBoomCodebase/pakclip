import { sanitizeCsvCellForExport } from "@/lib/domain/csv-import";
import type { BuildBriefTxtParams, ShotItem } from "./types";

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function formatSrtTime(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  const ms = Math.round((totalSeconds - Math.floor(totalSeconds)) * 1000);
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)},${String(ms).padStart(3, "0")}`;
}

function formatVttTime(totalSeconds: number): string {
  return formatSrtTime(totalSeconds).replace(",", ".");
}

export function buildSrtFromShots(shots: ShotItem[]): string {
  return shots
    .map(
      (s, i) =>
        `${i + 1}\n${formatSrtTime(s.startSec)} --> ${formatSrtTime(s.endSec)}\n${s.spokenLine.trim()}\n`
    )
    .join("\n");
}

export function buildVttFromShots(shots: ShotItem[]): string {
  const cues = shots
    .map(
      (s) =>
        `${formatVttTime(s.startSec)} --> ${formatVttTime(s.endSec)}\n${s.spokenLine.trim()}\n`
    )
    .join("\n");
  return `WEBVTT\n\n${cues}`;
}

export function buildShotListCsv(shots: ShotItem[]): string {
  const headers = [
    "shot_order",
    "start_sec",
    "end_sec",
    "spoken_line",
    "visual_direction",
    "on_screen_text",
    "proof_to_film",
    "cta_text",
    "locked",
  ];
  const lines = [headers.join(",")];
  for (const s of shots) {
    lines.push(
      [
        s.shotOrder,
        s.startSec,
        s.endSec,
        s.spokenLine,
        s.visualDirection,
        s.onScreenText,
        s.proofToFilm,
        s.ctaText,
        s.isLocked ? "yes" : "no",
      ]
        .map(sanitizeCsvCellForExport)
        .join(",")
    );
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function formatHandoffCaption(params: {
  caption: string;
  externalProductId: string;
  skuId: string;
  shopName?: string;
}): string {
  const refLine = params.shopName
    ? `รหัสสินค้า: ${params.externalProductId} | SKU: ${params.skuId} | ร้าน: ${params.shopName}`
    : `รหัสสินค้า: ${params.externalProductId} (${params.skuId})`;
  return `${params.caption.trim()}\n${refLine}`.trim();
}

export function buildBriefTxt(params: BuildBriefTxtParams): string {
  const lines = [
    `=== บรีฟคลิปปักตะกร้า • ปักคลิป (PakClip) ===`,
    `ชื่องาน: ${params.projectTitle}`,
    `แพลตฟอร์ม: ${params.platformLabel} | บัญชีปลายทาง: ${params.accountName}`,
    `รหัสสินค้า: ${params.externalProductId} | SKU: ${params.skuId} | ร้าน: ${params.shopName}`,
    `แหล่งข้อมูล: ${params.source}`,
    `ชื่อป้ายตะกร้า (แยกจากแคปชัน): ${params.anchorTitle}`,
    ``,
    `--- ตัวเลือกชื่อปก ---`,
    ...params.coverTitles.map((c, idx) => `${idx + 1}. ${c}`),
    ``,
    `--- ตารางช็อต (Shot List) ---`,
    ...params.shots.map(
      (s) =>
        `[${s.startSec}-${s.endSec} วิ] ช็อต ${s.shotOrder}${s.isLocked ? " [ล็อก]" : ""}\n` +
        `  คำพูด: ${s.spokenLine}\n` +
        `  ภาพ/มุมกล้อง: ${s.visualDirection}\n` +
        `  ข้อความบนจอ: ${s.onScreenText}\n` +
        `  หลักฐานที่ต้องถ่าย: ${s.proofToFilm}` +
        (s.ctaText ? `\n  CTA: ${s.ctaText}` : "")
    ),
    ``,
    `--- แคปชันสั้น ---`,
    params.captionShort,
    ``,
    `--- แคปชันยาว ---`,
    params.captionLong,
    `แฮชแท็ก: ${params.hashtags.join(" ")}`,
    ``,
    `--- ขั้นตอนลงคลิปและปักสินค้าด้วยตนเอง ---`,
    ...params.manualSteps.map((st, idx) => `${idx + 1}. ${st}`),
  ];
  return lines.join("\n");
}
