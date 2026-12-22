"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
        }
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
    setStatusBanner({ type: "info", text: `สลับมาที่เวอร์ชัน v${ver.versionNumber}: ${ver.angleLabel}` });
  };

  const handleRegenerateTemplate = () =>
    runBusy("regen", async () => {
      await persistEdits();
      const { durationSec, tone } = latestDraftRef.current;
      const res = await postStudioBriefAction(projectId, { action: "regenerate_template", durationSec, tone });
      const json = (await res.json()) as { versionNumber?: number; preservedLockedCount?: number };
      if (res.ok) {
        await loadProject();
        setStatusBanner({
          type: "ok",
          text: `สร้างบรีฟใหม่เวอร์ชัน v${json.versionNumber} (${durationSec} วิ) สำเร็จ — รักษาช็อตที่ล็อกไว้ ${json.preservedLockedCount} ช็อต`,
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
      const json = (await res.json()) as { versionNumber?: number };
      if (res.ok) {
        await loadProject();
        setStatusBanner({
          type: "ok",
          text: `เขียนใหม่เฉพาะช็อตและบันทึกเป็นเวอร์ชัน v${json.versionNumber} แล้ว (ช็อตที่ล็อกไม่ถูกเปลี่ยน)`,
        });
      }
    });

  const handleTryExternalAi = () =>
    runBusy("ai", async () => {
      const res = await postStudioBriefAction(projectId, { action: "ai_assist_request" });
      const json = (await res.json()) as { messageTh?: string };
      setStatusBanner({ type: res.ok ? "ok" : "warn", text: json.messageTh || "ตรวจสอบสิทธิ์ AI แล้ว" });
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

  if (loading || errorTh || !data) {
    return <StudioFallbackState loading={loading} errorTh={errorTh} platform={platform} />;
  }

  const { project, versions } = data;
  const totalShotDuration = draft.shots.length > 0 ? draft.shots[draft.shots.length - 1].endSec : 0;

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
        onAcknowledgePriceSync={async () => { await patchStudioProject(projectId, { acknowledgePriceSync: true }); await loadProject(); }}
        onMobileStepChange={setMobileStep}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <BriefContextSidebar
          visibleOnMobile={mobileStep === 1}
          productSnapshot={project.productSnapshot}
          draft={draft}
          busyAction={busyAction}
          onPatchDraft={patchDraft}
          onRegenerateTemplate={() => void handleRegenerateTemplate()}
          onTryExternalAi={() => void handleTryExternalAi()}
        />

        <section className={`${mobileStep === 2 ? "block" : "hidden lg:block"} lg:col-span-5 space-y-4`}>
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
          <ScriptCaptionsCard platform={platform} activeVersion={activeVersion} draft={draft} onPatchDraft={patchDraft} />
        </section>

        <aside className={`${mobileStep === 3 || mobileStep === 4 ? "block" : "hidden lg:block"} lg:col-span-4 space-y-4`}>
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
          <ExportPackBar platform={platform} busyAction={busyAction} onExport={(fmt) => void handleExport(fmt)} />
        </aside>
      </div>

      {teleprompterOpen && (
        <TeleprompterModal projectTitle={project.title} shots={draft.shots} onClose={() => setTeleprompterOpen(false)} />
      )}
    </div>
  );
}
