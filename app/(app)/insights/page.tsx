"use client";

import { useApp } from "@/components/app/app-context";
import { InsightsTab } from "@/components/insights-tab";

export default function InsightsPage() {
  const { bloom, openEdit } = useApp();
  return <InsightsTab jobs={bloom.myJobs} onEdit={openEdit} />;
}
