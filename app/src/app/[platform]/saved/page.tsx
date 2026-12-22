import React from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { SavedBoard } from "@/components/saved/saved-board";

export default async function PlatformSavedPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform } = await params;
  if (!isValidPlatform(platform)) notFound();
  return (
    <AppShell platform={platform}>
      <SavedBoard platform={platform} />
    </AppShell>
  );
}
