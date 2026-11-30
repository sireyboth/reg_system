"use client";

import { createContext, use, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { MEDIA, useMediaQuery } from "@/hooks/use-media-query";
import { useIsClient } from "@/hooks/use-is-client";
import { applyTheme, themeStore, type ResolvedTheme, type ThemePreference } from "@/lib/preferences";

type ThemeContextValue = {
  /** What the user chose. */
  preference: ThemePreference;
  /** What is actually applied (system resolved to light/dark). */
  resolvedTheme: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  toggle: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Theme state lives in localStorage (via themeStore) and is reflected as `data-theme` on <html>.
 * The inline boot script sets the attribute before first paint; this provider keeps it in sync
 * afterwards (user changes, OS changes when on "system", other tabs).
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const preference = useSyncExternalStore(themeStore.subscribe, themeStore.get, themeStore.getServerSnapshot);
  const prefersDark = useMediaQuery(MEDIA.prefersDark);
  const isClient = useIsClient();
  const resolvedTheme: ResolvedTheme = preference === "system" ? (prefersDark ? "dark" : "light") : preference;

  // Skip the hydration render: it uses server defaults and would briefly undo the boot script.
  // Also re-applies after React Strict Mode's dev remount resets <html> attributes.
  useLayoutEffect(() => {
    if (isClient) applyTheme(resolvedTheme);
  }, [isClient, resolvedTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedTheme,
      setPreference: themeStore.set,
      toggle: () => themeStore.set(resolvedTheme === "dark" ? "light" : "dark"),
    }),
    [preference, resolvedTheme],
  );

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeContextValue {
  const ctx = use(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>.");
  return ctx;
}
