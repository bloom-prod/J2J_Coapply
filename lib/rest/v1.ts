import { TOOL_BY_NAME } from "@/lib/mcp/tools";

/**
 * REST v1 = the agent tools over plain HTTP. One route table drives both the
 * handler (app/api/v1/[...path]) and the generated OpenAPI document, so the
 * REST API, MCP tools and copilot can never drift apart.
 */

export interface RestRoute {
  method: "GET" | "POST" | "PATCH";
  /** Path under /api/v1, `{id}` for the application id. */
  path: string;
  tool: string;
  summary: string;
  /** For writes: status code on success. */
  created?: boolean;
}

export const ROUTES: RestRoute[] = [
  { method: "GET", path: "/applications", tool: "list_applications", summary: "List your applications" },
  { method: "POST", path: "/applications", tool: "create_application", summary: "Create an application", created: true },
  { method: "POST", path: "/applications/from-url", tool: "save_job_from_url", summary: "Save a job from its posting URL", created: true },
  { method: "POST", path: "/applications/bulk-status", tool: "bulk_update_status", summary: "Set one status on many applications" },
  { method: "GET", path: "/applications/{id}", tool: "get_application", summary: "Get an application with its timeline" },
  { method: "PATCH", path: "/applications/{id}", tool: "update_application", summary: "Update an application" },
  { method: "GET", path: "/pipeline", tool: "get_pipeline_summary", summary: "Pipeline summary and next actions" },
  { method: "GET", path: "/discover", tool: "search_discover", summary: "Search what your community is applying to" },
  { method: "POST", path: "/discover/save", tool: "add_discovered_role_to_tracker", summary: "Save a Discover role to your tracker", created: true },
  { method: "POST", path: "/jobs/share", tool: "share_job", summary: "Share a job with your community", created: true },
  { method: "GET", path: "/community/activity", tool: "get_community_activity", summary: "Recent community activity" },
];

export function matchRoute(method: string, segments: string[]): { route: RestRoute; id?: string } | null {
  const path = "/" + segments.join("/");
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    if (route.path === path) return { route };
    const re = new RegExp("^" + route.path.replace("{id}", "([^/]+)") + "$");
    const m = path.match(re);
    if (m && route.path.includes("{id}")) return { route, id: decodeURIComponent(m[1]) };
  }
  return null;
}

/** Coerce query-string values using the tool's JSON schema (integers, booleans). */
export function coerceQuery(tool: string, q: URLSearchParams): Record<string, unknown> {
  const props = ((TOOL_BY_NAME.get(tool)?.inputSchema.properties ?? {}) as Record<string, { type?: string }>);
  const out: Record<string, unknown> = {};
  for (const [k, v] of q) {
    const t = props[k]?.type;
    out[k] = t === "integer" ? Number(v) : t === "boolean" ? v === "true" || v === "1" : v;
  }
  return out;
}

export function openApiDocument(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of ROUTES) {
    const tool = TOOL_BY_NAME.get(r.tool)!;
    const schema = JSON.parse(JSON.stringify(tool.inputSchema)) as { properties?: Record<string, unknown>; required?: string[] };
    const params: unknown[] = [];
    if (r.path.includes("{id}")) {
      params.push({ name: "id", in: "path", required: true, schema: { type: "string" } });
      delete schema.properties?.id;
      schema.required = (schema.required ?? []).filter((x) => x !== "id");
    }
    if (tool.write) {
      delete schema.properties?.idempotency_key;
      params.push({ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string" }, description: "Retry-safe key; repeats return the first response." });
    }
    const op: Record<string, unknown> = {
      operationId: tool.name,
      summary: r.summary,
      description: tool.description,
      tags: [r.path.split("/")[1]],
      security: [{ bearerAuth: [] }],
      "x-required-scopes": tool.scopes,
      responses: {
        [r.created ? "201" : "200"]: { description: "OK", content: { "application/json": { schema: { type: "object" } } } },
        "400": { $ref: "#/components/responses/Error" },
        "401": { $ref: "#/components/responses/Error" },
        "403": { $ref: "#/components/responses/Error" },
        "404": { $ref: "#/components/responses/Error" },
        "409": { $ref: "#/components/responses/Error" },
        "429": { $ref: "#/components/responses/Error" },
      },
    };
    if (r.method === "GET") {
      for (const [name, s] of Object.entries(schema.properties ?? {})) params.push({ name, in: "query", required: false, schema: s });
    } else {
      op.requestBody = { required: (schema.required ?? []).length > 0, content: { "application/json": { schema } } };
    }
    if (params.length) op.parameters = params;
    (paths[r.path] ??= {})[r.method.toLowerCase()] = op;
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "J2J API",
      version: "1.0.0",
      description:
        "Your job-search tracker over HTTP. Authenticate with a personal token from Settings → Connected agents (`Authorization: Bearer j2j_pat_…`). The same operations are available as MCP tools at /api/mcp.",
    },
    servers: [{ url: `${origin}/api/v1` }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "j2j_pat" } },
      responses: {
        Error: {
          description: "Error",
          content: { "application/json": { schema: { type: "object", properties: { ok: { const: false }, error: { type: "string" } }, required: ["ok", "error"] } } },
        },
      },
    },
    paths,
  };
}
