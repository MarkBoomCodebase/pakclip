import React from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { PublishReviewView } from "@/components/publish/publish-review-view";

export default async function PlatformPublishPage({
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
      <PublishReviewView platform={platform} projectId={projectId} />
    </AppShell>
  );
}
