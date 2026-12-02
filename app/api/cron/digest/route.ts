import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { applications, users } from "@/db/schema";
import { getUserCommunityId } from "@/lib/community";
import { getDiscoverFeed } from "@/lib/core/discover";
import { buildDigest } from "@/lib/digest";
import { enumToStatus } from "@/lib/enums";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mailer";
import { publicOrigin } from "@/lib/oauth/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET || "";
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!secret || got.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

/**
 * POST /api/cron/digest — daily digest for members who opted in.
 * Schedule once a day (e.g. 08:00) with `Authorization: Bearer $CRON_SECRET`.
 * `?dry=1` returns what would be sent without emailing.
 */
export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const origin = publicOrigin(req);
  const today = new Date().toISOString().slice(0, 10);

  const members = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(and(eq(users.digestEmail, true), eq(users.approved, true)));

  let sent = 0;
  const preview: { user: string; subject: string; items: number }[] = [];
  for (const m of members) {
    try {
      const rows = await db.select().from(applications).where(eq(applications.applicantId, m.id));
      const apps = rows.map((r) => ({
        id: r.applicationId,
        company: r.company,
        role: r.role,
        status: enumToStatus(r.status),
        date: r.appliedDate ?? "",
        followup: r.followUp ?? "",
        added: r.createdAt?.toISOString() ?? "",
        updated: r.updatedAt?.toISOString() ?? "",
      }));
      const communityId = await getUserCommunityId(m.id).catch(() => "");
      const hot = communityId
        ? (await getDiscoverFeed({ userId: m.id, communityId, source: "cron" }, {}).catch(() => null))?.hot.map((h) => ({ company: h.company, role: h.role.role })) ?? []
        : [];
      const digest = buildDigest(m.name || "", apps, today, origin, hot);
      if (!digest) continue;
      preview.push({ user: m.id, subject: digest.subject, items: digest.items.length });
      if (!dry) {
        await sendEmail({ to: m.email, subject: `J2J · ${digest.subject}`, text: digest.text, html: digest.html });
        sent++;
      }
    } catch (err) {
      logger.error("digest.failed", { userId: m.id, err: err instanceof Error ? err.message : String(err) });
    }
  }
  logger.info("digest.run", { members: members.length, sent, dry });
  return NextResponse.json({ ok: true, members: members.length, sent, dry, preview: dry ? preview : undefined });
}
