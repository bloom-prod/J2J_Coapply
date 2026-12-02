import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { prefillFromUrl } from "@/lib/core/prefill";
import { rateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/prefill {url} → {company, role, location, salary, description, source}
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (!rateLimiter.hit(`prefill:${user.id}`, 30, 60_000)) throw new HttpError(429, "Too many links at once — try again in a minute.");
    const { url } = (await req.json().catch(() => ({}))) as { url?: unknown };
    const job = await prefillFromUrl(String(url ?? ""));
    return NextResponse.json({ ok: true, job }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    return NextResponse.json({ ok: false, error: "Couldn't read that link. You can still fill the form by hand." }, { status: 500 });
  }
}
