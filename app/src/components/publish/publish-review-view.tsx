"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { PlatformId } from "@/lib/config";
import { ComplianceChecklist } from "./compliance-checklist";
import { FreshnessVerifyCard, PublishPageHeader } from "./freshness-verify-card";
import { ManualHandoffPanel } from "./manual-handoff-panel";
import { StatusTrackerCard } from "./status-tracker-card";
import type {
  ConnectionItem,
  PublicationJobRow,
  PublishAttestationState,
  PublishFeedback,
  PublishProjectDto,
  SimulateBehavior,
  ValidationPayload,
} from "./types";

export function PublishReviewView({
  platform,
  projectId,
}: {
  platform: PlatformId;
  projectId: string;
}) {
  const [project, setProject] = useState<PublishProjectDto | null>(null);
  const [activeCaption, setActiveCaption] = useState("");
  const [anchorTitle, setAnchorTitle] = useState("");
  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [selectedConnId, setSelectedConnId] = useState("");
  const [publications, setPublications] = useState<PublicationJobRow[]>([]);
  const [validationData, setValidationData] = useState<ValidationPayload | null>(null);
  const [simulateBehavior, setSimulateBehavior] = useState<SimulateBehavior>("normal_verified");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<PublishFeedback | null>(null);
  const [attestation, setAttestation] = useState<PublishAttestationState>({
    aiAssisted: false,
    aiDisclosureConfirmed: true,
    aigcLabel: platform === "shopee" ? "no_ai_used" : "",
    productMatchConfirmed: true,
    mediaRightsConfirmed: true,
  });

  const patchAttestation = (patch: Partial<PublishAttestationState>) =>
    setAttestation((prev) => ({ ...prev, ...patch }));

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [projRes, connRes] = await Promise.all([
        fetch(`/api/projects/${encodeURIComponent(projectId)}`),
        fetch(`/api/connections?platform=${platform}`),
      ]);
      const projJson = (await projRes.json()) as {
        project: PublishProjectDto;
        publications?: PublicationJobRow[];
        versions?: Array<{ id: string; captionLong?: string; productAnchorTitle?: string }>;
      };
      const connJson = (await connRes.json()) as { connections?: ConnectionItem[] };
      if (projRes.ok) {
        setProject(projJson.project);
        setPublications(projJson.publications || []);
        const activeVer =
          projJson.versions?.find((v) => v.id === projJson.project.activeScriptVersionId) ||
          projJson.versions?.[0];
        setActiveCaption(activeVer?.captionLong || "");
        setAnchorTitle(String(projJson.project.productAnchorTitle || activeVer?.productAnchorTitle || ""));
        setAttestation((prev) => ({ ...prev, aiAssisted: Boolean(projJson.project.aiAssisted) }));
      }
      if (connRes.ok && connJson.connections && connJson.connections.length > 0) {
        setConnections(connJson.connections);
        setSelectedConnId((prev) => prev || connJson.connections![0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [platform, projectId]);

  useEffect(() => {
    const id = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const runValidate = useCallback(async () => {
    if (!selectedConnId || !project) return;
    try {
      const res = await fetch("/api/publications/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          connectionId: selectedConnId,
          productAnchorTitle: anchorTitle,
          captionFinal: activeCaption,
          ...attestation,
          aigcLabel: attestation.aigcLabel || null,
        }),
      });
      const json = (await res.json()) as ValidationPayload;
      if (res.ok) setValidationData(json);
    } catch {
      // ignore transient network errors
    }
  }, [selectedConnId, project, projectId, anchorTitle, activeCaption, attestation]);

  useEffect(() => {
    const id = window.setTimeout(() => void runValidate(), 0);
    return () => window.clearTimeout(id);
  }, [runValidate]);

  const handleConfirm = async (mode: "api_publish" | "manual_handoff") => {
    if (!selectedConnId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/publications/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          connectionId: selectedConnId,
          mode,
          productAnchorTitle: anchorTitle,
          captionFinal: activeCaption,
          expectedApprovalHash: validationData?.approvalPayloadHash,
          ...attestation,
          aigcLabel: attestation.aigcLabel || null,
          simulateBehavior: mode === "api_publish" ? simulateBehavior : undefined,
        }),
      });
      const json = (await res.json()) as { messageTh?: string };
      setFeedback({
        type: res.ok ? "ok" : "err",
        text: json.messageTh || (res.ok ? "ดำเนินการสำเร็จ" : "ไม่สามารถดำเนินการได้"),
      });
      if (res.ok) await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const postJobAction = async (jobId: string, body: Record<string, unknown>, fallbackMsg: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/publications/${encodeURIComponent(jobId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { messageTh?: string };
      setFeedback({ type: res.ok ? "ok" : "err", text: json.messageTh || fallbackMsg });
      if (res.ok) await loadAll();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  if (loading || !project) {
    return (
      <div className="mx-auto max-w-6xl p-5">
        <div className="h-96 animate-pulse rounded-xl bg-[var(--pk-surface-subtle)]" />
      </div>
    );
  }

  const snapshot = project.productSnapshot;
  const selectedConn = connections.find((c) => c.id === selectedConnId);
  const latestJob = publications[0] ?? null;

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-5 py-4 space-y-5">
      <PublishPageHeader
        platform={platform}
        projectId={projectId}
        source={project.source}
        feedback={feedback}
        onRefreshFreshness={() => void runValidate()}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-4">
          <FreshnessVerifyCard
            platform={platform}
            connections={connections}
            selectedConnId={selectedConnId}
            selectedConn={selectedConn}
            externalProductId={project.externalProductId}
            snapshot={snapshot}
            freshness={validationData?.freshness}
            anchorTitle={anchorTitle}
            activeCaption={activeCaption}
            onSelectConn={setSelectedConnId}
            onAnchorTitleChange={setAnchorTitle}
            onCaptionChange={setActiveCaption}
          />
          <ComplianceChecklist
            platform={platform}
            snapshot={snapshot}
            attestation={attestation}
            checks={validationData?.validation.checks}
            onPatchAttestation={patchAttestation}
          />
        </div>

        <div className="lg:col-span-5 space-y-4">
          <ManualHandoffPanel
            platform={platform}
            projectId={projectId}
            externalProductId={project.externalProductId}
            snapshot={snapshot}
            selectedConn={selectedConn}
            recAction={validationData?.validation.recommendedAction}
            primaryButtonLabelTh={validationData?.validation.primaryButtonLabelTh}
            anchorTitle={anchorTitle}
            activeCaption={activeCaption}
            simulateBehavior={simulateBehavior}
            busy={busy}
            onSimulateBehaviorChange={setSimulateBehavior}
            onConfirm={(mode) => void handleConfirm(mode)}
            onFeedback={setFeedback}
          />
          {latestJob && (
            <StatusTrackerCard
              latestJob={latestJob}
              busy={busy}
              onReconcile={(id) => void postJobAction(id, { action: "reconcile" }, "ตรวจสอบผลแล้ว")}
              onRecordManualUrl={(id, url) =>
                postJobAction(id, { action: "record_manual_post_url", userReportedPostUrl: url }, "บันทึกไม่สำเร็จ")
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
