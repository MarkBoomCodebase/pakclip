import React from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { ResultsView } from "@/components/results/results-view";

export default async function PlatformResultsPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform } = await params;
  if (!isValidPlatform(platform)) notFound();
  return (
    <AppShell platform={platform}>
      <ResultsView platform={platform} />
    </AppShell>
  );
}
