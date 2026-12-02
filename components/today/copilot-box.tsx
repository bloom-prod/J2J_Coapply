"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/app-context";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { authHeaders } from "@/lib/client-auth";
import { localTodayISO } from "@/lib/job-utils";
import { cn } from "@/lib/utils";

interface Proposal {
  key: string;
  tool: "create_application" | "update_application";
  args: Record<string, string>;
  summary: string;
  preview: Record<string, unknown>;
  ok: boolean;
}

const EXAMPLES = ["Got an OA from Stripe", "Applied to the backend role at Ramp", "Figma recruiter call — follow up next week", "Google rejected me"];

/** Undo payload for one applied proposal. */
function revertFor(p: Proposal, result: Record<string, unknown> | undefined): { id: string; data?: Record<string, string>; remove?: boolean } | null {
  if (p.tool === "create_application" && result?.id) return { id: String(result.id), remove: true };
  if (p.tool === "update_application") {
    const changes = (p.preview.changes as Record<string, { from: unknown }>) || {};
    const data: Record<string, string> = {};
    for (const [k, v] of Object.entries(changes)) data[k] = String(v.from ?? "");
    return Object.keys(data).length ? { id: p.args.id, data } : null;
  }
  return null;
}

/**
 * "What happened?" — tell the copilot in a sentence; it proposes tracker
 * changes as a diff you confirm. Nothing is written until you press Apply.
 */
export function CopilotBox({ autoFocus = false }: { autoFocus?: boolean }) {
  const { bloom } = useApp();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"think" | "apply" | null>(null);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  async function propose(e?: React.FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy("think");
    setNote("");
    try {
      const r = await fetch("/api/copilot", {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ text, today: localTodayISO() }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      const list = d.proposals as Proposal[];
      setProposals(list);
      setPicked(new Set(list.filter((p) => p.ok).map((p) => p.key)));
      const missed = (d.unparsed as string[]).length ? `I couldn’t place: “${(d.unparsed as string[]).join("”, “")}”. Name the company, e.g. “Stripe rejected me”.` : "";
      setNote(d.reply || (list.length === 0 ? missed || "I didn’t find anything to update. Try naming the company and what happened." : missed));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The copilot hit a snag. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    const items = (proposals ?? []).filter((p) => picked.has(p.key));
    if (items.length === 0) return;
    setBusy("apply");
    try {
      const r = await fetch("/api/copilot/apply", {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ items: items.map(({ key, tool, args }) => ({ key, tool, args })) }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      const results = d.results as { key: string; ok: boolean; result?: Record<string, unknown>; error?: string }[];
      const done = results.filter((x) => x.ok);
      const failed = results.filter((x) => !x.ok);
      const reverts = done.map((x) => revertFor(items.find((p) => p.key === x.key)!, x.result)).filter(Boolean) as ReturnType<typeof revertFor>[];
      if (done.length) {
        toast.success(`Updated ${done.length} ${done.length === 1 ? "application" : "applications"}`, {
          action: reverts.length
            ? {
                label: "Undo",
                onClick: () => {
                  for (const rv of reverts) {
                    if (!rv) continue;
                    if (rv.remove) void bloom.deleteJob(rv.id);
                    else if (rv.data) void bloom.updateJob(rv.id, rv.data, { silent: true });
                  }
                },
              }
            : undefined,
        });
      }
      if (failed.length) toast.error(failed.map((f) => f.error || "Failed").join(" · "));
      setProposals(null);
      setText("");
      setNote("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn’t apply those changes. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const count = (proposals ?? []).filter((p) => picked.has(p.key)).length;

  return (
    <section className="copilot" aria-labelledby="copilot-h">
      <form onSubmit={propose}>
        <label id="copilot-h" htmlFor="copilot-input" className="copilot-title">
          <Icon name="sparkles" /> What happened?
        </label>
        <div className="copilot-row">
          <textarea
            id="copilot-input"
            ref={inputRef}
            autoFocus={autoFocus}
            className="copilot-input"
            rows={2}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void propose();
              }
            }}
            placeholder="e.g. Got an OA from Stripe and a recruiter call from Figma"
            aria-describedby="copilot-help"
          />
          <Button type="submit" disabled={!text.trim() || !!busy} aria-label="Preview changes">
            <Icon name={busy === "think" ? "loader" : "send"} className={busy === "think" ? "animate-spin" : undefined} />
            <span className="hidden sm:inline">Preview</span>
          </Button>
        </div>
        <p id="copilot-help" className="copilot-help">
          You’ll see the changes before anything is saved.{" "}
          {!proposals &&
            EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                className="copilot-example"
                onClick={() => {
                  setText(ex);
                  inputRef.current?.focus();
                }}
              >
                {ex}
              </button>
            ))}
        </p>
      </form>

      {note && (
        <p className="copilot-note" role="status">
          {note}
        </p>
      )}

      {proposals && proposals.length > 0 && (
        <div className="copilot-diff" role="group" aria-label="Proposed changes">
          <ul>
            {proposals.map((p) => (
              <li key={p.key} className={cn("copilot-item", !p.ok && "is-off")}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!p.ok}
                    checked={picked.has(p.key)}
                    onChange={(e) =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(p.key);
                        else n.delete(p.key);
                        return n;
                      })
                    }
                  />
                  <Icon name={p.tool === "create_application" ? "plus" : "pencil"} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink-strong">{p.summary}</span>
                    {!p.ok && (
                      <span className="block text-xs text-ink-muted">
                        {String(p.preview.error || (p.preview.reason === "duplicate" ? "Already in your tracker" : p.preview.reason === "no_changes" ? "Already up to date" : "Can’t apply"))}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="copilot-actions">
            <Button type="button" onClick={apply} disabled={count === 0 || !!busy}>
              <Icon name={busy === "apply" ? "loader" : "check"} className={busy === "apply" ? "animate-spin" : undefined} /> Apply {count} {count === 1 ? "change" : "changes"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setProposals(null)} disabled={!!busy}>
              Discard
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
