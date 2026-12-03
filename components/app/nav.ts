import type { IconName } from "@/components/ui/icon";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Shown in the mobile bottom bar; the rest live under "More". */
  mobile?: boolean;
}

/** Primary destinations of the signed-in app. One entry per route under app/(app). */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/today", label: "Today", icon: "sunrise", mobile: true },
  { href: "/applications", label: "Applications", icon: "layout-list", mobile: true },
  { href: "/discover", label: "Discover", icon: "compass", mobile: true },
  { href: "/insights", label: "Insights", icon: "bar-chart" },
  { href: "/community", label: "Community", icon: "users", mobile: true },
  { href: "/interview-prep", label: "Interview Prep", icon: "mic" },
  { href: "/leetcode", label: "LeetCode", icon: "code" },
  { href: "/resumes", label: "Resumes", icon: "file-pdf" },
  { href: "/notes", label: "Notes", icon: "notebook" },
] as const;

/** Where a signed-in user lands. */
export const HOME_ROUTE = "/today";

/** Secondary destinations (sidebar footer, avatar menu, palette). */
export const SETTINGS_ITEM: NavItem = { href: "/settings", label: "Settings", icon: "settings" };

export const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");
