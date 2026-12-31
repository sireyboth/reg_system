/** Shared look of the report tables: rounded, airy, first column stays put while the rest scrolls. */
export const reportTable = {
  wrap: "overflow-x-auto",
  table: "w-full border-separate border-spacing-0 text-sm tabular-nums",
  th: "whitespace-nowrap border-b border-border bg-surface-muted px-3 py-2.5 text-right text-xs font-semibold text-fg-muted first:sticky first:left-0 first:z-10 first:text-left",
  td: "whitespace-nowrap border-b border-border px-3 py-2.5 text-right first:sticky first:left-0 first:z-10 first:bg-card first:text-left first:font-semibold",
  tr: "transition-colors hover:bg-surface-hover",
  total: "bg-surface-muted font-bold [&>td:first-child]:bg-surface-muted",
};
