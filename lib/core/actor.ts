/**
 * Who is performing a core operation, and through which surface.
 *
 * Every lib/core function takes an Actor instead of a Request so the same
 * logic is driven by the web UI routes, REST v1, the MCP server, the in-app
 * copilot and cron agents. `source` (+ `agentName`) is persisted on writes
 * for attribution ("edited via Claude Desktop").
 */
export type ActorSource = "ui" | "api" | "mcp" | "agent" | "copilot" | "import" | "cron";

export interface Actor {
  userId: string;
  /** Community the request is scoped to (see lib/community.ts). */
  communityId: string;
  source: ActorSource;
  /** For token-authenticated agents: the token's name, e.g. "Claude Desktop". */
  agentName?: string;
  /** For token-authenticated agents: granted scopes. Absent = full user session. */
  scopes?: readonly string[];
}

/** Stored attribution label: "ui", "mcp · Claude Desktop", "copilot", … */
export function viaLabel(actor: Pick<Actor, "source" | "agentName">): string {
  return actor.agentName ? `${actor.source} · ${actor.agentName}` : actor.source;
}

/** True when the write came from something other than the person clicking in the app. */
export function isAgentVia(via: string | null | undefined): boolean {
  return !!via && via !== "ui" && via !== "import";
}
