"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useApp } from "@/components/app/app-context";
import { NAV_ITEMS, SETTINGS_ITEM } from "@/components/app/nav";
import { Icon, type IconName } from "@/components/ui/icon";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";

interface Command {
  id: string;
  group: "Actions" | "Go to" | "Your applications";
  label: string;
  /** Extra text matched by search but not shown. */
  keywords?: string;
  icon: IconName;
  status?: string;
  shortcut?: string;
  run: () => void;
}

const MAX_APPS = 8;

/** Lower is better; -1 = no match. Prefix > word-start > substring. */
function score(text: string, q: string): number {
  if (!q) return 0;
  const t = text.toLowerCase();
  const i = t.indexOf(q);
  if (i === -1) return -1;
  if (i === 0) return 0;
  return /[\s·—-]/.test(t[i - 1] ?? "") ? 1 : 2;
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { bloom, theme, openAdd, openImport, exportCSV, openDetail, openFeedback } = useApp();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const actions: Command[] = [
      { id: "add", group: "Actions", label: "New application", icon: "plus", shortcut: "N", run: openAdd },
      { id: "copilot", group: "Actions", label: "Log an update with the copilot", keywords: "what happened ai assistant tell", icon: "sparkles", run: () => router.push("/today?log=1") },
      { id: "share", group: "Actions", label: "Share a job with your community", keywords: "post board", icon: "share", run: () => router.push("/discover?share=1") },
      { id: "import", group: "Actions", label: "Import spreadsheet", keywords: "csv upload", icon: "upload", run: openImport },
      { id: "export", group: "Actions", label: "Export CSV", keywords: "download", icon: "download", run: exportCSV },
      { id: "theme", group: "Actions", label: theme.dark ? "Switch to light mode" : "Switch to dark mode", keywords: "theme dark light", icon: theme.dark ? "sun" : "moon", run: theme.toggle },
      { id: "feedback", group: "Actions", label: "Send feedback", icon: "feedback", run: openFeedback },
    ];
    const pages: Command[] = [
      ...NAV_ITEMS.map((n) => ({ id: `go:${n.href}`, group: "Go to" as const, label: n.label, icon: n.icon, run: () => router.push(n.href) })),
      { id: "go:board", group: "Go to", label: "Applications board", keywords: "kanban", icon: "kanban", run: () => router.push("/applications?view=board") },
      { id: "go:settings", group: "Go to", label: SETTINGS_ITEM.label, keywords: "agents tokens mcp claude api connect", icon: "settings", run: () => router.push("/settings") },
      { id: "go:agents", group: "Go to", label: "Connect Claude or another agent", keywords: "mcp token api cursor", icon: "plug", run: () => router.push("/settings") },
      { id: "go:hot", group: "Go to", label: "Discover · shared jobs", keywords: "job board", icon: "share", run: () => router.push("/discover?source=shared") },
    ];
    const apps: Command[] = bloom.myJobs.map((j) => ({
      id: `app:${j.id}`,
      group: "Your applications",
      label: `${j.company} — ${j.role}`,
      keywords: `${j.location} ${j.status}`,
      icon: "briefcase",
      status: j.status,
      run: () => openDetail(j.id),
    }));
    return [...actions, ...pages, ...apps];
  }, [bloom.myJobs, theme, openAdd, openImport, exportCSV, openDetail, openFeedback, router]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) {
      // Empty query: actions, pages, then the 5 most recently updated applications.
      const recent = commands.filter((c) => c.group === "Your applications").slice(0, 5);
      return [...commands.filter((c) => c.group !== "Your applications"), ...recent];
    }
    const scored = commands
      .map((c) => {
        const s = score(c.label, query);
        const k = s === -1 && c.keywords ? score(c.keywords, query) : -1;
        return { c, s: s !== -1 ? s : k !== -1 ? k + 3 : -1 };
      })
      .filter((x) => x.s !== -1);
    const groupRank = { Actions: 1, "Go to": 0, "Your applications": 2 } as const;
    scored.sort((a, b) => groupRank[a.c.group] - groupRank[b.c.group] || a.s - b.s);
    let apps = 0;
    return scored
      .map((x) => x.c)
      .filter((c) => c.group !== "Your applications" || ++apps <= MAX_APPS);
  }, [commands, q]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function run(c: Command | undefined) {
    if (!c) return;
    onOpenChange(false);
    // Let the palette close (and restore focus) before opening another dialog.
    setTimeout(c.run, 0);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(results[active]);
    }
  }

  let lastGroup = "";
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="sheet-overlay" />
        <DialogPrimitive.Content className="palette" aria-describedby={undefined} onKeyDown={onKeyDown}>
          <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
          <div className="palette-input-row">
            <Icon name="search" />
            <input
              autoFocus
              className="palette-input"
              placeholder="Search applications, pages and actions…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              role="combobox"
              aria-expanded
              aria-controls="palette-list"
              aria-activedescendant={results[active] ? `pal-${active}` : undefined}
              aria-label="Search commands"
            />
            <kbd className="kbd">Esc</kbd>
          </div>
          <div className="palette-list" id="palette-list" role="listbox" ref={listRef} aria-label="Results">
            {results.length === 0 && <div className="palette-empty">No matches for “{q}”. Try a company, role or page name.</div>}
            {results.map((c, i) => {
              const header = c.group !== lastGroup ? c.group : null;
              lastGroup = c.group;
              return (
                <div key={c.id}>
                  {header && (
                    <div className="palette-group" role="presentation">
                      {header}
                    </div>
                  )}
                  <div
                    id={`pal-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={i === active}
                    className={cn("palette-item", i === active && "is-active")}
                    onMouseMove={() => setActive(i)}
                    onClick={() => run(c)}
                  >
                    <Icon name={c.icon} />
                    <span className="flex-1 truncate">{c.label}</span>
                    {c.status && <StatusPill status={c.status} size="sm" />}
                    {c.shortcut && <kbd className="kbd">{c.shortcut}</kbd>}
                    {i === active && <Icon name="enter" className="text-ink-subtle" />}
                  </div>
                </div>
              );
            })}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
