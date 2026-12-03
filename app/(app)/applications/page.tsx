"use client";

import { Suspense } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/app-context";
import { TrackerTab } from "@/components/tracker-tab";
import type { Job } from "@/lib/types";

function Applications() {
  const { bloom, openAdd, openEdit, openImport, openDetail } = useApp();
  const onMove = (job: Job, status: string) => {
    const prev = job.status;
    void bloom.updateJob(job.id, { status }, { silent: true });
    toast(`${job.company}: ${prev} → ${status}`, {
      action: { label: "Undo", onClick: () => void bloom.updateJob(job.id, { status: prev }, { silent: true }) },
    });
  };
  const onBulkStatus = (jobs: Job[], status: string) => {
    const changed = jobs.filter((j) => j.status !== status);
    if (changed.length === 0) return;
    const prev = changed.map((j) => ({ id: j.id, status: j.status }));
    const fail = (e: Error) => toast.error(`Couldn't update — ${e.message}`);
    bloom
      .bulkUpdateJobs(changed.map((j) => ({ id: j.id, status })))
      .then(() =>
        toast(`Moved ${changed.length} to ${status}`, {
          action: { label: "Undo", onClick: () => void bloom.bulkUpdateJobs(prev).catch(fail) },
        })
      )
      .catch(fail);
  };
  const onBulkDelete = (jobs: Job[]) => jobs.forEach((j) => void bloom.deleteJob(j.id));
  return (
    <TrackerTab
      jobs={bloom.myJobs}
      onAdd={openAdd}
      onEdit={openEdit}
      onToggleStar={bloom.toggleStar}
      onShareToBoard={bloom.shareJob}
      sharedJobKeys={bloom.sharedJobKeys}
      onImport={openImport}
      onOpen={openDetail}
      onMove={onMove}
      onBulkStatus={onBulkStatus}
      onBulkDelete={onBulkDelete}
    />
  );
}

export default function ApplicationsPage() {
  return (
    <Suspense>
      <Applications />
    </Suspense>
  );
}
