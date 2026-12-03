import { companyKey, isSameCompany, roleKey } from "@/lib/company-match";

/**
 * Pure Discover aggregation (no DB, no I/O) so it can be unit tested and
 * reused by the API, MCP tools and the daily email.
 *
 * One feed of company cards built from two sources:
 *   1. roles community members applied to (applications), and
 *   2. roles someone shared to the job board (posts).
 */

export interface FeedApplication {
  company: string;
  role: string;
  url: string;
  location: string;
  status: string;
  /** Applied date (YYYY-MM-DD) — may be empty. */
  date: string;
  /** ISO timestamp the row was created; fallback when `date` is empty. */
  added: string;
  ownerUid: string;
  ownerName: string;
  reachedApplied?: boolean;
  reachedOA?: boolean;
  reachedPhoneScreen?: boolean;
  reachedInterview?: boolean;
  reachedOffer?: boolean;
}

export interface FeedPost {
  id: string;
  company: string;
  role: string;
  url: string;
  location: string;
  notes: string;
  ownerUid: string;
  ownerName: string;
  postedAt: string;
}

export type DiscoverSort = "recent" | "popular" | "alpha";

export interface DiscoverFilters {
  q?: string;
  sort?: DiscoverSort;
  /** Only roles that have a posting link. */
  hasLink?: boolean;
  /** Only roles shared to the job board (the old Job Board view). Includes companies you track. */
  sharedOnly?: boolean;
  /** Include companies already in your tracker (hidden by default). */
  includeTracked?: boolean;
  /** Show only the companies you dismissed (to restore them). */
  dismissedOnly?: boolean;
  /** Company keys to keep visible even if now tracked (e.g. ones you just added a role from, so the card doesn't vanish mid-session). */
  keepKeys?: string[];
}

export interface DiscoverApplicant {
  uid: string;
  name: string;
  status: string;
}

export interface DiscoverShare {
  postId: string;
  uid: string;
  name: string;
  notes: string;
  postedAt: string;
}

export interface DiscoverRole {
  key: string;
  role: string;
  url: string;
  location: string;
  /** Most recent activity on this role (applied date or share date), YYYY-MM-DD. */
  latestActivity: string;
  /** Other members who applied (never you). */
  applicants: DiscoverApplicant[];
  /** Furthest funnel stage any applicant reached ("" if none applied yet). */
  furthestStage: string;
  shares: DiscoverShare[];
  /** Set when this exact role is already in your tracker. */
  inMyTracker: { status: string } | null;
  /** 2+ members applied within the last 7 days. */
  hot: boolean;
}

export interface StageCounts {
  applied: number;
  oa: number;
  phone: number;
  interview: number;
  offer: number;
}

export interface DiscoverCompany {
  key: string;
  company: string;
  roles: DiscoverRole[];
  /** Distinct other members who applied anywhere at this company. */
  applicantNames: string[];
  applicantUids: string[];
  /** Number of applications by other members. */
  applicationCount: number;
  /** How many of those applications reached each stage (sticky). */
  stages: StageCounts;
  latestActivity: string;
  /** You have at least one application at this company. */
  tracked: boolean;
  shared: boolean;
  dismissed: boolean;
}

export interface HotRole {
  companyKey: string;
  company: string;
  role: DiscoverRole;
}

export interface DiscoverFeed {
  companies: DiscoverCompany[];
  hot: HotRole[];
  counts: { visible: number; shared: number; tracked: number; dismissed: number };
}

const HOT_WINDOW_DAYS = 7;
const HOT_MIN_APPLICANTS = 2;

function day(s: string): string {
  return String(s || "").slice(0, 10);
}

function furthestOf(a: FeedApplication): string {
  if (a.reachedOffer || a.status === "Offer") return "Offer";
  if (a.reachedInterview || a.status === "Interview") return "Interview";
  if (a.reachedPhoneScreen || a.status === "Phone Screen") return "Phone Screen";
  if (a.reachedOA || a.status === "OA") return "OA";
  if (a.reachedApplied || a.status === "Applied" || a.status === "Waiting") return "Applied";
  return a.status === "Want to Apply" ? "Want to Apply" : "Applied";
}

const STAGE_RANK: Record<string, number> = {
  "Want to Apply": 0,
  Applied: 1,
  OA: 2,
  "Phone Screen": 3,
  Interview: 4,
  Offer: 5,
};

function addDays(isoDay: string, n: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function buildDiscoverFeed(input: {
  applications: FeedApplication[];
  posts: FeedPost[];
  myUid: string;
  dismissedKeys: Set<string>;
  filters?: DiscoverFilters;
  /** Today as YYYY-MM-DD (injectable for tests). */
  today?: string;
}): DiscoverFeed {
  const { applications, posts, myUid, dismissedKeys } = input;
  const f = input.filters ?? {};
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const hotSince = addDays(today, -HOT_WINDOW_DAYS);

  const mine = applications.filter((a) => a.ownerUid === myUid && a.company);
  const others = applications.filter((a) => a.ownerUid !== myUid && a.company);

  // Group by company key, merging fuzzy-equal names into the first-seen key.
  const companies = new Map<string, DiscoverCompany>();
  const roleMaps = new Map<string, Map<string, DiscoverRole>>();
  const keyFor = (name: string): string => {
    const k = companyKey(name);
    if (companies.has(k)) return k;
    for (const existing of companies.keys()) if (isSameCompany(existing, k)) return existing;
    return k;
  };
  const ensureCompany = (name: string): [DiscoverCompany, Map<string, DiscoverRole>] => {
    const k = keyFor(name);
    let c = companies.get(k);
    if (!c) {
      c = {
        key: k,
        company: name.trim(),
        roles: [],
        applicantNames: [],
        applicantUids: [],
        applicationCount: 0,
        stages: { applied: 0, oa: 0, phone: 0, interview: 0, offer: 0 },
        latestActivity: "",
        tracked: false,
        shared: false,
        dismissed: dismissedKeys.has(k),
      };
      companies.set(k, c);
      roleMaps.set(k, new Map());
    }
    return [c, roleMaps.get(k)!];
  };
  const ensureRole = (map: Map<string, DiscoverRole>, role: string): DiscoverRole => {
    const rk = roleKey(role) || "(unspecified role)";
    let r = map.get(rk);
    if (!r) {
      r = {
        key: rk,
        role: role.trim() || "Unspecified role",
        url: "",
        location: "",
        latestActivity: "",
        applicants: [],
        furthestStage: "",
        shares: [],
        inMyTracker: null,
        hot: false,
      };
      map.set(rk, r);
    }
    return r;
  };

  for (const a of others) {
    const [c, roles] = ensureCompany(a.company);
    const r = ensureRole(roles, a.role);
    const when = day(a.date || a.added);
    c.applicationCount++;
    if (!c.applicantUids.includes(a.ownerUid)) {
      c.applicantUids.push(a.ownerUid);
      if (a.ownerName) c.applicantNames.push(a.ownerName);
    }
    if (when > c.latestActivity) c.latestActivity = when;
    if (when > r.latestActivity) r.latestActivity = when;
    if (!r.url && a.url) r.url = a.url;
    if (!r.location && a.location) r.location = a.location;
    const stage = furthestOf(a);
    if (!r.applicants.some((p) => p.uid === a.ownerUid)) r.applicants.push({ uid: a.ownerUid, name: a.ownerName, status: a.status });
    if ((STAGE_RANK[stage] ?? 0) > (STAGE_RANK[r.furthestStage] ?? -1)) r.furthestStage = stage;
    if (a.reachedApplied || STAGE_RANK[stage] >= 1) c.stages.applied++;
    if (a.reachedOA || stage === "OA") c.stages.oa++;
    if (a.reachedPhoneScreen || stage === "Phone Screen") c.stages.phone++;
    if (a.reachedInterview || stage === "Interview" || stage === "Offer") c.stages.interview++;
    if (a.reachedOffer || stage === "Offer") c.stages.offer++;
  }

  for (const p of posts) {
    if (!p.company) continue;
    const [c, roles] = ensureCompany(p.company);
    const r = ensureRole(roles, p.role);
    const when = day(p.postedAt);
    c.shared = true;
    if (when > c.latestActivity) c.latestActivity = when;
    if (when > r.latestActivity) r.latestActivity = when;
    if (p.url) r.url = r.url || p.url;
    if (!r.location && p.location) r.location = p.location;
    r.shares.push({ postId: p.id, uid: p.ownerUid, name: p.ownerName, notes: p.notes, postedAt: p.postedAt });
  }

  // Mark what's already in my tracker.
  for (const c of companies.values()) {
    const myAtCompany = mine.filter((m) => isSameCompany(m.company, c.key));
    c.tracked = myAtCompany.length > 0;
    for (const r of roleMaps.get(c.key)!.values()) {
      const match = myAtCompany.find((m) => roleKey(m.role) === r.key);
      r.inMyTracker = match ? { status: match.status } : null;
      const recent = r.applicants.length >= HOT_MIN_APPLICANTS && r.latestActivity >= hotSince;
      r.hot = recent && !r.inMyTracker;
    }
  }

  // ---- filters ----
  const q = (f.q || "").trim().toLowerCase();
  const counts = { visible: 0, shared: 0, tracked: 0, dismissed: 0 };
  const out: DiscoverCompany[] = [];
  for (const c of companies.values()) {
    if (c.dismissed) counts.dismissed++;
    if (c.tracked) counts.tracked++;
    if (c.shared) counts.shared++;

    if (f.dismissedOnly ? !c.dismissed : c.dismissed) continue;
    const kept = f.keepKeys?.includes(c.key) ?? false;
    if (!f.dismissedOnly && c.tracked && !f.includeTracked && !f.sharedOnly && !kept) continue;

    let roles = [...roleMaps.get(c.key)!.values()];
    if (f.sharedOnly) roles = roles.filter((r) => r.shares.length > 0);
    if (f.hasLink) roles = roles.filter((r) => r.url);
    if (q && !c.company.toLowerCase().includes(q)) {
      roles = roles.filter((r) => r.role.toLowerCase().includes(q) || r.location.toLowerCase().includes(q));
    }
    if (roles.length === 0) continue;

    roles.sort(
      (a, b) =>
        Number(!!a.inMyTracker) - Number(!!b.inMyTracker) ||
        b.latestActivity.localeCompare(a.latestActivity) ||
        a.role.localeCompare(b.role)
    );
    out.push({ ...c, roles });
  }

  const sort = f.sort ?? "recent";
  out.sort((a, b) => {
    if (sort === "alpha") return a.company.localeCompare(b.company);
    if (sort === "popular") {
      const pa = a.applicantUids.length + a.roles.reduce((n, r) => n + r.shares.length, 0);
      const pb = b.applicantUids.length + b.roles.reduce((n, r) => n + r.shares.length, 0);
      return pb - pa || b.latestActivity.localeCompare(a.latestActivity);
    }
    return b.latestActivity.localeCompare(a.latestActivity) || a.company.localeCompare(b.company);
  });
  counts.visible = out.length;

  // Hot strip ignores the "tracked" and filter toggles (except dismissal) so it stays a stable "what's moving" signal.
  const hot: HotRole[] = [];
  for (const c of companies.values()) {
    if (c.dismissed) continue;
    for (const r of roleMaps.get(c.key)!.values()) if (r.hot) hot.push({ companyKey: c.key, company: c.company, role: r });
  }
  hot.sort((a, b) => b.role.applicants.length - a.role.applicants.length || b.role.latestActivity.localeCompare(a.role.latestActivity));

  return { companies: out, hot: hot.slice(0, 8), counts };
}
