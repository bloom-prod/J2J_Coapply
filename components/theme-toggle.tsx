"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";

/** Light/dark theme persisted in localStorage, defaulting to the OS preference. */
export function useTheme() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem("theme");
    } catch {}
    const isDark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, []);

  const toggle = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("theme", next ? "dark" : "light");
      } catch {}
      return next;
    });
  }, []);

  return useMemo(() => ({ dark, toggle }), [dark, toggle]);
}

export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return (
    <Button variant="outline" size="sm" className="rounded-full" onClick={toggle} title="Toggle dark mode">
      <Icon name={dark ? "sun" : "moon"} />
      {dark ? "Light" : "Dark"}
    </Button>
  );
}
