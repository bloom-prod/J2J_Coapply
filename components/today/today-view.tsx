"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useApp } from "@/components/app/app-context";
import { CopilotBox } from "@/components/today/copilot-box";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon, type IconName } from "@/components/ui/icon";
import { StatCard } from "@/components/ui/stat-card";
import { StatusPill } from "@/components/ui/status-pill";
import { authHeaders } from "@/lib/client-auth";
import { buildTodayQueue, summarizePipeline, type QueueItem, type QueueKind } from "@/lib/core/pipeline";
import { addDaysISO, localTodayISO } from "@/lib/job-utils";
import type { Job } from "@/lib/types";

const KIND: Record<QueueKind, { icon: IconName; label: string }> = {
  follow_up_due: { icon: "bell", label: "Follow up" },
  interview_prep: { icon: "mic", label: "Prep" },
  nudge: { icon: "send", label: "Nudge" },
  maybe_ghosted: { icon: "ghost", label: "Gone quiet" },
  wishlist: { icon: "bookmark", label: "Saved" },
};

const WEEKLY_GOAL = 10;
const SKIP_KEY = (day: string) => `today-skipped:${day}`;

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function followUpNote(job: Job): string {
  return `Hi${job.recruiter ? ` ${job.recruiter.split(/[\s,@]/)[0]}` : ""},

I applied for the ${job.role} role at ${job.company}${job.date ? ` on ${new Date(`${job.date}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric" })}` : ""} and wanted to follow up. I'm still very interested and would love to hear about next steps. Happy to share anything else that would help.

Thanks for your time,
`;
}

type Hot = { company: string; role: { role: string; url: string; applicants: unknown[] } };

export function TodayView({ focusCopilot = false }: { focusCopilot?: boolean }) {
  const { bloom, openDetail, openEdit, openAdd } = useApp();
  const today = localTodayISO();
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [hot, setHot] = useState<Hot[] | null>(null);

  useEffect(() => {
    try {
      setSkipped(new Set(JSON.parse(localStorage.getItem(SKIP_KEY(today)) || "[]")));
    } catch {
      /* private mode */
    }
  }, [today]);

  useEffect(() => {
    fetch("/api/discover?sort=recent", { headers: authHeaders(), cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setHot(d.ok ? (d.hot as Hot[]).slice(0, 4) : []))
      .catch(() => setHot([]));
  }, [bloom.myJobs.length]);

  const jobs = bloom.myJobs;
  const byId = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const summary = useMemo(() => summarizePipeline(jobs, today), [jobs, today]);
  const queue = useMemo(() => buildTodayQueue(jobs, today).filter((q) => !skipped.has(q.appId)), [jobs, today, skipped]);
  const firstName = (bloom.user?.name || "").split(" ")[0];

  function skip(item: QueueItem) {
    const next = new Set(skipped).add(item.appId);
    setSkipped(next);
    try {
      localStorage.setItem(SKIP_KEY(today), JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
    toast(`Skipped ${item.company} for today`, {
      action: {
        label: "Undo",
        onClick: () =>
          setSkipped((s) => {
            const n = new Set(s);
            n.delete(item.appId);
            try {
              localStorage.setItem(SKIP_KEY(today), JSON.stringify([...n]));
            } catch {
              /* ignore */
            }
            return n;
          }),
      },
    });
  }

  function change(job: Job, data: Record<string, string>, message: string) {
    const prev: Record<string, string> = {};
    for (const k of Object.keys(data)) prev[k] = String((job as unknown as Record<string, unknown>)[k] ?? "");
    void bloom.updateJob(job.id, data, { silent: true });
    toast(message, { action: { label: "Undo", onClick: () => void bloom.updateJob(job.id, prev, { silent: true }) } });
  }

  async function copyNote(job: Job) {
    try {
      await navigator.clipboard.writeText(followUpNote(job));
      toast.success("Follow-up note copied — paste it into an email");
    } catch {
      toast.error("Couldn't copy. Open the application to write it.");
    }
  }

  function actions(item: QueueItem) {
    const job = byId.get(item.appId);
    if (!job) return null;
    const later = addDaysISO(today, 7);
    switch (item.kind) {
      case "follow_up_due":
      case "nudge":
        return (
          <>
            <Button size="sm" onClick={() => change(job, { followup: later }, `${job.company}: next follow-up in a week`)}>
              <Icon name="check" /> Followed up
            </Button>
            <Button size="sm" variant="outline" onClick={() => copyNote(job)}>
              <Icon name="copy" /> Copy note
            </Button>
          </>
        );
      case "maybe_ghosted":
        return (
          <>
            <Button size="sm" onClick={() => change(job, { status: "Ghosted" }, `${job.company}: ${job.status} → Ghosted`)}>
              <Icon name="ghost" /> Mark ghosted
            </Button>
            <Button size="sm" variant="outline" onClick={() => change(job, { followup: later }, `${job.company}: checking again in a week`)}>
              Still waiting
            </Button>
          </>
        );
      case "interview_prep":
        return (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/interview-prep?q=${encodeURIComponent(job.company)}`}>
              <Icon name="mic" /> Community prep notes
            </Link>
          </Button>
        );
      case "wishlist":
        return (
          <>
            <Button size="sm" onClick={() => openEdit(job, { status: "Applied", date: today })}>
              <Icon name="check" /> I applied
            </Button>
            {job.url && (
              <Button size="sm" variant="outline" asChild>
                <a href={job.url} target="_blank" rel="noopener noreferrer">
                  Posting <Icon name="arrow-up-right" />
                </a>
              </Button>
            )}
          </>
        );
    }
  }

  const weekPct = Math.min(100, Math.round((summary.appliedLast7Days / WEEKLY_GOAL) * 100));

  return (
    <div className="today">
      <header className="today-head">
        <div>
          <div className="today-hello">
            {greeting()}
            {firstName ? `, ${firstName}` : ""}
          </div>
          <p className="text-sm text-ink-muted">
            {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
            {queue.length > 0 ? ` · ${queue.length} thing${queue.length === 1 ? "" : "s"} to look at` : " · you’re all caught up"}
          </p>
        </div>
      </header>

      <CopilotBox key={focusCopilot ? "focus" : "idle"} autoFocus={focusCopilot} />

      <div className="today-grid">
        <section className="today-queue" aria-labelledby="next-h">
          <h2 id="next-h" className="today-h">
            Next up
          </h2>
          {jobs.length === 0 ? (
            <EmptyState
              icon="🌱"
              title="Your tracker is empty"
              description="Add your first application, or find roles your community is applying to."
              action={
                <div className="flex gap-2">
                  <Button onClick={openAdd}>
                    <Icon name="plus" /> Add application
                  </Button>
                  <Button variant="outline" asChild>
                    <Link href="/discover">Browse Discover</Link>
                  </Button>
                </div>
              }
            />
          ) : queue.length === 0 ? (
            <EmptyState
              icon="✨"
              title="Nothing needs you right now"
              description="No follow-ups due and nothing has gone quiet. A good day to apply somewhere new."
              action={
                <Button variant="outline" asChild>
                  <Link href="/discover">Find a role in Discover</Link>
                </Button>
              }
            />
          ) : (
            <ol className="queue">
              {queue.slice(0, 12).map((item) => {
                const k = KIND[item.kind];
                return (
                  <li key={item.appId} className={`queue-item q-${item.kind}`}>
                    <span className="queue-icon" aria-hidden>
                      <Icon name={k.icon} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="queue-top">
                        <span className="queue-kind">{k.label}</span>
                        <StatusPill status={item.status} size="sm" />
                      </div>
                      <button type="button" className="queue-title" onClick={() => openDetail(item.appId)}>
                        {item.company} <span className="text-ink-muted font-normal">· {item.role}</span>
                      </button>
                      <p className="queue-reason">{item.reason}</p>
                      <div className="queue-actions">
                        {actions(item)}
                        <button type="button" className="dv-link ml-auto" onClick={() => skip(item)}>
                          Skip today
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <aside className="today-side" aria-label="Your week">
          <section className="set-card">
            <h2 className="today-h">This week</h2>
            <div className="week-goal">
              <div className="flex justify-between text-sm">
                <span className="text-ink-strong font-semibold">
                  {summary.appliedLast7Days} / {WEEKLY_GOAL} applications
                </span>
                <span className="text-ink-muted">last 7 days</span>
              </div>
              <div className="week-bar" role="progressbar" aria-valuemin={0} aria-valuemax={WEEKLY_GOAL} aria-valuenow={summary.appliedLast7Days} aria-label="Weekly applications goal">
                <span style={{ width: `${weekPct}%` }} />
              </div>
            </div>
            <div className="stats-row today-stats">
              <StatCard value={summary.active} label="Active" />
              <StatCard value={summary.interviewsInFlight} label="In interviews" tone="info" />
              <StatCard value={`${Math.round(summary.responseRate * 100)}%`} label="Response rate" tone="calm" />
              <StatCard value={summary.offers} label="Offers" tone="success" />
            </div>
          </section>

          <section className="set-card">
            <h2 className="today-h">Hot in your community</h2>
            {hot === null ? (
              <div className="dv-sk-line w-2/3" aria-label="Loading" />
            ) : hot.length === 0 ? (
              <p className="text-sm text-ink-muted">Nothing trending this week. Check Discover for everything your community is applying to.</p>
            ) : (
              <ul className="hot-mini">
                {hot.map((h) => (
                  <li key={`${h.company}-${h.role.role}`}>
                    <Link href={`/discover?q=${encodeURIComponent(h.company)}`} className="hot-mini-link">
                      <span className="font-semibold text-ink-strong">{h.company}</span>
                      <span className="truncate text-ink-muted">{h.role.role}</span>
                      <span className="text-xs text-ink-muted ml-auto whitespace-nowrap">{h.role.applicants.length} applied</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/discover" className="dv-link mt-1">
              Open Discover <Icon name="arrow-right" />
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
