import { APP_CONFIG } from "@/lib/config";
import { getDb } from "@/server/db/client";
import type { CapabilityName } from "@/server/providers/types";

export interface CapabilityCheckResult {
  allowed: boolean;
  status: string;
  reasonTh: string;
  remediationTh: string;
}

export interface ConnectionReadinessResult {
  ready: boolean;
  mode: "DEMO" | "SANDBOX" | "LIVE";
  status: string;
  hasStoredToken: boolean;
  livePublishAllowed: boolean;
  reasonTh: string;
  remediationTh: string;
}

export function isLiveExternalPublishAllowed(): boolean {
  return APP_CONFIG.allowLiveExternalPublish;
}

export function assertMediaUploadPolicy(mode: "DEMO" | "SANDBOX" | "LIVE"): void {
  if (mode === "LIVE" && !APP_CONFIG.allowLiveExternalPublish) {
    throw new Error("LIVE_EXTERNAL_PUBLISH_DISABLED_IN_LOCAL_ROUND");
  }
}

export async function checkConnectionCapability(
  workspaceId: string,
  connectionId: string,
  capability: CapabilityName
): Promise<CapabilityCheckResult> {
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
      remediationTh: "ไปที่ ตั้งค่าการเชื่อมต่อ เพื่อเลือกหรือเชื่อมต่อบัญชีใหม่",
    };
  }
  if (conn.status === "revoked" || conn.status === "expired" || conn.status === "disconnected") {
    return {
      allowed: false,
      status: conn.status,
      reasonTh: `บัญชี "${conn.account_display_name}" อยู่ในสถานะ ${conn.status}`,
      remediationTh: "เชื่อมต่อบัญชีใหม่หรือต่ออายุสิทธิ์ในหน้า ตั้งค่าการเชื่อมต่อ",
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
      reasonTh: grant?.reason_th || `บัญชีนี้ยังไม่มีสิทธิ์ "${capability}"`,
      remediationTh:
        grant?.remediation_th ||
        "ขออนุมัติสิทธิ์เพิ่มใน Partner Center หรือใช้โหมดส่งออกชุดพร้อมโพสต์เอง (Manual Handoff)",
    };
  }

  return {
    allowed: true,
    status: "active",
    reasonTh: "สิทธิ์พร้อมใช้งาน",
    remediationTh: "",
  };
}

export async function checkConnectionReadiness(
  workspaceId: string,
  connectionId: string
): Promise<ConnectionReadinessResult> {
  const db = await getDb();
  const conn = await db.get<{
    status: string;
    mode: "DEMO" | "SANDBOX" | "LIVE";
    account_display_name: string;
    encrypted_access_token: string | null;
  }>(
    `SELECT status, mode, account_display_name, encrypted_access_token
     FROM connections
     WHERE id = ? AND workspace_id = ?`,
    connectionId,
    workspaceId
  );

  const livePublishAllowed = isLiveExternalPublishAllowed();
  if (!conn) {
    return {
      ready: false,
      mode: "DEMO",
      status: "disconnected",
      hasStoredToken: false,
      livePublishAllowed,
      reasonTh: "ไม่พบการเชื่อมต่อบัญชีนี้ใน Workspace ปัจจุบัน",
      remediationTh: "ไปที่ ตั้งค่าการเชื่อมต่อ เพื่อเลือกหรือเชื่อมต่อบัญชีใหม่",
    };
  }

  const hasStoredToken = Boolean(conn.encrypted_access_token);
  if (conn.mode === "LIVE" && !livePublishAllowed) {
    return {
      ready: false,
      mode: conn.mode,
      status: conn.status,
      hasStoredToken,
      livePublishAllowed,
      reasonTh: `ระบบปิดการโพสต์จริงภายนอก (LIVE) สำหรับ "${conn.account_display_name}"`,
      remediationTh: "ใช้บัญชีทดสอบ Sandbox/Demo หรือโหมดส่งออกชุดโพสต์เอง (Manual Handoff)",
    };
  }

  if (conn.status !== "active") {
    return {
      ready: false,
      mode: conn.mode,
      status: conn.status,
      hasStoredToken,
      livePublishAllowed,
      reasonTh: `บัญชี "${conn.account_display_name}" อยู่ในสถานะ ${conn.status}`,
      remediationTh: "ตรวจสอบสิทธิ์หรือเชื่อมต่อบัญชีใหม่ที่หน้า ตั้งค่าการเชื่อมต่อ",
    };
  }

  if (conn.mode === "LIVE" && !hasStoredToken) {
    return {
      ready: false,
      mode: conn.mode,
      status: conn.status,
      hasStoredToken: false,
      livePublishAllowed,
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
    reasonTh: "บัญชีและนโยบายการเชื่อมต่อพร้อมใช้งาน",
    remediationTh: "",
  };
}
