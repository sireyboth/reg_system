"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useIsClient } from "@/hooks/use-is-client";
import { MEDIA, matchesMedia, useMediaQuery } from "@/hooks/use-media-query";
import { applySidebarState, sidebarStore } from "@/lib/preferences";

type ShellContextValue = {
  /** Desktop (>= 1280px) preference, persisted. */
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  /** Drawer (mobile) / overlay (tablet) open state. Transient, closes on navigation. */
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  /** Toggle appropriate for the current breakpoint. */
  toggleSidebar: () => void;
  /** True when the sidebar currently shows icons only. */
  isRail: boolean;
  logoutRequested: boolean;
  requestLogout: () => void;
  cancelLogout: () => void;
};

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const state = useSyncExternalStore(sidebarStore.subscribe, sidebarStore.get, sidebarStore.getServerSnapshot);
  const collapsed = state === "collapsed";
  const isClient = useIsClient();
  const isDesktop = useMediaQuery(MEDIA.desktop);
  const isTablet = useMediaQuery(MEDIA.tablet);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutRequested, setLogoutRequested] = useState(false);

  // Close the drawer when the route changes (state adjustment during render, no extra effect pass).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (mobileOpen) setMobileOpen(false);
  }

  useLayoutEffect(() => {
    if (isClient) applySidebarState(state);
  }, [isClient, state]);

  // Drawer behaviour below desktop: Escape closes, page scroll is locked.
  const overlayOpen = mobileOpen && !isDesktop;
  useEffect(() => {
    if (!overlayOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMobileOpen(false);
    document.addEventListener("keydown", onKey);
    document.documentElement.setAttribute("data-scroll-lock", "");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.removeAttribute("data-scroll-lock");
    };
  }, [overlayOpen]);

  const setCollapsed = useCallback((value: boolean) => sidebarStore.set(value ? "collapsed" : "expanded"), []);

  const toggleSidebar = useCallback(() => {
    if (matchesMedia(MEDIA.desktop)) sidebarStore.set(sidebarStore.get() === "collapsed" ? "expanded" : "collapsed");
    else setMobileOpen((open) => !open);
  }, []);

  const isRail = (isDesktop && collapsed) || (isTablet && !mobileOpen);

  const value = useMemo<ShellContextValue>(
    () => ({
      collapsed,
      setCollapsed,
      mobileOpen,
      setMobileOpen,
      toggleSidebar,
      isRail,
      logoutRequested,
      requestLogout: () => setLogoutRequested(true),
      cancelLogout: () => setLogoutRequested(false),
    }),
    [collapsed, setCollapsed, mobileOpen, toggleSidebar, isRail, logoutRequested],
  );

  return <ShellContext value={value}>{children}</ShellContext>;
}

export function useShell(): ShellContextValue {
  const ctx = use(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside <ShellProvider>.");
  return ctx;
}
