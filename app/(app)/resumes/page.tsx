"use client";

import { useApp } from "@/components/app/app-context";
import { ResumeTab } from "@/components/resume-tab";

export default function ResumesPage() {
  const { bloom } = useApp();
  return (
    <ResumeTab
      resumes={bloom.resumes}
      currentUid={bloom.user!.id}
      onUpload={bloom.uploadResume}
      onDelete={bloom.deleteResume}
    />
  );
}
