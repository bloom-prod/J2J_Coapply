"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { StatusPill } from "@/components/ui/status-pill";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fmtDate, isStarred } from "@/lib/job-utils";
import { STATUSES, type Job } from "@/lib/types";
import { cn } from "@/lib/utils";

const DRAG_TYPE = "application/x-bloom-job";

/**
 * Kanban by status. Drag a card to another column, or use its "Move to" menu
 * (keyboard and touch friendly). Clicking a card opens the detail panel.
 */
export function ApplicationsBoard({
  jobs,
  onOpen,
  onMove,
}: {
  jobs: Job[];
  onOpen: (id: string) => void;
  onMove: (job: Job, status: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const byStatus = new Map<string, Job[]>(STATUSES.map((s) => [s, []]));
  for (const j of jobs) (byStatus.get(j.status) ?? byStatus.get("Applied")!).push(j);

  return (
    <div className="board" role="list" aria-label="Applications by status">
      {STATUSES.map((status) => {
        const col = byStatus.get(status)!;
        return (
          <section
            key={status}
            role="listitem"
            aria-label={`${status}, ${col.length}`}
            className={cn("board-col", over === status && "is-over")}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setOver(status);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = e.dataTransfer.getData(DRAG_TYPE);
              const job = jobs.find((j) => j.id === id);
              if (job && job.status !== status) onMove(job, status);
            }}
          >
            <header className="board-col-head">
              <StatusPill status={status} size="sm" />
              <span className="board-count">{col.length}</span>
            </header>
            <ul className="board-cards">
              {col.map((j) => (
                <li
                  key={j.id}
                  className="board-card"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, j.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                >
                  <button type="button" className="board-card-main" onClick={() => onOpen(j.id)}>
                    <span className="board-company">
                      {isStarred(j) && <span className="text-[var(--streak)]" aria-label="Starred">★ </span>}
                      {j.company}
                    </span>
                    <span className="board-role">{j.role}</span>
                    {j.date && <span className="board-date">{fmtDate(j.date)}</span>}
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger className="abtn board-move" aria-label={`Move ${j.company} ${j.role} to another status`}>
                      <Icon name="more" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuLabel className="text-xs text-ink-subtle">Move to</DropdownMenuLabel>
                      {STATUSES.filter((s) => s !== j.status).map((s) => (
                        <DropdownMenuItem key={s} onSelect={() => onMove(j, s)}>
                          {s}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
              {col.length === 0 && <li className="board-empty">Drop here</li>}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
