import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { activityLog, applicationUserStatus } from "@/db/schema";
import { namesByIds } from "@/db/activity";
import { requireScope, withIdempotency, type Scope } from "@/lib/agent-tokens";
import { companyKey, isSameCompany, roleKey } from "@/lib/company-match";
import { createApplication, listCommunityApplications, updateApplication } from "@/lib/core/applications";
import type { Actor } from "@/lib/core/actor";
import { getDiscoverFeed } from "@/lib/core/discover";
import { createJobPost } from "@/lib/core/jobboard";
import { prefillFromUrl } from "@/lib/core/prefill";
import { buildTodayQueue, summarizePipeline } from "@/lib/core/pipeline";
import { CreateApplicationSchema, UpdateApplicationSchema, parseOr400, type Application } from "@/lib/core/schemas";
import { enumToStatus } from "@/lib/enums";
import { HttpError } from "@/lib/http-error";
import { STATUSES } from "@/lib/types";

/**
 * Agent tools, shared by the MCP server (/api/mcp) and the in-app copilot.
 * Each tool declares the scopes it needs; writes support `dry_run` (returns
 * the would-be change without writing) and `idempotency_key` (safe retries).
 */

type Json = Record<string, unknown>;

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  scopes: Scope[];
  /** Writes data (clients may ask the user to confirm). */
  write: boolean;
  inputSchema: Json;
  run: (actor: Actor, args: Json) => Promise<Json>;
}

const STATUS_ENUM = [...STATUSES];
const str = (description: string, extra: Json = {}) => ({ type: "string", description, ...extra });
const bool = (description: string) => ({ type: "boolean", description });
const DRY_RUN = bool("Preview the change without writing anything.");
const IDEMPOTENCY = str("Optional unique key; retrying with the same key returns the first result instead of writing twice.");

const APP_FIELDS: Json = {
  company: str("Company name"),
  role: str("Job title"),
  status: str("Pipeline status", { enum: STATUS_ENUM }),
  url: str("Job posting URL (http/https)"),
  location: str("Location, e.g. 'NYC' or 'Remote'"),
  date: str("Applied date, YYYY-MM-DD"),
  followup: str("Follow-up date, YYYY-MM-DD"),
  priority: str("Priority", { enum: ["High", "Medium", "Low"] }),
  salary: str("Salary range"),
  recruiter: str("Recruiter or contact"),
  notes: str("Free-form notes"),
  description: str("Job description text"),
};

const today = () => new Date().toISOString().slice(0, 10);

async function myApplications(actor: Actor): Promise<Application[]> {
  return (await listCommunityApplications(actor)).filter((a) => a.ownerUid === actor.userId);
}

/** Compact shape for agent output (no community fields, no empty strings). */
function slim(a: Application): Json {
  const out: Json = { id: a.id, company: a.company, role: a.role, status: a.status };
  for (const k of ["date", "location", "url", "priority", "followup", "salary", "recruiter", "notes"] as const) if (a[k]) out[k] = a[k];
  if (a.starred) out.starred = true;
  out.updated = a.updated;
  return out;
}

function pickFields(args: Json): Json {
  const out: Json = {};
  for (const k of Object.keys(APP_FIELDS)) if (args[k] !== undefined && args[k] !== null) out[k] = args[k];
  return out;
}

function findDuplicate(apps: Application[], company: string, role: string): Application | undefined {
  const rk = roleKey(role);
  return apps.find((a) => isSameCompany(a.company, companyKey(company)) && roleKey(a.role) === rk);
}

export const TOOLS: ToolDef[] = [
  {
    name: "list_applications",
    title: "List my applications",
    description: "List the user's job applications, newest first. Filter by status and/or a text query over company, role and location.",
    scopes: ["applications:read"],
    write: false,
    inputSchema: {
      type: "object",
      properties: {
        status: str("Only this status", { enum: STATUS_ENUM }),
        query: str("Case-insensitive text match on company, role or location"),
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Max results (default 50)" },
      },
    },
    async run(actor, args) {
      const q = String(args.query ?? "").toLowerCase().trim();
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200);
      const all = await myApplications(actor);
      const rows = all.filter(
        (a) => (!args.status || a.status === args.status) && (!q || `${a.company} ${a.role} ${a.location}`.toLowerCase().includes(q))
      );
      return { total: rows.length, applications: rows.slice(0, limit).map(slim) };
    },
  },
  {
    name: "get_application",
    title: "Get one application",
    description: "Full details of one application, including its job description and status timeline.",
    scopes: ["applications:read"],
    write: false,
    inputSchema: { type: "object", properties: { id: str("Application id") }, required: ["id"] },
    async run(actor, args) {
      const a = (await myApplications(actor)).find((x) => x.id === args.id);
      if (!a) throw new HttpError(404, "Application not found");
      const history = await db
        .select({ status: applicationUserStatus.status, at: applicationUserStatus.changedAt, via: applicationUserStatus.changedVia })
        .from(applicationUserStatus)
        .where(eq(applicationUserStatus.applicationId, a.id))
        .orderBy(asc(applicationUserStatus.changedAt));
      return {
        ...slim(a),
        description: a.description || undefined,
        lastEditedVia: a.lastEditedVia || undefined,
        timeline: history.map((h) => ({ status: enumToStatus(h.status), at: h.at.toISOString(), via: h.via || undefined })),
      };
    },
  },
  {
    name: "get_pipeline_summary",
    title: "Pipeline summary and next actions",
    description: "Counts by status, response rate, applications this week, plus the prioritized 'next up' queue (follow-ups due, interviews to prep, silent applications, possibly ghosted).",
    scopes: ["applications:read"],
    write: false,
    inputSchema: { type: "object", properties: {} },
    async run(actor) {
      const apps = await myApplications(actor);
      const t = today();
      return { today: t, summary: summarizePipeline(apps, t), nextUp: buildTodayQueue(apps, t).slice(0, 15) };
    },
  },
  {
    name: "create_application",
    title: "Add an application",
    description:
      "Add a job application to the user's tracker. Refuses exact duplicates (same company and role) unless allow_duplicate is true. Use status 'Want to Apply' for roles they haven't applied to yet.",
    scopes: ["applications:write"],
    write: true,
    inputSchema: {
      type: "object",
      properties: { ...APP_FIELDS, allow_duplicate: bool("Create even if the same company+role already exists"), dry_run: DRY_RUN, idempotency_key: IDEMPOTENCY },
      required: ["company", "role"],
    },
    async run(actor, args) {
      const fields = pickFields(args);
      const data = parseOr400(CreateApplicationSchema, fields);
      return withIdempotency(actor.userId, args.idempotency_key as string | undefined, "create_application", async () => {
        const dup = findDuplicate(await myApplications(actor), String(data.company), String(data.role));
        if (dup && !args.allow_duplicate) {
          return { created: false, reason: "duplicate", existing: slim(dup), hint: "Use update_application on the existing id, or pass allow_duplicate: true." };
        }
        if (args.dry_run) return { dryRun: true, wouldCreate: { status: "Applied", ...fields } };
        const { id } = await createApplication(actor, fields);
        return { created: true, id };
      });
    },
  },
  {
    name: "update_application",
    title: "Update an application",
    description: "Change fields on one of the user's applications (e.g. status after an email from a recruiter). Only the fields you pass change. Returns a before/after diff.",
    scopes: ["applications:write"],
    write: true,
    inputSchema: {
      type: "object",
      properties: { id: str("Application id"), ...APP_FIELDS, dry_run: DRY_RUN, idempotency_key: IDEMPOTENCY },
      required: ["id"],
    },
    async run(actor, args) {
      const fields = pickFields(args);
      parseOr400(UpdateApplicationSchema, { id: args.id, ...fields });
      const before = (await myApplications(actor)).find((a) => a.id === args.id);
      if (!before) throw new HttpError(404, "Application not found");
      const diff: Json = {};
      for (const [k, v] of Object.entries(fields)) {
        const prev = (before as unknown as Json)[k];
        if (String(prev ?? "") !== String(v)) diff[k] = { from: prev ?? "", to: v };
      }
      if (Object.keys(diff).length === 0) return { updated: false, reason: "no_changes", application: slim(before) };
      if (args.dry_run) return { dryRun: true, id: before.id, company: before.company, role: before.role, changes: diff };
      return withIdempotency(actor.userId, args.idempotency_key as string | undefined, "update_application", async () => {
        await updateApplication(actor, { id: before.id, ...fields });
        return { updated: true, id: before.id, company: before.company, role: before.role, changes: diff };
      });
    },
  },
  {
    name: "bulk_update_status",
    title: "Move many applications to one status",
    description: "Set the same status on several applications at once (e.g. mark a batch as Rejected). Use dry_run first to show the user what will change.",
    scopes: ["applications:write"],
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 100, description: "Application ids" },
        status: str("New status", { enum: STATUS_ENUM }),
        dry_run: DRY_RUN,
      },
      required: ["ids", "status"],
    },
    async run(actor, args) {
      const status = String(args.status);
      if (!(STATUSES as readonly string[]).includes(status)) throw new HttpError(400, `Unknown status "${status}"`);
      const ids = Array.isArray(args.ids) ? (args.ids as unknown[]).map(String).slice(0, 100) : [];
      const mine = new Map((await myApplications(actor)).map((a) => [a.id, a]));
      const results = [];
      for (const id of ids) {
        const a = mine.get(id);
        if (!a) results.push({ id, outcome: "not_found" });
        else if (a.status === status) results.push({ id, company: a.company, outcome: "unchanged" });
        else if (args.dry_run) results.push({ id, company: a.company, role: a.role, from: a.status, outcome: "would_update" });
        else {
          await updateApplication(actor, { id, status });
          results.push({ id, company: a.company, role: a.role, from: a.status, outcome: "updated" });
        }
      }
      return { status, dryRun: !!args.dry_run, results };
    },
  },
  {
    name: "save_job_from_url",
    title: "Save a job from its link",
    description:
      "Read a job posting URL (Greenhouse, Lever, Ashby, company careers pages…), extract company, role, location, salary and description, and add it to the tracker. Default status 'Want to Apply'; pass 'Applied' if the user already applied. Skips duplicates.",
    scopes: ["applications:write"],
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        url: str("Job posting URL (http/https)"),
        status: str("Initial status (default 'Want to Apply')", { enum: STATUS_ENUM }),
        company: str("Override the detected company"),
        role: str("Override the detected role"),
        notes: str("Notes to attach"),
        dry_run: DRY_RUN,
        idempotency_key: IDEMPOTENCY,
      },
      required: ["url"],
    },
    async run(actor, args) {
      const url = String(args.url ?? "").trim();
      return withIdempotency(actor.userId, args.idempotency_key as string | undefined, "save_job_from_url", async () => {
        const job = await prefillFromUrl(url);
        const status = String(args.status || "Want to Apply");
        const fields: Json = {
          company: String(args.company || job.company || "").trim(),
          role: String(args.role || job.role || "").trim(),
          url,
          location: job.location,
          salary: job.salary,
          description: job.description,
          notes: args.notes ? String(args.notes) : undefined,
          status,
          date: status === "Want to Apply" ? "" : today(),
        };
        if (!fields.company) throw new HttpError(422, "Couldn't tell which company this posting is for. Pass `company`.");
        if (!fields.role) fields.role = "Unknown role";
        const dup = findDuplicate(await myApplications(actor), String(fields.company), String(fields.role));
        if (dup) return { saved: false, reason: "already_tracked", existing: slim(dup), extracted: { company: fields.company, role: fields.role } };
        const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== ""));
        if (args.dry_run) return { dryRun: true, wouldSave: { ...clean, description: job.description ? `${job.description.slice(0, 200)}…` : undefined }, source: job.source };
        parseOr400(CreateApplicationSchema, clean);
        const { id } = await createApplication(actor, clean);
        return { saved: true, id, company: clean.company, role: clean.role, status, source: job.source };
      });
    },
  },
  {
    name: "search_discover",
    title: "Search Discover",
    description:
      "Search roles the user's community is applying to or has shared. Returns companies with roles, how many members applied, the furthest stage anyone reached, who shared it, and whether the user already tracks it.",
    scopes: ["discover:read"],
    write: false,
    inputSchema: {
      type: "object",
      properties: {
        query: str("Company, role or location text"),
        sort: str("Ordering", { enum: ["recent", "popular", "alpha"] }),
        has_link: bool("Only roles with a posting link"),
        shared_only: bool("Only roles shared to the job board"),
        include_tracked: bool("Include companies already in the user's tracker"),
        limit: { type: "integer", minimum: 1, maximum: 50, description: "Max companies (default 15)" },
      },
    },
    async run(actor, args) {
      const feed = await getDiscoverFeed(actor, {
        q: args.query,
        sort: args.sort,
        has: args.has_link ? "link" : "",
        source: args.shared_only ? "shared" : "all",
        show: args.include_tracked ? "tracked" : "",
      });
      const limit = Math.min(Math.max(Number(args.limit) || 15, 1), 50);
      return {
        hotThisWeek: feed.hot.map((h) => ({ company: h.company, role: h.role.role, applicants: h.role.applicants.length, url: h.role.url || undefined })),
        companies: feed.companies.slice(0, limit).map((c) => ({
          company: c.company,
          membersApplied: c.applicantUids.length,
          stages: c.stages,
          tracked: c.tracked,
          roles: c.roles.slice(0, 8).map((r) => ({
            role: r.role,
            url: r.url || undefined,
            location: r.location || undefined,
            applicants: r.applicants.length,
            furthestStage: r.furthestStage || undefined,
            sharedBy: r.shares.map((s) => s.name).filter(Boolean),
            inMyTracker: r.inMyTracker?.status,
            lastActivity: r.latestActivity,
          })),
        })),
        totalCompanies: feed.counts.visible,
      };
    },
  },
  {
    name: "add_discovered_role_to_tracker",
    title: "Add a Discover role to my tracker",
    description: "Save a role from Discover to the user's tracker (default status 'Want to Apply'), carrying over its posting link and location. Skips roles already tracked.",
    scopes: ["discover:read", "applications:write"],
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        company: str("Company name as shown in Discover"),
        role: str("Role title as shown in Discover"),
        status: str("Initial status (default 'Want to Apply')", { enum: STATUS_ENUM }),
        dry_run: DRY_RUN,
        idempotency_key: IDEMPOTENCY,
      },
      required: ["company", "role"],
    },
    async run(actor, args) {
      const company = String(args.company ?? "").trim();
      const role = String(args.role ?? "").trim();
      if (!company || !role) throw new HttpError(400, "company and role are required");
      return withIdempotency(actor.userId, args.idempotency_key as string | undefined, "add_discovered_role_to_tracker", async () => {
        const dup = findDuplicate(await myApplications(actor), company, role);
        if (dup) return { added: false, reason: "already_tracked", existing: slim(dup) };
        const feed = await getDiscoverFeed(actor, { q: company, show: "tracked" });
        const card = feed.companies.find((c) => isSameCompany(c.key, companyKey(company)));
        const match = card?.roles.find((r) => r.key === roleKey(role));
        const fields = {
          company: card?.company ?? company,
          role: match?.role ?? role,
          url: match?.url || "",
          location: match?.location || "",
          status: String(args.status || "Want to Apply"),
          date: args.status && args.status !== "Want to Apply" ? today() : "",
        };
        if (args.dry_run) return { dryRun: true, wouldAdd: fields, foundInDiscover: !!match };
        const { id } = await createApplication(actor, fields);
        return { added: true, id, ...fields, foundInDiscover: !!match };
      });
    },
  },
  {
    name: "share_job",
    title: "Share a job with my community",
    description: "Post a job opening to the community's Discover feed (needs a posting URL). Ask the user before sharing.",
    scopes: ["discover:write"],
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        company: str("Company"),
        role: str("Role"),
        url: str("Posting URL (http/https)"),
        location: str("Location"),
        notes: str("Why it's worth applying, referral info, etc."),
        dry_run: DRY_RUN,
        idempotency_key: IDEMPOTENCY,
      },
      required: ["company", "role", "url"],
    },
    async run(actor, args) {
      if (args.dry_run) return { dryRun: true, wouldShare: { company: args.company, role: args.role, url: args.url, location: args.location, notes: args.notes } };
      return withIdempotency(actor.userId, args.idempotency_key as string | undefined, "share_job", async () => {
        const { id } = await createJobPost(actor, args);
        return { shared: true, id };
      });
    },
  },
  {
    name: "get_community_activity",
    title: "Recent community activity",
    description: "What the user's community did recently: applications, status changes, offers and shared jobs.",
    scopes: ["community:read"],
    write: false,
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, description: "Max events (default 25)" } } },
    async run(actor, args) {
      const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 100);
      const rows = await db.select().from(activityLog).where(eq(activityLog.communityId, actor.communityId)).orderBy(desc(activityLog.occuredAt)).limit(limit);
      const names = await namesByIds(db, rows.map((r) => r.userId));
      return {
        events: rows.map((r) => ({
          who: r.userId === actor.userId ? "you" : names[r.userId] || "someone",
          type: String(r.type).toLowerCase(),
          company: r.company || undefined,
          role: r.role || undefined,
          status: r.status || undefined,
          at: r.occuredAt ? new Date(r.occuredAt).toISOString() : undefined,
        })),
      };
    },
  },
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** Run a tool for an actor, enforcing scopes. Throws HttpError on bad input. */
export async function runTool(actor: Actor, name: string, args: Json = {}): Promise<Json> {
  const tool = TOOL_BY_NAME.get(name);
  if (!tool) throw new HttpError(404, `Unknown tool "${name}"`);
  for (const s of tool.scopes) requireScope(actor, s);
  return tool.run(actor, args ?? {});
}

/** Tools an actor can use (all, for a full session; scope-filtered for tokens). */
export function toolsFor(actor: Pick<Actor, "scopes">): ToolDef[] {
  return TOOLS.filter((t) => !actor.scopes || t.scopes.every((s) => actor.scopes!.includes(s)));
}
