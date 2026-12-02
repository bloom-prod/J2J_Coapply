"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authHeaders, getToken } from "@/lib/client-auth";
import type { DiscoverFeed } from "./types";

/**
 * Fetches the Discover feed for a query string. Keeps showing the previous
 * result while a new one loads (no flashing), and refetches whenever `deps`
 * change (live SSE ticks, new posts, tracker changes).
 */
export function useDiscover(query: string, deps: unknown[]) {
  const [data, setData] = useState<DiscoverFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!getToken()) return;
    const mine = ++seq.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/discover${query ? `?${query}` : ""}`, { headers: authHeaders() });
      const d = await res.json().catch(() => null);
      if (mine !== seq.current) return; // a newer request superseded this one
      if (!res.ok || !d?.ok) throw new Error(d?.error || `Request failed (${res.status})`);
      setData({ companies: d.companies, hot: d.hot, counts: d.counts });
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError((e as Error).message);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, ...deps]);

  return { data, error, loading, reload: load, setData };
}
