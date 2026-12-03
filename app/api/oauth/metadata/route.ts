import { oauthJson, preflight } from "@/lib/oauth/http";
import { publicOrigin } from "@/lib/oauth/origin";
import { authServerMetadata } from "@/lib/oauth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Served at /.well-known/oauth-authorization-server (RFC 8414) via a rewrite.
export async function GET(req: Request) {
  return oauthJson(authServerMetadata(publicOrigin(req)));
}
export const OPTIONS = preflight;
