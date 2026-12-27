"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { GraduationCap, Icon, X } from "@/components/icons";
import { IconButton } from "@/components/ui/icon-button";
import { appConfig } from "@/config/app";
import { filterNavigation, getBestMatchHref, LECTURER_PORTAL, navigation, searchNavigation } from "@/config/navigation";
import { MEDIA, useMediaQuery } from "@/hooks/use-media-query";
import { useAuth } from "@/providers/auth-provider";
import { useShell } from "./shell-context";
import { SidebarNav } from "./sidebar-nav";
import { SidebarSearch } from "./sidebar-search";

/**
 * Sidebar on the page canvas (no divider). The sidebar toggle, theme switch and account menu
 * (with Log out) live in the floating top bar.
 */
export function Sidebar() {
  const { user } = useAuth();
  const { mobileOpen, setMobileOpen, isRail } = useShell();
  const pathname = usePathname();
  const isMobile = useMediaQuery(MEDIA.mobile);
  const sections = useMemo(() => filterNavigation(navigation, user), [user]);

  // The search ends when a page opens. The new key empties the box, which keeps its own text.
  const [search, setSearch] = useState({ query: "", key: 0, pathname });
  if (search.pathname !== pathname) setSearch({ query: "", key: search.query ? search.key + 1 : search.key, pathname });
  const query = isRail ? "" : search.query; // the icon rail always shows every icon
  const shownSections = useMemo(() => searchNavigation(sections, query), [sections, query]);

  return (
    <>
      <div className="app-sidebar-scrim" data-open={mobileOpen || undefined} onClick={() => setMobileOpen(false)} aria-hidden="true" />
      {/* The off-canvas drawer is inert while closed so keyboard focus cannot land in it. */}
      <aside className="app-sidebar" data-open={mobileOpen || undefined} aria-label="Primary" inert={isMobile && !mobileOpen}>
        <div className="flex h-[calc(var(--topbar-height)+0.75rem)] shrink-0 items-end gap-3 px-[15px] pb-1">
          <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-md" aria-label={`${appConfig.name} home`}>
            <span className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg">
              <Icon icon={GraduationCap} size={18} />
            </span>
            <span className="sidebar-fade min-w-0">
              <span className="block truncate text-[15px] font-bold leading-tight">{appConfig.name}</span>
              <span className="block truncate text-xs leading-tight text-fg-muted">{user?.is_lecturer ? `${LECTURER_PORTAL} portal` : "Registration Admin"}</span>
            </span>
          </Link>
          <IconButton
            icon={X}
            label="Close navigation"
            size="sm"
            onClick={() => setMobileOpen(false)}
            className="ml-auto self-center md:hidden"
          />
        </div>

        {/* A lecturer has only a few menus: nothing to search. */}
        {!user?.is_lecturer && (
          <div className="shrink-0 px-2.5 pt-4">
            <SidebarSearch
              key={search.key}
              query={search.query}
              onSearch={(value) => setSearch((s) => ({ ...s, query: value }))}
              bestHref={getBestMatchHref(sections, query)}
            />
          </div>
        )}

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-6 pt-4">
          <SidebarNav sections={shownSections} searching={query !== ""} />
          {shownSections.length === 0 && query !== "" && (
            <p role="status" className="px-3 py-6 text-center text-sm break-words text-fg-muted">
              No menu matches “{query}”
            </p>
          )}
        </nav>
      </aside>
    </>
  );
}
