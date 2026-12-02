"use client";

import { Icon } from "@/components/ui/icon";
import { safeHttpUrl } from "@/lib/safe-url";
import { roleActionKey, type RoleActions } from "./company-card";
import type { DiscoverCompany, HotRole } from "./types";

/** "Hot this week": roles 2+ community members applied to in the last 7 days. */
export function HotStrip({ hot, actions, companies }: { hot: HotRole[]; actions: RoleActions; companies: Map<string, DiscoverCompany> }) {
  if (hot.length === 0) return null;
  return (
    <section className="dv-hot" aria-labelledby="dv-hot-title">
      <h2 id="dv-hot-title" className="dv-hot-title">
        <Icon name="flame" /> Hot this week
      </h2>
      <ul className="dv-hot-list">
        {hot.map((h) => {
          const company =
            companies.get(h.companyKey) ??
            ({ key: h.companyKey, company: h.company } as DiscoverCompany);
          const key = roleActionKey(company, h.role);
          const added = actions.justAdded.has(key) || !!h.role.inMyTracker;
          const href = h.role.url ? safeHttpUrl(h.role.url) : "";
          return (
            <li key={key} className="dv-hot-item">
              <div className="min-w-0">
                <div className="dv-hot-company">{h.company}</div>
                <div className="dv-hot-role" title={h.role.role}>
                  {h.role.role}
                </div>
                <div className="dv-muted text-[11px]">{h.role.applicants.length} members applied this week</div>
              </div>
              <div className="flex items-center gap-1">
                {href && (
                  <a className="abtn" href={href} target="_blank" rel="noopener noreferrer" onClick={() => actions.onApply(company, h.role)} aria-label={`Apply to ${h.role.role} at ${h.company} (opens in new tab)`} title="Apply">
                    <Icon name="arrow-up-right" />
                  </a>
                )}
                {added ? (
                  <span className="dv-added">
                    <Icon name="check" /> Added
                  </span>
                ) : (
                  <button
                    type="button"
                    className="dv-btn dv-btn-primary"
                    disabled={actions.addingKey === key}
                    onClick={() => actions.onAdd(company, h.role)}
                    aria-label={`Add ${h.role.role} at ${h.company} to your tracker`}
                  >
                    <Icon name={actions.addingKey === key ? "loader" : "plus"} /> Add
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
