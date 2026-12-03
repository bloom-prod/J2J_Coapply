"use client";

import { Suspense } from "react";
import { DiscoverView } from "@/components/discover/discover-view";

// useSearchParams (filters live in the URL) needs a Suspense boundary.
export default function DiscoverPage() {
  return (
    <Suspense fallback={null}>
      <DiscoverView />
    </Suspense>
  );
}
