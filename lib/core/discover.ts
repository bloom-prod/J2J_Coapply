import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { discoverDismissals } from "@/db/schema";
import { companyKey } from "@/lib/company-match";
import { notifyChanges } from "@/lib/live";
import type { Actor } from "./actor";
import { listCommunityApplications } from "./applications";
import { listJobPosts } from "./jobboard";
import { buildDiscoverFeed, type DiscoverFeed } from "./discover-feed";
import { parseOr400 } from "./schemas";

/**
 * Discover: the community feed of companies and roles to look at next,
 * merging what members applied to with what they shared to the job board.
 */

const bool = z.preprocess((v) => v === true || v === "1" || v === "true", z.boolean());

/** Query contract for GET /api/discover (and the future `search_discover` MCP tool). */
export const DiscoverQuerySchema = z.object({
  q: z.preprocess((v) => (v == null ? "" : String(v).slice(0, 120)), z.string()),
  sort: z.preprocess((v) => (v === "popular" || v === "alpha" ? v : "recent"), z.enum(["recent", "popular", "alpha"])),
  /** has=link → only roles with a posting link */
  has: z.preprocess((v) => (v === "link" ? "link" : ""), z.string()),
  /** source=shared → only job-board shares */
  source: z.preprocess((v) => (v === "shared" ? "shared" : "all"), z.enum(["all", "shared"])),
  /** show=tracked → include companies already in your tracker */
  show: z.preprocess((v) => (v === "tracked" ? "tracked" : ""), z.string()),
  /** keep=key1,key2 → company keys to keep visible even if now tracked */
  keep: z.preprocess((v) => (v == null ? [] : String(v).split(",").map((k) => k.trim()).filter(Boolean).slice(0, 50)), z.array(z.string())),
  /** view=dismissed → only dismissed companies */
  view: z.preprocess((v) => (v === "dismissed" ? "dismissed" : ""), z.string()),
});
export type DiscoverQuery = z.infer<typeof DiscoverQuerySchema>;

export async function listDismissedKeys(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ key: discoverDismissals.companyKey })
    .from(discoverDismissals)
    .where(eq(discoverDismissals.userId, userId));
  return new Set(rows.map((r) => r.key));
}

export async function getDiscoverFeed(actor: Actor, rawQuery: unknown): Promise<DiscoverFeed> {
  const query = parseOr400(DiscoverQuerySchema, rawQuery ?? {});
  const [applications, posts, dismissedKeys] = await Promise.all([
    listCommunityApplications(actor),
    listJobPosts(actor),
    listDismissedKeys(actor.userId),
  ]);
  return buildDiscoverFeed({
    applications,
    posts,
    myUid: actor.userId,
    dismissedKeys,
    filters: {
      q: query.q,
      sort: query.sort,
      hasLink: query.has === "link",
      sharedOnly: query.source === "shared",
      includeTracked: query.show === "tracked",
      dismissedOnly: query.view === "dismissed",
      keepKeys: query.keep,
    },
  });
}

const CompaniesSchema = z
  .object({
    company: z.string().optional(),
    companies: z.array(z.string()).max(500).optional(),
  })
  .transform((v) => [...(v.companies ?? []), ...(v.company ? [v.company] : [])].map(companyKey).filter(Boolean))
  .refine((keys) => keys.length > 0, { message: "Missing company" });

/** Hide one or more companies from the actor's Discover feed. Idempotent. */
export async function dismissCompanies(actor: Pick<Actor, "userId">, input: unknown): Promise<{ dismissed: string[] }> {
  const keys = [...new Set(parseOr400(CompaniesSchema, input))];
  await db
    .insert(discoverDismissals)
    .values(keys.map((companyKey) => ({ userId: actor.userId, companyKey })))
    .onConflictDoNothing();
  notifyChanges("discover");
  return { dismissed: keys };
}

/** Bring dismissed companies back. Idempotent. */
export async function restoreCompanies(actor: Pick<Actor, "userId">, input: unknown): Promise<{ restored: string[] }> {
  const keys = [...new Set(parseOr400(CompaniesSchema, input))];
  await db
    .delete(discoverDismissals)
    .where(and(eq(discoverDismissals.userId, actor.userId), inArray(discoverDismissals.companyKey, keys)));
  notifyChanges("discover");
  return { restored: keys };
}
