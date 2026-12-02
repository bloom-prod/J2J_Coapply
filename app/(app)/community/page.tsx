"use client";

import { useApp } from "@/components/app/app-context";
import { CommunityTab } from "@/components/community-tab";

export default function CommunityPage() {
  const { bloom } = useApp();
  return <CommunityTab allJobs={bloom.allJobs} feed={bloom.feed} userColors={bloom.userColors} />;
}
