import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { agentIdempotency, agentTokens, users } from "@/db/schema";
import { HttpError } from "@/lib/http-error";
import type { Actor, ActorSource } from "@/lib/core/actor";

/**
 * Personal access tokens for agents (MCP clients, REST v1, scripts).
 *
 * - Format: `j2j_pat_<43 url-safe chars>` (32 random bytes).
 * - Only the SHA-256 hash is stored; the plaintext is returned once.
 * - Each token is pinned to one community and a set of scopes.
 * - Tokens are accepted only by agent surfaces (requireAgent), never by the
 *   web UI routes, which keep requiring a session JWT.
 */
export const TOKEN_PREFIX = "j2j_pat_";

export const SCOPES = {
  "applications:read": "Read your applications, their status history and pipeline stats",
  "applications:write": "Create and update your applications (never delete)",
  "discover:read": "Search Discover: roles your community applied to or shared",
  "discover:write": "Add Discover roles to your tracker and share jobs with your community",
  "community:read": "Read community activity and the daily wall",
} as const;
export type Scope = keyof typeof SCOPES;
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[];
export const DEFAULT_SCOPES: Scope[] = ["applications:read", "applications:write", "discover:read", "discover:write"];

const MAX_TOKENS_PER_USER = 20;
const TOUCH_INTERVAL_MS = 60_000;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function isScope(s: string): s is Scope {
  return s in SCOPES;
}

export interface TokenSummary {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  /** OAuth client that obtained this token (e.g. Claude.ai), if any. */
  viaOAuth: boolean;
}

function summarize(r: typeof agentTokens.$inferSelect): TokenSummary {
  return {
    id: r.tokenId,
    name: r.name,
    prefix: r.prefix,
    scopes: r.scopes,
    createdAt: r.createdAt.toISOString(),
    lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    viaOAuth: !!r.oauthClientId,
  };
}

export async function createAgentToken(input: {
  userId: string;
  communityId: string;
  name: string;
  scopes: string[];
  expiresInDays?: number | null;
  oauthClientId?: string;
}): Promise<{ token: string; summary: TokenSummary }> {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new HttpError(400, "Give the token a name, e.g. “Claude Desktop”.");
  const scopes = [...new Set(input.scopes)];
  if (scopes.length === 0) throw new HttpError(400, "Pick at least one scope.");
  const bad = scopes.filter((s) => !isScope(s));
  if (bad.length) throw new HttpError(400, `Unknown scope: ${bad.join(", ")}`);
  if (input.expiresInDays != null && !(input.expiresInDays >= 1 && input.expiresInDays <= 365)) {
    throw new HttpError(400, "Expiry must be between 1 and 365 days, or never.");
  }

  const active = await db
    .select({ id: agentTokens.tokenId })
    .from(agentTokens)
    .where(and(eq(agentTokens.userId, input.userId), isNull(agentTokens.revokedAt)));
  if (active.length >= MAX_TOKENS_PER_USER) throw new HttpError(400, `You can have up to ${MAX_TOKENS_PER_USER} active tokens. Revoke one first.`);

  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const [row] = await db
    .insert(agentTokens)
    .values({
      userId: input.userId,
      communityId: input.communityId,
      name,
      prefix: token.slice(0, TOKEN_PREFIX.length + 4),
      tokenHash: hashToken(token),
      scopes,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
      oauthClientId: input.oauthClientId ?? null,
    })
    .returning();
  return { token, summary: summarize(row) };
}

export async function listAgentTokens(userId: string): Promise<TokenSummary[]> {
  const rows = await db
    .select()
    .from(agentTokens)
    .where(and(eq(agentTokens.userId, userId), isNull(agentTokens.revokedAt)))
    .orderBy(desc(agentTokens.createdAt));
  return rows.map(summarize);
}

export async function revokeAgentToken(userId: string, tokenId: string): Promise<void> {
  const res = await db
    .update(agentTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(agentTokens.tokenId, tokenId), eq(agentTokens.userId, userId), isNull(agentTokens.revokedAt)))
    .returning({ id: agentTokens.tokenId });
  if (res.length === 0) throw new HttpError(404, "Token not found");
}

export interface AgentContext {
  actor: Actor & { scopes: readonly string[]; agentName: string };
  tokenId: string;
  userName: string;
}

/** Authenticate a `Bearer j2j_pat_…` request. Throws 401/403 HttpErrors. */
export async function requireAgent(req: Request, source: ActorSource = "mcp"): Promise<AgentContext> {
  const header = req.headers.get("authorization") || "";
  const m = header.match(/^Bearer\s+(\S+)$/i);
  if (!m || !m[1].startsWith(TOKEN_PREFIX)) {
    throw new HttpError(401, "Missing agent token. Create one in Settings → Connected agents and send it as `Authorization: Bearer j2j_pat_…`.");
  }
  const [row] = await db
    .select({ t: agentTokens, approved: users.approved, userName: users.name, email: users.email })
    .from(agentTokens)
    .innerJoin(users, eq(users.id, agentTokens.userId))
    .where(eq(agentTokens.tokenHash, hashToken(m[1])))
    .limit(1);
  if (!row || row.t.revokedAt) throw new HttpError(401, "This token is invalid or was revoked.");
  if (row.t.expiresAt && row.t.expiresAt.getTime() < Date.now()) throw new HttpError(401, "This token has expired. Create a new one in Settings.");
  if (!row.approved) throw new HttpError(403, "Your account is awaiting admin approval.");

  if (!row.t.lastUsedAt || Date.now() - row.t.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    void db.update(agentTokens).set({ lastUsedAt: new Date() }).where(eq(agentTokens.tokenId, row.t.tokenId)).catch(() => {});
  }

  return {
    tokenId: row.t.tokenId,
    userName: row.userName || row.email,
    actor: {
      userId: row.t.userId,
      communityId: row.t.communityId,
      source,
      agentName: row.t.name,
      scopes: row.t.scopes,
    },
  };
}

/** Throw 403 unless the actor (if token-scoped) has `scope`. Session actors have every scope. */
export function requireScope(actor: Pick<Actor, "scopes">, scope: Scope): void {
  if (actor.scopes && !actor.scopes.includes(scope)) {
    throw new HttpError(403, `This token lacks the "${scope}" scope. Edit it in Settings → Connected agents.`);
  }
}

/**
 * Run `fn` at most once per (user, key). Retries with the same key get the
 * first response back without writing again. No key → just run it.
 */
export async function withIdempotency<T extends object>(userId: string, key: string | undefined, tool: string, fn: () => Promise<T>): Promise<T & { replayed?: boolean }> {
  if (!key) return fn();
  const k = key.slice(0, 200);
  const [hit] = await db
    .select()
    .from(agentIdempotency)
    .where(and(eq(agentIdempotency.userId, userId), eq(agentIdempotency.key, k)))
    .limit(1);
  if (hit) {
    if (hit.tool !== tool) throw new HttpError(409, `Idempotency key "${k}" was already used for ${hit.tool}.`);
    return { ...(hit.response as T), replayed: true };
  }
  const result = await fn();
  await db.insert(agentIdempotency).values({ userId, key: k, tool, response: result as object }).onConflictDoNothing();
  return result;
}
