import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { getUserCommunityId } from "@/lib/community";
import { ALL_SCOPES, SCOPES, createAgentToken, listAgentTokens } from "@/lib/agent-tokens";
import { rateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
  return NextResponse.json({ ok: false, error: "Something went wrong on our side. Try again." }, { status: 500 });
}

// GET /api/agent-tokens — your active tokens + the scope catalog.
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const tokens = await listAgentTokens(user.id);
    return NextResponse.json(
      { ok: true, tokens, scopes: ALL_SCOPES.map((s) => ({ id: s, description: SCOPES[s] })) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return fail(err);
  }
}

// POST /api/agent-tokens {name, scopes[], expiresInDays|null} — returns the plaintext token once.
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (!rateLimiter.hit(`pat-create:${user.id}`, 10, 60 * 60 * 1000)) throw new HttpError(429, "Too many tokens created this hour. Try again later.");
    const body = (await req.json().catch(() => ({}))) as { name?: unknown; scopes?: unknown; expiresInDays?: unknown };
    const communityId = await getUserCommunityId(user.id, req);
    const { token, summary } = await createAgentToken({
      userId: user.id,
      communityId,
      name: String(body.name ?? ""),
      scopes: Array.isArray(body.scopes) ? body.scopes.map(String) : [],
      expiresInDays: body.expiresInDays == null || body.expiresInDays === "" ? null : Number(body.expiresInDays),
    });
    return NextResponse.json({ ok: true, token, summary }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err);
  }
}
