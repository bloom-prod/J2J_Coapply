import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { getUserCommunityId } from "@/lib/community";
import { proposeFromText } from "@/lib/copilot";
import { rateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/copilot {text, today?} → proposed changes (dry-run), nothing written.
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (!rateLimiter.hit(`copilot:${user.id}`, 30, 60_000)) throw new HttpError(429, "Slow down a little — try again in a minute.");
    const body = (await req.json().catch(() => ({}))) as { text?: unknown; today?: unknown };
    const today = typeof body.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
    const communityId = await getUserCommunityId(user.id, req);
    const result = await proposeFromText({ userId: user.id, communityId, source: "copilot" }, String(body.text ?? ""), today);
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    return NextResponse.json({ ok: false, error: "The copilot hit a snag. Try again, or edit the application directly." }, { status: 500 });
  }
}
