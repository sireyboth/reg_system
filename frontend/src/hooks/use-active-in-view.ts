"use client";

import { useLayoutEffect, useRef } from "react";

const ACTIVE = '[aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-pressed="true"], [data-state="active"]';

/**
 * Keeps the chosen tab of a strip that scrolls sideways on the screen: on a phone the tab that is open
 * could otherwise be past the edge. Put the ref on the strip (or on a child of it) and pass what is chosen.
 */
export function useActiveInView<T extends HTMLElement>(active: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const tab = ref.current?.querySelector<HTMLElement>(ACTIVE);
    let strip: HTMLElement | null = ref.current;
    while (strip && strip.scrollWidth <= strip.clientWidth + 1 && !strip.matches("main, body")) strip = strip.parentElement;
    if (!tab || !strip || strip.matches("main, body")) return;
    // Moves the strip only: scrollIntoView would also scroll the page.
    const gap = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    strip.scrollLeft += gap - (strip.clientWidth - tab.offsetWidth) / 2;
  }, [active]);
  return ref;
}
