"use client";

import { usePathname, useRouter } from "next/navigation";
import { Activity, useEffect, useState, type ReactNode } from "react";
import { UserCheck } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { PageLoader } from "@/components/ui/loading-spinner";
import { useToast } from "@/components/ui/toast";
import { authConfig } from "@/config/app";
import { FirstPasswordScreen } from "@/features/auth/change-password";
import { getErrorMessage } from "@/lib/api/errors";
import { buildLoginUrl, landingPath } from "@/lib/auth/redirect";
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

/**
 * Wraps the sign-in pages. A signed-in user goes on to their own first page. One exception: signed in as
 * office staff but on the lecturer page (or the other way round) asks first, because they may want to
 * change account. The student page needs no account, so it always opens.
 */
export function GuestGuard({ children }: { children: ReactNode }) {
  const { status, user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);

  const isStudentPage = pathname === authConfig.routes.studentLogin;
  const otherAccount = status === "authenticated" && !!user && !isStudentPage && (pathname === authConfig.routes.lecturerLogin) !== !!user.is_lecturer;
  const goOn = status === "authenticated" && !!user && !isStudentPage && !otherAccount;

  useEffect(() => {
    if (goOn) router.replace(landingPath(user, new URLSearchParams(window.location.search).get("next")));
  }, [goOn, user, router]);

  const switchAccount = async () => {
    setLeaving(true);
    try {
      await logout(pathname);
    } catch (error) {
      setLeaving(false);
      toast.error("Could not sign out", { description: getErrorMessage(error) });
    }
  };

  const showForm = isStudentPage || status === "unauthenticated" || status === "error";
  return (
    <>
      {otherAccount && (
        <div className="flex min-h-dvh items-center justify-center p-6">
          <EmptyState
            icon={UserCheck}
            title={`You are signed in as ${user.name}`}
            description={user.is_lecturer ? "This is a lecturer account. Sign out to use an office account." : "This is an office account. Sign out to use a lecturer account."}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => router.replace(landingPath(user, null))} disabled={leaving}>
                  Continue as {user.name}
                </Button>
                <Button variant="outline" loading={leaving} onClick={() => void switchAccount()}>
                  Sign out
                </Button>
              </div>
            }
          />
        </div>
      )}
      {!showForm && !otherAccount && <PageLoader fullScreen label={status === "loading" ? "Loading…" : "Redirecting…"} />}
      <Activity mode={showForm ? "visible" : "hidden"}>{children}</Activity>
    </>
  );
}
