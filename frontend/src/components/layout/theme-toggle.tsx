"use client";

import type { MouseEvent } from "react";
import { Icon, Moon, Sun } from "@/components/icons";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { applyTheme, type ResolvedTheme } from "@/lib/preferences";
import { useTheme } from "@/providers/theme-provider";

const swapIn = "[[data-theme=dark]_&]:rotate-0 [[data-theme=dark]_&]:scale-100 [[data-theme=dark]_&]:opacity-100";
const swapOut = "[[data-theme=dark]_&]:-rotate-90 [[data-theme=dark]_&]:scale-50 [[data-theme=dark]_&]:opacity-0";
const iconMotion = "absolute transition-[transform,opacity] duration-[var(--duration-slow)] ease-[var(--ease-out)]";

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

/**
 * Switches theme with a circular reveal that grows from the toggle (View Transitions API; see
 * "THEME REVEAL" in globals.css). Browsers without the API, and people who prefer reduced motion,
 * get an instant switch.
 */
function switchThemeWithReveal(next: ResolvedTheme, origin: DOMRect, commit: () => void) {
  const doc = document as ViewTransitionDocument;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || reduceMotion) {
    commit();
    return;
  }

  const root = document.documentElement;
  // Start from the centre of the button, cover the farthest corner.
  const x = origin.left + origin.width / 2;
  const y = origin.top + origin.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty("--reveal-x", `${x}px`);
  root.style.setProperty("--reveal-y", `${y}px`);
  root.style.setProperty("--reveal-r", `${radius}px`);
  root.setAttribute("data-theme-transition", "");

  const transition = doc.startViewTransition(() => {
    applyTheme(next); // synchronous DOM change captured as the "new" snapshot
    commit(); // persist the choice; React re-renders afterwards with the same theme
  });
  transition.finished.finally(() => root.removeAttribute("data-theme-transition"));
}

/**
 * Top bar icon button that switches between light and dark. The moon (light theme) and sun (dark
 * theme) are swapped by CSS on html[data-theme], so the correct icon shows on first paint (the boot
 * script sets data-theme before React hydrates) without a hydration mismatch.
 */
export function ThemeToggle({ label = "Toggle dark mode", hint = "Toggle theme", size = 17, className }: { label?: string; hint?: string; size?: number; className?: string }) {
  const { resolvedTheme, setPreference } = useTheme();

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    const next: ResolvedTheme = resolvedTheme === "dark" ? "light" : "dark";
    switchThemeWithReveal(next, event.currentTarget.getBoundingClientRect(), () => setPreference(next));
  };

  return (
    <Tooltip content={hint} side="bottom">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={cn("pressable relative inline-flex size-9 items-center justify-center rounded-lg text-fg hover:bg-surface-hover", className)}
      >
        <Icon icon={Moon} size={size} className={`${iconMotion} ${swapOut}`} />
        <Icon icon={Sun} size={size} className={`${iconMotion} rotate-90 scale-50 opacity-0 ${swapIn}`} />
      </button>
    </Tooltip>
  );
}
