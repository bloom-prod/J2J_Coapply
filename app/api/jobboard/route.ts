import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { jobboard } from "@/db/schema";
import { requireUser, HttpError } from "@/lib/auth-server";
import { createJobPost, listJobPosts } from "@/lib/core/jobboard";
import { notifyChanges } from "@/lib/live";
import { getUserCommunityId } from "@/lib/community";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const communityId = await getUserCommunityId(user.id, req);
    const posts = await listJobPosts({ communityId });
    return NextResponse.json({ ok: true, posts });
  } catch (err) {
    if (err instanceof HttpError) return fail(err.statusCode, err.message);
    return fail(500, err instanceof Error ? err.message : "Server error");
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const communityId = await getUserCommunityId(user.id, req);
    const body = await req.json().catch(() => ({}));
    const record = await createJobPost({ userId: user.id, communityId, source: "ui" }, body);
    return NextResponse.json({ ok: true, id: record.id });
  } catch (err) {
    if (err instanceof HttpError) return fail(err.statusCode, err.message);
    return fail(500, err instanceof Error ? err.message : "Server error");
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(req);
    const body = await req.json().catch(() => ({}));
    const id = String(body.id || "").trim();
    if (!id) throw new HttpError(400, "Missing post id");

    const existing = await db.query.jobboard.findFirst({
      where: eq(jobboard.postId, id),
    });
    if (!existing) return NextResponse.json({ ok: true });
    if (existing.postedBy !== user.id) throw new HttpError(403, "You can only delete your own posts");
    await db.delete(jobboard).where(eq(jobboard.postId, id));
    notifyChanges("jobboard");
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof HttpError) return fail(err.statusCode, err.message);
    return fail(500, err instanceof Error ? err.message : "Server error");
  }
}