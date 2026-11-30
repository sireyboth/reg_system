"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Breakpoints mirror the CSS in globals.css (md = 768px, xl = 1280px). */
export const MEDIA = {
  mobile: "(max-width: 767.98px)",
  tablet: "(min-width: 768px) and (max-width: 1279.98px)",
  desktop: "(min-width: 1280px)",
  reducedMotion: "(prefers-reduced-motion: reduce)",
  prefersDark: "(prefers-color-scheme: dark)",
} as const;

export function useMediaQuery(query: string, serverValue = false): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

export function matchesMedia(query: string): boolean {
  return typeof window !== "undefined" && window.matchMedia(query).matches;
}
