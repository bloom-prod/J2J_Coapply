"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app/app-context";
import { InterviewPrepTab } from "@/components/interview-prep-tab";

function InterviewPrep() {
  const { bloom } = useApp();
  const q = useSearchParams().get("q") ?? "";
  return (
    <InterviewPrepTab
      posts={bloom.interviewPrepPosts}
      comments={bloom.interviewPrepComments}
      companies={[...new Set(bloom.interviewPrepPosts.map((p) => p.company).filter(Boolean))]}
      onCreate={bloom.createInterviewPrepPost}
      onDelete={bloom.deleteInterviewPrepPost}
      onAddComment={bloom.addInterviewPrepComment}
      onFetchComments={bloom.fetchInterviewPrepComments}
      onRefresh={bloom.fetchInterviewPrepPosts}
      initialSearch={q}
    />
  );
}

export default function InterviewPrepPage() {
  return (
    <Suspense>
      <InterviewPrep />
    </Suspense>
  );
}
