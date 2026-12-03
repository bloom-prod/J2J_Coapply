import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { getUserCommunityId } from "@/lib/community";
import { SCOPES } from "@/lib/agent-tokens";
import { OAuthError, checkAuthorize, issueCode, parseScopes, redirectWith, type AuthorizeParams } from "@/lib/oauth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pick = (o: Record<string, unknown>): AuthorizeParams => ({
  response_type: o.response_type as string,
  client_id: o.client_id as string,
  redirect_uri: o.redirect_uri as string,
  code_challenge: o.code_challenge as string,
  code_challenge_method: o.code_challenge_method as string,
  scope: o.scope as string,
  state: o.state as string,
});

// GET /api/oauth/authorize?<authorize params> — validate and describe the request for the consent page.
export async function GET(req: Request) {
  try {
    const q = Object.fromEntries(new URL(req.url).searchParams);
    const { client, redirectUri, scopes } = await checkAuthorize(pick(q));
    return NextResponse.json({
      ok: true,
      client,
      redirectHost: new URL(redirectUri).host || new URL(redirectUri).protocol,
      scopes: scopes.map((s) => ({ id: s, description: SCOPES[s] })),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid request";
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}

// POST /api/oauth/authorize {params, approve, scopes?} (session auth) → {redirect}
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown> & { approve?: boolean; scopes?: string[] };
    const params = pick(body);
    const { client, redirectUri, scopes } = await checkAuthorize(params);
    if (!body.approve) {
      return NextResponse.json({ ok: true, redirect: redirectWith(redirectUri, { error: "access_denied", error_description: "The user declined.", state: params.state }) });
    }
    // The user may narrow (never widen) the requested scopes on the consent screen.
    const granted = Array.isArray(body.scopes) ? parseScopes(body.scopes.join(" ")).filter((s) => scopes.includes(s)) : scopes;
    if (granted.length === 0) throw new OAuthError("invalid_scope", "Pick at least one permission.");
    const communityId = await getUserCommunityId(user.id, req);
    const code = await issueCode({ clientId: client.id, userId: user.id, communityId, redirectUri, codeChallenge: params.code_challenge!, scopes: granted });
    return NextResponse.json({ ok: true, redirect: redirectWith(redirectUri, { code, state: params.state }) });
  } catch (err) {
    const status = err instanceof HttpError ? err.statusCode : 400;
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Invalid request" }, { status });
  }
}
