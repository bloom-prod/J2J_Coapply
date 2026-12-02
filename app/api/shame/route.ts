import { NextResponse } from "next/server";
import { eq, and, lt, ne, inArray } from "drizzle-orm";
import { db } from "@/db";
import { users, dailyRoasts, applicationUserStatus } from "@/db/schema";
import { requireUser, HttpError } from "@/lib/auth-server";
import { generateRoasts, generateSingleRoast } from "@/lib/gemini";
import { NOT_YET_APPLIED_STATUS } from "@/lib/types";
import { statusToEnum } from "@/lib/enums";
import { getUserCommunityId, getCommunityMemberIds } from "@/lib/community";
import { DEFAULT_COACH_TONE, type CoachTone } from "@/lib/coach-tone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Shame Wall is a shared group leaderboard: everyone must see the same
// "day", the same counts, and the same cached roasts. The day boundary is
// therefore fixed to US Eastern for the whole group — honoring each client's
// own timezone would split the cache per viewer and desync the totals.
const TZ = "America/New_York";

/** Read the wall-clock fields of `d` as rendered in Eastern time.
 *  Values come back as numbers so nothing depends on how ICU pads or formats
 *  them — rebuilding a parseable "YYYY-MM-DDTHH:mm:ssZ" string here is fragile
 *  (a single-digit minute, or an "24" hour under an h24 hour cycle, yields an
 *  unparseable string, and the resulting NaN propagates into the query as an
 *  Invalid Date). `hour % 24` folds the h24 midnight spelling. */
function easternParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const n = (t: string) => {
    const v = parseInt(parts.find((p) => p.type === t)?.value ?? "", 10);
    if (!Number.isFinite(v)) {
      throw new Error(`[shame] Intl produced no usable "${t}" for ${TZ}`);
    }
    return v;
  };
  return { year: n("year"), month: n("month"), day: n("day"), hour: n("hour") % 24, minute: n("minute") };
}

/** Get the EST/EDT UTC offset in ms by comparing a known UTC time to its local representation. */
function getEasternOffsetMs(refDate: Date): number {
  const p = easternParts(refDate);
  const localMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  // localMs is truncated to the minute, so compare against refDate truncated the
  // same way. Subtracting the raw refDate would fold its seconds/milliseconds
  // into the "offset", drifting the 6 AM window boundary by up to 59.999s
  // depending on what time the request happened to arrive.
  const refFloored = Math.floor(refDate.getTime() / 60000) * 60000;
  return localMs - refFloored; // negative for US Eastern (UTC-5 or UTC-4)
}

/** Shift a YYYY-MM-DD string by whole days without touching server-local time. */
function shiftDateStr(dateStr: string, days: number): string {
  // Parsing as UTC ("...T00:00:00Z") and using setUTCDate keeps the arithmetic
  // independent of the server's timezone — a bare "T00:00:00" is parsed as
  // server-local, and on a UTC-ahead server toISOString() would roll the date
  // back a day, shifting the entire query window.
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Returns the effective "today" date (YYYY-MM-DD) in Eastern time and the
 * 6AM-to-6AM UTC time range for querying applications.
 *
 * Day runs from 6 AM Eastern to 6 AM Eastern the next day.
 * If current time is before 6 AM Eastern, it counts as the previous day.
 */
function effectiveToday(): { dateStr: string; dayStart: Date; dayEnd: Date } {
  const now = new Date();
  const offsetMs = getEasternOffsetMs(now);
  const p = easternParts(now);

  const pad = (n: number) => String(n).padStart(2, "0");
  let dateStr = `${p.year}-${pad(p.month)}-${pad(p.day)}`;

  if (p.hour < 6) dateStr = shiftDateStr(dateStr, -1);

  const dayStart = new Date(`${dateStr}T06:00:00Z`);
  dayStart.setTime(dayStart.getTime() - offsetMs);

  const dayEnd = new Date(`${shiftDateStr(dateStr, 1)}T06:00:00Z`);
  dayEnd.setTime(dayEnd.getTime() - offsetMs);

  // Never hand an Invalid Date to the DB: it surfaces as an opaque error with
  // nothing pointing back at this window calculation.
  if (Number.isNaN(dayStart.getTime()) || Number.isNaN(dayEnd.getTime())) {
    throw new Error(
      `[shame] invalid day window: dateStr=${dateStr} offsetMs=${offsetMs} parts=${JSON.stringify(p)}`
    );
  }

  return { dateStr, dayStart, dayEnd };
}

export interface ShameEntry {
  uid: string;
  name: string;
  appsToday: number;
  roast: string;
}

const MILESTONES = [5, 10];

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const communityId = await getUserCommunityId(user.id, req);
    const memberIds = await getCommunityMemberIds(communityId);

    const url = new URL(req.url);
    const forceRegen = url.searchParams.get("force") === "1";
    const { dateStr: today, dayStart, dayEnd } = effectiveToday();
    console.log("[shame] effectiveToday:", today, "| force:", forceRegen);

    let statusRows, userRows;
    try {
      const wantEnum = statusToEnum(NOT_YET_APPLIED_STATUS)!;
      [statusRows, userRows] = await Promise.all([
        memberIds.length
          ? db
              .select({
                applicationId: applicationUserStatus.applicationId,
                userId: applicationUserStatus.changedById,
                changedAt: applicationUserStatus.changedAt,
              })
              .from(applicationUserStatus)
              .where(
                and(
                  ne(applicationUserStatus.status, wantEnum),
                  lt(applicationUserStatus.changedAt, dayEnd),
                  inArray(applicationUserStatus.changedById, memberIds)
                )
              )
          : Promise.resolve([]),
        memberIds.length
          ? db
              .select()
              .from(users)
              .where(and(ne(users.isAdmin, true), ne(users.email, "system@jobless.local"), inArray(users.id, memberIds)))
          : Promise.resolve([]),
      ]);
    } catch (dbErr) {
      console.error("[shame] DB query FAILED:", dbErr);
      throw dbErr;
    }

    // Count the day's REAL applications: attribute each application to the day
    // its status first left "Want to Apply" (the earliest non-wishlist status
    // event), not its createdAt. A bookmark saved yesterday and flipped to
    // "Applied" today is counted today; a bookmark created today is excluded
    // until it actually becomes an application. Counting every status row would
    // double-count apps that moved through several stages today, so we keep only
    // each application's earliest such event.
    const firstReal = new Map<string, { userId: string; at: number }>();
    statusRows.forEach((r) => {
      if (!r.changedAt) return;
      const at = r.changedAt.getTime();
      const existing = firstReal.get(r.applicationId);
      if (!existing || at < existing.at) {
        firstReal.set(r.applicationId, { userId: r.userId, at });
      }
    });
    const dayStartMs = dayStart.getTime();
    const dayEndMs = dayEnd.getTime();
    const countsByUid: Record<string, number> = {};
    firstReal.forEach((v) => {
      if (v.at >= dayStartMs && v.at < dayEndMs) {
        countsByUid[v.userId] = (countsByUid[v.userId] || 0) + 1;
      }
    });

    const userList: { uid: string; name: string; tone: CoachTone }[] = userRows.map((u) => ({
      uid: u.id,
      name: u.name || "Someone",
      tone: u.coachTone ?? DEFAULT_COACH_TONE,
    }));

    const cacheRows = await db
      .select()
      .from(dailyRoasts)
      .where(and(eq(dailyRoasts.roastDate, today), eq(dailyRoasts.communityId, communityId)));

    const cachedRoasts: Record<string, string> = {};
    const cachedCountMap: Record<string, number> = {};
    const cachedToneMap: Record<string, string | null> = {};
    cacheRows.forEach((r) => {
      cachedToneMap[r.userId] = r.tone;
      if (r.roastText) cachedRoasts[r.userId] = r.roastText;
      if (r.appsCount != null) cachedCountMap[r.userId] = r.appsCount;
    });

    const countMap = Object.fromEntries(userList.map((u) => [u.uid, countsByUid[u.uid] || 0]));
    const toneMap = Object.fromEntries(userList.map((u) => [u.uid, u.tone])) as Record<string, CoachTone>;
    const needsGeneration = Object.keys(cachedRoasts).length === 0 || forceRegen;

    let roastByUid: Record<string, string>;

    if (needsGeneration) {
      const userApps = userList.map((u) => ({ name: u.name, appsToday: countsByUid[u.uid] || 0, tone: u.tone }));
      const roastByName = await generateRoasts(userApps);
      roastByUid = {};
      userList.forEach((u) => { roastByUid[u.uid] = roastByName[u.name] || ""; });
      await writeRoasts(today, roastByUid, countMap, toneMap, communityId);
    } else {
      roastByUid = { ...cachedRoasts };
      let regenerated = false;
      for (const u of userList) {
        const count = countsByUid[u.uid] || 0;
        const prev = cachedCountMap[u.uid] || 0;
        const crossedMilestone = MILESTONES.some((m) => count >= m && prev < m);
        // A member who changed their tone (or has no message yet) gets a fresh one.
        const toneChanged = (cachedToneMap[u.uid] ?? null) !== u.tone;
        if (crossedMilestone || toneChanged || !roastByUid[u.uid]) {
          roastByUid[u.uid] = await generateSingleRoast(u.name, count, u.tone);
          regenerated = true;
        }
      }
      // Persist updated counts (and any milestone roasts) so milestone detection
      // has a fresh baseline.
      try {
        await writeRoasts(today, roastByUid, countMap, toneMap, communityId);
      } catch (cacheErr) {
        console.error("[shame] Cache write FAILED:", cacheErr);
      }
    }

    const entries: ShameEntry[] = userList.map((u) => {
      const appsToday = countsByUid[u.uid] || 0;
      return { uid: u.uid, name: u.name, appsToday, roast: roastByUid[u.uid] || "" };
    });

    entries.sort((a, b) => a.appsToday - b.appsToday);
    const totalAppsToday = entries.reduce((s, e) => s + e.appsToday, 0);

    return NextResponse.json({ ok: true, date: today, totalAppsToday, entries });
  } catch (err) {
    console.error("[shame] ROUTE ERROR:", err);
    const status = err instanceof HttpError ? err.statusCode : 500;
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Server error" },
      { status }
    );
  }
}

async function writeRoasts(
  dateStr: string,
  roastByUid: Record<string, string>,
  countMap: Record<string, number>,
  toneMap: Record<string, CoachTone>,
  communityId: string
) {
  await db.transaction(async (tx) => {
    for (const [userId, roastText] of Object.entries(roastByUid)) {
      await tx
        .insert(dailyRoasts)
        .values({
          roastDate: dateStr,
          userId,
          roastText,
          appsCount: countMap[userId] || 0,
          tone: toneMap[userId] ?? null,
          communityId,
          generatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [dailyRoasts.roastDate, dailyRoasts.userId],
          set: {
            roastText,
            appsCount: countMap[userId] || 0,
            tone: toneMap[userId] ?? null,
            communityId,
            generatedAt: new Date(),
          },
        });
    }
  });
}