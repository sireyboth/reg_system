"use client";

import { usePathname, useRouter } from "next/navigation";
import { Activity, useEffect, type ReactNode } from "react";
import { House, Lock } from "@/components/icons";
import { ButtonLink, EmptyState, PageContainer } from "@/components/ui";
import { PageLoader } from "@/components/ui/loading-spinner";
import { authConfig } from "@/config/app";
import { getFirstAllowedHref, getRoutePermissions } from "@/config/navigation";
import { useAuth } from "@/providers/auth-provider";

/**
 * Blocks routes whose menu the user has no permission for, so typing the URL directly does not
 * open a page that is hidden in the sidebar. The page stays inside <Activity mode="hidden">, which
 * means its effects never run and it issues no API requests. The backend enforces the same
 * permission keys, so this is about UX; the API is the security boundary.
 */
export function RouteGuard({ children }: { children: ReactNode }) {
  const { user, can } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const required = getRoutePermissions(pathname);
  const allowed = required === null || required.every((key) => can(key));
  const fallback = allowed ? null : getFirstAllowedHref(user);
  // Someone without the dashboard lands on "/" after sign-in: send them to a menu they can open.
  const redirectHome = !allowed && pathname === authConfig.routes.home && fallback !== null;

  useEffect(() => {
    if (redirectHome && fallback) router.replace(fallback);
  }, [redirectHome, fallback, router]);

  return (
    <>
      {!allowed &&
        (redirectHome ? (
          <PageLoader label="Opening your workspace…" />
        ) : (
          <PageContainer>
            <EmptyState
              icon={Lock}
              title="You do not have access to this page"
              description={
                fallback
                  ? "Your role does not include this menu. Ask an administrator if you need it."
                  : "Your account has no menus assigned yet. Ask an administrator to give your role access."
              }
              action={
                fallback ? (
                  <ButtonLink href={fallback} variant="outline" leftIcon={House}>
                    Go to an allowed page
                  </ButtonLink>
                ) : undefined
              }
            />
          </PageContainer>
        ))}
      <Activity mode={allowed ? "visible" : "hidden"}>{children}</Activity>
    </>
  );
}
