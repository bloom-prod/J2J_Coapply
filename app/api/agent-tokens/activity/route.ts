import { NextResponse } from "next/server";
import { and, desc, eq, notInArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { applications, applicationUserStatus } from "@/db/schema";
import { requireUser, HttpError } from "@/lib/auth-server";
import { enumToStatus } from "@/lib/enums";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/agent-tokens/activity — the last 30 status changes agents made on your applications.
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const rows = await db
      .select({
        id: applications.applicationId,
        company: applications.company,
        role: applications.role,
        status: applicationUserStatus.status,
        at: applicationUserStatus.changedAt,
        via: applicationUserStatus.changedVia,
      })
      .from(applicationUserStatus)
      .innerJoin(applications, eq(applications.applicationId, applicationUserStatus.applicationId))
      .where(
        and(
          eq(applications.applicantId, user.id),
          isNotNull(applicationUserStatus.changedVia),
          notInArray(applicationUserStatus.changedVia, ["ui", "import"])
        )
      )
      .orderBy(desc(applicationUserStatus.changedAt))
      .limit(30);
    return NextResponse.json(
      { ok: true, activity: rows.map((r) => ({ ...r, status: enumToStatus(r.status), at: r.at.toISOString() })) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    return NextResponse.json({ ok: false, error: "Something went wrong on our side. Try again." }, { status: 500 });
  }
}
