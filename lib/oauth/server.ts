import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { agentTokens, oauthClients, oauthCodes, oauthRefreshTokens } from "@/db/schema";
import { ALL_SCOPES, DEFAULT_SCOPES, createAgentToken, hashToken, type Scope } from "@/lib/agent-tokens";

/**
 * OAuth 2.1 authorization server for MCP connectors (Claude.ai, ChatGPT…):
 * dynamic client registration (RFC 7591), authorization code + PKCE S256
 * (public clients only), rotating refresh tokens. Access tokens are ordinary
 * agent tokens (j2j_pat_…), so /api/mcp needs no separate code path.
 */

export const ACCESS_TOKEN_DAYS = 7;
const REFRESH_TOKEN_DAYS = 90;
const CODE_TTL_MS = 10 * 60 * 1000;

export class OAuthError extends Error {
  constructor(
    public code: "invalid_request" | "invalid_client" | "invalid_grant" | "unauthorized_client" | "unsupported_grant_type" | "invalid_scope" | "invalid_redirect_uri" | "invalid_client_metadata" | "access_denied",
    message: string,
    public status = 400
  ) {
    super(message);
  }
}

const b64url = (buf: Buffer) => buf.toString("base64url");
export const s256 = (verifier: string) => b64url(createHash("sha256").update(verifier).digest());

function isLoopback(u: URL) {
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

/** https anywhere, http only on loopback, or a private-use app scheme (cursor://…). */
export function validRedirectUri(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  if (isLoopback(u)) return true;
  if (["http:", "javascript:", "data:", "file:", "vbscript:", "blob:", "about:"].includes(u.protocol)) return false;
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol);
}

/** Registered URI match; loopback redirects may use any port (RFC 8252 §7.3). */
export function redirectMatches(registered: string[], candidate: string): boolean {
  if (registered.includes(candidate)) return true;
  let c: URL;
  try {
    c = new URL(candidate);
  } catch {
    return false;
  }
  if (!isLoopback(c)) return false;
  return registered.some((r) => {
    try {
      const u = new URL(r);
      return isLoopback(u) && u.hostname === c.hostname && u.pathname === c.pathname;
    } catch {
      return false;
    }
  });
}

export function parseScopes(raw: string | null | undefined): Scope[] {
  if (!raw || !raw.trim()) return [...DEFAULT_SCOPES];
  const wanted = raw.split(/[\s+]+/).filter((s): s is Scope => (ALL_SCOPES as string[]).includes(s));
  return wanted.length ? [...new Set(wanted)] : [...DEFAULT_SCOPES];
}

export async function registerClient(body: Record<string, unknown>) {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (uris.length === 0 || uris.length > 10) throw new OAuthError("invalid_redirect_uri", "Provide 1–10 redirect_uris.");
  const bad = uris.find((u) => !validRedirectUri(u));
  if (bad) throw new OAuthError("invalid_redirect_uri", `Redirect URI not allowed: ${bad}`);
  const method = body.token_endpoint_auth_method ?? "none";
  if (method !== "none") throw new OAuthError("invalid_client_metadata", "Only public clients (token_endpoint_auth_method=none) are supported; use PKCE.");
  const name = String(body.client_name ?? "MCP client").trim().slice(0, 80) || "MCP client";
  const clientId = `j2j_client_${b64url(randomBytes(16))}`;
  await db.insert(oauthClients).values({ clientId, name, redirectUris: uris });
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  };
}

export async function getClient(clientId: string) {
  const [c] = await db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId)).limit(1);
  return c ?? null;
}

export interface AuthorizeParams {
  response_type?: string | null;
  client_id?: string | null;
  redirect_uri?: string | null;
  code_challenge?: string | null;
  code_challenge_method?: string | null;
  scope?: string | null;
  state?: string | null;
}

/** Validate an /authorize request. Errors before the redirect URI is trusted are shown, not redirected. */
export async function checkAuthorize(p: AuthorizeParams) {
  if (!p.client_id) throw new OAuthError("invalid_request", "Missing client_id.");
  const client = await getClient(p.client_id);
  if (!client) throw new OAuthError("invalid_client", "Unknown client. Ask the app to reconnect.");
  const redirectUri = p.redirect_uri || (client.redirectUris.length === 1 ? client.redirectUris[0] : "");
  if (!redirectUri || !redirectMatches(client.redirectUris, redirectUri)) throw new OAuthError("invalid_redirect_uri", "This redirect address isn't registered for the app.");
  if (p.response_type !== "code") throw new OAuthError("invalid_request", "response_type must be 'code'.");
  if (!p.code_challenge || p.code_challenge_method !== "S256") throw new OAuthError("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge)) throw new OAuthError("invalid_request", "Malformed code_challenge.");
  return { client: { id: client.clientId, name: client.name }, redirectUri, scopes: parseScopes(p.scope) };
}

export function redirectWith(redirectUri: string, params: Record<string, string | undefined | null>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return u.toString();
}

export async function issueCode(input: { clientId: string; userId: string; communityId: string; redirectUri: string; codeChallenge: string; scopes: string[] }) {
  const code = b64url(randomBytes(32));
  await db.insert(oauthCodes).values({ ...input, codeHash: hashToken(code), expiresAt: new Date(Date.now() + CODE_TTL_MS) });
  return code;
}

async function issueTokens(clientId: string, clientName: string, userId: string, communityId: string, scopes: string[]) {
  const { token, summary } = await createAgentToken({ userId, communityId, name: clientName, scopes, expiresInDays: ACCESS_TOKEN_DAYS, oauthClientId: clientId });
  const refresh = `j2j_rt_${b64url(randomBytes(32))}`;
  await db.insert(oauthRefreshTokens).values({
    tokenHash: hashToken(refresh),
    clientId,
    userId,
    agentTokenId: summary.id,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_DAYS * 86_400_000),
  });
  return { access_token: token, token_type: "Bearer", expires_in: ACCESS_TOKEN_DAYS * 86400, refresh_token: refresh, scope: scopes.join(" ") };
}

export async function exchangeCode(p: { code?: string; redirect_uri?: string; client_id?: string; code_verifier?: string }) {
  if (!p.code || !p.client_id || !p.code_verifier) throw new OAuthError("invalid_request", "code, client_id and code_verifier are required.");
  const [row] = await db.select().from(oauthCodes).where(eq(oauthCodes.codeHash, hashToken(p.code))).limit(1);
  if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) throw new OAuthError("invalid_grant", "The authorization code is invalid or expired.");
  if (row.clientId !== p.client_id) throw new OAuthError("invalid_grant", "Code was issued to another client.");
  if (p.redirect_uri && p.redirect_uri !== row.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri mismatch.");
  if (s256(p.code_verifier) !== row.codeChallenge) throw new OAuthError("invalid_grant", "PKCE verification failed.");
  // Single use: mark before issuing so a replay can't race.
  const claimed = await db
    .update(oauthCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(oauthCodes.codeHash, row.codeHash), isNull(oauthCodes.usedAt)))
    .returning({ h: oauthCodes.codeHash });
  if (claimed.length === 0) throw new OAuthError("invalid_grant", "The authorization code was already used.");
  const client = await getClient(row.clientId);
  return issueTokens(row.clientId, client?.name ?? "MCP client", row.userId, row.communityId, row.scopes);
}

export async function refreshTokens(p: { refresh_token?: string; client_id?: string }) {
  if (!p.refresh_token || !p.client_id) throw new OAuthError("invalid_request", "refresh_token and client_id are required.");
  const [row] = await db
    .select({ rt: oauthRefreshTokens, at: agentTokens })
    .from(oauthRefreshTokens)
    .innerJoin(agentTokens, eq(agentTokens.tokenId, oauthRefreshTokens.agentTokenId))
    .where(eq(oauthRefreshTokens.tokenHash, hashToken(p.refresh_token)))
    .limit(1);
  if (!row || row.rt.clientId !== p.client_id || row.rt.revokedAt || row.rt.expiresAt.getTime() < Date.now()) {
    throw new OAuthError("invalid_grant", "The refresh token is invalid or expired.");
  }
  // Revoking the agent token in Settings also kills its refresh chain.
  if (row.at.revokedAt) throw new OAuthError("invalid_grant", "Access was revoked. Reconnect the app.");
  const now = new Date();
  const claimed = await db
    .update(oauthRefreshTokens)
    .set({ revokedAt: now })
    .where(and(eq(oauthRefreshTokens.tokenHash, row.rt.tokenHash), isNull(oauthRefreshTokens.revokedAt)))
    .returning({ h: oauthRefreshTokens.tokenHash });
  if (claimed.length === 0) throw new OAuthError("invalid_grant", "The refresh token was already used.");
  await db.update(agentTokens).set({ revokedAt: now }).where(eq(agentTokens.tokenId, row.at.tokenId));
  return issueTokens(row.rt.clientId, row.at.name, row.at.userId, row.at.communityId, row.at.scopes);
}

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ALL_SCOPES,
    service_documentation: `${origin}/settings`,
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: ALL_SCOPES,
    bearer_methods_supported: ["header"],
    resource_name: "J2J job tracker",
    resource_documentation: `${origin}/settings`,
  };
}
