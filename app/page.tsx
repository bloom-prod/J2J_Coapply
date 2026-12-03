"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { LandingPage } from "@/components/landing-page";
import { FullSpinner } from "@/components/app/full-spinner";
import { HOME_ROUTE } from "@/components/app/nav";
import { useAuthState } from "@/hooks/use-auth-state";

/**
 * Public entry. Logged-out visitors see the marketing page (and the auth card
 * once they pick log in / sign up); signed-in users are sent to the app.
 */
export default function Page() {
  const { user, ready } = useAuthState();
  const router = useRouter();
  const [authMode, setAuthMode] = useState<"login" | "signup" | null>(null);

  useEffect(() => {
    if (ready && user) router.replace(HOME_ROUTE);
  }, [ready, user, router]);

  if (!ready || user) return <FullSpinner />;
  if (!authMode) return <LandingPage onAuth={setAuthMode} />;
  return <AuthScreen key={authMode} initialMode={authMode} onBack={() => setAuthMode(null)} />;
}
