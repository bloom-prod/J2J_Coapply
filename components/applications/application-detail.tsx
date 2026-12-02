"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useApp } from "@/components/app/app-context";
import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { StatusPill } from "@/components/ui/status-pill";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { authHeaders } from "@/lib/client-auth";
import { companyKey, isSameCompany } from "@/lib/company-match";
import { fmtDate, isStarred } from "@/lib/job-utils";
import { safeHttpUrl } from "@/lib/safe-url";
import { STATUSES } from "@/lib/types";

type HistoryEntry = { status: string; changedAt: string; via?: string };

/** "mcp · Claude Desktop" → "Claude Desktop"; "copilot" → "Copilot"; ui/import → null. */
function agentLabel(via?: string): string | null {
  if (!via || via === "ui" || via === "import") return null;
  const name = via.includes(" · ") ? via.split(" · ").slice(1).join(" · ") : via;
  return name === "copilot" ? "Copilot" : name === "mcp" || name === "api" ? "an agent" : name;
}

const DESCRIPTION_PREVIEW = 420;

function Fact({ icon, label, value }: { icon: IconName; label: string; value: React.ReactNode }) {
  return (
    <div className="ad-fact">
      <dt>
        <Icon name={icon} /> {label}
      </dt>
      <dd>{value || <span className="text-ink-subtle">—</span>}</dd>
    </div>
  );
}

/**
 * Slide-over detail for one of your applications: status change, facts,
 * job description, notes, status timeline and community signal.
 */
export function ApplicationDetail({ id, onOpenChange }: { id: string | null; onOpenChange: (open: boolean) => void }) {
  const { bloom, openEdit } = useApp();
  const job = useMemo(() => (id ? bloom.myJobs.find((j) => j.id === id) ?? null : null), [bloom.myJobs, id]);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [descOpen, setDescOpen] = useState(false);

  // Timeline: refetch when the panel opens on another application or its status changes.
  useEffect(() => {
    setDescOpen(false);
    if (!job || job.id.startsWith("tmp-")) {
      setHistory(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/applications/${job.id}/status-history`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => !cancelled && setHistory(d?.ok ? d.history : []))
      .catch(() => !cancelled && setHistory([]));
    return () => {
      cancelled = true;
    };
  }, [job?.id, job?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const community = useMemo(() => {
    if (!job) return [];
    const key = companyKey(job.company);
    const seen = new Set<string>();
    return bloom.allJobs.filter((j) => {
      if (j.ownerUid === job.ownerUid || seen.has(j.ownerUid) || !isSameCompany(j.company, key)) return false;
      seen.add(j.ownerUid);
      return true;
    });
  }, [bloom.allJobs, job]);

  if (!job) return null;

  // Hand off to the edit dialog: close this panel first so two modals never fight over focus.
  const edit = () => {
    onOpenChange(false);
    setTimeout(() => openEdit(job), 0);
  };

  function changeStatus(next: string) {
    if (!job || next === job.status) return;
    const prev = job.status;
    void bloom.updateJob(job.id, { status: next }, { silent: true });
    toast(`${job.company}: ${prev} → ${next}`, {
      action: { label: "Undo", onClick: () => void bloom.updateJob(job.id, { status: prev }, { silent: true }) },
    });
  }

  const href = job.url ? safeHttpUrl(job.url) : "";
  const desc = job.description || "";
  const longDesc = desc.length > DESCRIPTION_PREVIEW;

  return (
    <Sheet open={!!job} onOpenChange={onOpenChange}>
      <SheetContent
        aria-describedby="ad-sub"
        onOpenAutoFocus={(e) => {
          // Land on the heading (announced by screen readers) instead of the first button.
          e.preventDefault();
          (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".ad-title")?.focus();
        }}
      >
        <header className="ad-head">
          <div className="min-w-0 flex-1">
            <SheetTitle className="ad-title" tabIndex={-1}>{job.company}</SheetTitle>
            <SheetDescription id="ad-sub" className="ad-sub">
              {job.role}
              {job.location && <> · {job.location}</>}
            </SheetDescription>
          </div>
          <button
            type="button"
            className={`star-btn${isStarred(job) ? " on" : ""}`}
            onClick={() => bloom.toggleStar(job.id)}
            aria-pressed={isStarred(job)}
            aria-label={isStarred(job) ? "Unstar" : "Star"}
          >
            {isStarred(job) ? "★" : "☆"}
          </button>
        </header>

        {agentLabel(job.lastEditedVia) && (
          <p className="ad-via">
            <Icon name="sparkles" /> Last edited via {agentLabel(job.lastEditedVia)}
          </p>
        )}

        <div className="ad-status">
          <label className="flabel" htmlFor="ad-status">
            Status
          </label>
          <Select value={job.status} onValueChange={changeStatus}>
            <SelectTrigger id="ad-status" className="w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {href && (
            <a className="dv-btn dv-btn-ghost ml-auto" href={href} target="_blank" rel="noopener noreferrer">
              Posting <Icon name="arrow-up-right" />
            </a>
          )}
        </div>

        <dl className="ad-facts">
          <Fact icon="calendar" label="Applied" value={job.date ? fmtDate(job.date) : ""} />
          <Fact icon="clock" label="Follow up" value={job.followup ? fmtDate(job.followup) : ""} />
          <Fact icon="flame" label="Priority" value={job.priority} />
          <Fact icon="briefcase" label="Category" value={job.roleCategory} />
          <Fact icon="chart" label="Salary" value={job.salary} />
          <Fact icon="user" label="Contact" value={job.recruiter} />
        </dl>

        <section className="ad-section" aria-labelledby="ad-desc-h">
          <h3 id="ad-desc-h" className="ad-h">
            Job description
          </h3>
          {desc ? (
            <>
              <p className="ad-text">{longDesc && !descOpen ? desc.slice(0, DESCRIPTION_PREVIEW).trimEnd() + "…" : desc}</p>
              {longDesc && (
                <button type="button" className="dv-link" aria-expanded={descOpen} onClick={() => setDescOpen((v) => !v)}>
                  {descOpen ? "Show less" : "Show full description"}
                </button>
              )}
            </>
          ) : (
            <button type="button" className="ad-empty" onClick={edit}>
              <Icon name="plus" /> Paste the job description — handy for interview prep
            </button>
          )}
        </section>

        {job.notes && (
          <section className="ad-section" aria-labelledby="ad-notes-h">
            <h3 id="ad-notes-h" className="ad-h">
              Notes
            </h3>
            <p className="ad-text">{job.notes}</p>
          </section>
        )}

        <section className="ad-section" aria-labelledby="ad-tl-h">
          <h3 id="ad-tl-h" className="ad-h">
            Timeline
          </h3>
          {history === null ? (
            <div className="dv-sk-line w-2/3" aria-label="Loading timeline" />
          ) : history.length === 0 ? (
            <p className="text-sm text-ink-muted">No status changes recorded yet.</p>
          ) : (
            <ol className="ad-timeline">
              {[...history].reverse().map((h, i) => (
                <li key={`${h.changedAt}-${i}`}>
                  <StatusPill status={h.status} size="sm" />
                  <span className="text-xs text-ink-muted">{fmtDate(h.changedAt.slice(0, 10))}</span>
                  {agentLabel(h.via) && (
                    <span className="via-chip" title={`Changed via ${h.via}`}>
                      <Icon name="sparkles" /> via {agentLabel(h.via)}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        {community.length > 0 && (
          <section className="ad-section" aria-labelledby="ad-comm-h">
            <h3 id="ad-comm-h" className="ad-h">
              Your community
            </h3>
            <p className="text-sm text-ink-muted">
              {community
                .slice(0, 3)
                .map((j) => j.ownerName || "Someone")
                .join(", ")}
              {community.length > 3 && ` and ${community.length - 3} more`} also applied to {job.company}.{" "}
              <Link className="dv-link" href={`/discover?q=${encodeURIComponent(job.company)}&show=tracked`} onClick={() => onOpenChange(false)}>
                See their roles
              </Link>
            </p>
          </section>
        )}

        <footer className="ad-foot">
          <Button
            variant="outline"
            className="text-[var(--danger)]"
            onClick={() => {
              if (confirm(`Delete ${job.company} — ${job.role}? This can't be undone.`)) {
                bloom.deleteJob(job.id);
                onOpenChange(false);
              }
            }}
          >
            <Icon name="trash" /> Delete
          </Button>
          <Button className="ml-auto" onClick={edit}>
            <Icon name="pencil" /> Edit details
          </Button>
        </footer>
      </SheetContent>
    </Sheet>
  );
}
