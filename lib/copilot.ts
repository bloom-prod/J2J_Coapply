import { randomUUID } from "node:crypto";
import type { Actor } from "@/lib/core/actor";
import { listCommunityApplications } from "@/lib/core/applications";
import { parseCopilotText, type CopilotTool, type ParsedAction } from "@/lib/copilot-parse";
import { completeJSON, hasLLM } from "@/lib/gemini";
import { HttpError } from "@/lib/http-error";
import { logger } from "@/lib/logger";
import { runTool } from "@/lib/mcp/tools";
import { STATUSES } from "@/lib/types";

/**
 * In-app copilot: "What happened?" → proposed tracker changes the user
 * confirms. Proposals are computed with the same agent tools as MCP, in
 * dry-run mode, so what the user approves is exactly what gets written.
 */

const ALLOWED: CopilotTool[] = ["create_application", "update_application"];
const FIELDS = ["id", "company", "role", "status", "date", "followup", "location", "url", "notes", "recruiter", "salary", "priority"];

export interface Proposal {
  /** Client-side key; also the idempotency key when applied. */
  key: string;
  tool: CopilotTool;
  args: Record<string, string>;
  /** One-line human summary: "Stripe · SWE: Applied → OA". */
  summary: string;
  /** Dry-run result (diff or would-create), or a reason it can't be applied. */
  preview: Record<string, unknown>;
  ok: boolean;
}

export interface ProposeResult {
  engine: "llm" | "rules";
  proposals: Proposal[];
  unparsed: string[];
  reply?: string;
}

const SYSTEM = `You turn a job seeker's update into tracker actions. Reply with JSON only:
{"actions":[{"tool":"update_application"|"create_application","args":{...}}],"reply":"one short friendly sentence"}
Rules:
- update_application args: id (from the list, exact), and only fields that change: status, date (YYYY-MM-DD applied date), followup (YYYY-MM-DD), notes, recruiter, salary, location, url.
- create_application args: company, role, status, date, plus any known fields. Only for companies/roles NOT already in the list.
- Statuses: ${STATUSES.join(", ")}.
- "OA"/HackerRank/CodeSignal/take-home → OA. Recruiter/phone call → Phone Screen. Onsite/final/technical round → Interview.
- Never invent ids. If nothing actionable, return {"actions":[],"reply":"..."} explaining what you need.`;

function clean(args: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of FIELDS) if (args[k] != null && String(args[k]).trim() !== "") out[k] = String(args[k]).trim().slice(0, k === "notes" ? 2000 : 300);
  return out;
}

async function llmActions(text: string, apps: { id: string; company: string; role: string; status: string }[], today: string) {
  const list = apps
    .slice(0, 150)
    .map((a) => `${a.id} | ${a.company} | ${a.role} | ${a.status}`)
    .join("\n");
  const user = `Today: ${today}\nMy applications (id | company | role | status):\n${list || "(none)"}\n\nUpdate: """${text.slice(0, 2000)}"""`;
  const res = await completeJSON<{ actions?: { tool?: string; args?: Record<string, unknown> }[]; reply?: string }>(SYSTEM, user);
  if (!res || !Array.isArray(res.actions)) return null;
  const actions: ParsedAction[] = res.actions
    .filter((a) => a && ALLOWED.includes(a.tool as CopilotTool) && a.args && typeof a.args === "object")
    .slice(0, 10)
    .map((a) => ({ tool: a.tool as CopilotTool, args: clean(a.args!) }));
  return { actions, reply: typeof res.reply === "string" ? res.reply.slice(0, 300) : undefined };
}

function summarize(tool: CopilotTool, args: Record<string, string>, preview: Record<string, unknown>, byId: Map<string, { company: string; role: string; status: string }>): string {
  if (tool === "create_application") return `Add ${args.company}${args.role ? ` · ${args.role}` : ""} as ${args.status || "Applied"}`;
  const a = byId.get(args.id);
  const name = a ? `${a.company} · ${a.role}` : "Application";
  const changes = (preview.changes as Record<string, { from: unknown; to: unknown }>) || {};
  const parts = Object.entries(changes).map(([k, v]) => (k === "status" ? `${v.from || "—"} → ${v.to}` : `${k}: ${v.to}`));
  return `${name}: ${parts.join(", ") || "no changes"}`;
}

export async function proposeFromText(actor: Actor, text: string, today: string): Promise<ProposeResult> {
  const trimmed = text.trim();
  if (!trimmed) throw new HttpError(400, "Tell me what happened, e.g. “Got an OA from Stripe”.");
  if (trimmed.length > 2000) throw new HttpError(400, "That's a lot — keep it under 2,000 characters.");

  const mine = (await listCommunityApplications(actor)).filter((a) => a.ownerUid === actor.userId);
  const byId = new Map(mine.map((a) => [a.id, a]));

  let engine: ProposeResult["engine"] = "rules";
  let reply: string | undefined;
  let actions: ParsedAction[] = [];
  let unparsed: string[] = [];

  if (hasLLM()) {
    const llm = await llmActions(trimmed, mine, today).catch(() => null);
    if (llm) {
      engine = "llm";
      actions = llm.actions;
      reply = llm.reply;
    }
  }
  if (engine === "rules") ({ actions, unparsed } = parseCopilotText(trimmed, mine, today));

  const proposals: Proposal[] = [];
  for (const a of actions) {
    let preview: Record<string, unknown>;
    let ok = true;
    try {
      preview = await runTool(actor, a.tool, { ...a.args, dry_run: true });
      if (preview.created === false || preview.updated === false) ok = false;
    } catch (err) {
      ok = false;
      preview = { error: err instanceof Error ? err.message : "Can't apply this change" };
    }
    proposals.push({ key: randomUUID(), tool: a.tool, args: a.args, preview, ok, summary: summarize(a.tool, a.args, preview, byId) });
  }
  logger.info("copilot.propose", { userId: actor.userId, engine, actions: proposals.length, unparsed: unparsed.length });
  return { engine, proposals, unparsed, reply };
}

/** Apply confirmed proposals (each runs once per key, thanks to idempotency). */
export async function applyProposals(actor: Actor, items: { key: string; tool: string; args: Record<string, unknown> }[]) {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, "Nothing to apply.");
  const results = [];
  for (const it of items.slice(0, 10)) {
    if (!ALLOWED.includes(it.tool as CopilotTool)) {
      results.push({ key: it.key, ok: false, error: "Unsupported action" });
      continue;
    }
    try {
      const r = await runTool(actor, it.tool, { ...clean(it.args || {}), idempotency_key: `copilot:${String(it.key).slice(0, 80)}` });
      results.push({ key: it.key, ok: r.created !== false && r.updated !== false, result: r });
    } catch (err) {
      results.push({ key: it.key, ok: false, error: err instanceof Error ? err.message : "Failed" });
    }
  }
  logger.info("copilot.apply", { userId: actor.userId, applied: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
  return results;
}
