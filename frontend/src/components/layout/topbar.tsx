"use client";

import { usePathname } from "next/navigation";
import { LogOut, PanelLeft } from "@/components/icons";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { getBreadcrumbs } from "@/config/navigation";
import { useAuth } from "@/providers/auth-provider";
import { useShell } from "./shell-context";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

/** Floating top bar (a rounded card above the page, see .app-topbar in globals.css). */
export function Topbar() {
  const pathname = usePathname();
  const { user } = useAuth();
  const { toggleSidebar, isRail, mobileOpen, requestLogout } = useShell();

  return (
    <header className="app-topbar sticky z-30 flex h-[var(--topbar-height)] shrink-0 items-center gap-2 px-2.5">
      <IconButton
        icon={PanelLeft}
        label={isRail || !mobileOpen ? "Toggle sidebar" : "Close sidebar"}
        motion="none"
        onClick={toggleSidebar}
      />
      <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <Breadcrumb items={getBreadcrumbs(pathname, user)} className="min-w-0 flex-1" />
      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
        <UserMenu />
        {/* Lecturers often use a classroom computer: the way out must be in sight, not only in the menu. */}
        {user?.is_lecturer && (
          <Button variant="outline" size="sm" leftIcon={LogOut} className="ml-1.5" onClick={requestLogout}>
            Leave
          </Button>
        )}
      </div>
    </header>
  );
}
