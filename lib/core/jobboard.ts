import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { jobboard } from "@/db/schema";
import { logActivity, namesByIds } from "@/db/activity";
import { HttpError } from "@/lib/http-error";
import { isSafeHttpUrl } from "@/lib/safe-url";
import { notifyChanges } from "@/lib/live";
import type { Actor } from "./actor";
import type { FeedPost } from "./discover-feed";

/** Job board posts shared in the actor's community, newest first. */
export async function listJobPosts(actor: Pick<Actor, "communityId">): Promise<FeedPost[]> {
  const rows = await db
    .select()
    .from(jobboard)
    .where(eq(jobboard.communityId, actor.communityId))
    .orderBy(desc(jobboard.createdAt));
  const nameById = await namesByIds(db, rows.map((r) => r.postedBy));
  return rows.map((r) => ({
    id: r.postId,
    company: r.company || "",
    role: r.jobRole || "",
    url: r.jobUrl || "",
    location: r.jobLocation || "",
    notes: r.jobNotes || "",
    ownerUid: r.postedBy || "",
    ownerName: nameById[r.postedBy] || "",
    postedAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : "",
  }));
}

/** Share a job with the actor's community (job board post + feed activity). */
export async function createJobPost(
  actor: Actor,
  input: { company?: unknown; role?: unknown; url?: unknown; location?: unknown; notes?: unknown }
): Promise<{ id: string }> {
  const company = String(input.company ?? "").trim();
  const role = String(input.role ?? "").trim();
  const url = String(input.url ?? "").trim();
  if (!company) throw new HttpError(400, "Company is required");
  if (!role) throw new HttpError(400, "Role is required");
  if (!url) throw new HttpError(400, "Apply URL is required");
  if (!isSafeHttpUrl(url)) throw new HttpError(400, "Apply URL must be a valid http(s) link");

  const now = new Date();
  const record = await db.transaction(async (tx) => {
    const [post] = await tx
      .insert(jobboard)
      .values({
        company,
        jobRole: role,
        jobUrl: url,
        jobLocation: String(input.location ?? "").trim(),
        jobNotes: String(input.notes ?? "").trim(),
        postedBy: actor.userId,
        communityId: actor.communityId,
        createdAt: now,
      })
      .returning();
    await logActivity(tx, { userId: actor.userId, type: "JOB_SHARE", company, role, status: "", communityId: actor.communityId, occuredAt: now });
    return post;
  });
  notifyChanges("jobboard");
  return { id: record.postId };
}
