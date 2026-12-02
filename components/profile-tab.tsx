"use client";

import { Icon } from "@/components/ui/icon";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { COACH_TONE_LABELS, COACH_TONES, DEFAULT_COACH_TONE, type CoachTone } from "@/lib/coach-tone";
import { getCurrentUser } from "@/lib/client-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { UserProfile, Job } from "@/lib/types";
import { ForestTab } from "@/components/forest-tab";

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  if (!href) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm text-[var(--info)] underline break-all">
      {children}
    </a>
  );
}

export function ProfileTab({
  profile,
  updateProfile,
  jobs,
}: {
  profile: UserProfile | null;
  updateProfile: (data: Record<string, string>) => Promise<void>;
  jobs: Job[];
}) {
  const currentUser = getCurrentUser();

  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile?.name || currentUser?.name || "");
  const [githubUrl, setGithubUrl] = useState(profile?.githubUrl || "");
  const [linkedinUrl, setLinkedinUrl] = useState(profile?.linkedinUrl || "");
  const [websiteUrl, setWebsiteUrl] = useState(profile?.websiteUrl || "");
  const [leetcodeRepoUrl, setLeetcodeRepoUrl] = useState(profile?.leetcodeRepoUrl || "");
  const [busy, setBusy] = useState(false);
  const [tone, setTone] = useState<CoachTone>(profile?.coachTone ?? DEFAULT_COACH_TONE);
  const [toneSaving, setToneSaving] = useState(false);
  useEffect(() => {
    if (profile?.coachTone) setTone(profile.coachTone);
  }, [profile?.coachTone]);

  async function saveTone(next: CoachTone) {
    const prev = tone;
    setTone(next);
    setToneSaving(true);
    try {
      await updateProfile({ coachTone: next });
    } catch {
      setTone(prev);
    } finally {
      setToneSaving(false);
    }
  }

  async function handleSave() {
    setBusy(true);
    try {
      await updateProfile({
        name: displayName.trim(),
        githubUrl: githubUrl.trim(),
        linkedinUrl: linkedinUrl.trim(),
        websiteUrl: websiteUrl.trim(),
        leetcodeRepoUrl: leetcodeRepoUrl.trim(),
      });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  }

  const fields = [
    { label: "GitHub", value: profile?.githubUrl, icon: "github" as const },
    { label: "LinkedIn", value: profile?.linkedinUrl, icon: "linkedin" as const },
    { label: "Website", value: profile?.websiteUrl, icon: "globe" as const },
    { label: "LeetCode Repo", value: profile?.leetcodeRepoUrl, icon: "code" as const },
  ];

  return (
    <div>
      <div className="sec-header">
        <span className="sec-title">👤 Your Profile</span>
        <Button variant="outline" size="sm" className="rounded-full" onClick={() => setEditing(!editing)}>
          {editing ? <><Icon name="x" /> Cancel</> : <><Icon name="pencil" /> Edit</>}
        </Button>
      </div>

      <div className="stats-row" style={{ gridTemplateColumns: "1fr" }}>
        <div className="stat-card" style={{ textAlign: "left", padding: "20px" }}>
          <div className="it" style={{ marginBottom: 16 }}>Account</div>
          <div className="flex flex-col gap-3" style={{ fontSize: 13, color: "var(--text-mid)" }}>
            <div><strong style={{ color: "var(--text-dark)", minWidth: 100, display: "inline-block" }}>Name</strong> {profile?.name || currentUser?.name || "—"}</div>
            <div><strong style={{ color: "var(--text-dark)", minWidth: 100, display: "inline-block" }}>Email</strong> {profile?.email || currentUser?.email || "—"}</div>
          </div>
        </div>
      </div>

      <fieldset className="feed-card tone-picker">
        <legend className="it">Coach tone</legend>
        <p className="tone-hint">How your daily message on the community wall talks to you. Only you can change this.</p>
        <div className="tone-options">
          {COACH_TONES.map((t) => (
            <label key={t} className={cn("tone-option", tone === t && "is-active")}>
              <input
                type="radio"
                name="coach-tone"
                value={t}
                checked={tone === t}
                disabled={toneSaving}
                onChange={() => void saveTone(t)}
                className="sr-only"
              />
              <span className="tone-label">{COACH_TONE_LABELS[t].label}</span>
              <span className="tone-desc">{COACH_TONE_LABELS[t].description}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {editing ? (
        <div className="feed-card">
          <div className="it" style={{ marginBottom: 14 }}>Edit Profile</div>
          <div className="flex flex-col gap-4">
            <div className="fg">
              <Label htmlFor="pf-name">Display Name</Label>
              <Input id="pf-name" placeholder="Your name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div className="fg">
              <Label htmlFor="pf-github">GitHub URL</Label>
              <Input id="pf-github" placeholder="https://github.com/username" value={githubUrl} onChange={(e) => setGithubUrl(e.target.value)} />
            </div>
            <div className="fg">
              <Label htmlFor="pf-linkedin">LinkedIn URL</Label>
              <Input id="pf-linkedin" placeholder="https://linkedin.com/in/username" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} />
            </div>
            <div className="fg">
              <Label htmlFor="pf-website">Personal Website</Label>
              <Input id="pf-website" placeholder="https://example.com" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} />
            </div>
            <div className="fg">
              <Label htmlFor="pf-leetcode">LeetCode Repo (GitHub)</Label>
              <Input id="pf-leetcode" placeholder="https://github.com/username/leetcode" value={leetcodeRepoUrl} onChange={(e) => setLeetcodeRepoUrl(e.target.value)} />
              <p className="text-xs text-muted-foreground">Add your LeetHub/LeetSync repo to track progress with the community.</p>
            </div>
            <div className="flex gap-2">
              <Button onClick={handleSave} disabled={busy} className="w-full">{busy ? "Saving…" : "Save Profile"}</Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="feed-card">
          <div className="it" style={{ marginBottom: 14 }}>Social Links</div>
          {fields.map((f) => (
            <div key={f.label} className="flex items-center gap-3 py-2 border-b border-[var(--sage-50)] last:border-0">
              <Icon name={f.icon} style={{ fontSize: 18, color: "var(--text-light)", width: 20 }} />
              <div className="flex-1">
                <div className="text-xs font-semibold text-[var(--text-mid)] uppercase tracking-wider">{f.label}</div>
                <ExternalLink href={f.value || ""}>{f.value || "Not set"}</ExternalLink>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 14 }}>
        <ForestTab jobs={jobs} />
      </div>
    </div>
  );
}
