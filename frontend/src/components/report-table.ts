import type { CSSProperties } from "react";

/** Shared look of the report tables: rounded, airy, first column stays put while the rest scrolls. */
export const reportTable = {
  wrap: "overflow-x-auto",
  table: "w-full border-separate border-spacing-0 text-sm tabular-nums",
  th: "whitespace-nowrap border-b border-border bg-surface-muted px-3 py-2.5 text-right text-xs font-semibold text-fg-muted first:sticky first:left-0 first:z-10 first:text-left",
  td: "whitespace-nowrap border-b border-border px-3 py-2.5 text-right first:sticky first:left-0 first:z-10 first:bg-card first:text-left first:font-semibold",
  tr: "transition-colors hover:bg-surface-hover",
  total: "bg-surface-muted font-bold [&>td:first-child]:bg-surface-muted",
};

/**
 * The same look for the wide office-sheet layouts (grouped headers, merged cells): thin dividers, theme
 * colours, and each column group marked by a soft tint of its colour with a bar on top.
 */
export const sheetGrid = {
  table: "w-full min-w-max border-separate border-spacing-0 text-center text-[13px] tabular-nums text-fg",
  th: "whitespace-nowrap border-b border-r border-border bg-surface-muted px-2 py-2 text-xs font-semibold text-fg-muted",
  td: "border-b border-r border-border px-2 py-2",
  tr: "transition-colors hover:bg-surface-hover",
  subtotal: "bg-tile-blue/50 font-bold",
  total: "bg-surface-muted font-bold [&>td]:border-t-2 [&>td]:border-t-border-strong",
  zero: "text-fg-subtle",
};

/** Header of a column group in `color`; readable in both themes. */
export const headTone = (color: string): CSSProperties => ({
  background: `color-mix(in srgb, ${color} 13%, var(--surface))`,
  color: `color-mix(in srgb, ${color} 55%, var(--fg))`,
  boxShadow: `inset 0 3px 0 ${color}`,
});

/** Soft cell background in `color`. */
export const cellTone = (color: string, strength = 8): CSSProperties => ({ background: `color-mix(in srgb, ${color} ${strength}%, var(--surface))` });

/** Morning, Afternoon, Evening, Weekend (the office's order): one colour each, everywhere. */
export const SHIFT_COLORS = ["#2563eb", "#d97706", "#16a34a", "#9333ea", "#0891b2", "#e11d48"];
/** Colours that alternate down or across a table to keep neighbouring groups apart. */
export const BAND_COLORS = ["#2563eb", "#d97706", "#16a34a", "#9333ea", "#0891b2"];
