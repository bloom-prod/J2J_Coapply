"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { TodayView } from "@/components/today/today-view";

function Today() {
  // ?log=1 (from ⌘K "Log an update") focuses the copilot box.
  return <TodayView focusCopilot={useSearchParams().get("log") === "1"} />;
}

export default function TodayPage() {
  return (
    <Suspense>
      <Today />
    </Suspense>
  );
}
