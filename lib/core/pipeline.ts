/**
 * Pure pipeline analysis over one person's applications (no I/O), shared by
 * the MCP `get_pipeline_summary` tool, the /today queue and the daily email.
 */

export interface PipelineApp {
  id: string;
  company: string;
  role: string;
  status: string;
  /** Applied date YYYY-MM-DD (may be empty). */
  date: string;
  /** Follow-up date YYYY-MM-DD (may be empty). */
  followup: string;
  /** ISO timestamps. */
  added: string;
  updated: string;
  url?: string;
}

const ACTIVE = new Set(["Applied", "OA", "Phone Screen", "Interview", "Waiting"]);
const RESPONDED = new Set(["OA", "Phone Screen", "Interview", "Offer", "Rejected", "Withdrawn"]);
/** Statuses where silence means the company hasn't replied yet. */
const AWAITING_REPLY = new Set(["Applied", "Waiting"]);

export const GHOST_AFTER_DAYS = 21;
export const NUDGE_AFTER_DAYS = 10;

const DAY_MS = 86_400_000;
const dayOf = (iso: string) => (iso || "").slice(0, 10);
export function daysBetween(fromDay: string, toDay: string): number {
  if (!fromDay || !toDay) return 0;
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / DAY_MS);
}

/** Last day anything happened on an application (status change/edit, else applied date). */
export function lastTouched(a: PipelineApp): string {
  const u = dayOf(a.updated);
  const d = a.date || dayOf(a.added);
  return u > d ? u : d;
}

export interface PipelineSummary {
  total: number;
  byStatus: Record<string, number>;
  active: number;
  wantToApply: number;
  /** Share of real applications (not wishlist) that got any response. */
  responseRate: number;
  appliedLast7Days: number;
  interviewsInFlight: number;
  offers: number;
}

export function summarizePipeline(apps: PipelineApp[], today: string): PipelineSummary {
  const byStatus: Record<string, number> = {};
  for (const a of apps) byStatus[a.status] = (byStatus[a.status] || 0) + 1;
  const real = apps.filter((a) => a.status !== "Want to Apply");
  const responded = real.filter((a) => RESPONDED.has(a.status)).length;
  return {
    total: apps.length,
    byStatus,
    active: apps.filter((a) => ACTIVE.has(a.status)).length,
    wantToApply: byStatus["Want to Apply"] || 0,
    responseRate: real.length ? Math.round((responded / real.length) * 100) / 100 : 0,
    appliedLast7Days: real.filter((a) => a.date && daysBetween(a.date, today) <= 7 && daysBetween(a.date, today) >= 0).length,
    interviewsInFlight: (byStatus["Interview"] || 0) + (byStatus["Phone Screen"] || 0) + (byStatus["OA"] || 0),
    offers: byStatus["Offer"] || 0,
  };
}

export type QueueKind = "follow_up_due" | "nudge" | "maybe_ghosted" | "interview_prep" | "wishlist";

export interface QueueItem {
  kind: QueueKind;
  appId: string;
  company: string;
  role: string;
  status: string;
  /** Short human reason, e.g. "Follow-up was due 2 days ago". */
  reason: string;
  /** Suggested status change, if any (applied via one click with undo). */
  suggestStatus?: string;
  /** Higher = more urgent. */
  priority: number;
  days: number;
}

/**
 * The "Next up" queue for /today:
 * - follow-ups due today or overdue,
 * - interviews / screens / OAs in flight (prep),
 * - applications silent for NUDGE_AFTER_DAYS (send a follow-up),
 * - silent for GHOST_AFTER_DAYS (suggest marking Ghosted),
 * - oldest "Want to Apply" bookmarks (apply or drop).
 * Each application appears at most once, under its most urgent reason.
 */
export function buildTodayQueue(apps: PipelineApp[], today: string, opts: { wishlistLimit?: number } = {}): QueueItem[] {
  const items: QueueItem[] = [];
  for (const a of apps) {
    const base = { appId: a.id, company: a.company, role: a.role, status: a.status };
    if (a.followup && a.followup <= today && !["Rejected", "Withdrawn", "Ghosted", "Offer"].includes(a.status)) {
      const late = daysBetween(a.followup, today);
      items.push({ ...base, kind: "follow_up_due", days: late, priority: 100 + late, reason: late === 0 ? "Follow-up is due today" : `Follow-up was due ${late} day${late === 1 ? "" : "s"} ago` });
      continue;
    }
    if (["Interview", "Phone Screen", "OA"].includes(a.status)) {
      const since = daysBetween(lastTouched(a), today);
      items.push({ ...base, kind: "interview_prep", days: since, priority: 80 - Math.min(since, 30), reason: a.status === "OA" ? "Online assessment in progress — practice and submit" : `${a.status} stage — prep with your community's notes` });
      continue;
    }
    if (AWAITING_REPLY.has(a.status)) {
      const silent = daysBetween(lastTouched(a), today);
      if (silent >= GHOST_AFTER_DAYS) {
        items.push({ ...base, kind: "maybe_ghosted", days: silent, priority: 40 + Math.min(silent - GHOST_AFTER_DAYS, 30), reason: `No reply in ${silent} days`, suggestStatus: "Ghosted" });
      } else if (silent >= NUDGE_AFTER_DAYS) {
        items.push({ ...base, kind: "nudge", days: silent, priority: 60 + silent, reason: `${silent} days since you applied — a short follow-up often gets a reply` });
      }
    }
  }
  const wishlist = apps
    .filter((a) => a.status === "Want to Apply")
    .map((a) => ({ a, age: daysBetween(dayOf(a.added), today) }))
    .filter((x) => x.age >= 3)
    .sort((x, y) => y.age - x.age)
    .slice(0, opts.wishlistLimit ?? 3);
  for (const { a, age } of wishlist) {
    items.push({ appId: a.id, company: a.company, role: a.role, status: a.status, kind: "wishlist", days: age, priority: 20 + Math.min(age, 20), reason: `Saved ${age} days ago — apply or let it go` });
  }
  return items.sort((x, y) => y.priority - x.priority);
}
