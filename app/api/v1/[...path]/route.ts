import { NextResponse } from "next/server";
import { requireAgent } from "@/lib/agent-tokens";
import { HttpError } from "@/lib/http-error";
import { logger } from "@/lib/logger";
import { runTool } from "@/lib/mcp/tools";
import { publicOrigin } from "@/lib/oauth/origin";
import { rateLimiter } from "@/lib/rate-limit";
import { coerceQuery, matchRoute, openApiDocument } from "@/lib/rest/v1";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Bearer-token API: no cookies are read, so cross-origin calls are safe.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key",
  "Access-Control-Max-Age": "86400",
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...CORS, "Cache-Control": "no-store", ...extra } });

async function handle(req: Request, segments: string[]) {
  const method = req.method.toUpperCase();
  if (method === "GET" && segments.join("/") === "openapi.json") return json(openApiDocument(publicOrigin(req)));

  const hit = matchRoute(method, segments);
  if (!hit) return json({ ok: false, error: `No route for ${method} /api/v1/${segments.join("/")}. See /api/v1/openapi.json.` }, 404);

  const started = Date.now();
  try {
    const ctx = await requireAgent(req, "api");
    if (!rateLimiter.hit(`v1:${ctx.tokenId}`, 120, 60_000)) return json({ ok: false, error: "Rate limit exceeded — retry in a minute." }, 429, { "Retry-After": "60" });

    const url = new URL(req.url);
    let args: Record<string, unknown> = {};
    if (method === "GET") args = coerceQuery(hit.route.tool, url.searchParams);
    else {
      const body = await req.json().catch(() => null);
      if (body === null || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Send a JSON object body.");
      args = body as Record<string, unknown>;
      const key = req.headers.get("idempotency-key");
      if (key) args.idempotency_key = key;
      if (url.searchParams.get("dry_run") === "1" || url.searchParams.get("dry_run") === "true") args.dry_run = true;
    }
    if (hit.id) args.id = hit.id;

    const result = await runTool(ctx.actor, hit.route.tool, args);
    logger.info("api.v1", { tool: hit.route.tool, tokenId: ctx.tokenId, ms: Date.now() - started });
    const conflict = result.created === false || result.saved === false || result.added === false;
    const status = conflict ? 409 : result.dryRun ? 200 : hit.route.created ? 201 : 200;
    return json({ ok: !conflict, ...result }, status);
  } catch (err) {
    if (err instanceof HttpError) {
      const res = json({ ok: false, error: err.message }, err.statusCode);
      if (err.statusCode === 401) res.headers.set("WWW-Authenticate", 'Bearer realm="j2j"');
      return res;
    }
    logger.error("api.v1.error", { tool: hit.route.tool, err: err instanceof Error ? err.message : String(err) });
    return json({ ok: false, error: "Something went wrong on our side. Try again." }, 500);
  }
}

type Ctx = { params: { path: string[] } };
export const GET = (req: Request, { params }: Ctx) => handle(req, params.path);
export const POST = (req: Request, { params }: Ctx) => handle(req, params.path);
export const PATCH = (req: Request, { params }: Ctx) => handle(req, params.path);
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
