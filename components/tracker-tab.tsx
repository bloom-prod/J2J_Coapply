"use client";

import { Icon } from "@/components/ui/icon";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ApplicationsBoard } from "@/components/applications/board";
import { ApplicationCards } from "@/components/applications/application-cards";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chip } from "@/components/ui/chip";
import { StatCard } from "@/components/ui/stat-card";
import { StatusPill } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/section-header";
import { SortHeader } from "@/components/ui/sort-header";
import { toast } from "sonner";
import { STATUSES, type Job } from "@/lib/types";
import { safeHttpUrl } from "@/lib/safe-url";
import { classifyRole, fmtDate, isStarred, PRIORITY_ORDER } from "@/lib/job-utils";
import { jobKey } from "@/lib/import-utils";

const FILTERS = ["All", ...STATUSES, "⭐"] as const;
const SORT_FIELDS = ["company", "role", "status", "date", "location", "priority"];

export function TrackerTab({
  jobs,
  onAdd,
  onEdit,
  onToggleStar,
  onShareToBoard,
  sharedJobKeys,
  onImport,
  onOpen,
  onMove,
  onBulkStatus,
  onBulkDelete,
}: {
  jobs: Job[];
  onAdd: () => void;
  onEdit: (job: Job) => void;
  onToggleStar: (id: string) => void;
  onShareToBoard: (data: { company: string; role: string; url: string; location: string; notes: string }) => Promise<void>;
  sharedJobKeys: Set<string>;
  onImport: () => void;
  /** Open the detail panel for an application. */
  onOpen: (id: string) => void;
  /** Change status (board drag/drop or "Move to"). */
  onMove: (job: Job, status: string) => void;
  onBulkStatus: (jobs: Job[], status: string) => void;
  onBulkDelete: (jobs: Job[]) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = params.get("view") === "board" ? "board" : "table";
  const isPhone = useMediaQuery("(max-width: 640px)");
  const setView = (v: "table" | "board") => {
    const next = new URLSearchParams(params.toString());
    if (v === "board") next.set("view", "board");
    else next.delete("view");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  // View state lives in the URL (?status=&q=&sort=&dir=) so views can be bookmarked and survive refresh.
  const [q, setQ] = useState(() => params.get("q") ?? "");
  const [filter, setFilter] = useState<string>(() => {
    const st = params.get("status");
    if (st === "starred") return "⭐";
    return st && (FILTERS as readonly string[]).includes(st) ? st : "All";
  });
  const [sf, setSf] = useState(() => (SORT_FIELDS.includes(params.get("sort") ?? "") ? params.get("sort")! : "date"));
  const [sd, setSd] = useState(() => (params.get("dir") === "asc" ? 1 : -1));
  useEffect(() => {
    const t = setTimeout(() => {
      const next = new URLSearchParams(window.location.search);
      const put = (k: string, v: string | null) => (v ? next.set(k, v) : next.delete(k));
      put("status", filter === "All" ? null : filter === "⭐" ? "starred" : filter);
      put("q", q.trim() || null);
      put("sort", sf === "date" ? null : sf);
      put("dir", sd === -1 ? null : "asc");
      const qs = next.toString();
      if (qs !== window.location.search.replace(/^\?/, "")) router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }, 250);
    return () => clearTimeout(t);
  }, [q, filter, sf, sd, pathname, router]);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [massSharing, setMassSharing] = useState(false);

  const stats = useMemo(() => {
    const t = jobs.length;
    return {
      total: t,
      // "Waiting" is still an open, in-flight application — it belongs in Active.
      active: jobs.filter((j) => ["Applied", "OA", "Phone Screen", "Interview", "Waiting"].includes(j.status)).length,
      interview: jobs.filter((j) => j.status === "Interview").length,
      offer: jobs.filter((j) => j.status === "Offer").length,
      wantToApply: jobs.filter((j) => j.status === "Want to Apply").length,
      // ...but it is by definition "no reply yet", so it must not inflate the
      // response rate, same as Applied and Ghosted.
      rate: t ? Math.round((jobs.filter((j) => !["Want to Apply", "Applied", "Waiting", "Ghosted"].includes(j.status)).length / t) * 100) + "%" : "0%",
      star: jobs.filter((j) => isStarred(j)).length,
    };
  }, [jobs]);

  const searched = useMemo(() => {
    const query = q.toLowerCase();
    return query ? jobs.filter((j) => (j.company + j.role + j.location + j.notes + j.recruiter).toLowerCase().includes(query)) : jobs;
  }, [jobs, q]);

  const list = useMemo(() => {
    const query = q.toLowerCase();
    const out = jobs.filter((j) => {
      const mf = filter === "All" ? true : filter === "⭐" ? isStarred(j) : j.status === filter;
      const ms = !query || (j.company + j.role + j.location + j.notes + j.recruiter).toLowerCase().includes(query);
      return mf && ms;
    });
    out.sort((a, b) => {
      if (sf === "priority") return (PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]) * sd;
      const va = (a as unknown as Record<string, string>)[sf] || "";
      const vb = (b as unknown as Record<string, string>)[sf] || "";
      return va < vb ? -sd : va > vb ? sd : 0;
    });
    return out;
  }, [jobs, q, filter, sf, sd]);

  const allVisibleSelected = list.length > 0 && list.every((j) => selectedIds.has(j.id));
  const selectedJobs = useMemo(() => jobs.filter((j) => selectedIds.has(j.id)), [jobs, selectedIds]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);


  const toggleSelectAll = useCallback(() => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(list.map((j) => j.id)));
    }
  }, [allVisibleSelected, list]);

  async function handleShareToBoard(j: Job) {
    if (!j.url) {
      toast.error("Add an apply URL to this job before sharing");
      return;
    }
    if (sharedJobKeys.has(jobKey(j))) {
      toast.error("This job is already on the Job Board");
      return;
    }
    setSharingId(j.id);
    try {
      await onShareToBoard({ company: j.company, role: j.role, url: j.url, location: j.location, notes: j.notes });
      toast.success(`${j.company} — ${j.role} shared to Job Board 💼`);
    } catch (e) {
      toast.error("Share failed — " + (e as Error).message);
    } finally {
      setSharingId(null);
    }
  }

  async function handleMassShare() {
    const selected = jobs.filter((j) => selectedIds.has(j.id));
    const shareable = selected.filter((j) => j.url && !sharedJobKeys.has(jobKey(j)));
    const skipped = selected.length - shareable.length;

    if (shareable.length === 0) {
      toast.error(skipped > 0 ? `All ${skipped} selected jobs are already shared or missing a URL` : "No jobs selected");
      return;
    }

    setMassSharing(true);
    let shared = 0;
    let failed = 0;
    for (const j of shareable) {
      try {
        await onShareToBoard({ company: j.company, role: j.role, url: j.url, location: j.location, notes: j.notes });
        shared++;
      } catch {
        failed++;
      }
    }
    setMassSharing(false);
    setSelectedIds(new Set());

    const parts: string[] = [];
    if (shared > 0) parts.push(`Shared ${shared} job${shared > 1 ? "s" : ""}`);
    if (skipped > 0) parts.push(`${skipped} already shared`);
    if (failed > 0) parts.push(`${failed} failed`);
    toast.success(parts.join(", ") + " 💼");
  }

  function sortBy(field: string) {
    if (sf === field) setSd((d) => d * -1);
    else {
      setSf(field);
      setSd(1);
    }
  }
  const sortProps = { sortField: sf, sortDir: sd, onSort: sortBy };

  return (
    <div>
      <div className="stats-row">
        <StatCard value={stats.total} label="Total" />
        <StatCard value={stats.wantToApply} label="Want to Apply" tone="muted" />
        <StatCard value={stats.active} label="Active" tone="info" />
        <StatCard value={stats.interview} label="Interviews" tone="calm" />
        <StatCard value={stats.offer} label="Offers" tone="success" />
        <StatCard value={stats.star} label="Starred" />
      </div>

      <SectionHeader
        title="Applications"
        actions={
          <>
            <div className="view-toggle" role="group" aria-label="View">
              <button type="button" className={cn("view-toggle-btn", view === "table" && "is-active")} aria-pressed={view === "table"} onClick={() => setView("table")} title="List view">
                <Icon name="table" label="List" />
              </button>
              <button type="button" className={cn("view-toggle-btn", view === "board" && "is-active")} aria-pressed={view === "board"} onClick={() => setView("board")} title="Board view">
                <Icon name="kanban" label="Board" />
              </button>
            </div>
            <Button className="rounded-full" onClick={onAdd} aria-label="Add application">
              <Icon name="plus" /> <span className="hidden sm:inline">Add application</span>
            </Button>
            <Button variant="outline" className="rounded-full" onClick={onImport} aria-label="Import from spreadsheet">
              <Icon name="upload" /> <span className="hidden sm:inline">Import</span>
            </Button>
          </>
        }
      >
        <Input
          className="h-9 w-full sm:w-[190px] rounded-full"
          placeholder="Search..."
          aria-label="Search applications"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </SectionHeader>

      {view === "board" ? (
        <ApplicationsBoard jobs={searched} onOpen={onOpen} onMove={onMove} />
      ) : (
      <>
      <div className="filters" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <Chip
            key={f}
            active={filter === f}
            style={f === "⭐" ? { marginLeft: "auto" } : undefined}
            onClick={() => setFilter(f)}
          >
            {f === "⭐" ? "⭐ Starred" : f}
          </Chip>
        ))}
      </div>

      {isPhone ? (
        list.length === 0 ? (
          <EmptyState
            title={jobs.length ? "No matching applications" : "Your garden is empty"}
            description={jobs.length ? "Try a different filter or search." : "Add your first application, or import a spreadsheet."}
            action={
              jobs.length ? (
                <Button variant="outline" size="sm" className="rounded-full" onClick={() => { setFilter("All"); setQ(""); }}>
                  Clear filters
                </Button>
              ) : (
                <Button size="sm" className="rounded-full" onClick={onAdd}>
                  <Icon name="plus" /> Add application
                </Button>
              )
            }
          />
        ) : (
          <ApplicationCards jobs={list} onOpen={onOpen} onToggleStar={onToggleStar} />
        )
      ) : (
      <div className="table-wrap">
        <table className="bloom">
          <thead>
            <tr>
              <th className="col-check">
                <input
                  type="checkbox"
                  className="mass-select-checkbox"
                  checked={allVisibleSelected && list.length > 0}
                  onChange={toggleSelectAll}
                  title="Select all visible"
                  aria-label="Select all visible applications"
                />
              </th>
              <th className="col-check"><span className="sr-only">Starred</span></th>
              <SortHeader label="Company" field="company" className="col-company" {...sortProps} />
              <SortHeader label="Role" field="role" className="col-role" {...sortProps} />
              <SortHeader label="Status" field="status" className="col-status" {...sortProps} />
              <SortHeader label="Applied" field="date" className="col-date" {...sortProps} />
              <SortHeader label="Location" field="location" className="col-location" {...sortProps} />
              <th className="col-category">Category</th>
              <SortHeader label="Priority" field="priority" className="col-priority" {...sortProps} />
              <th className="col-salary">Salary</th>
              <th className="col-actions"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={11}>
                  {jobs.length ? (
                    <EmptyState
                      title="No matching applications"
                      description="Try a different filter or search."
                      action={
                        <Button variant="outline" size="sm" className="rounded-full" onClick={() => { setFilter("All"); setQ(""); }}>
                          Clear filters
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      title="Your garden is empty"
                      description="Add your first application, or import a spreadsheet."
                      action={
                        <Button size="sm" className="rounded-full" onClick={onAdd}>
                          <Icon name="plus" /> Add application
                        </Button>
                      }
                    />
                  )}
                </td>
              </tr>
            ) : (
              list.map((j) => {
                const alreadyShared = sharedJobKeys.has(jobKey(j));
                return (
                  <tr
                    key={j.id}
                    className="row-clickable"
                    onClick={(e) => {
                      // Rows open the detail panel; clicks on the row's own controls don't.
                      if ((e.target as HTMLElement).closest("button, a, input, label")) return;
                      onOpen(j.id);
                    }}
                  >
                    <td>
                      <input
                        type="checkbox"
                        className="mass-select-checkbox"
                        checked={selectedIds.has(j.id)}
                        onChange={() => toggleSelect(j.id)}
                        aria-label={`Select ${j.company} ${j.role}`}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`star-btn${isStarred(j) ? " on" : ""}`}
                        onClick={() => onToggleStar(j.id)}
                        aria-pressed={isStarred(j)}
                        aria-label={`Star ${j.company} ${j.role}`}
                      >
                        {isStarred(j) ? "★" : "☆"}
                      </button>
                    </td>
                    <td className="cell-company" title={j.company}>
                      <button type="button" className="row-open" onClick={() => onOpen(j.id)} aria-label={`Open ${j.company} ${j.role}`}>
                        {j.company}
                      </button>
                    </td>
                    <td className="cell-role" title={j.role}>{j.role}</td>
                    <td><StatusPill status={j.status} /></td>
                    <td className="cell-meta">{fmtDate(j.date)}</td>
                    <td className="cell-meta cell-truncate">{j.location || "—"}</td>
                    <td className="cell-meta">{j.roleCategory || classifyRole(j.role) || "—"}</td>
                    <td className="cell-nowrap">
                      <span className={`pdot p-${j.priority || "Medium"}`}></span>
                      <span className="cell-priority">{j.priority || "—"}</span>
                    </td>
                    <td className="cell-meta">{j.salary || "—"}</td>
                    <td className="cell-actions">
                      {j.url && (
                        <a
                          href={safeHttpUrl(j.url)}
                          target="_blank"
                          rel="noreferrer"
                          className="abtn"
                          title="Open posting"
                          aria-label={`Open posting for ${j.company} (new tab)`}
                        >
                          <Icon name="external-link" />
                        </a>
                      )}
                      <button
                        className={`abtn${alreadyShared ? " already-shared" : ""}`}
                        title={alreadyShared ? "Already shared to Job Board" : j.url ? "Share to Job Board" : "Add a URL first to share"}
                        disabled={sharingId === j.id || alreadyShared}
                        onClick={() => handleShareToBoard(j)}
                        aria-label={alreadyShared ? `${j.company} already shared to Job Board` : `Share ${j.company} to Job Board`}
                      >
                        <Icon name={sharingId === j.id ? "loader" : alreadyShared ? "check" : "share"} />
                      </button>
                      <button className="abtn" onClick={() => onEdit(j)} title="Edit" aria-label={`Edit ${j.company} ${j.role}`}><Icon name="edit" /></button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}
      </>
      )}

      {selectedIds.size > 0 && view === "table" && (
        <div className="bulk-bar" role="region" aria-label="Bulk actions">
          <span className="bulk-count" aria-live="polite">
            {selectedIds.size} selected
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="rounded-full">
                Move to <Icon name="chevron-down" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" className="w-48">
              {STATUSES.map((st) => (
                <DropdownMenuItem
                  key={st}
                  onSelect={() => {
                    onBulkStatus(selectedJobs, st);
                    setSelectedIds(new Set());
                  }}
                >
                  {st}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" className="rounded-full" onClick={handleMassShare} disabled={massSharing}>
            <Icon name={massSharing ? "loader" : "share"} /> Share
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full text-[var(--danger)]"
            onClick={() => {
              if (confirm(`Delete ${selectedIds.size} application${selectedIds.size === 1 ? "" : "s"}? This can't be undone.`)) {
                onBulkDelete(selectedJobs);
                setSelectedIds(new Set());
              }
            }}
          >
            <Icon name="trash" /> Delete
          </Button>
          <button type="button" className="abtn ml-auto" onClick={() => setSelectedIds(new Set())} aria-label="Clear selection">
            <Icon name="x" />
          </button>
        </div>
      )}
    </div>
  );
}
