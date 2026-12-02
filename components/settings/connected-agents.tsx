"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { authHeaders } from "@/lib/client-auth";
import { cn } from "@/lib/utils";

interface TokenSummary {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}
interface ScopeInfo {
  id: string;
  description: string;
}

const DEFAULT_SCOPES = ["applications:read", "applications:write", "discover:read", "discover:write"];
const CLIENTS = ["Claude Code", "Claude Desktop", "Claude.ai", "Cursor", "Other"] as const;
type Client = (typeof CLIENTS)[number];

function ago(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

async function copy(text: string, what = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(what);
  } catch {
    toast.error("Couldn't copy — select the text and copy it manually.");
  }
}

function snippet(client: Client, url: string, token: string): { lang: string; code: string; hint: string } {
  const t = token || "j2j_pat_…";
  switch (client) {
    case "Claude Code":
      return { lang: "bash", hint: "Run in a terminal:", code: `claude mcp add --transport http j2j ${url} --header "Authorization: Bearer ${t}"` };
    case "Claude Desktop":
      return {
        lang: "json",
        hint: "Settings → Developer → Edit config, add under mcpServers (needs Node for mcp-remote), then restart Claude Desktop:",
        code: JSON.stringify({ mcpServers: { j2j: { command: "npx", args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${t}`] } } }, null, 2),
      };
    case "Claude.ai":
      return {
        lang: "text",
        hint: "Settings → Connectors → Add custom connector. Paste this URL; you'll sign in to J2J and approve access (no token needed):",
        code: url,
      };
    case "Cursor":
      return {
        lang: "json",
        hint: "Add to ~/.cursor/mcp.json:",
        code: JSON.stringify({ mcpServers: { j2j: { url, headers: { Authorization: `Bearer ${t}` } } } }, null, 2),
      };
    default:
      return { lang: "text", hint: "Any MCP client that supports Streamable HTTP with a bearer header:", code: `URL:    ${url}\nHeader: Authorization: Bearer ${t}` };
  }
}

/** Settings → Connected agents: personal access tokens + MCP setup. */
export function ConnectedAgents() {
  const [tokens, setTokens] = useState<TokenSummary[] | null>(null);
  const [scopes, setScopes] = useState<ScopeInfo[]>([]);
  const [name, setName] = useState("Claude");
  const [picked, setPicked] = useState<string[]>(DEFAULT_SCOPES);
  const [expiry, setExpiry] = useState("90");
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [client, setClient] = useState<Client>("Claude Code");
  const [error, setError] = useState("");

  const mcpUrl = useMemo(() => (typeof window === "undefined" ? "/api/mcp" : `${window.location.origin}/api/mcp`), []);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/agent-tokens", { headers: authHeaders(), cache: "no-store" });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      setTokens(d.tokens);
      setScopes(d.scopes);
    } catch (e) {
      setTokens([]);
      setError(e instanceof Error ? e.message : "Couldn't load your tokens.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim()) return setError("Name the token after the app that will use it, e.g. “Claude Desktop”.");
    if (picked.length === 0) return setError("Pick at least one permission.");
    setCreating(true);
    try {
      const r = await fetch("/api/agent-tokens", {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ name, scopes: picked, expiresInDays: expiry === "never" ? null : Number(expiry) }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      setFresh(d.token);
      setTokens((t) => [d.summary, ...(t ?? [])]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the token. Try again.");
    } finally {
      setCreating(false);
    }
  }

  async function revoke(t: TokenSummary) {
    if (!confirm(`Revoke “${t.name}”? Apps using it lose access immediately.`)) return;
    const r = await fetch(`/api/agent-tokens/${t.id}`, { method: "DELETE", headers: authHeaders() });
    const d = await r.json().catch(() => ({}));
    if (!d.ok) return toast.error(d.error || "Couldn't revoke the token. Try again.");
    setTokens((list) => (list ?? []).filter((x) => x.id !== t.id));
    toast.success(`Revoked “${t.name}”`);
  }

  const snip = snippet(client, mcpUrl, fresh ?? "");

  return (
    <section className="set-section" aria-labelledby="agents-h">
      <header className="set-head">
        <h2 id="agents-h" className="set-title">
          <Icon name="plug" /> Connected agents
        </h2>
        <p className="set-desc">
          Let Claude, Cursor or any MCP client read and update your tracker: “I just applied to Stripe’s new-grad role”, “what should I follow up on?”. Agents can
          create and edit applications but never delete them, and every change they make is labelled in the timeline.
        </p>
      </header>

      <div className="set-card">
        <h3 className="set-sub">1 · Pick your app</h3>
        <div className="seg" role="tablist" aria-label="MCP client">
          {CLIENTS.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={client === c} className={cn("seg-btn", client === c && "is-active")} onClick={() => setClient(c)}>
              {c}
            </button>
          ))}
        </div>

        {client === "Claude.ai" ? null : (
          <>
            <h3 className="set-sub mt-5">2 · Create a token</h3>
            {fresh ? (
              <div className="token-reveal" role="status">
                <p className="text-sm font-semibold text-ink-strong">Copy this token now — you won’t see it again.</p>
                <div className="token-row">
                  <code className="token-code">{fresh}</code>
                  <Button type="button" size="sm" onClick={() => copy(fresh, "Token copied")}>
                    <Icon name="copy" /> Copy
                  </Button>
                </div>
                <button type="button" className="dv-link text-xs" onClick={() => setFresh(null)}>
                  Done, hide it
                </button>
              </div>
            ) : (
              <form className="token-form" onSubmit={create} noValidate>
                <div className="token-field">
                  <label className="flabel" htmlFor="tok-name">
                    Name
                  </label>
                  <Input id="tok-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Claude Desktop" />
                </div>
                <div className="token-field">
                  <label className="flabel" htmlFor="tok-exp">
                    Expires
                  </label>
                  <Select value={expiry} onValueChange={setExpiry}>
                    <SelectTrigger id="tok-exp" className="w-[150px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="30">In 30 days</SelectItem>
                      <SelectItem value="90">In 90 days</SelectItem>
                      <SelectItem value="365">In a year</SelectItem>
                      <SelectItem value="never">Never</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <fieldset className="token-scopes">
                  <legend className="flabel">Permissions</legend>
                  {scopes.map((s) => (
                    <label key={s.id} className="scope-row">
                      <input
                        type="checkbox"
                        checked={picked.includes(s.id)}
                        onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))}
                      />
                      <span>
                        <code>{s.id}</code>
                        <span className="block text-xs text-ink-muted">{s.description}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                {error && (
                  <p className="text-sm text-[var(--danger)]" role="alert">
                    {error}
                  </p>
                )}
                <div>
                  <Button type="submit" disabled={creating}>
                    <Icon name={creating ? "loader" : "key"} className={creating ? "animate-spin" : undefined} /> Create token
                  </Button>
                </div>
              </form>
            )}
          </>
        )}

        <h3 className="set-sub mt-5">{client === "Claude.ai" ? "2" : "3"} · Connect</h3>
        <p className="text-sm text-ink-muted">{snip.hint}</p>
        <div className="snippet">
          <pre>
            <code>{snip.code}</code>
          </pre>
          <button type="button" className="icon-btn snippet-copy" aria-label="Copy setup snippet" onClick={() => copy(snip.code, "Snippet copied")}>
            <Icon name="copy" />
          </button>
        </div>
        {!fresh && client !== "Claude.ai" && <p className="text-xs text-ink-muted mt-2">Create a token above and it’s filled in for you.</p>}
        <p className="text-xs text-ink-muted mt-2">
          Try asking: “What should I do today on my job search?” · “Mark my Stripe application as OA” · “Find roles my community applied to at fintechs and save two to my tracker.”
        </p>
      </div>

      <div className="set-card">
        <h3 className="set-sub">Active tokens</h3>
        {tokens === null ? (
          <div className="dv-sk-line w-1/2" aria-label="Loading tokens" />
        ) : tokens.length === 0 ? (
          <p className="text-sm text-ink-muted">No tokens yet. Agents connected through Claude.ai sign-in show up here too.</p>
        ) : (
          <ul className="token-list">
            {tokens.map((t) => (
              <li key={t.id} className="token-item">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-ink-strong truncate">{t.name}</div>
                  <div className="text-xs text-ink-muted">
                    <code>{t.prefix}…</code> · last used {ago(t.lastUsedAt)} · {t.expiresAt ? `expires ${new Date(t.expiresAt).toLocaleDateString()}` : "no expiry"}
                  </div>
                  <div className="token-scope-chips">
                    {t.scopes.map((s) => (
                      <span key={s} className="via-chip">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                <Button type="button" variant="outline" size="sm" className="text-[var(--danger)]" onClick={() => revoke(t)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
