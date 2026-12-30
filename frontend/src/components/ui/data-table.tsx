"use client";

import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown, Icon, SearchX } from "@/components/icons";
import { Checkbox } from "@/components/shadcn/checkbox";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import { cn } from "@/lib/cn";
import { EmptyState } from "./empty-state";
import { ErrorState } from "./error-state";
import { ProgressBar } from "./loading-spinner";
import { Skeleton } from "./skeleton";

export type SortDirection = "asc" | "desc";
export type SortState = { key: string; direction: SortDirection } | null;

export type DataTableColumn<T> = {
  key: string;
  header: ReactNode;
  /** Defaults to `row[key]`. */
  cell?: (row: T) => ReactNode;
  sortable?: boolean;
  align?: "left" | "right" | "center";
  /** e.g. "w-40" or "min-w-56". */
  className?: string;
  /** On a phone the row card shows this column as its title, without a label. The first column always is. */
  cardTitle?: boolean;
  /** Hide on small screens to keep tables readable on mobile. */
  hideBelow?: "sm" | "md" | "lg";
};

export type DataTableProps<T> = {
  columns: DataTableColumn<T>[];
  rows: T[] | undefined;
  getRowId: (row: T) => string | number;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Server-side or client-side sorting is up to the caller; the table only reports intent. */
  sort?: SortState;
  onSortChange?: (sort: SortState) => void;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  skeletonRows?: number;
  caption?: string;
  /** Alternate row shading. On by default. */
  striped?: boolean;
  /** Leading "No." column counting rows 1, 2, 3… On by default. */
  numbered?: boolean;
  /**
   * Rows before this page, so numbering continues across pages (page 2 of 25 starts at 26).
   * Paginated tables pass `(meta.current_page - 1) * meta.per_page`.
   */
  rowNumberOffset?: number;
  className?: string;
  /**
   * Adds a leading checkbox column. `selected` holds row ids; the header box ticks or clears
   * every row on screen. Ticking never triggers `onRowClick`.
   */
  selection?: {
    selected: ReadonlySet<string | number>;
    /** Gets an updater (prev → next), so quick ticks never overwrite each other: pass it to setState. */
    onChange: (update: (prev: ReadonlySet<string | number>) => Set<string | number>) => void;
    /** Accessible name of one row's checkbox, e.g. the student's name. */
    rowLabel?: (row: T) => string;
  };
};

const alignClass = { left: "text-left", right: "text-right", center: "text-center" };
const hideClass = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" };
/** Accent bar on the leading edge of a hovered, clickable row. */
const accentBar =
  "relative before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:origin-center before:scale-y-0 before:rounded-r-full before:bg-primary before:transition-transform before:duration-[var(--duration-base)] group-hover/row:before:scale-y-100";

/**
 * shadcn/ui Table with sorting and request states:
 *  - first load (no rows yet)   → skeleton rows
 *  - refetch (rows present)     → rows stay visible, dimmed, with a thin progress bar
 *  - error                      → ErrorState with retry
 *  - empty                      → EmptyState (customisable via `empty`)
 *
 * On phones each row becomes a small card, with the column name beside each value, so nothing is
 * cut off at the side (".dt-stack" in globals.css).
 */
export function DataTable<T>({
  columns,
  rows,
  getRowId,
  loading = false,
  error,
  onRetry,
  sort,
  onSortChange,
  onRowClick,
  empty,
  skeletonRows = 6,
  caption,
  striped = true,
  numbered = true,
  rowNumberOffset = 0,
  className,
  selection,
}: DataTableProps<T>) {
  const hasRows = !!rows && rows.length > 0;
  const firstLoad = loading && !hasRows;
  const refetching = loading && hasRows;

  // Clickable rows get a trailing chevron column that slides in on hover.
  const clickable = !!onRowClick;
  const selectable = !!selection;
  const colCount = columns.length + (clickable ? 1 : 0) + (selectable ? 1 : 0) + (numbered ? 1 : 0);
  const numberClass = "w-12 pr-0 text-right tabular-nums";

  const pageIds = rows?.map(getRowId) ?? [];
  const pageTicked = selection ? pageIds.filter((id) => selection.selected.has(id)).length : 0;
  const allTicked = pageIds.length > 0 && pageTicked === pageIds.length;
  const toggleAll = () => {
    selection?.onChange((prev) => {
      const next = new Set(prev);
      for (const id of pageIds) {
        if (allTicked) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };
  const toggleRow = (id: string | number) => {
    selection?.onChange((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const skeletonWidths = ["w-3/5", "w-4/5", "w-2/5", "w-3/4", "w-1/2"];

  const toggleSort = (key: string) => {
    if (!onSortChange) return;
    if (sort?.key !== key) onSortChange({ key, direction: "asc" });
    else if (sort.direction === "asc") onSortChange({ key, direction: "desc" });
    else onSortChange(null);
  };

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <div className="absolute inset-x-0 top-0 z-[2] h-0.5">{refetching && <ProgressBar label="Refreshing" className="rounded-none" />}</div>
      <Table className="dt-stack" aria-busy={loading || undefined}>
        {caption && <TableCaption className="sr-only">{caption}</TableCaption>}
        <TableHeader>
          <TableRow>
            {selectable && (
              <TableHead scope="col" className="w-10 pr-0">
                <Checkbox
                  aria-label={allTicked ? "Untick all rows on this page" : "Tick all rows on this page"}
                  checked={allTicked ? true : pageTicked > 0 ? "indeterminate" : false}
                  onCheckedChange={toggleAll}
                  disabled={!hasRows}
                  className="align-middle"
                />
              </TableHead>
            )}
            {numbered && (
              <TableHead scope="col" data-plain className={numberClass}>
                No.
              </TableHead>
            )}
            {columns.map((column) => {
              const sorted = sort?.key === column.key ? sort.direction : undefined;
              return (
                <TableHead
                  key={column.key}
                  scope="col"
                  data-plain={column.sortable && onSortChange ? undefined : true}
                  aria-sort={sorted ? (sorted === "asc" ? "ascending" : "descending") : undefined}
                  className={cn(alignClass[column.align ?? "left"], column.hideBelow && hideClass[column.hideBelow], column.className)}
                >
                  {column.sortable && onSortChange ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(column.key)}
                      className={cn(
                        // Buttons reset text-transform, so restate the header style or sortable columns look different.
                        "motion-host -mx-1.5 inline-flex items-center gap-1 rounded px-1.5 py-1 font-[inherit] tracking-[inherit] uppercase transition-colors hover:bg-surface-hover hover:text-fg",
                        sorted && "text-fg",
                      )}
                    >
                      {column.header}
                      <Icon
                        icon={sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ChevronsUpDown}
                        size={14}
                        motion="pop"
                        className={sorted ? "text-primary" : "text-fg-subtle"}
                      />
                    </button>
                  ) : (
                    column.header
                  )}
                </TableHead>
              );
            })}
            {clickable && <TableHead aria-hidden="true" data-plain className="w-10 px-2" />}
          </TableRow>
        </TableHeader>
        <TableBody className={cn("transition-opacity duration-[var(--duration-base)]", refetching && "opacity-60")}>
          {firstLoad &&
            Array.from({ length: skeletonRows }, (_, i) => (
              <TableRow key={`s${i}`} className="hover:bg-transparent">
                {selectable && <TableCell className="dt-skip w-10 pr-0" />}
                {numbered && (
                  <TableCell className={cn("dt-skip", numberClass)}>
                    <Skeleton className="ml-auto h-3.5 w-5 rounded-full" />
                  </TableCell>
                )}
                {columns.map((column, c) => (
                  <TableCell key={column.key} className={cn(column.hideBelow && hideClass[column.hideBelow])}>
                    <Skeleton className={cn("h-3.5 rounded-full", skeletonWidths[(i + c) % skeletonWidths.length])} />
                  </TableCell>
                ))}
                {clickable && <TableCell className="dt-skip w-10 px-2" />}
              </TableRow>
            ))}
          {!loading && !!error && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={colCount} className="h-auto whitespace-normal">
                <ErrorState error={error} onRetry={onRetry} compact />
              </TableCell>
            </TableRow>
          )}
          {!loading && !error && !hasRows && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={colCount} className="h-auto whitespace-normal">
                {empty ?? <EmptyState icon={SearchX} title="No results" description="Nothing matches the current filters." compact />}
              </TableCell>
            </TableRow>
          )}
          {hasRows &&
            !(error && !loading) &&
            rows.map((row, r) => {
              const id = getRowId(row);
              const ticked = !!selection?.selected.has(id);
              return (
              <TableRow
                key={id}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                data-state={ticked ? "selected" : undefined}
                className={cn(
                  "group/row",
                  striped && "even:bg-surface-muted/50",
                  clickable && "cursor-pointer",
                  ticked && "bg-primary/[0.06] even:bg-primary/[0.06] hover:bg-primary/10",
                )}
              >
                {selectable && (
                  // The cell swallows the click so ticking a box does not open the row.
                  <TableCell className={cn("dt-check w-10 pr-0", clickable && accentBar, ticked && "before:scale-y-100")} onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      aria-label={`Tick ${selection.rowLabel?.(row) ?? `row ${id}`}`}
                      checked={ticked}
                      onCheckedChange={() => toggleRow(id)}
                      className="align-middle"
                    />
                  </TableCell>
                )}
                {numbered && (
                  <TableCell className={cn("dt-skip", numberClass, "text-fg-subtle", clickable && !selectable && accentBar)}>
                    {rowNumberOffset + r + 1}
                  </TableCell>
                )}
                {columns.map((column, c) => (
                  <TableCell
                    key={column.key}
                    // The first column names the row, so on a phone it needs no label.
                    data-label={c > 0 && !column.cardTitle && typeof column.header === "string" && column.header ? column.header : undefined}
                    data-actions={column.key === "actions" || undefined}
                    className={cn(
                      alignClass[column.align ?? "left"],
                      column.hideBelow && hideClass[column.hideBelow],
                      // Accent bar on the leading edge of a hovered, clickable row.
                      clickable && c === 0 && !selectable && !numbered && accentBar,
                      column.className,
                    )}
                  >
                    <div className="dt-value contents">{column.cell ? column.cell(row) : String((row as Record<string, unknown>)[column.key] ?? "")}</div>
                  </TableCell>
                ))}
                {clickable && (
                  <TableCell className="dt-skip w-10 px-2 text-right">
                    <ChevronRight
                      aria-hidden="true"
                      className="inline size-4 -translate-x-1 text-fg-subtle opacity-0 transition-all duration-[var(--duration-base)] group-hover/row:translate-x-0 group-hover/row:text-fg group-hover/row:opacity-100"
                    />
                  </TableCell>
                )}
              </TableRow>
              );
            })}
        </TableBody>
      </Table>
    </div>
  );
}
