"use client";

import { StatusPill } from "@/components/ui/status-pill";
import { fmtDate, isStarred } from "@/lib/job-utils";
import type { Job } from "@/lib/types";

/** Phone layout for the applications list: one tappable card per application. */
export function ApplicationCards({ jobs, onOpen, onToggleStar }: { jobs: Job[]; onOpen: (id: string) => void; onToggleStar: (id: string) => void }) {
  return (
    <ul className="app-cards" aria-label="Applications">
      {jobs.map((j) => (
        <li key={j.id} className="app-card">
          <button type="button" className="app-card-main" onClick={() => onOpen(j.id)}>
            <span className="app-card-top">
              <span className="app-card-company">{j.company}</span>
              <StatusPill status={j.status} size="sm" />
            </span>
            <span className="app-card-role">{j.role}</span>
            <span className="app-card-meta">
              {[j.date && fmtDate(j.date), j.location].filter(Boolean).join(" · ") || "No date yet"}
            </span>
          </button>
          <button
            type="button"
            className={`star-btn app-card-star${isStarred(j) ? " on" : ""}`}
            onClick={() => onToggleStar(j.id)}
            aria-pressed={isStarred(j)}
            aria-label={`Star ${j.company} ${j.role}`}
          >
            {isStarred(j) ? "★" : "☆"}
          </button>
        </li>
      ))}
    </ul>
  );
}
