import type { Actor } from "@/lib/core/actor";
import { HttpError } from "@/lib/http-error";
import { logger } from "@/lib/logger";
import { runTool, toolsFor, type ToolDef } from "@/lib/mcp/tools";
import { MCP_APP_MIME, PIPELINE_UI_HTML, PIPELINE_UI_URI } from "@/lib/mcp/ui";

/**
 * Minimal MCP (Model Context Protocol) server over Streamable HTTP, stateless
 * JSON responses. Implements: initialize, notifications/*, ping, tools/list,
 * tools/call. Transport and auth live in app/api/mcp/route.ts.
 */

export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "j2j", title: "J2J — job search tracker", version: "1.0.0" };

const INSTRUCTIONS = `J2J tracks the user's job applications and shows what their community is applying to.
- Use get_pipeline_summary first for "how am I doing / what should I do today".
- Before creating, call list_applications (or rely on create_application's duplicate check).
- For status changes from emails ("I got an OA from Stripe"), find the application with list_applications then update_application.
- Prefer dry_run: true and confirm with the user before bulk_update_status or share_job.
- Statuses: Want to Apply, Applied, OA, Phone Screen, Interview, Waiting, Offer, Rejected, Withdrawn, Ghosted.`;

type Id = string | number | null;
interface RpcRequest {
  jsonrpc: "2.0";
  id?: Id;
  method: string;
  params?: Record<string, unknown>;
}

export const RPC = { PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603 } as const;

const ok = (id: Id, result: unknown) => ({ jsonrpc: "2.0" as const, id, result });
export const rpcError = (id: Id, code: number, message: string) => ({ jsonrpc: "2.0" as const, id, error: { code, message } });

function describeTool(t: ToolDef) {
  return {
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { title: t.title, readOnlyHint: !t.write, destructiveHint: false, idempotentHint: !t.write, openWorldHint: t.name === "save_job_from_url" },
    ...(t.name === "get_pipeline_summary" ? { _meta: { ui: { resourceUri: PIPELINE_UI_URI }, "ui/resourceUri": PIPELINE_UI_URI } } : {}),
  };
}

const PROMPTS = [
  {
    name: "weekly_review",
    title: "Weekly job-search review",
    description: "Summarize the week, flag follow-ups and quiet applications, and suggest three next actions.",
    text: "Run my weekly job-search review: call get_pipeline_summary, then list_applications for anything updated this week. Summarize progress in three bullets, list follow-ups that are due and applications that went quiet (suggest Ghosted only, don't change anything), and propose my three most useful next actions.",
  },
  {
    name: "triage_recruiter_email",
    title: "Update tracker from a recruiter email",
    description: "Paste a recruiter email; the assistant finds the application and proposes the status change.",
    args: [{ name: "email", description: "The email text", required: true }],
    text: "Here is an email from a recruiter. Find the matching application with list_applications, decide the new status (OA, Phone Screen, Interview, Offer, Rejected…), show me the change with update_application dry_run: true, and apply it after I confirm.\n\n{{email}}",
  },
  {
    name: "find_roles",
    title: "Find roles from my community",
    description: "Search Discover for roles matching a focus and save the best ones.",
    args: [{ name: "focus", description: "e.g. 'new grad backend in NYC'", required: true }],
    text: "Use search_discover to find roles my community is applying to that match: {{focus}}. Show the five best with who applied and how far they got, then ask which to save with add_discovered_role_to_tracker.",
  },
];

/** Handle one JSON-RPC message. Returns null for notifications (no response). */
export async function handleRpc(actor: Actor, msg: unknown) {
  if (!msg || typeof msg !== "object" || (msg as RpcRequest).jsonrpc !== "2.0" || typeof (msg as RpcRequest).method !== "string") {
    return rpcError(null, RPC.INVALID_REQUEST, "Invalid JSON-RPC request");
  }
  const { id, method, params = {} } = msg as RpcRequest;
  const isNotification = id === undefined;

  try {
    switch (method) {
      case "initialize": {
        const requested = String(params.protocolVersion ?? "");
        return ok(id ?? null, {
          protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return isNotification ? null : ok(id ?? null, {});
      case "resources/list":
        return ok(id ?? null, {
          resources: [{ uri: PIPELINE_UI_URI, name: "Pipeline card", description: "Interactive pipeline summary (MCP Apps)", mimeType: MCP_APP_MIME }],
        });
      case "resources/templates/list":
        return ok(id ?? null, { resourceTemplates: [] });
      case "resources/read": {
        if (params.uri !== PIPELINE_UI_URI) return rpcError(id ?? null, RPC.INVALID_PARAMS, `Unknown resource: ${String(params.uri)}`);
        return ok(id ?? null, { contents: [{ uri: PIPELINE_UI_URI, mimeType: MCP_APP_MIME, text: PIPELINE_UI_HTML }] });
      }
      case "prompts/list":
        return ok(id ?? null, {
          prompts: PROMPTS.map((p) => ({ name: p.name, title: p.title, description: p.description, arguments: p.args ?? [] })),
        });
      case "prompts/get": {
        const p = PROMPTS.find((x) => x.name === params.name);
        if (!p) return rpcError(id ?? null, RPC.INVALID_PARAMS, `Unknown prompt: ${String(params.name)}`);
        const args = (params.arguments as Record<string, string>) ?? {};
        const text = p.text.replace(/\{\{(\w+)\}\}/g, (_, k) => String(args[k] ?? ""));
        return ok(id ?? null, { description: p.description, messages: [{ role: "user", content: { type: "text", text } }] });
      }
      case "tools/list":
        return ok(id ?? null, { tools: toolsFor(actor).map(describeTool) });
      case "tools/call": {
        const name = String(params.name ?? "");
        const args = (params.arguments as Record<string, unknown>) ?? {};
        try {
          const result = await runTool(actor, name, args);
          return ok(id ?? null, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
            isError: false,
          });
        } catch (err) {
          // Tool-level failures are reported in-band so the model can recover.
          if (err instanceof HttpError) {
            if (err.statusCode === 404 && err.message.startsWith("Unknown tool")) return rpcError(id ?? null, RPC.INVALID_PARAMS, err.message);
            return ok(id ?? null, { content: [{ type: "text", text: err.message }], isError: true });
          }
          throw err;
        }
      }
      default:
        if (method.startsWith("notifications/")) return null;
        return isNotification ? null : rpcError(id ?? null, RPC.METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  } catch (err) {
    logger.error("mcp_error", { method, err: err instanceof Error ? err.message : String(err) });
    return rpcError(id ?? null, RPC.INTERNAL, "Internal error");
  }
}
