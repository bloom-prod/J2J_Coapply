"use client";

import { useEffect, useState } from "react";
import { onAuthChange, type ClientUser } from "@/lib/client-auth";

/**
 * Lightweight auth subscription for pages that only need to know *whether*
 * someone is signed in (e.g. the landing route), without loading app data the
 * way `useBloom` does.
 */
export function useAuthState() {
  const [user, setUser] = useState<ClientUser | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(
    () =>
      onAuthChange((u) => {
        setUser(u);
        setReady(true);
      }),
    []
  );
  return { user, ready };
}
