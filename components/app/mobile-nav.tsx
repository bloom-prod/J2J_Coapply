"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/app/app-context";
import { isActive, NAV_ITEMS, SETTINGS_ITEM } from "@/components/app/nav";
import { Icon } from "@/components/ui/icon";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const PRIMARY = NAV_ITEMS.filter((i) => i.mobile);
const MORE = [...NAV_ITEMS.filter((i) => !i.mobile), SETTINGS_ITEM];

/** Bottom tab bar + floating add button (<1024px). */
export function MobileNav() {
  const pathname = usePathname();
  const { openAdd } = useApp();
  const moreActive = MORE.some((i) => isActive(pathname, i.href));

  return (
    <>
      <button type="button" className="fab" onClick={openAdd} aria-label="New application">
        <Icon name="plus" />
      </button>
      <nav className="bottom-nav" aria-label="Primary">
        {PRIMARY.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link key={item.href} href={item.href} className={cn("bottom-link", active && "is-active")} aria-current={active ? "page" : undefined}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <DropdownMenu>
          <DropdownMenuTrigger className={cn("bottom-link", moreActive && "is-active")} aria-label="More pages">
            <Icon name="more" />
            <span>More</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" className="w-52">
            {MORE.map((item) => (
              <DropdownMenuItem key={item.href} asChild>
                <Link href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
                  <Icon name={item.icon} /> {item.label}
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </>
  );
}
