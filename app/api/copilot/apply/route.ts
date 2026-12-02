import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { getUserCommunityId } from "@/lib/community";
import { applyProposals } from "@/lib/copilot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/copilot/apply {items:[{key, tool, args}]} — writes the confirmed proposals.
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = (await req.json().catch(() => ({}))) as { items?: unknown };
    const communityId = await getUserCommunityId(user.id, req);
    const results = await applyProposals({ userId: user.id, communityId, source: "copilot" }, body.items as never);
    return NextResponse.json({ ok: true, results });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    return NextResponse.json({ ok: false, error: "Couldn't apply those changes. Try again." }, { status: 500 });
  }
}
