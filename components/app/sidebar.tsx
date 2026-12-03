"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/app/app-context";
import { isActive, NAV_ITEMS, SETTINGS_ITEM } from "@/components/app/nav";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** Desktop navigation (≥1024px). Mobile uses <MobileNav />. */
export function Sidebar({ streak }: { streak: number }) {
  const pathname = usePathname();
  const { bloom, openAdd, openPalette } = useApp();

  return (
    <aside className="sidebar" aria-label="Sidebar">
      <Link href="/today" className="logo sidebar-logo" aria-label="bloom tracker, go to Today">
        <div className="logo-icon" aria-hidden>🌿</div>
        <div className="min-w-0">
          <div className="logo-text">bloom tracker</div>
          <div className="logo-sub">{bloom.myJobs.length} applications</div>
        </div>
      </Link>

      <button type="button" className="sidebar-search" onClick={openPalette}>
        <Icon name="search" /> <span className="flex-1 text-left">Search or jump to…</span>
        <kbd className="kbd">⌘K</kbd>
      </button>

      <nav aria-label="Primary" className="sidebar-nav">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link key={item.href} href={item.href} className={cn("sidebar-link", active && "is-active")} aria-current={active ? "page" : undefined}>
              <Icon name={item.icon} /> {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="sidebar-foot">
        <Link
          href={SETTINGS_ITEM.href}
          className={cn("sidebar-link", isActive(pathname, SETTINGS_ITEM.href) && "is-active")}
          aria-current={isActive(pathname, SETTINGS_ITEM.href) ? "page" : undefined}
        >
          <Icon name={SETTINGS_ITEM.icon} /> {SETTINGS_ITEM.label}
        </Link>
        <button type="button" className="sidebar-add" onClick={openAdd}>
          <Icon name="plus" /> <span className="flex-1 text-left">New application</span>
          <kbd className="kbd">N</kbd>
        </button>
        {streak > 0 && (
          <div className="sidebar-streak" title={`${streak}-day applying streak`}>
            <Icon name="flame" /> {streak}-day streak
          </div>
        )}
      </div>
    </aside>
  );
}
