"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, GraduationCap, Icon, LogOut, PanelLeft } from "@/components/icons";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { appConfig } from "@/config/app";
import { getBackHref, getBreadcrumbs } from "@/config/navigation";
import { useAuth } from "@/providers/auth-provider";
import { useShell } from "./shell-context";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

/**
 * Top bar above every page (see .app-topbar in globals.css). On phones it is an app's title bar: a back
 * arrow on a record or form, the logo elsewhere, and the page name. The menu is in the bottom bar there.
 */
export function Topbar() {
  const pathname = usePathname();
  const { user } = useAuth();
  const { toggleSidebar, isRail, mobileOpen, requestLogout } = useShell();
  const back = getBackHref(pathname);

  return (
    <header className="app-topbar sticky z-30 flex h-[var(--topbar-height)] shrink-0 items-center gap-2 px-3 sm:px-5">
      {back ? (
        <Link href={back} aria-label="Back" className="pressable -ml-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-fg active:bg-surface-hover md:hidden">
          <Icon icon={ArrowLeft} size={22} />
        </Link>
      ) : (
        <Link href="/" aria-label={`${appConfig.name} home`} className="mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-fg md:hidden">
          <Icon icon={GraduationCap} size={19} />
        </Link>
      )}
      <IconButton
        icon={PanelLeft}
        label={isRail || !mobileOpen ? "Toggle sidebar" : "Close sidebar"}
        motion="none"
        onClick={toggleSidebar}
        className="max-md:hidden"
      />
      <span className="mx-1 h-5 w-px bg-border max-md:hidden" aria-hidden="true" />
      <Breadcrumb items={getBreadcrumbs(pathname, user)} className="min-w-0 flex-1 max-md:[&_[aria-current=page]]:text-[17px] max-md:[&_[aria-current=page]]:font-semibold" />
      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
        <UserMenu />
        {/* Lecturers often use a classroom computer: the way out must be in sight, not only in the menu. */}
        {user?.is_lecturer && (
          <Button variant="outline" size="sm" leftIcon={LogOut} className="ml-1.5" onClick={requestLogout}>
            {/* A phone has no room for the word beside the page name. */}
            <span className="max-sm:sr-only">Leave</span>
          </Button>
        )}
      </div>
    </header>
  );
}
