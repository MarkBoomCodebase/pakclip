import React, { Suspense } from "react";
import { ExploreView } from "@/components/explore/explore-view";

export default function ExplorePage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--pk-text-muted)]">กำลังโหลดหน้าสำรวจ...</div>}>
      <ExploreView />
    </Suspense>
  );
}
