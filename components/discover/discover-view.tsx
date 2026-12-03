"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useApp } from "@/components/app/app-context";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/section-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { authHeaders } from "@/lib/client-auth";
import { isSameCompany, roleKey } from "@/lib/company-match";
import { todayISO } from "@/lib/job-utils";
import { CompanyCard, CompanyCardSkeleton, roleActionKey, type RoleActions } from "./company-card";
import { HotStrip } from "./hot-strip";
import { ShareJobForm } from "./share-job-form";
import { useDiscover } from "./use-discover";
import type { DiscoverCompany, DiscoverRole } from "./types";

/** Legacy per-browser dismissals from the old Discover tab; migrated to the server once. */
const LEGACY_DISMISSED_KEY = "discover-dismissed";
const FILTER_KEYS = ["q", "sort", "has", "source", "show", "view"] as const;

async function postDismissals(method: "POST" | "DELETE", body: Record<string, unknown>) {
  const res = await fetch("/api/discover/dismissals", {
    method,
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d?.ok) throw new Error(d?.error || `Request failed (${res.status})`);
}

export function DiscoverView() {
  const { bloom, openPrefilled, openEdit } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // ---- URL-backed filters ----
  const q = params.get("q") ?? "";
  const sort = params.get("sort") ?? "recent";
  const hasLink = params.get("has") === "link";
  const sharedOnly = params.get("source") === "shared";
  const includeTracked = params.get("show") === "tracked";
  const dismissedView = params.get("view") === "dismissed";
  const filtersActive = !!q || hasLink || sharedOnly || includeTracked;

  const setParam = useCallback(
    (updates: Partial<Record<(typeof FILTER_KEYS)[number], string | null>>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      if (next.get("sort") === "recent") next.delete("sort");
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router]
  );
  const clearFilters = () => router.replace(pathname, { scroll: false });

  // Debounced search box → URL.
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);
  useEffect(() => {
    if (search === q) return;
    const t = setTimeout(() => setParam({ q: search.trim() || null }), 250);
    return () => clearTimeout(t);
  }, [search, q, setParam]);

  // Companies you added a role from this visit stay visible even though they are now "tracked".
  const [keepKeys, setKeepKeys] = useState<string[]>([]);
  const fetchQuery = useMemo(() => {
    const p = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      const v = params.get(k);
      if (v) p.set(k, v);
    }
    if (keepKeys.length) p.set("keep", keepKeys.join(","));
    return p.toString();
  }, [params, keepKeys]);

  const { data, error, loading, reload, setData } = useDiscover(fetchQuery, [
    bloom.liveTick,
    bloom.jobPosts,
    bloom.myJobs.length,
  ]);

  // Only show skeletons if the first load is slow (avoid a flash on fast loads).
  const [showSkeleton, setShowSkeleton] = useState(false);
  useEffect(() => {
    if (data || !loading) return setShowSkeleton(false);
    const t = setTimeout(() => setShowSkeleton(true), 300);
    return () => clearTimeout(t);
  }, [data, loading]);

  // ---- one-time migration of old localStorage dismissals ----
  const migrated = useRef(false);
  useEffect(() => {
    if (migrated.current) return;
    migrated.current = true;
    let keys: string[] = [];
    try {
      keys = JSON.parse(localStorage.getItem(LEGACY_DISMISSED_KEY) || "[]");
    } catch {
      return;
    }
    if (!Array.isArray(keys) || keys.length === 0) return;
    postDismissals("POST", { companies: keys.slice(0, 500) })
      .then(() => {
        try {
          localStorage.removeItem(LEGACY_DISMISSED_KEY);
        } catch {
          /* storage unavailable */
        }
        void reload();
      })
      .catch(() => {
        /* keep the legacy list and try again next visit */
      });
  }, [reload]);

  // ---- actions ----
  const [justAdded, setJustAdded] = useState<Set<string>>(new Set());
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(() => params.get("share") === "1");

  const onAdd = useCallback(
    async (company: DiscoverCompany, role: DiscoverRole) => {
      const key = roleActionKey(company, role);
      setAddingKey(key);
      try {
        const id = await bloom.createJob(
          {
            company: company.company,
            role: role.role,
            url: role.url,
            location: role.location,
            status: "Want to Apply",
            priority: "Medium",
          },
          { silent: true }
        );
        if (!id) return; // createJob already showed the error
        setJustAdded((s) => new Set(s).add(key));
        setKeepKeys((k) => (k.includes(company.key) ? k : [...k, company.key]));
        toast.success(`Added ${role.role} at ${company.company} to Want to Apply`, {
          action: {
            label: "Undo",
            onClick: () => {
              setJustAdded((s) => {
                const n = new Set(s);
                n.delete(key);
                return n;
              });
              void bloom.deleteJob(id);
            },
          },
        });
      } finally {
        setAddingKey(null);
      }
    },
    [bloom]
  );

  const onEditFirst = useCallback(
    (company: DiscoverCompany, role: DiscoverRole) => {
      setKeepKeys((k) => (k.includes(company.key) ? k : [...k, company.key]));
      openPrefilled({
        company: company.company,
        role: role.role,
        url: role.url,
        location: role.location,
        notes: role.shares.map((s) => s.notes).filter(Boolean).join("\n"),
        status: "Want to Apply",
      });
    },
    [openPrefilled]
  );

  /**
   * Apply: the posting opens in a new tab (native link) and we open the dialog
   * preset to "Applied" so the user can paste the description and confirm.
   * If the role is already in their tracker (e.g. as "Want to Apply"), that
   * entry is moved to Applied instead of creating a duplicate.
   */
  const onApply = useCallback(
    (company: DiscoverCompany, role: DiscoverRole) => {
      setKeepKeys((k) => (k.includes(company.key) ? k : [...k, company.key]));
      const existing = bloom.myJobs.find((j) => isSameCompany(j.company, company.key) && roleKey(j.role) === role.key);
      if (existing) {
        if (existing.status !== "Want to Apply") return; // already applied or further along
        openEdit(existing, { status: "Applied", date: existing.date || todayISO(), url: existing.url || role.url });
        return;
      }
      openPrefilled({
        company: company.company,
        role: role.role,
        url: role.url,
        location: role.location,
        notes: role.shares.map((s) => s.notes).filter(Boolean).join("\n"),
        status: "Applied",
        date: todayISO(),
      });
    },
    [bloom.myJobs, openEdit, openPrefilled]
  );

  const onDeleteShare = useCallback(
    async (postId: string) => {
      try {
        await bloom.deleteJobPost(postId);
      } catch (e) {
        toast.error(`Couldn't remove your share — ${(e as Error).message}`);
      }
    },
    [bloom]
  );

  const hideCompanyLocally = (key: string) =>
    setData((d) => (d ? { ...d, companies: d.companies.filter((c) => c.key !== key) } : d));

  const onDismiss = useCallback(
    async (company: DiscoverCompany) => {
      hideCompanyLocally(company.key);
      try {
        await postDismissals("POST", { company: company.company });
        toast(`Dismissed ${company.company}`, {
          action: {
            label: "Undo",
            onClick: () => {
              postDismissals("DELETE", { company: company.company })
                .then(() => reload())
                .catch((e) => toast.error(`Couldn't restore ${company.company} — ${(e as Error).message}`));
            },
          },
        });
      } catch (e) {
        toast.error(`Couldn't dismiss ${company.company} — ${(e as Error).message}. Try again.`);
        void reload();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reload]
  );

  const onRestore = useCallback(
    async (company: DiscoverCompany) => {
      hideCompanyLocally(company.key);
      try {
        await postDismissals("DELETE", { company: company.company });
        toast.success(`${company.company} is back in Discover`);
      } catch (e) {
        toast.error(`Couldn't restore ${company.company} — ${(e as Error).message}. Try again.`);
        void reload();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reload]
  );

  const actions: RoleActions = {
    onAdd,
    onApply,
    onEditFirst,
    onDeleteShare,
    justAdded,
    addingKey,
    myUid: bloom.user?.id ?? "",
    colors: bloom.userColors,
  };

  const companies = data?.companies ?? [];
  const companyMap = useMemo(() => new Map(companies.map((c) => [c.key, c])), [companies]);
  const counts = data?.counts ?? { visible: 0, shared: 0, tracked: 0, dismissed: 0 };

  return (
    <div className="dv">
      <SectionHeader
        title="Discover"
        actions={
          <Button
            className="rounded-full"
            variant={shareOpen ? "outline" : "default"}
            onClick={() => setShareOpen((v) => !v)}
            aria-expanded={shareOpen}
          >
            <Icon name={shareOpen ? "x" : "share"} /> {shareOpen ? "Close" : "Share a job"}
          </Button>
        }
      />
      <p className="dv-lede">Roles your community is applying to, and openings they&apos;ve shared.</p>

      {shareOpen && <ShareJobForm onShare={bloom.shareJob} onClose={() => setShareOpen(false)} />}

      {!dismissedView && data && <HotStrip hot={data.hot} actions={actions} companies={companyMap} />}

      <div className="dv-toolbar" role="search">
        <Input
          type="search"
          className="h-9 w-full rounded-full sm:w-[260px]"
          placeholder="Search companies, roles, locations…"
          aria-label="Search Discover"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select value={sort} onValueChange={(v) => setParam({ sort: v })}>
          <SelectTrigger className="h-9 w-full rounded-full sm:w-[160px]" aria-label="Sort companies">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">Most recent</SelectItem>
            <SelectItem value="popular">Most popular</SelectItem>
            <SelectItem value="alpha">A → Z</SelectItem>
          </SelectContent>
        </Select>
        <div className="dv-chips" role="group" aria-label="Filters">
          <Chip active={hasLink} onClick={() => setParam({ has: hasLink ? null : "link" })} disabled={dismissedView}>
            <Icon name="link" /> Has link
          </Chip>
          <Chip active={sharedOnly} onClick={() => setParam({ source: sharedOnly ? null : "shared" })} disabled={dismissedView}>
            <Icon name="share" /> Shared{counts.shared ? ` (${counts.shared})` : ""}
          </Chip>
          <Chip active={includeTracked} onClick={() => setParam({ show: includeTracked ? null : "tracked" })} disabled={dismissedView}>
            Include my companies{counts.tracked ? ` (${counts.tracked})` : ""}
          </Chip>
          {(counts.dismissed > 0 || dismissedView) && (
            <Chip active={dismissedView} onClick={() => setParam({ view: dismissedView ? null : "dismissed" })}>
              <Icon name="x" /> Dismissed ({counts.dismissed})
            </Chip>
          )}
        </div>
        <span className="dv-count" aria-live="polite">
          {data ? `${counts.visible} ${counts.visible === 1 ? "company" : "companies"}` : ""}
        </span>
      </div>

      {error && !data ? (
        <EmptyState
          icon="⚠️"
          title="Discover didn't load"
          description={`${error}. Your data is safe — try again.`}
          action={
            <Button size="sm" className="rounded-full" onClick={() => reload()}>
              <Icon name="refresh" /> Try again
            </Button>
          }
        />
      ) : !data ? (
        showSkeleton ? (
          <div className="dv-grid">
            {Array.from({ length: 4 }, (_, i) => (
              <CompanyCardSkeleton key={i} />
            ))}
          </div>
        ) : null
      ) : companies.length === 0 ? (
        dismissedView ? (
          <EmptyState
            icon="🌿"
            title="Nothing dismissed"
            description="Companies you dismiss show up here so you can bring them back."
            action={
              <Button variant="outline" size="sm" className="rounded-full" onClick={() => setParam({ view: null })}>
                Back to Discover
              </Button>
            }
          />
        ) : filtersActive ? (
          <EmptyState
            icon="🔍"
            title="No matches"
            description="Nothing fits these filters. Try fewer filters or a different search."
            action={
              <Button variant="outline" size="sm" className="rounded-full" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="🌱"
            title="No new companies yet"
            description="Your community hasn't applied anywhere you haven't. Share an opening to get things going."
            action={
              <Button size="sm" className="rounded-full" onClick={() => setShareOpen(true)}>
                <Icon name="share" /> Share a job
              </Button>
            }
          />
        )
      ) : (
        <div className={`dv-grid${loading ? " is-refreshing" : ""}`}>
          {companies.map((c) => (
            <CompanyCard
              key={c.key}
              company={c}
              actions={actions}
              onDismiss={dismissedView ? undefined : onDismiss}
              onRestore={dismissedView ? onRestore : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}
