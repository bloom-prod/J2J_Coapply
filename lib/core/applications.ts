import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { applications, applicationUserStatus } from "@/db/schema";
import { logActivity, namesByIds } from "@/db/activity";
import { getCommunityMemberIds } from "@/lib/community";
import { HttpError } from "@/lib/http-error";
import {
  statusToEnum,
  enumToStatus,
  priorityToEnum,
  enumToPriority,
  roleCategoryToEnum,
  enumToRoleCategory,
} from "@/lib/enums";
import { NOT_YET_APPLIED_STATUS, reachedFlagsForStatus, type ReachedFlag } from "@/lib/types";
import { notifyChanges } from "@/lib/live";
import { viaLabel, type Actor } from "./actor";
import {
  ApplicationIdSchema,
  CreateApplicationSchema,
  UpdateApplicationSchema,
  parseOr400,
  type Application,
} from "./schemas";

/**
 * Application domain logic. Route handlers (and future MCP / agent tools) call
 * these with an Actor and raw input; validation, authorisation, the status
 * log, the activity feed and live-refresh notifications all happen here.
 */

/**
 * Every application in the actor's community, newest first, with owner names.
 *
 * Sticky per-stage funnel flags are recovered from the status log (same
 * approach as /api/stats), so an app that reached Interview and then went
 * Rejected still counts toward the OA/Interview buckets.
 */
export async function listCommunityApplications(actor: Actor): Promise<Application[]> {
  const memberIds = await getCommunityMemberIds(actor.communityId);
  const rows = memberIds.length
    ? await db.select().from(applications).where(inArray(applications.applicantId, memberIds)).orderBy(desc(applications.createdAt))
    : [];

  const ids = rows.map((r) => r.applicationId);
  const logs = ids.length
    ? await db
        .select({ applicationId: applicationUserStatus.applicationId, status: applicationUserStatus.status })
        .from(applicationUserStatus)
        .where(inArray(applicationUserStatus.applicationId, ids))
    : [];
  const history = new Map<string, Set<string>>();
  for (const l of logs) {
    if (!history.has(l.applicationId)) history.set(l.applicationId, new Set());
    history.get(l.applicationId)!.add(l.status);
  }
  const flagsFor = (applicationId: string): Partial<Record<ReachedFlag, boolean>> => {
    const flags: Partial<Record<ReachedFlag, boolean>> = {};
    for (const se of history.get(applicationId) ?? []) {
      const disp = se ? enumToStatus(se) : "";
      if (disp) Object.assign(flags, reachedFlagsForStatus(disp));
    }
    return flags;
  };

  const nameById = await namesByIds(db, rows.map((r) => r.applicantId));
  return rows.map((r) => {
    const flags = flagsFor(r.applicationId);
    return {
      id: r.applicationId,
      company: r.company || "",
      role: r.role || "",
      roleCategory: r.roleCategory ? enumToRoleCategory(r.roleCategory) : "",
      status: r.status ? enumToStatus(r.status) : "Applied",
      priority: r.priority ? enumToPriority(r.priority) : "",
      location: r.location || "",
      date: r.appliedDate || "",
      salary: r.salary || "",
      // Descriptions can be long; only the owner needs theirs.
      description: r.applicantId === actor.userId ? r.description || "" : "",
      lastEditedVia: r.applicantId === actor.userId ? r.lastEditedVia || "" : "",
      url: r.url || "",
      recruiter: r.recruiterName || "",
      followup: r.followUp || "",
      notes: r.notes || "",
      starred: r.starred === true,
      reachedApplied: flags.reachedApplied === true,
      reachedOA: flags.reachedOA === true,
      reachedPhoneScreen: flags.reachedPhoneScreen === true,
      reachedInterview: flags.reachedInterview === true,
      reachedOffer: flags.reachedOffer === true,
      ownerUid: r.applicantId,
      ownerName: nameById[r.applicantId] || "",
      added: r.createdAt ? r.createdAt.toISOString() : "",
      updated: r.updatedAt ? r.updatedAt.toISOString() : "",
    };
  });
}

/** Create one application owned by the actor and record its starting status. */
export async function createApplication(actor: Actor, input: unknown): Promise<{ id: string }> {
  const data = parseOr400(CreateApplicationSchema, input);
  const statusDisplay = data.status || "Applied";
  const statusEnum = statusToEnum(statusDisplay) ?? "APPLIED";
  const now = new Date();

  const record = await db.transaction(async (tx) => {
    const [app] = await tx
      .insert(applications)
      .values({
        company: data.company!,
        role: data.role!,
        roleCategory: data.roleCategory ? roleCategoryToEnum(data.roleCategory) : null,
        status: statusEnum,
        priority: priorityToEnum(data.priority || "Medium") ?? "MEDIUM",
        location: data.location || null,
        appliedDate: data.date || null,
        salary: data.salary || null,
        description: data.description || null,
        url: data.url || null,
        recruiterName: data.recruiter || null,
        followUp: data.followup || null,
        notes: data.notes || null,
        starred: data.starred === true,
        applicantId: actor.userId,
        createdAt: now,
        updatedAt: now,
        createdVia: viaLabel(actor),
        lastEditedVia: viaLabel(actor),
      })
      .returning();

    await tx.insert(applicationUserStatus).values({
      applicationId: app.applicationId,
      changedById: actor.userId,
      status: statusEnum,
      changedAt: now,
      changedVia: viaLabel(actor),
    });

    // Only real applications hit the feed, not "Want to Apply" bookmarks.
    if (statusDisplay !== NOT_YET_APPLIED_STATUS) {
      await logActivity(tx, {
        userId: actor.userId,
        type: statusEnum === "OFFER" ? "OFFER" : "APPLIED",
        company: app.company,
        role: app.role,
        status: statusDisplay,
        communityId: actor.communityId,
        occuredAt: now,
      });
    }
    return app;
  });

  notifyChanges("applications");
  return { id: record.applicationId };
}

/** Patch one of the actor's applications. Only fields present in the input change. */
export async function updateApplication(actor: Actor, input: unknown): Promise<{ id: string }> {
  const data = parseOr400(UpdateApplicationSchema, input);
  const { id } = data;

  const existing = await db.query.applications.findFirst({ where: eq(applications.applicationId, id) });
  if (!existing) throw new HttpError(404, "Application not found");
  if (existing.applicantId !== actor.userId) throw new HttpError(403, "You can only edit your own applications");

  const patch: Partial<typeof applications.$inferInsert> = {};
  if (data.company !== undefined) patch.company = data.company;
  if (data.role !== undefined) patch.role = data.role;
  if (data.roleCategory !== undefined) patch.roleCategory = data.roleCategory ? roleCategoryToEnum(data.roleCategory) : null;
  if (data.priority !== undefined) patch.priority = priorityToEnum(data.priority) ?? "MEDIUM";
  if (data.location !== undefined) patch.location = data.location;
  if (data.date !== undefined) patch.appliedDate = data.date || null;
  if (data.salary !== undefined) patch.salary = data.salary;
  if (data.description !== undefined) patch.description = data.description;
  if (data.url !== undefined) patch.url = data.url;
  if (data.recruiter !== undefined) patch.recruiterName = data.recruiter;
  if (data.followup !== undefined) patch.followUp = data.followup || null;
  if (data.notes !== undefined) patch.notes = data.notes;
  if (data.starred !== undefined) patch.starred = data.starred;

  const now = new Date();
  const newStatusDisplay = data.status || undefined;
  const prevStatusDisplay = existing.status ? enumToStatus(existing.status) : "";
  const statusChanged = !!newStatusDisplay && newStatusDisplay !== prevStatusDisplay;

  await db.transaction(async (tx) => {
    const values: Partial<typeof applications.$inferInsert> = { ...patch, updatedAt: now, lastEditedVia: viaLabel(actor) };
    if (newStatusDisplay) values.status = statusToEnum(newStatusDisplay) ?? "APPLIED";
    await tx.update(applications).set(values).where(eq(applications.applicationId, id));

    if (statusChanged) {
      const se = statusToEnum(newStatusDisplay!) ?? "APPLIED";
      await tx.insert(applicationUserStatus).values({
        applicationId: id,
        changedById: actor.userId,
        status: se,
        changedAt: now,
        changedVia: viaLabel(actor),
      });
      // Leaving "Want to Apply" is the real application event.
      const justApplied = prevStatusDisplay === NOT_YET_APPLIED_STATUS && newStatusDisplay === "Applied";
      await logActivity(tx, {
        userId: actor.userId,
        type: se === "OFFER" ? "OFFER" : justApplied ? "APPLIED" : "STATUS",
        company: patch.company || existing.company,
        role: patch.role || existing.role,
        status: newStatusDisplay,
        communityId: actor.communityId,
        occuredAt: now,
      });
    }
  });

  notifyChanges("applications");
  return { id };
}

/** Delete one of the actor's applications. Deleting a missing id succeeds (idempotent). */
export async function deleteApplication(actor: Pick<Actor, "userId" | "source">, rawId: unknown): Promise<{ id: string }> {
  const id = parseOr400(ApplicationIdSchema, rawId);
  const existing = await db.query.applications.findFirst({ where: eq(applications.applicationId, id) });
  if (!existing) return { id };
  if (existing.applicantId !== actor.userId) throw new HttpError(403, "You can only delete your own applications");
  await db.delete(applications).where(eq(applications.applicationId, id));
  notifyChanges("applications");
  return { id };
}
