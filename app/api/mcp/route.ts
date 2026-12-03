import { NextResponse } from "next/server";
import { requireAgent } from "@/lib/agent-tokens";
import { HttpError } from "@/lib/http-error";
import { handleRpc, rpcError, RPC } from "@/lib/mcp/server";
import { publicOrigin } from "@/lib/oauth/origin";
import { rateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;
const CALLS_PER_MINUTE = 120;

/**
 * POST /api/mcp — MCP Streamable HTTP endpoint (stateless, JSON responses).
 * Auth: `Authorization: Bearer j2j_pat_…` (personal token from Settings, or
 * an access token from the OAuth flow, which issues the same kind of token).
 */
export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAgent(req, "mcp");
  } catch (err) {
    const status = err instanceof HttpError ? err.statusCode : 401;
    const res = NextResponse.json(rpcError(null, RPC.INVALID_REQUEST, err instanceof Error ? err.message : "Unauthorized"), { status });
    if (status === 401) {
      res.headers.set("WWW-Authenticate", `Bearer resource_metadata="${publicOrigin(req)}/.well-known/oauth-protected-resource"`);
    }
    return res;
  }

  if (!rateLimiter.hit(`mcp:${ctx.tokenId}`, CALLS_PER_MINUTE, 60_000)) {
    return NextResponse.json(rpcError(null, RPC.INVALID_REQUEST, "Rate limit exceeded — slow down and retry in a minute."), { status: 429, headers: { "Retry-After": "60" } });
  }

  const text = await req.text();
  if (text.length > MAX_BODY) return NextResponse.json(rpcError(null, RPC.INVALID_REQUEST, "Request too large"), { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json(rpcError(null, RPC.PARSE, "Parse error"), { status: 400 });
  }

  const messages = Array.isArray(body) ? body.slice(0, 20) : [body];
  const responses = [];
  for (const m of messages) {
    const r = await handleRpc(ctx.actor, m);
    if (r) responses.push(r);
  }
  // Only notifications/responses → 202 with no body, per the transport spec.
  if (responses.length === 0) return new Response(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? responses : responses[0], { headers: { "Cache-Control": "no-store" } });
}

/** No server-initiated stream: this server is stateless. */
export async function GET() {
  return new Response("This MCP server does not offer an SSE stream; POST JSON-RPC messages instead.", { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
