"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useMemo } from "react";
import { Icon, Menu } from "@/components/icons";
import { getTabLinks, isLinkActive } from "@/config/navigation";
import { useAuth } from "@/providers/auth-provider";
import { useShell } from "./shell-context";

/**
 * Bottom bar on phones, like an app: the pages used most, then the whole menu. It only lists pages the
 * user may open. From md up the sidebar is always in sight, so the bar is not shown (.app-tabbar in globals.css).
 */
export function TabBar() {
  const pathname = usePathname();
  const { user } = useAuth();
  const { mobileOpen, setMobileOpen } = useShell();
  const links = useMemo(() => getTabLinks(user), [user]);
  const onTab = links.some((link) => isLinkActive(link, pathname));

  return (
    <nav aria-label="Quick menu" className="app-tabbar">
      {links.map((link) => (
        <Link key={link.id} href={link.href} aria-current={isLinkActive(link, pathname) ? "page" : undefined} className="app-tab">
          <span className="app-tab-icon">{link.icon && <Icon icon={link.icon} size={21} />}</span>
          <span className="app-tab-name">{link.tabLabel}</span>
        </Link>
      ))}
      {/* Lit on every page that has no button of its own here. */}
      <button type="button" aria-expanded={mobileOpen} data-active={!onTab || undefined} onClick={() => setMobileOpen(true)} className="app-tab">
        <span className="app-tab-icon">
          <Icon icon={Menu} size={21} />
        </span>
        <span className="app-tab-name">Menu</span>
      </button>
    </nav>
  );
}

/**
 * Takes the bar away while a page shows its own buttons at the bottom (Save, Edit, ticked students), so there
 * is one bar, not two. An effect, not a class: Next.js keeps earlier pages hidden in the document, and only
 * the effects of the page on screen are active.
 */
export function useTabBarHidden(hidden = true) {
  useLayoutEffect(() => {
    if (!hidden) return;
    document.documentElement.setAttribute("data-tabbar", "off");
    return () => document.documentElement.removeAttribute("data-tabbar");
  }, [hidden]);
}
