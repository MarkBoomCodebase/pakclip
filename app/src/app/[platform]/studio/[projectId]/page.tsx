import React from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { StudioWorkspace } from "@/components/studio/studio-workspace";

export default async function PlatformStudioPage({
  params,
}: {
  params: Promise<{ platform: string; projectId: string }>;
}) {
  const { platform, projectId } = await params;
  if (!isValidPlatform(platform)) {
    notFound();
  }

  return (
    <AppShell platform={platform}>
      <StudioWorkspace platform={platform} projectId={projectId} />
    </AppShell>
  );
}
