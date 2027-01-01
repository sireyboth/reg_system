"use client";

import type { ReactNode } from "react";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { CalendarReminder } from "@/features/calendar/reminder";
import { useAuth } from "@/providers/auth-provider";
import { DevAuthBanner } from "./dev-auth-banner";
import { RouteGuard } from "./route-guard";
import { ShellProvider, useShell } from "./shell-context";
import { Sidebar } from "./sidebar";
import { TabBar } from "./tab-bar";
import { Topbar } from "./topbar";

/**
 * Authenticated application frame: sidebar + top bar + content. Lives in the (app) route-group
 * layout, so it is mounted once and persists across navigations — only `children` (the page) changes.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ShellProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[90] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-md"
      >
        Skip to content
      </a>
      <Sidebar />
      <div className="app-main">
        <div className="app-surface">
          <DevAuthBanner />
          <Topbar />
          <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
            <RouteGuard>{children}</RouteGuard>
          </main>
        </div>
      </div>
      <TabBar />
      <LogoutDialog />
      <CalendarReminder />
    </ShellProvider>
  );
}

function LogoutDialog() {
  const { logout } = useAuth();
  const { logoutRequested, cancelLogout } = useShell();
  return (
    <ConfirmationDialog
      open={logoutRequested}
      onClose={cancelLogout}
      onConfirm={logout}
      title="Log out?"
      description="You will need to sign in again to continue. Unsaved changes on open pages will be lost."
      confirmLabel="Log out"
      pendingLabel="Logging out…"
      tone="danger"
    />
  );
}
