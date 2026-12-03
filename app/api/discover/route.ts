import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { getUserCommunityId } from "@/lib/community";
import { getDiscoverFeed } from "@/lib/core/discover";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/discover?q=&sort=recent|popular|alpha&has=link&source=shared&show=tracked&view=dismissed
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const communityId = await getUserCommunityId(user.id, req);
    const query = Object.fromEntries(new URL(req.url).searchParams);
    const feed = await getDiscoverFeed({ userId: user.id, communityId, source: "ui" }, query);
    return NextResponse.json({ ok: true, ...feed }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Server error" }, { status: 500 });
  }
}
