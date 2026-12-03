"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { StatusPill } from "@/components/ui/status-pill";
import { safeHttpUrl } from "@/lib/safe-url";
import { cn } from "@/lib/utils";
import { Avatars } from "./avatars";
import type { DiscoverCompany, DiscoverRole } from "./types";

const ROLE_PREVIEW = 4;

export interface RoleActions {
  /** One-click add as "Want to Apply". */
  onAdd: (company: DiscoverCompany, role: DiscoverRole) => void;
  /** Apply link clicked: open the dialog preset to "Applied" (the posting opens in a new tab). */
  onApply: (company: DiscoverCompany, role: DiscoverRole) => void;
  /** Open the prefilled dialog to edit before adding. */
  onEditFirst: (company: DiscoverCompany, role: DiscoverRole) => void;
  onDeleteShare: (postId: string) => void;
  /** company:role keys added during this visit (shown as added before the server confirms). */
  justAdded: Set<string>;
  addingKey: string | null;
  myUid: string;
  colors: Map<string, string>;
}

export const roleActionKey = (c: DiscoverCompany, r: DiscoverRole) => `${c.key}|${r.key}`;

/** "2 applied · 1 OA · 1 interview" — only the non-zero stages. */
function stageSummary(c: DiscoverCompany): string {
  const parts: string[] = [];
  if (c.stages.applied) parts.push(`${c.stages.applied} applied`);
  if (c.stages.oa) parts.push(`${c.stages.oa} OA`);
  if (c.stages.phone) parts.push(`${c.stages.phone} phone screen`);
  if (c.stages.interview) parts.push(`${c.stages.interview} interview${c.stages.interview > 1 ? "s" : ""}`);
  if (c.stages.offer) parts.push(`${c.stages.offer} offer${c.stages.offer > 1 ? "s" : ""}`);
  if (parts.length === 0 && c.applicationCount > 0) parts.push(`${c.applicationCount} saved to apply`);
  return parts.join(" · ");
}

/** Day-granular relative date: "today", "yesterday", "5d ago", "3w ago", or a short date. */
function relDay(isoDay: string): string {
  if (!isoDay) return "";
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = isoDay.split("-").map(Number);
  const days = Math.round((today - Date.UTC(y, m - 1, d)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days}d ago`;
  if (days < 60) return `${Math.floor(days / 7)}w ago`;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

export function RoleRow({ company, role, actions }: { company: DiscoverCompany; role: DiscoverRole; actions: RoleActions }) {
  const [notesOpen, setNotesOpen] = useState(false);
  const key = roleActionKey(company, role);
  const added = !!role.inMyTracker || actions.justAdded.has(key);
  const adding = actions.addingKey === key;
  const href = role.url ? safeHttpUrl(role.url) : "";
  const notes = role.shares.filter((s) => s.notes);
  const applicantNames = role.applicants.map((a) => a.name).filter(Boolean);

  return (
    <li className={cn("dv-role", added && "is-added")}>
      <div className="dv-role-main">
        <div className="dv-role-title" title={role.role}>
          {role.role}
        </div>
        <div className="dv-role-meta">
          {role.furthestStage && role.furthestStage !== "Want to Apply" && <StatusPill status={role.furthestStage} size="sm" />}
          {role.hot && <span className="dv-badge dv-badge-hot">Hot</span>}
          {role.shares.length > 0 && (
            <span className="dv-badge dv-badge-shared">
              Shared by {role.shares.map((s) => (s.uid === actions.myUid ? "you" : s.name || "someone")).join(", ")}
            </span>
          )}
          {applicantNames.length > 0 && <Avatars names={applicantNames} colors={actions.colors} max={3} />}
          {role.location && (
            <span className="dv-muted">
              <Icon name="map-pin" /> {role.location}
            </span>
          )}
          {role.latestActivity && <span className="dv-muted">{relDay(role.latestActivity)}</span>}
        </div>
        {notes.length > 0 && (
          <div className="dv-notes">
            <button type="button" className="dv-link" aria-expanded={notesOpen} onClick={() => setNotesOpen((v) => !v)}>
              <Icon name="note" /> {notesOpen ? "Hide note" : notes.length > 1 ? `${notes.length} notes` : "Note"}
            </button>
            {notesOpen &&
              notes.map((s) => (
                <p key={s.postId} className="dv-note">
                  <strong>{s.uid === actions.myUid ? "You" : s.name}:</strong> {s.notes}
                </p>
              ))}
          </div>
        )}
      </div>

      <div className="dv-role-actions">
        {role.shares
          .filter((s) => s.uid === actions.myUid)
          .map((s) => (
            <button
              key={s.postId}
              type="button"
              className="abtn"
              title="Remove your share"
              aria-label={`Remove your share of ${role.role} at ${company.company}`}
              onClick={() => actions.onDeleteShare(s.postId)}
            >
              <Icon name="trash" />
            </button>
          ))}
        {href ? (
          <a
            className="dv-btn dv-btn-ghost"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => actions.onApply(company, role)}
            aria-label={`Apply to ${role.role} at ${company.company} (opens in new tab)`}
          >
            Apply <Icon name="arrow-up-right" />
          </a>
        ) : role.inMyTracker && role.inMyTracker.status !== "Want to Apply" ? null : (
          <button
            type="button"
            className="dv-btn dv-btn-ghost"
            title="No posting link was shared — log it once you've applied elsewhere"
            onClick={() => actions.onApply(company, role)}
            aria-label={`Mark ${role.role} at ${company.company} as applied`}
          >
            <Icon name="check" /> Mark applied
          </button>
        )}
        {added ? (
          <span className="dv-added" title={role.inMyTracker ? `In your tracker as ${role.inMyTracker.status}` : "Added to your tracker"}>
            <Icon name="check" /> {role.inMyTracker ? role.inMyTracker.status : "Added"}
          </span>
        ) : (
          <>
            <button
              type="button"
              className="abtn"
              title="Edit details before adding"
              aria-label={`Edit ${role.role} at ${company.company} before adding to your tracker`}
              onClick={() => actions.onEditFirst(company, role)}
            >
              <Icon name="pencil" />
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-primary"
              disabled={adding}
              onClick={() => actions.onAdd(company, role)}
              aria-label={`Add ${role.role} at ${company.company} to your tracker`}
            >
              <Icon name={adding ? "loader" : "plus"} /> Add
            </button>
          </>
        )}
      </div>
    </li>
  );
}

export function CompanyCard({
  company,
  actions,
  onDismiss,
  onRestore,
}: {
  company: DiscoverCompany;
  actions: RoleActions;
  onDismiss?: (c: DiscoverCompany) => void;
  onRestore?: (c: DiscoverCompany) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const roles = expanded ? company.roles : company.roles.slice(0, ROLE_PREVIEW);
  const hidden = company.roles.length - roles.length;
  const summary = stageSummary(company);
  const headingId = `dv-${company.key.replace(/[^a-z0-9]+/g, "-")}`;

  return (
    <article className="dv-card" aria-labelledby={headingId}>
      <header className="dv-card-head">
        <div className="min-w-0">
          <h3 id={headingId} className="dv-company">
            {company.company}
            {company.tracked && <span className="dv-badge dv-badge-tracked">In your tracker</span>}
          </h3>
          <p className="dv-summary">
            {summary || (company.shared ? "Shared to the board" : "")}
            {company.latestActivity && (
              <span className="dv-when">
                {(summary || company.shared) && " · "}
                {relDay(company.latestActivity)}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {company.applicantNames.length > 0 && <Avatars names={company.applicantNames} colors={actions.colors} />}
          {onDismiss && (
            <button
              type="button"
              className="abtn"
              title="Dismiss — hide this company from Discover"
              aria-label={`Dismiss ${company.company}`}
              onClick={() => onDismiss(company)}
            >
              <Icon name="x" />
            </button>
          )}
          {onRestore && (
            <button type="button" className="dv-btn dv-btn-ghost" onClick={() => onRestore(company)}>
              <Icon name="rotate" /> Restore
            </button>
          )}
        </div>
      </header>

      <ul className="dv-roles">
        {roles.map((r) => (
          <RoleRow key={r.key} company={company} role={r} actions={actions} />
        ))}
      </ul>

      {company.roles.length > ROLE_PREVIEW && (
        <button type="button" className="dv-link mt-1" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show fewer roles" : `Show ${hidden} more role${hidden === 1 ? "" : "s"}`}
        </button>
      )}
    </article>
  );
}

/** Skeleton placeholder shown while the first load takes longer than a beat. */
export function CompanyCardSkeleton() {
  return (
    <div className="dv-card dv-skeleton" aria-hidden>
      <div className="dv-sk-line w-1/3" />
      <div className="dv-sk-line w-1/2" />
      <div className="dv-sk-row" />
      <div className="dv-sk-row" />
    </div>
  );
}
