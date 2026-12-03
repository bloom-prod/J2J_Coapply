import assert from "node:assert/strict";
import { test } from "node:test";
import { TOOLS, toolsFor } from "../lib/mcp/tools";
import { handleRpc } from "../lib/mcp/server";
import { ROUTES, matchRoute, openApiDocument } from "../lib/rest/v1";
import { parseScopes, redirectMatches, s256, validRedirectUri } from "../lib/oauth/server";
import { ALL_SCOPES } from "../lib/agent-tokens";

const actor = { userId: "u", communityId: "c", source: "mcp" as const, scopes: ["applications:read"] };

test("every tool has a well-formed schema and known scopes", () => {
  const names = new Set<string>();
  for (const t of TOOLS) {
    assert.match(t.name, /^[a-z][a-z0-9_]{2,63}$/, t.name);
    assert.ok(!names.has(t.name), `duplicate ${t.name}`);
    names.add(t.name);
    assert.equal(t.inputSchema.type, "object");
    for (const r of (t.inputSchema.required as string[] | undefined) ?? []) assert.ok(r in (t.inputSchema.properties as object), `${t.name}.${r}`);
    for (const s of t.scopes) assert.ok(ALL_SCOPES.includes(s), `${t.name}: ${s}`);
    assert.ok(t.description.length > 20, `${t.name} needs a real description`);
    if (t.write) assert.ok(t.scopes.some((s) => s.endsWith(":write")), `${t.name} writes without a write scope`);
  }
});

test("scoped tokens only see tools they can call", () => {
  const visible = toolsFor(actor).map((t) => t.name);
  assert.ok(visible.includes("list_applications"));
  assert.ok(!visible.includes("create_application"));
  assert.equal(toolsFor({}).length, TOOLS.length);
});

test("MCP: initialize, tools/list, scope enforcement, unknown method", async () => {
  const init = (await handleRpc(actor, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })) as { result: { protocolVersion: string; capabilities: object } };
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(await handleRpc(actor, { jsonrpc: "2.0", method: "notifications/initialized" }), null);
  const list = (await handleRpc(actor, { jsonrpc: "2.0", id: 2, method: "tools/list" })) as { result: { tools: { name: string }[] } };
  assert.ok(list.result.tools.every((t) => toolsFor(actor).some((x) => x.name === t.name)));
  const denied = (await handleRpc(actor, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "create_application", arguments: { company: "X", role: "Y" } } })) as { result: { isError: boolean; content: { text: string }[] } };
  assert.equal(denied.result.isError, true);
  assert.match(denied.result.content[0].text, /applications:write/);
  const unknown = (await handleRpc(actor, { jsonrpc: "2.0", id: 4, method: "nope" })) as { error: { code: number } };
  assert.equal(unknown.error.code, -32601);
  const bad = (await handleRpc(actor, { hello: 1 })) as { error: { code: number } };
  assert.equal(bad.error.code, -32600);
  const res = (await handleRpc(actor, { jsonrpc: "2.0", id: 5, method: "resources/list" })) as { result: { resources: { uri: string }[] } };
  assert.ok(res.result.resources[0].uri.startsWith("ui://"));
  const prompt = (await handleRpc(actor, { jsonrpc: "2.0", id: 6, method: "prompts/get", params: { name: "find_roles", arguments: { focus: "NYC backend" } } })) as { result: { messages: { content: { text: string } }[] } };
  assert.match(prompt.result.messages[0].content.text, /NYC backend/);
});

test("REST routes map to real tools and OpenAPI covers them", () => {
  for (const r of ROUTES) assert.ok(TOOLS.some((t) => t.name === r.tool), r.tool);
  assert.equal(matchRoute("GET", ["applications", "abc"])?.id, "abc");
  assert.equal(matchRoute("POST", ["applications", "from-url"])?.route.tool, "save_job_from_url");
  assert.equal(matchRoute("DELETE", ["applications", "abc"]), null);
  const doc = openApiDocument("https://x.test") as { paths: Record<string, Record<string, { operationId: string }>> };
  assert.equal(doc.paths["/applications/{id}"].patch.operationId, "update_application");
  assert.equal(Object.values(doc.paths).reduce((n, p) => n + Object.keys(p).length, 0), ROUTES.length);
});

test("OAuth helpers: PKCE, redirect rules, scopes", () => {
  // RFC 7636 Appendix B test vector.
  assert.equal(s256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  assert.ok(validRedirectUri("https://claude.ai/api/mcp/auth_callback"));
  assert.ok(validRedirectUri("http://127.0.0.1:33418/callback"));
  assert.ok(validRedirectUri("cursor://anysphere.cursor-retrieval/oauth/callback"));
  assert.ok(!validRedirectUri("http://evil.com/cb"));
  assert.ok(!validRedirectUri("javascript:alert(1)"));
  assert.ok(!validRedirectUri("https://ok.com/cb#frag"));
  assert.ok(redirectMatches(["http://127.0.0.1:1234/cb"], "http://127.0.0.1:5555/cb"));
  assert.ok(!redirectMatches(["https://a.com/cb"], "https://a.com/cb2"));
  assert.deepEqual(parseScopes("applications:read openid"), ["applications:read"]);
  assert.ok(parseScopes("").includes("applications:write"));
});
