"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { FullSpinner } from "@/components/app/full-spinner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useAuthState } from "@/hooks/use-auth-state";
import { authHeaders } from "@/lib/client-auth";

type Info = { client: { id: string; name: string }; redirectHost: string; scopes: { id: string; description: string }[] };

const PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "scope", "state", "resource"] as const;

function Consent() {
  const sp = useSearchParams();
  const { user, ready } = useAuthState();
  const params = useMemo(() => Object.fromEntries(PARAMS.map((k) => [k, sp.get(k) ?? ""])), [sp]);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    fetch(`/api/oauth/authorize?${q}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok) throw new Error(d.error);
        setInfo(d);
        setPicked(d.scopes.map((s: { id: string }) => s.id));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "This connection request is invalid."));
  }, [params]);

  async function decide(approve: boolean) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ ...params, approve, scopes: picked }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      window.location.assign(d.redirect);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't complete the connection. Try again.");
      setBusy(false);
    }
  }

  if (!ready) return <FullSpinner />;
  if (!user) return <AuthScreen initialMode="login" />;

  return (
    <main className="oauth-wrap">
      <div className="oauth-card">
        <div className="logo" aria-hidden>
          <div className="logo-icon">🌿</div>
          <div className="logo-text">bloom tracker</div>
        </div>
        {error && !info ? (
          <>
            <h1 className="oauth-title">Can’t connect</h1>
            <p className="text-sm text-ink-muted" role="alert">
              {error}
            </p>
            <p className="text-sm text-ink-muted">Go back to the app you came from and start the connection again.</p>
          </>
        ) : !info ? (
          <div className="dv-sk-line w-2/3" aria-label="Loading" />
        ) : (
          <>
            <h1 className="oauth-title">
              Connect <strong>{info.client.name}</strong> to your tracker?
            </h1>
            <p className="text-sm text-ink-muted">
              Signed in as {user.name || user.email}. {info.client.name} will be able to act for you with these permissions. You’ll be sent back to{" "}
              <code>{info.redirectHost}</code>.
            </p>
            <fieldset className="token-scopes oauth-scopes">
              <legend className="flabel">Permissions</legend>
              {info.scopes.map((s) => (
                <label key={s.id} className="scope-row">
                  <input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} />
                  <span>
                    <code>{s.id}</code>
                    <span className="block text-xs text-ink-muted">{s.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="text-xs text-ink-muted">Agents can’t delete anything. Revoke access any time in Settings → Connected agents.</p>
            {error && (
              <p className="text-sm text-[var(--danger)]" role="alert">
                {error}
              </p>
            )}
            <div className="flex gap-2 flex-wrap">
              <Button onClick={() => decide(true)} disabled={busy || picked.length === 0}>
                <Icon name={busy ? "loader" : "plug"} className={busy ? "animate-spin" : undefined} /> Allow access
              </Button>
              <Button variant="outline" onClick={() => decide(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export default function AuthorizePage() {
  return (
    <Suspense fallback={<FullSpinner />}>
      <Consent />
    </Suspense>
  );
}
