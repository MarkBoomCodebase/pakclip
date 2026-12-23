"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Lock } from "lucide-react";
import type { PlatformId } from "@/lib/config";
import type { ShotItem } from "@/lib/domain/script-generator";
import {
  downloadStudioExport,
  ExportPackBar,
  StudioFallbackState,
  StudioHeaderBar,
} from "./export-pack-bar";
import { MediaUploadPane } from "./media-upload-pane";
import {
  BriefContextSidebar,
  draftFromProjectPayload,
  INITIAL_STUDIO_DRAFT,
  patchStudioProject,
  postStudioBriefAction,
  ScriptCaptionsCard,
  ScriptEditorPane,
} from "./script-editor-pane";
import { StoryboardPane } from "./storyboard-pane";
import { TeleprompterModal } from "./teleprompter-modal";
import type {
  ProjectPayload,
  ScriptVersionDto,
  ShotRewriteStyleHint,
  StudioDraftState,
  StudioExportFormat,
  StudioMobileStep,
  StudioStatusBanner,
} from "./types";

export function StudioWorkspace({ platform, projectId }: { platform: PlatformId; projectId: string }) {
  const [data, setData] = useState<ProjectPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorTh, setErrorTh] = useState<string | null>(null);
  const [mobileStep, setMobileStep] = useState<StudioMobileStep>(2);
  const [draft, setDraft] = useState<StudioDraftState>(INITIAL_STUDIO_DRAFT);
  const [saving, setSaving] = useState(false);
  const [savedLabel, setSavedLabel] = useState("บันทึกอัตโนมัติพร้อมใช้งาน");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<StudioStatusBanner | null>(null);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null);

  const latestDraftRef = useRef<StudioDraftState>(INITIAL_STUDIO_DRAFT);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadProject = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
      const json = (await res.json()) as ProjectPayload & { messageTh?: string };
      if (!res.ok) {
        setErrorTh(json.messageTh || "ไม่พบงานบรีฟนี้");
        return;
      }
      setData(json);
      const loaded = draftFromProjectPayload(json);
      latestDraftRef.current = loaded;
      setDraft(loaded);
    } catch {
      setErrorTh("ไม่สามารถโหลดข้อมูล Studio ได้");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    const id = window.setTimeout(() => void loadProject(), 0);
    return () => {
      window.clearTimeout(id);
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [loadProject]);

  const activeVersion = useMemo(
    () => data?.versions.find((v) => v.id === draft.activeVersionId) ?? data?.versions[0] ?? null,
    [data, draft.activeVersionId]
  );

  const activeMedia = useMemo(
    () =>
      data?.mediaAssets.find((m) => m.id === data.project.activeMediaAssetId) ??
      data?.mediaAssets[0] ??
      null,
    [data]
  );

  const persistEdits = useCallback(
    async (explicit?: StudioDraftState) => {
      const d = explicit ?? latestDraftRef.current;
      if (!d.activeVersionId) return;
      setSaving(true);
      try {
        const res = await patchStudioProject(projectId, {
          scriptVersionId: d.activeVersionId,
          tone: d.tone,
          durationSec: d.durationSec,
          handsOnNotes: d.handsOnNotes,
          productAnchorTitle: d.anchorTitle,
          captionShort: d.captionShort,
          captionLong: d.captionLong,
          shots: d.shots,
          evidence: d.evidence,
        });
        if (res.ok) {
          const j = (await res.json()) as { savedAt: string };
          setSavedLabel(`บันทึกแล้ว (${new Date(j.savedAt).toLocaleTimeString("th-TH")})`);
        } else {
          const err = (await res.json().catch(() => ({}))) as { messageTh?: string };
          setSavedLabel("บันทึกไม่สำเร็จ — ข้อความที่แก้ยังอยู่บนหน้าจอ");
          setStatusBanner({
            type: "warn",
            text: err.messageTh || `บันทึกบรีฟไม่สำเร็จ (HTTP ${res.status}) กรุณากดบันทึกอีกครั้ง`,
          });
        }
      } catch {
        setSavedLabel("บันทึกไม่สำเร็จ — ข้อความที่แก้ยังอยู่บนหน้าจอ");
        setStatusBanner({
          type: "warn",
          text: "ไม่สามารถเชื่อมต่อเพื่อบันทึกได้ ข้อมูลที่แก้ไขยังคงอยู่บนหน้าจอ",
        });
      } finally {
        setSaving(false);
      }
    },
    [projectId]
  );

  const patchDraft = (patch: Partial<StudioDraftState>, autosave = false) => {
    const next = { ...latestDraftRef.current, ...patch };
    latestDraftRef.current = next;
    setDraft(next);
    if (autosave) {
      setSavedLabel("กำลังรอบันทึก...");
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = setTimeout(() => void persistEdits(next), 650);
    }
  };

  const runBusy = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const updateShot = (shotId: string, patch: Partial<ShotItem>) =>
    patchDraft(
      { shots: latestDraftRef.current.shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)) },
      true
    );

  const handleSelectVersion = async (ver: ScriptVersionDto) => {
    patchDraft({
      activeVersionId: ver.id,
      anchorTitle: ver.productAnchorTitle,
      captionShort: ver.captionShort,
      captionLong: ver.captionLong,
      shots: ver.shots,
    });
    await postStudioBriefAction(projectId, { action: "rollback_version", targetVersionId: ver.id });
    setStatusBanner({
      type: "info",
      text: `สลับมาที่เวอร์ชัน v${ver.versionNumber}: ${ver.angleLabel}`,
    });
  };

  const handleRegenerateTemplate = () =>
    runBusy("regen", async () => {
      await persistEdits();
      const { durationSec, tone } = latestDraftRef.current;
      const res = await postStudioBriefAction(projectId, {
        action: "regenerate_template",
        durationSec,
        tone,
      });
      const json = (await res.json().catch(() => ({}))) as {
        versionNumber?: number;
        preservedLockedCount?: number;
        messageTh?: string;
      };
      if (res.ok) {
        await loadProject();
        setStatusBanner({
          type: "ok",
          text: `สร้างบรีฟใหม่เวอร์ชัน v${json.versionNumber} (${durationSec} วิ) ด้วย Template ภาษาไทยในเครื่องสำเร็จ — รักษาช็อตที่ล็อกไว้ ${json.preservedLockedCount ?? 0} ช็อต`,
        });
      } else {
        setStatusBanner({
          type: "warn",
          text: json.messageTh || "ไม่สามารถสร้างเวอร์ชันใหม่ได้ในขณะนี้",
        });
      }
    });

  const handleRewriteShot = (shotId: string, styleHint: ShotRewriteStyleHint) =>
    runBusy(shotId, async () => {
      await persistEdits();
      const res = await postStudioBriefAction(projectId, {
        action: "rewrite_shot",
        sourceVersionId: latestDraftRef.current.activeVersionId,
        shotId,
        styleHint,
      });
      const json = (await res.json().catch(() => ({}))) as {
        versionNumber?: number;
        messageTh?: string;
      };
      if (res.ok) {
        await loadProject();
        setStatusBanner({
          type: "ok",
          text: `เขียนใหม่เฉพาะช็อตด้วย Template ในเครื่องและบันทึกเป็นเวอร์ชัน v${json.versionNumber} แล้ว (ช็อตที่ล็อกไม่ถูกเปลี่ยน)`,
        });
      } else {
        setStatusBanner({
          type: "warn",
          text: json.messageTh || "ไม่สามารถเขียนช็อตใหม่ได้ในขณะนี้",
        });
      }
    });

  const handleExport = (format: StudioExportFormat) =>
    runBusy(`exp_${format}`, async () => {
      await persistEdits();
      const res = await downloadStudioExport({
        projectId,
        platform,
        externalProductId: data?.project.externalProductId || "brief",
        format,
        coverDataUrl,
      });
      setStatusBanner(
        res.ok
          ? { type: "ok", text: `ดาวน์โหลดไฟล์ส่งออก .${format.toUpperCase()} เรียบร้อยแล้ว` }
          : { type: "warn", text: res.messageTh }
      );
    });

  const handleAcknowledgePriceSync = async () => {
    const res = await patchStudioProject(projectId, { acknowledgePriceSync: true });
    if (res.ok) {
      await loadProject();
      setStatusBanner({
        type: "info",
        text: "รับทราบการเปลี่ยนแปลงราคา/เรตแล้ว — ช็อตที่ล็อกไว้และข้อความสคริปต์เดิมยังคงอยู่ครบ",
      });
    }
  };

  if (loading || errorTh || !data) {
    return <StudioFallbackState loading={loading} errorTh={errorTh} platform={platform} />;
  }

  const { project, versions } = data;
  const totalShotDuration = draft.shots.length > 0 ? draft.shots[draft.shots.length - 1].endSec : 0;
  const lockedCount = draft.shots.filter((s) => s.isLocked).length;

  return (
    <div className="mx-auto max-w-[1680px] px-3 sm:px-5 py-4 space-y-4">
      <StudioHeaderBar
        platform={platform}
        projectId={projectId}
        project={project}
        saving={saving}
        savedLabel={savedLabel}
        totalShotDuration={totalShotDuration}
        durationSec={draft.durationSec}
        busyAction={busyAction}
        statusBanner={statusBanner}
        mobileStep={mobileStep}
        onSaveNow={() => void persistEdits()}
        onOpenTeleprompter={() => setTeleprompterOpen(true)}
        onExport={(fmt) => void handleExport(fmt)}
        onDismissBanner={() => setStatusBanner(null)}
        onAcknowledgePriceSync={() => void handleAcknowledgePriceSync()}
        onMobileStepChange={setMobileStep}
      />

      {/* Explicit priceChangedNotice alert (Spec §07 & T08: notifies without altering locked scripts!) */}
      {project.priceChangedNotice && (
        <div
          role="alert"
          data-testid="studio-price-changed-notice"
          className="rounded-xl border border-[var(--pk-warning)]/40 bg-[var(--pk-warning-soft)] p-3.5 text-xs text-[var(--pk-warning)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">แจ้งเตือนข้อมูลสินค้าอัปเดตล่าสุด: {project.priceChangedNotice}</p>
              <p className="text-[11px] opacity-90 flex items-center gap-1">
                <Lock className="size-3 shrink-0" />
                ระบบไม่แก้ไขบทพูดหรือช็อตที่ล็อกไว้โดยอัตโนมัติ (ล็อกอยู่ {lockedCount} ช็อต) กรุณาตรวจแก้เฉพาะบรรทัดที่อ้างถึงราคาหรือโปรโมชัน
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleAcknowledgePriceSync()}
            className="rounded-lg bg-[var(--pk-surface)] px-3 py-2 font-semibold text-[var(--pk-text)] border border-[var(--pk-border)] cursor-pointer min-h-[38px]"
          >
            รับทราบและอัปเดตตัวเลขอ้างอิง
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <BriefContextSidebar
          visibleOnMobile={mobileStep === 1}
          project={project}
          productSnapshot={project.productSnapshot}
          draft={draft}
          busyAction={busyAction}
          onPatchDraft={patchDraft}
          onRegenerateTemplate={() => void handleRegenerateTemplate()}
        />

        <section
          className={`${mobileStep === 2 ? "block" : "hidden lg:block"} lg:col-span-5 space-y-4`}
        >
          <ScriptEditorPane
            versions={versions}
            activeVersionId={draft.activeVersionId}
            activeVersion={activeVersion}
            shots={draft.shots}
            onSelectVersion={(v) => void handleSelectVersion(v)}
          />
          <StoryboardPane
            shots={draft.shots}
            busyAction={busyAction}
            onUpdateShot={updateShot}
            onRewriteShot={(id, hint) => void handleRewriteShot(id, hint)}
          />
          <ScriptCaptionsCard
            platform={platform}
            activeVersion={activeVersion}
            draft={draft}
            onPatchDraft={patchDraft}
          />
        </section>

        <aside
          className={`${mobileStep === 3 || mobileStep === 4 ? "block" : "hidden lg:block"} lg:col-span-4 space-y-4`}
        >
          <MediaUploadPane
            projectId={projectId}
            projectTitle={project.title}
            activeMedia={activeMedia}
            shots={draft.shots}
            anchorTitle={draft.anchorTitle}
            captionShort={draft.captionShort}
            onMediaUploaded={loadProject}
            onCoverCaptured={setCoverDataUrl}
            onStatusBanner={setStatusBanner}
          />
          <ExportPackBar
            platform={platform}
            busyAction={busyAction}
            onExport={(fmt) => void handleExport(fmt)}
          />
        </aside>
      </div>

      {teleprompterOpen && (
        <TeleprompterModal
          projectTitle={project.title}
          shots={draft.shots}
          onClose={() => setTeleprompterOpen(false)}
        />
      )}
    </div>
  );
}
