import React from "react";
import { notFound } from "next/navigation";
import { isValidPlatform } from "@/lib/config";
import { AppShell } from "@/components/app-shell";
import { CalendarView } from "@/components/calendar/calendar-view";

export default async function PlatformCalendarPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform } = await params;
  if (!isValidPlatform(platform)) notFound();
  return (
    <AppShell platform={platform}>
      <CalendarView platform={platform} />
    </AppShell>
  );
}
