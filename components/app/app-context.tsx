"use client";

import { createContext, useContext } from "react";
import type { useBloom } from "@/hooks/use-bloom";
import type { Job } from "@/lib/types";

export type Bloom = ReturnType<typeof useBloom>;

export interface AppContextValue {
  bloom: Bloom;
  /** Open the add-application dialog, empty. */
  openAdd: () => void;
  /** Open the add-application dialog prefilled (e.g. "Save to tracker" from the job board). */
  openPrefilled: (data: Record<string, string>) => void;
  /** Edit an application; `overrides` prefill fields over the stored values (e.g. status). */
  openEdit: (job: Job, overrides?: Record<string, string>) => void;
  /** Open the spreadsheet import dialog. */
  openImport: () => void;
  /** Open the slide-over detail for one of your applications. */
  openDetail: (id: string) => void;
  /** Open the ⌘K command palette. */
  openPalette: () => void;
  openProfile: () => void;
  openFeedback: () => void;
  exportCSV: () => void;
  theme: { dark: boolean; toggle: () => void };
}

export const AppContext = createContext<AppContextValue | null>(null);

/** Access the signed-in app state from any page under the `(app)` route group. */
export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside the (app) layout");
  return ctx;
}
