import { NextResponse } from "next/server";
import { OAuthError } from "@/lib/oauth/server";

/** Public, credential-less endpoints: any origin may call them (no cookies involved). */
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

export const preflight = () => new Response(null, { status: 204, headers: CORS });

export function oauthJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { ...CORS, "Cache-Control": "no-store", Pragma: "no-cache" } });
}

export function oauthFail(err: unknown) {
  if (err instanceof OAuthError) return oauthJson({ error: err.code, error_description: err.message }, err.status);
  return oauthJson({ error: "server_error", error_description: "Something went wrong. Try again." }, 500);
}

/** Token requests are form-encoded per spec; accept JSON too. */
export async function readParams(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, String(v ?? "")]));
  }
  const text = await req.text();
  return Object.fromEntries(new URLSearchParams(text));
}
