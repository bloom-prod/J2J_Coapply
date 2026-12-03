import { oauthFail, oauthJson, preflight } from "@/lib/oauth/http";
import { registerClient } from "@/lib/oauth/server";
import { clientIp, rateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/oauth/register — RFC 7591 dynamic client registration (public clients).
export async function POST(req: Request) {
  try {
    if (!rateLimiter.hit(`oauth-reg:${clientIp(req)}`, 20, 60 * 60 * 1000)) return oauthJson({ error: "invalid_request", error_description: "Too many registrations." }, 429);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return oauthJson(await registerClient(body), 201);
  } catch (err) {
    return oauthFail(err);
  }
}

export const OPTIONS = preflight;
