import { APP_CONFIG } from "@/lib/config";
import { getDb } from "@/server/db/client";
import type { CapabilityName } from "@/server/providers/types";

export const MANUAL_FREE_MODE_STATUS = "manual_free_mode" as const;

export const FREE_LOCAL_ALLOWED_CAPABILITIES: readonly CapabilityName[] = [
  "catalog_search",
  "export_pack",
] as const;

export const FREE_LOCAL_BLOCKED_EXTERNAL_CAPABILITIES: readonly CapabilityName[] = [
  "showcase_read",
  "media_upload",
  "product_attach",
  "video_publish",
  "status_read",
  "performance_read",
  "ai_assist",
] as const;

export interface CapabilityCheckResult {
  allowed: boolean;
  status: string;
  mode?: string;
  reasonTh: string;
  remediationTh: string;
}

export interface ConnectionReadinessResult {
  ready: boolean;
  mode: "DEMO" | "SANDBOX" | "LIVE" | "MANUAL_IMPORT" | "MANUAL_FREE_MODE";
  status: string;
  hasStoredToken: boolean;
  livePublishAllowed: boolean;
  freeLocalMode?: boolean;
  externalApiEnabled?: boolean;
  reasonTh: string;
  remediationTh: string;
}

export interface FreeLocalModeSummary {
  mode: "manual_free_mode" | "hybrid";
  freeOfflineMode: boolean;
  allowLiveExternalPublish: boolean;
  allowExternalOAuth: boolean;
  allowExternalApiSync: boolean;
  allowExternalAi: boolean;
  allowedLocalCapabilities: CapabilityName[];
  blockedExternalCapabilities: CapabilityName[];
  badgeLabelTh: string;
  summaryTh: string;
  remediationTh: string;
}

/**
 * Returns true when PakClip runs in Zero-Cost Free Local Mode (no external OAuth/API/AI calls).
 * Reads APP_CONFIG.freeOfflineMode safely (defaults to true in this round per Spec §01).
 */
export function isFreeLocalMode(): boolean {
  const cfg = APP_CONFIG as { freeOfflineMode?: boolean };
  return cfg.freeOfflineMode ?? true;
}

export function isLiveExternalPublishAllowed(): boolean {
  return APP_CONFIG.allowLiveExternalPublish && !isFreeLocalMode();
}

export function isExternalApiSyncAllowed(): boolean {
  return !isFreeLocalMode();
}

export function isExternalAiAllowed(): boolean {
  return !isFreeLocalMode();
}

export function assertMediaUploadPolicy(mode: "DEMO" | "SANDBOX" | "LIVE"): void {
  if (mode === "LIVE" && !isLiveExternalPublishAllowed()) {
    throw new Error("LIVE_EXTERNAL_PUBLISH_DISABLED_IN_LOCAL_ROUND");
  }
}

export function assertExternalSyncPolicy(operation = "external_api"): void {
  if (isFreeLocalMode()) {
    throw new Error(`EXTERNAL_API_DISABLED_IN_FREE_LOCAL_MODE:${operation}`);
  }
}

export function getFreeLocalModeSummary(): FreeLocalModeSummary {
  const freeMode = isFreeLocalMode();
  return {
    mode: freeMode ? MANUAL_FREE_MODE_STATUS : "hybrid",
    freeOfflineMode: freeMode,
    allowLiveExternalPublish: isLiveExternalPublishAllowed(),
    allowExternalOAuth: !freeMode,
    allowExternalApiSync: isExternalApiSyncAllowed(),
    allowExternalAi: isExternalAiAllowed(),
    allowedLocalCapabilities: [...FREE_LOCAL_ALLOWED_CAPABILITIES],
    blockedExternalCapabilities: [...FREE_LOCAL_BLOCKED_EXTERNAL_CAPABILITIES],
    badgeLabelTh: freeMode ? "โหมดใช้งานฟรีบนเครื่อง (ไม่ใช้ API ภายนอก)" : "โหมดเชื่อมต่อปกติ",
    summaryTh: freeMode
      ? "พร้อมนำเข้าไฟล์ รูปแคป ลิงก์ คำนวณความคุ้มค่า และสร้างบรีฟใน Studio บนเครื่องได้ทันทีโดยไม่ต้องเชื่อมบัญชีแพลตฟอร์ม (คงข้อมูลการเชื่อมต่อเดิมไว้ไม่ลบ)"
      : "อนุญาตการเชื่อมต่อตามสิทธิ์บัญชีใน Workspace",
    remediationTh:
      "เมื่อทำสคริปต์และเตรียมคลิปเสร็จ ให้ใช้โหมดส่งออกชุดพร้อมโพสต์เอง (Manual Handoff) และแนบสินค้าในแอปปลายทางด้วยตนเอง",
  };
}

function evaluateFreeLocalCapability(capability: CapabilityName): CapabilityCheckResult {
  if (capability === "catalog_search") {
    return {
      allowed: true,
      status: MANUAL_FREE_MODE_STATUS,
      mode: "MANUAL_FREE_MODE",
      reasonTh:
        "โหมดใช้งานฟรีบนเครื่อง (Manual Free Mode) — ค้นหา นำเข้าไฟล์/รูปแคป/ลิงก์ คำนวณ และสร้างบรีฟได้โดยไม่ต้องเชื่อมบัญชีแพลตฟอร์ม",
      remediationTh: "",
    };
  }
  if (capability === "export_pack") {
    return {
      allowed: true,
      status: MANUAL_FREE_MODE_STATUS,
      mode: "MANUAL_FREE_MODE",
      reasonTh: "ส่งออกชุดสคริปต์และไฟล์พร้อมโพสต์เองบนเครื่องได้ตลอดเวลา",
      remediationTh: "",
    };
  }
  if (capability === "ai_assist") {
    return {
      allowed: false,
      status: MANUAL_FREE_MODE_STATUS,
      mode: "MANUAL_FREE_MODE",
      reasonTh:
        "โหมดใช้งานฟรีบนเครื่องปิดการส่งข้อมูลไปยัง AI ภายนอกเพื่อคุมค่าใช้จ่าย 0 บาท (ใช้เทมเพลตภาษาไทยในเครื่องแทนได้ทันที)",
      remediationTh: "ใช้ระบบสร้างบรีฟจากเทมเพลตในเครื่องของ Studio",
    };
  }
  return {
    allowed: false,
    status: MANUAL_FREE_MODE_STATUS,
    mode: "MANUAL_FREE_MODE",
    reasonTh:
      "โหมดใช้งานฟรีบนเครื่องปิดการเชื่อม OAuth, ซิงก์ตลาด และโพสต์ผ่าน API ภายนอก (คงข้อมูลการเชื่อมต่อเดิมในฐานไว้ไม่ลบ)",
    remediationTh:
      "นำเข้าข้อมูลบนเครื่อง คำนวณกำไร สร้างบรีฟใน Studio แล้วส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)",
  };
}

export async function checkConnectionCapability(
  workspaceId: string,
  connectionId: string,
  capability: CapabilityName
): Promise<CapabilityCheckResult> {
  const freeMode = isFreeLocalMode();

  // Explicit connectionless Free Local Mode (no platform developer account needed)
  if (!connectionId || connectionId === MANUAL_FREE_MODE_STATUS) {
    return evaluateFreeLocalCapability(capability);
  }

  const db = await getDb();
  const conn = await db.get<{
    status: string;
    mode: string;
    platform: string;
    account_display_name: string;
  }>(
    `SELECT status, mode, platform, account_display_name
     FROM connections
     WHERE id = ? AND workspace_id = ?`,
    connectionId,
    workspaceId
  );

  if (!conn) {
    return {
      allowed: false,
      status: "disconnected",
      reasonTh: "ไม่พบการเชื่อมต่อบัญชีนี้ใน Workspace ปัจจุบัน",
      remediationTh: freeMode
        ? "ใช้งานนำเข้าข้อมูล คำนวณ และสร้างบรีฟในโหมดฟรีบนเครื่องได้ทันทีโดยไม่ต้องเชื่อมบัญชี"
        : "ไปที่ ตั้งค่าการเชื่อมต่อ เพื่อเลือกหรือเชื่อมต่อบัญชีใหม่",
    };
  }

  // Never allow external AI sends in Free Local Mode even if env keys exist
  if (freeMode && capability === "ai_assist") {
    return evaluateFreeLocalCapability("ai_assist");
  }

  // Manual import connections run in Free Local Mode without external OAuth/API calls
  if (conn.mode === "MANUAL_IMPORT") {
    return evaluateFreeLocalCapability(capability);
  }

  // In Free Local Mode, preserve LIVE connection rows untouched in DB but block all live external API/OAuth/publish calls
  if (freeMode && conn.mode === "LIVE") {
    if (capability === "export_pack") {
      return evaluateFreeLocalCapability("export_pack");
    }
    return {
      allowed: false,
      status: MANUAL_FREE_MODE_STATUS,
      mode: "LIVE",
      reasonTh: `โหมดใช้งานฟรีบนเครื่องปิดการเชื่อม OAuth/API ภายนอกสำหรับ "${conn.account_display_name}" (คงข้อมูลบัญชีและโทเคนเดิมไว้ไม่ลบ)`,
      remediationTh:
        "ใช้งานนำเข้าไฟล์/รูปแคป/ลิงก์บนเครื่อง และส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)",
    };
  }

  if (conn.status === "revoked" || conn.status === "expired" || conn.status === "disconnected") {
    return {
      allowed: false,
      status: conn.status,
      mode: conn.mode,
      reasonTh: `บัญชี "${conn.account_display_name}" อยู่ในสถานะ ${conn.status}`,
      remediationTh: freeMode
        ? "ใช้งานโหมดฟรีบนเครื่องเพื่อนำเข้า คำนวณ และส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)"
        : "เชื่อมต่อบัญชีใหม่หรือต่ออายุสิทธิ์ในหน้า ตั้งค่าการเชื่อมต่อ",
    };
  }

  const grant = await db.get<{
    status: string;
    reason_th: string | null;
    remediation_th: string | null;
  }>(
    `SELECT status, reason_th, remediation_th
     FROM capability_grants
     WHERE connection_id = ? AND workspace_id = ? AND capability = ?`,
    connectionId,
    workspaceId,
    capability
  );

  if (!grant || grant.status !== "active") {
    return {
      allowed: false,
      status: grant?.status ?? "disconnected",
      mode: conn.mode,
      reasonTh: grant?.reason_th || `บัญชีนี้ยังไม่มีสิทธิ์ "${capability}"`,
      remediationTh:
        grant?.remediation_th ||
        "ใช้โหมดส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)",
    };
  }

  return {
    allowed: true,
    status: "active",
    mode: conn.mode,
    reasonTh: "สิทธิ์พร้อมใช้งาน",
    remediationTh: "",
  };
}

export async function checkConnectionReadiness(
  workspaceId: string,
  connectionId: string
): Promise<ConnectionReadinessResult> {
  const freeMode = isFreeLocalMode();
  const livePublishAllowed = isLiveExternalPublishAllowed();

  if (!connectionId || connectionId === MANUAL_FREE_MODE_STATUS) {
    return {
      ready: true,
      mode: "MANUAL_FREE_MODE",
      status: MANUAL_FREE_MODE_STATUS,
      hasStoredToken: false,
      livePublishAllowed: false,
      freeLocalMode: freeMode,
      externalApiEnabled: !freeMode,
      reasonTh:
        "พร้อมใช้งานโหมดฟรีบนเครื่อง (นำเข้าไฟล์/รูปแคป/ลิงก์ คำนวณความคุ้มค่า และสร้างบรีฟใน Studio ได้โดยไม่ต้องเชื่อมบัญชีแพลตฟอร์ม)",
      remediationTh: "เมื่อทำคลิปเสร็จ ให้ส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)",
    };
  }

  const db = await getDb();
  const conn = await db.get<{
    status: string;
    mode: "DEMO" | "SANDBOX" | "LIVE" | "MANUAL_IMPORT";
    account_display_name: string;
    encrypted_access_token: string | null;
  }>(
    `SELECT status, mode, account_display_name, encrypted_access_token
     FROM connections
     WHERE id = ? AND workspace_id = ?`,
    connectionId,
    workspaceId
  );

  if (!conn) {
    return {
      ready: false,
      mode: freeMode ? "MANUAL_FREE_MODE" : "DEMO",
      status: "disconnected",
      hasStoredToken: false,
      livePublishAllowed,
      freeLocalMode: freeMode,
      externalApiEnabled: !freeMode,
      reasonTh: "ไม่พบการเชื่อมต่อบัญชีนี้ใน Workspace ปัจจุบัน",
      remediationTh: freeMode
        ? "ใช้งานโหมดฟรีบนเครื่อง (manual_free_mode) ได้ทันทีโดยไม่ต้องเชื่อมบัญชี"
        : "ไปที่ ตั้งค่าการเชื่อมต่อ เพื่อเลือกหรือเชื่อมต่อบัญชีใหม่",
    };
  }

  const hasStoredToken = Boolean(conn.encrypted_access_token);

  if (conn.mode === "MANUAL_IMPORT") {
    return {
      ready: true,
      mode: "MANUAL_IMPORT",
      status: MANUAL_FREE_MODE_STATUS,
      hasStoredToken,
      livePublishAllowed: false,
      freeLocalMode: freeMode,
      externalApiEnabled: false,
      reasonTh: `บัญชีนำเข้าในเครื่อง "${conn.account_display_name}" พร้อมใช้งานในโหมดฟรีบนเครื่อง`,
      remediationTh: "ส่งออกชุดพร้อมโพสต์เอง (Manual Handoff) เมื่อพร้อมเผยแพร่",
    };
  }

  if (conn.mode === "LIVE" && (!livePublishAllowed || freeMode)) {
    return {
      ready: false,
      mode: conn.mode,
      status: freeMode ? MANUAL_FREE_MODE_STATUS : conn.status,
      hasStoredToken,
      livePublishAllowed: false,
      freeLocalMode: freeMode,
      externalApiEnabled: false,
      reasonTh: `ระบบปิดการเชื่อม OAuth/API และการโพสต์จริงภายนอก (LIVE) สำหรับ "${conn.account_display_name}" ในโหมดใช้งานฟรีบนเครื่อง (คงข้อมูลการเชื่อมต่อเดิมไว้ไม่ลบ)`,
      remediationTh:
        "ใช้งานนำเข้าบนเครื่อง คำนวณ สร้างบรีฟ และส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)",
    };
  }

  if (conn.status !== "active") {
    return {
      ready: false,
      mode: conn.mode,
      status: conn.status,
      hasStoredToken,
      livePublishAllowed,
      freeLocalMode: freeMode,
      externalApiEnabled: !freeMode,
      reasonTh: `บัญชี "${conn.account_display_name}" อยู่ในสถานะ ${conn.status}`,
      remediationTh: freeMode
        ? "ใช้งานนำเข้าบนเครื่องและโหมดส่งออกชุดโพสต์เอง (Manual Handoff)"
        : "ตรวจสอบสิทธิ์หรือเชื่อมต่อบัญชีใหม่ที่หน้า ตั้งค่าการเชื่อมต่อ",
    };
  }

  if (conn.mode === "LIVE" && !hasStoredToken) {
    return {
      ready: false,
      mode: conn.mode,
      status: conn.status,
      hasStoredToken: false,
      livePublishAllowed,
      freeLocalMode: freeMode,
      externalApiEnabled: !freeMode,
      reasonTh: `บัญชี Live "${conn.account_display_name}" ยังไม่มี OAuth Token ที่เข้ารหัสไว้`,
      remediationTh: "ดำเนินการ OAuth ผ่านหน้า ตั้งค่าการเชื่อมต่อ ก่อนใช้งานโหมด Live",
    };
  }

  return {
    ready: true,
    mode: conn.mode,
    status: conn.status,
    hasStoredToken,
    livePublishAllowed,
    freeLocalMode: freeMode,
    externalApiEnabled: !freeMode,
    reasonTh: "บัญชีและนโยบายการเชื่อมต่อพร้อมใช้งาน",
    remediationTh: "",
  };
}
