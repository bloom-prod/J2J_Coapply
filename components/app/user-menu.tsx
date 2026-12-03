"use client";

import { useRouter } from "next/navigation";
import { useApp } from "@/components/app/app-context";
import { Icon } from "@/components/ui/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function initials(name: string) {
  return (
    name
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?"
  );
}

/** Avatar menu: account, theme, data import/export, feedback, sign out. */
export function UserMenu() {
  const { bloom, theme, openProfile, openFeedback, openImport, exportCSV } = useApp();
  const router = useRouter();
  const user = bloom.user!;
  const name = user.name || user.email;
  const color = user.name ? bloom.userColors.get(user.name) : undefined;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="avatar-btn" aria-label={`Account menu for ${name}`}>
        <span className="avatar-dot" style={color ? { background: color } : undefined} aria-hidden>
          {initials(name)}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <div className="truncate font-semibold text-ink-strong">{user.name || "Your account"}</div>
          <div className="truncate text-xs text-ink-muted">{user.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={openProfile}>
          <Icon name="user" /> Profile
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push("/settings")}>
          <Icon name="settings" /> Settings & connected agents
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={(e) => { e.preventDefault(); theme.toggle(); }}>
          <Icon name={theme.dark ? "sun" : "moon"} /> {theme.dark ? "Light mode" : "Dark mode"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={openImport}>
          <Icon name="upload" /> Import spreadsheet
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={exportCSV}>
          <Icon name="download" /> Export CSV
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={openFeedback}>
          <Icon name="feedback" /> Send feedback
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => bloom.signOut()} destructive>
          <Icon name="logout" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
