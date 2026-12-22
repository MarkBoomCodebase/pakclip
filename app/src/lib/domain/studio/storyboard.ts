import type {
  GeneratedAngleBrief,
  ScriptDurationSec,
  ShotItem,
  ShotRewriteStyleHint,
  ShotTemplateDraft,
} from "./types";

/**
 * Returns contiguous [startSec, endSec] time windows matching the target clip duration (15s/30s/45s/60s).
 */
export function getShotTimeWindows(durationSec: ScriptDurationSec): Array<[number, number]> {
  if (durationSec === 15) {
    return [
      [0, 3],
      [3, 7],
      [7, 12],
      [12, 15],
    ];
  }
  if (durationSec === 30) {
    return [
      [0, 3],
      [3, 8],
      [8, 14],
      [14, 21],
      [21, 26],
      [26, 30],
    ];
  }
  if (durationSec === 45) {
    return [
      [0, 3],
      [3, 10],
      [10, 20],
      [20, 31],
      [31, 39],
      [39, 45],
    ];
  }
  return [
    [0, 3],
    [3, 12],
    [12, 24],
    [24, 38],
    [38, 50],
    [50, 60],
  ];
}

/**
 * Maps shot draft templates onto contiguous timing windows for a given script angle.
 */
export function buildShotsFromTemplates(
  angleKey: GeneratedAngleBrief["angleKey"],
  durationSec: ScriptDurationSec,
  templates: ShotTemplateDraft[],
  evidenceIds: string[]
): ShotItem[] {
  const windows = getShotTimeWindows(durationSec);
  return windows.map(([startSec, endSec], idx) => {
    const tpl = templates[Math.min(idx, templates.length - 1)];
    return {
      id: `${angleKey}-shot-${idx + 1}`,
      shotOrder: idx + 1,
      startSec,
      endSec,
      spokenLine: tpl.spoken,
      visualDirection: tpl.visual,
      onScreenText: tpl.onScreen,
      proofToFilm: tpl.proof,
      ctaText: tpl.cta ?? "",
      evidenceIds,
      isLocked: false,
      priceFlagged: false,
    };
  });
}

export function buildVoiceoverText(shots: ShotItem[]): string {
  return shots.map((s) => `[${s.startSec}-${s.endSec}s] ${s.spokenLine}`).join("\n");
}

/**
 * Rewrites a single unlocked shot according to the requested style hint.
 * Locked shots are returned unchanged.
 */
export function rewriteSingleShot(
  shot: ShotItem,
  productTitle: string,
  variantName: string,
  styleHint: ShotRewriteStyleHint
): ShotItem {
  if (shot.isLocked) {
    return shot;
  }
  const secLen = Math.max(1, shot.endSec - shot.startSec);
  if (styleHint === "shorter") {
    const concise =
      shot.shotOrder === 1
        ? `ลอง${productTitle}ให้ดูใน ${secLen} วิ เห็นผลชัดไหม`
        : `${shot.onScreenText || productTitle} — ดูความต่างในเฟรมนี้ได้เลย`;
    return { ...shot, spokenLine: concise };
  }
  if (styleHint === "clearer_proof") {
    return {
      ...shot,
      spokenLine: `ดูระยะใกล้ของ${productTitle} (${variantName}) แบบไม่ตัดช็อต จะเห็นรายละเอียดชัดเจน`,
      proofToFilm: `${shot.proofToFilm} (เพิ่มภาพโคลสอัปยืนยันด้วยตา)`,
    };
  }
  return {
    ...shot,
    spokenLine:
      shot.shotOrder === 1
        ? `ของชิ้นนี้คุ้มที่ลองไหม? มาดู${productTitle}ทดสอบสดในช็อตเดียว`
        : `จุดสำคัญของช็อตนี้คือให้เห็น${productTitle}ใช้งานจริงแบบตรงไปตรงมา`,
  };
}
