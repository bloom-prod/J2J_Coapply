"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/app/app-context";
import { ConnectedAgents } from "@/components/settings/connected-agents";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusPill } from "@/components/ui/status-pill";
import { authHeaders } from "@/lib/client-auth";
import { COACH_TONE_LABELS, DEFAULT_COACH_TONE, type CoachTone } from "@/lib/coach-tone";

type Activity = { id: string; company: string; role: string; status: string; at: string; via: string };

export default function SettingsPage() {
  const { bloom, openProfile, openDetail, theme } = useApp();
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const tone: CoachTone = bloom.profile?.coachTone ?? DEFAULT_COACH_TONE;

  useEffect(() => {
    fetch("/api/agent-tokens/activity", { headers: authHeaders(), cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setActivity(d.ok ? d.activity : []))
      .catch(() => setActivity([]));
  }, []);

  return (
    <div className="set-page">
      <div className="set-page-title" aria-hidden>
        Settings
      </div>

      <section className="set-section" aria-labelledby="acct-h">
        <header className="set-head">
          <h2 id="acct-h" className="set-title">
            <Icon name="user" /> Account
          </h2>
        </header>
        <div className="set-card set-rows">
          <div className="set-row">
            <div>
              <div className="font-semibold text-ink-strong">Profile & coach tone</div>
              <div className="text-sm text-ink-muted">
                Name, links, and how the daily coach talks to you — currently <strong>{COACH_TONE_LABELS[tone]?.label ?? tone}</strong>.
              </div>
            </div>
            <Button variant="outline" onClick={openProfile}>
              Edit profile
            </Button>
          </div>
          <div className="set-row">
            <div>
              <label htmlFor="digest" className="font-semibold text-ink-strong">
                Daily digest email
              </label>
              <div className="text-sm text-ink-muted">Each morning: follow-ups due, applications that went quiet, and hot roles in your community.</div>
            </div>
            <input
              id="digest"
              type="checkbox"
              role="switch"
              className="switch"
              checked={!!bloom.profile?.digestEmail}
              onChange={(e) => void bloom.updateProfile({ digestEmail: String(e.target.checked) })}
            />
          </div>
          <div className="set-row">
            <div>
              <div className="font-semibold text-ink-strong">Appearance</div>
              <div className="text-sm text-ink-muted">{theme.dark ? "Dark" : "Light"} mode</div>
            </div>
            <Button variant="outline" onClick={theme.toggle}>
              <Icon name={theme.dark ? "sun" : "moon"} /> Switch to {theme.dark ? "light" : "dark"}
            </Button>
          </div>
        </div>
      </section>

      <ConnectedAgents />

      <section className="set-section" aria-labelledby="act-h">
        <header className="set-head">
          <h2 id="act-h" className="set-title">
            <Icon name="sparkles" /> Agent activity
          </h2>
          <p className="set-desc">Status changes made by agents and the copilot on your applications.</p>
        </header>
        <div className="set-card">
          {activity === null ? (
            <div className="dv-sk-line w-1/2" aria-label="Loading activity" />
          ) : activity.length === 0 ? (
            <p className="text-sm text-ink-muted">Nothing yet. Once an agent updates your tracker, you’ll see each change here.</p>
          ) : (
            <ul className="token-list">
              {activity.map((a, i) => (
                <li key={`${a.id}-${a.at}-${i}`} className="token-item">
                  <button type="button" className="row-open min-w-0 flex-1 text-left" onClick={() => openDetail(a.id)}>
                    <span className="font-semibold text-ink-strong">{a.company}</span> <span className="text-ink-muted">· {a.role}</span>
                  </button>
                  <StatusPill status={a.status} size="sm" />
                  <span className="via-chip">{a.via.replace(/^(mcp|api) · /, "")}</span>
                  <span className="text-xs text-ink-muted">{new Date(a.at).toLocaleDateString()}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
