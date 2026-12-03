/**
 * Discover feed tests (pure, no DB).
 * Run: npx tsx tests/discover-feed.test.ts   (part of `npm test`)
 */
import assert from "node:assert/strict";
import { buildDiscoverFeed, type FeedApplication, type FeedPost } from "@/lib/core/discover-feed";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.log(`  ✗ ${name}\n    ${(err as Error).message}`);
    failed++;
  }
}

const ME = "me";
const TODAY = "2026-11-23";
function app(p: Partial<FeedApplication>): FeedApplication {
  return { company: "", role: "", url: "", location: "", status: "Applied", date: "", added: "", ownerUid: "u1", ownerName: "Maya", ...p };
}
function post(p: Partial<FeedPost>): FeedPost {
  return { id: "p1", company: "", role: "", url: "https://x.co", location: "", notes: "", ownerUid: "u2", ownerName: "Arjun", postedAt: "2026-11-20T10:00:00Z", ...p };
}
const feed = (applications: FeedApplication[], posts: FeedPost[] = [], filters = {}, dismissed: string[] = []) =>
  buildDiscoverFeed({ applications, posts, myUid: ME, dismissedKeys: new Set(dismissed), filters, today: TODAY });

console.log("discover feed");

test("groups other members' applications by company and role", () => {
  const f = feed([
    app({ company: "Datadog", role: "SWE II", ownerUid: "u1", ownerName: "Maya", date: "2026-11-15", reachedInterview: true, status: "Interview" }),
    app({ company: "datadog ", role: "swe ii", ownerUid: "u2", ownerName: "Arjun", date: "2026-11-19", status: "OA", reachedOA: true }),
  ]);
  assert.equal(f.companies.length, 1);
  const c = f.companies[0];
  assert.equal(c.roles.length, 1);
  assert.equal(c.applicationCount, 2);
  assert.deepEqual(c.applicantNames, ["Maya", "Arjun"]);
  assert.equal(c.roles[0].furthestStage, "Interview");
  assert.equal(c.stages.oa, 1);
  assert.equal(c.stages.interview, 1);
  assert.equal(c.latestActivity, "2026-11-19");
});

test("merges fuzzy company names (suffixes, containment)", () => {
  const f = feed([app({ company: "Burford Capital", role: "Analyst" }), app({ company: "Burford", role: "Analyst", ownerUid: "u2" })]);
  assert.equal(f.companies.length, 1);
});

test("hides companies you track by default, shows them with includeTracked and marks your role", () => {
  const apps = [
    app({ company: "Stripe", role: "SWE", ownerUid: "u1" }),
    app({ company: "Stripe", role: "Backend", ownerUid: "u2" }),
    app({ company: "Stripe", role: "SWE", ownerUid: ME, status: "Interview" }),
  ];
  assert.equal(feed(apps).companies.length, 0);
  const f = feed(apps, [], { includeTracked: true });
  const c = f.companies[0];
  assert.equal(c.tracked, true);
  const swe = c.roles.find((r) => r.role === "SWE")!;
  assert.deepEqual(swe.inMyTracker, { status: "Interview" });
  // your own application never counts as an applicant
  assert.equal(swe.applicants.length, 1);
  // untracked roles sort first
  assert.equal(c.roles[0].role, "Backend");
  assert.equal(f.counts.tracked, 1);
});

test("keepKeys keeps a just-added company visible", () => {
  const apps = [app({ company: "Plaid", role: "Data" }), app({ company: "Plaid", role: "Data", ownerUid: ME, status: "Want to Apply" })];
  assert.equal(feed(apps).companies.length, 0);
  const f = feed(apps, [], { keepKeys: ["plaid"] });
  assert.equal(f.companies.length, 1);
  assert.deepEqual(f.companies[0].roles[0].inMyTracker, { status: "Want to Apply" });
});

test("job board posts become shares on the same role card", () => {
  const f = feed([app({ company: "Vercel", role: "Frontend Engineer" })], [post({ company: "Vercel", role: "frontend engineer", notes: "referral ok" })]);
  const r = f.companies[0].roles[0];
  assert.equal(f.companies[0].shared, true);
  assert.equal(r.shares.length, 1);
  assert.equal(r.shares[0].notes, "referral ok");
  assert.equal(r.applicants.length, 1);
});

test("shared-only filter recreates the old board, including tracked companies", () => {
  const f = feed(
    [app({ company: "Stripe", role: "SWE", ownerUid: ME }), app({ company: "Plaid", role: "Data" })],
    [post({ company: "Stripe", role: "Payments" })],
    { sharedOnly: true }
  );
  assert.deepEqual(f.companies.map((c) => c.company), ["Stripe"]);
  assert.equal(f.companies[0].roles.length, 1);
});

test("hasLink keeps only roles with a posting link", () => {
  const f = feed([app({ company: "A Co", role: "R1", url: "https://a.co" }), app({ company: "A Co", role: "R2" }), app({ company: "B Co", role: "R3" })], [], { hasLink: true });
  assert.deepEqual(f.companies.map((c) => c.company), ["A Co"]);
  assert.deepEqual(f.companies[0].roles.map((r) => r.role), ["R1"]);
});

test("dismissed companies are hidden, counted, and listed under dismissedOnly", () => {
  const apps = [app({ company: "Retool", role: "PE" }), app({ company: "Plaid", role: "Data" })];
  const f = feed(apps, [], {}, ["retool"]);
  assert.deepEqual(f.companies.map((c) => c.company), ["Plaid"]);
  assert.equal(f.counts.dismissed, 1);
  assert.deepEqual(feed(apps, [], { dismissedOnly: true }, ["retool"]).companies.map((c) => c.company), ["Retool"]);
});

test("search matches company, role or location", () => {
  const apps = [app({ company: "Duolingo", role: "Growth SWE", location: "Pittsburgh" }), app({ company: "Plaid", role: "Data" })];
  assert.deepEqual(feed(apps, [], { q: "pitts" }).companies.map((c) => c.company), ["Duolingo"]);
  assert.deepEqual(feed(apps, [], { q: "plaid" }).companies.map((c) => c.company), ["Plaid"]);
});

test("hot: 2+ members within 7 days, not already tracked", () => {
  const f = feed([
    app({ company: "Datadog", role: "SWE II", ownerUid: "u1", date: "2026-11-20" }),
    app({ company: "Datadog", role: "SWE II", ownerUid: "u2", date: "2026-11-21" }),
    app({ company: "Retool", role: "PE", ownerUid: "u1", date: "2026-10-01" }),
    app({ company: "Retool", role: "PE", ownerUid: "u2", date: "2026-10-02" }),
  ]);
  assert.deepEqual(f.hot.map((h) => h.company), ["Datadog"]);
});

test("sorts by recent, popular and alpha", () => {
  const apps = [
    app({ company: "Zeta", role: "a", date: "2026-11-01", ownerUid: "u1" }),
    app({ company: "Zeta", role: "a", date: "2026-11-01", ownerUid: "u2" }),
    app({ company: "Alpha", role: "a", date: "2026-11-20" }),
  ];
  assert.deepEqual(feed(apps).companies.map((c) => c.company), ["Alpha", "Zeta"]);
  assert.deepEqual(feed(apps, [], { sort: "popular" }).companies.map((c) => c.company), ["Zeta", "Alpha"]);
  assert.deepEqual(feed(apps, [], { sort: "alpha" }).companies.map((c) => c.company), ["Alpha", "Zeta"]);
});

console.log(`\n${failed ? "✗" : "✓"} ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
