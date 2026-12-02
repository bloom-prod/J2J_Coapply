"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useBloom } from "@/hooks/use-bloom";
import { AppContext, type AppContextValue } from "@/components/app/app-context";
import { FullSpinner } from "@/components/app/full-spinner";
import { Sidebar } from "@/components/app/sidebar";
import { isActive, NAV_ITEMS, SETTINGS_ITEM } from "@/components/app/nav";
import { MobileNav } from "@/components/app/mobile-nav";
import { UserMenu } from "@/components/app/user-menu";
import { CommandPalette } from "@/components/app/command-palette";
import { ApplicationDetail } from "@/components/applications/application-detail";
import { NotesDrawer } from "@/components/notes-tab";
import { ApplicationDialog } from "@/components/application-dialog";
import { ImportDialog } from "@/components/import-dialog";
import { FeedbackDialog } from "@/components/feedback-dialog";
import { useTheme } from "@/components/theme-toggle";
import { CommunitySelector } from "@/components/community-selector";
import { ProfileTab } from "@/components/profile-tab";
import { ShamePopup } from "@/components/shame-wall";
import { Icon } from "@/components/ui/icon";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { currentStreak } from "@/lib/job-utils";
import type { Job } from "@/lib/types";

const CSV_HEADERS = [
  "id", "company", "role", "status", "priority", "location", "date",
  "salary", "description", "url", "recruiter", "followup", "notes", "starred", "added", "updated",
];

function exportCSV(jobs: Job[]) {
  const rows = [CSV_HEADERS, ...jobs.map((j) => CSV_HEADERS.map((h) => `"${String((j as unknown as Record<string, unknown>)[h] ?? "").replace(/"/g, '""')}"`))]
    .map((r) => r.join(","))
    .join("\n");
  const a = document.createElement("a");
  a.href = "data:text/csv;charset=utf-8," + encodeURIComponent(rows);
  a.download = "bloom-tracker-export.csv";
  a.click();
}

/**
 * Shell for every signed-in route. It owns the single `useBloom` instance so
 * data, the live SSE connection and pending optimistic writes survive
 * navigation between pages, and hosts the dialogs any page can open.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const bloom = useBloom();
  const router = useRouter();
  const pathname = usePathname();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Job | null>(null);
  const [prefill, setPrefill] = useState<Record<string, string> | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const theme = useTheme();

  // Signed-out visitors belong on the landing page.
  useEffect(() => {
    if (bloom.authReady && !bloom.user) router.replace("/");
  }, [bloom.authReady, bloom.user, router]);

  // Global shortcuts: ⌘K / Ctrl+K toggles the palette; N adds an application
  // (only when not typing and no dialog is open).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!bloom.user) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setEditing(null);
      setPrefill(null);
      setDialogOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bloom.user]);

  // ?app=<id> deep-links the detail panel; keep the URL in sync while it's open.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("app");
    if (id) setDetailId(id);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (detailId) url.searchParams.set("app", detailId);
    else url.searchParams.delete("app");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [detailId, pathname]);

  const ctx = useMemo<AppContextValue>(
    () => ({
      bloom,
      openAdd: () => {
        setEditing(null);
        setPrefill(null);
        setDialogOpen(true);
      },
      openPrefilled: (data) => {
        setEditing(null);
        setPrefill(data);
        setDialogOpen(true);
      },
      openEdit: (job, overrides) => {
        setEditing(job);
        setPrefill(overrides ?? null);
        setDialogOpen(true);
      },
      openImport: () => setImportOpen(true),
      openDetail: (id) => setDetailId(id),
      openPalette: () => setPaletteOpen(true),
      openProfile: () => setProfileOpen(true),
      openFeedback: () => setFeedbackOpen(true),
      exportCSV: () => exportCSV(bloom.myJobs),
      theme,
    }),
    [bloom, theme]
  );

  if (!bloom.authReady || !bloom.user) return <FullSpinner />;

  function save(id: string | null, data: Record<string, string>) {
    if (id) bloom.updateJob(id, data);
    else bloom.createJob(data);
  }



  // Consecutive days with at least one real application (backfill-friendly:
  // any historical applied date in the application log counts). Bookmarks in
  // "Want to Apply" are wishlist entries, not applications, so they never
  // contribute to the streak.
  const streak = currentStreak(
    bloom.myJobs.filter((j) => j.status !== "Want to Apply").map((j) => j.date)
  );

  const onApplications = pathname === "/applications";

  return (
    <AppContext.Provider value={ctx}>
      <a href="#main" className="skip-link">Skip to content</a>
      <div className="shell">
        <Sidebar streak={streak} />
        <div className="shell-main">
          <header className="topbar">
            <Link href="/today" className="logo topbar-logo" aria-label="bloom tracker, go to Today">
              <div className="logo-icon" aria-hidden>🌿</div>
              <div className="logo-text">bloom tracker</div>
            </Link>
            <div className="topbar-right">
              {streak > 0 && (
                <span className="streak-pill topbar-streak" title={`${streak}-day applying streak`}>
                  <span aria-hidden>🔥</span> {streak}
                  <span className="sr-only">-day applying streak</span>
                </span>
              )}
              <button type="button" className="icon-btn topbar-search" onClick={() => setPaletteOpen(true)} aria-label="Search or jump to (⌘K)">
                <Icon name="search" />
              </button>
              <CommunitySelector />
              <UserMenu />
            </div>
          </header>
      <main className="main" id="main">
        <h1 className="sr-only">{[...NAV_ITEMS, SETTINGS_ITEM].find((n) => isActive(pathname, n.href))?.label ?? "bloom tracker"}</h1>
        {bloom.loading ? (
          <div className="py-20 text-center" role="status" aria-live="polite">
            <div className="spinner" />
            <div className="text-sm text-muted-foreground">Loading your garden...</div>
          </div>
        ) : (
          children
        )}
      </main>
        </div>
      </div>
      <MobileNav />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ApplicationDetail id={detailId} onOpenChange={(o) => !o && setDetailId(null)} />

      <ApplicationDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        job={editing}
        prefill={prefill}
        onSave={save}
        onDelete={bloom.deleteJob}
      />

      <ImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        existingJobs={bloom.myJobs}
        onImport={bloom.bulkCreateJobs}
        onBulkUpdate={bloom.bulkUpdateJobs}
      />

      <ShamePopup />

      {/* Pull-out notes panel — Applications page only, per its workflow.
          It renders the same scratchpad as the Notes page. */}
      {onApplications && (
        <NotesDrawer
          value={bloom.notes}
          onChange={bloom.setNotes}
          saveState={bloom.notesSaveState}
          loaded={bloom.notesLoaded}
        />
      )}

      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent style={{ maxWidth: 560, maxHeight: "90vh", overflowY: "auto" }}>
          <DialogHeader>
            <DialogTitle>Your Profile</DialogTitle>
          </DialogHeader>
          <ProfileTab profile={bloom.profile} updateProfile={bloom.updateProfile} jobs={bloom.myJobs} />
        </DialogContent>
      </Dialog>

      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </AppContext.Provider>
  );
}
