"use client";

import { useApp } from "@/components/app/app-context";
import { LeetCodeTab } from "@/components/leetcode-tab";

export default function LeetCodePage() {
  const { bloom } = useApp();
  return <LeetCodeTab userColors={bloom.userColors} />;
}
