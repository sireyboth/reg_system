"use client";

import { usePathname, useRouter } from "next/navigation";
import { Activity, useEffect, type ReactNode } from "react";
import { ErrorState } from "@/components/ui/error-state";
import { PageLoader } from "@/components/ui/loading-spinner";
import { useToast } from "@/components/ui/toast";
import { authConfig } from "@/config/app";
import { FirstPasswordScreen } from "@/features/auth/change-password";
import { buildLoginUrl, safeRedirectPath } from "@/lib/auth/redirect";
import { useAuth } from "@/providers/auth-provider";

/**
 * Wraps authenticated routes. Shows children only for a confirmed session; otherwise a loader, an
 * error with retry (backend unreachable), or a redirect to /login?next=<current path>.
 *
 * Children stay inside <Activity mode="hidden"> until the session is confirmed: React renders them
 * (so Next.js can prerender and validate the route) but keeps them invisible and does NOT run their
 * effects, so no page issues API requests before authentication is known.
 * UI protection only — the backend must authorise every API request.
 */
export function AuthGuard({ children }: { children: ReactNode }) {
  const { status, user, error, refresh, signedOutReason } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();

  useEffect(() => {
    if (status !== "unauthenticated") return;
    if (signedOutReason === "expired") {
      toast.warning("Your session has expired", { description: "Please sign in again to continue." });
    }
    const next = `${pathname}${window.location.search}`;
    router.replace(buildLoginUrl(next, signedOutReason ?? undefined));
  }, [status, signedOutReason, pathname, router, toast]);

  const authenticated = status === "authenticated";
  // The backend refuses everything else until the password is changed, so no page may load yet.
  const firstPassword = authenticated && !!user?.must_change_password;
  return (
    <>
      {status === "error" ? (
        <div className="flex min-h-dvh items-center justify-center p-6">
          <ErrorState title="Unable to verify your session" error={error} onRetry={refresh} />
        </div>
      ) : (
        !authenticated && (
          <PageLoader fullScreen label={status === "loading" ? "Checking your session…" : "Redirecting to sign in…"} />
        )
      )}
      {firstPassword && <FirstPasswordScreen />}
      <Activity mode={authenticated && !firstPassword ? "visible" : "hidden"}>{children}</Activity>
    </>
  );
}

/** Wraps public auth pages (login). Sends already-signed-in users to their destination. */
export function GuestGuard({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  // Lecturers go straight to their classes.
  const home = user?.is_lecturer ? "/attendance" : authConfig.routes.home;
  const router = useRouter();

  useEffect(() => {
    if (status !== "authenticated") return;
    const next = new URLSearchParams(window.location.search).get("next");
    router.replace(safeRedirectPath(next ?? home));
  }, [status, home, router]);

  const showForm = status === "unauthenticated" || status === "error";
  return (
    <>
      {!showForm && <PageLoader fullScreen label={status === "loading" ? "Loading…" : "Redirecting…"} />}
      <Activity mode={showForm ? "visible" : "hidden"}>{children}</Activity>
    </>
  );
}
