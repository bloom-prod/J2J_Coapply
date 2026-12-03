import { oauthFail, oauthJson, preflight, readParams } from "@/lib/oauth/http";
import { OAuthError, exchangeCode, refreshTokens } from "@/lib/oauth/server";
import { clientIp, rateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/oauth/token — authorization_code (+PKCE) and refresh_token grants.
export async function POST(req: Request) {
  try {
    if (!rateLimiter.hit(`oauth-token:${clientIp(req)}`, 60, 60_000)) return oauthJson({ error: "invalid_request", error_description: "Too many requests." }, 429);
    const p = await readParams(req);
    if (p.grant_type === "authorization_code") return oauthJson(await exchangeCode(p));
    if (p.grant_type === "refresh_token") return oauthJson(await refreshTokens(p));
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  } catch (err) {
    return oauthFail(err);
  }
}

export const OPTIONS = preflight;
