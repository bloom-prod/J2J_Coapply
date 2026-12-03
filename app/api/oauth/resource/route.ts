import { oauthJson, preflight } from "@/lib/oauth/http";
import { publicOrigin } from "@/lib/oauth/origin";
import { protectedResourceMetadata } from "@/lib/oauth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Served at /.well-known/oauth-protected-resource[/api/mcp] (RFC 9728) via a rewrite.
export async function GET(req: Request) {
  return oauthJson(protectedResourceMetadata(publicOrigin(req)));
}
export const OPTIONS = preflight;
