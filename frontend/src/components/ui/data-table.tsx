"use client";

import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, Icon, SearchX } from "@/components/icons";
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
  className?: string;
};

const alignClass = { left: "text-left", right: "text-right", center: "text-center" };
const hideClass = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" };

/**
 * shadcn/ui Table with sorting and request states:
 *  - first load (no rows yet)   → skeleton rows
 *  - refetch (rows present)     → rows stay visible, dimmed, with a thin progress bar
 *  - error                      → ErrorState with retry
 *  - empty                      → EmptyState (customisable via `empty`)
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
  className,
}: DataTableProps<T>) {
  const hasRows = !!rows && rows.length > 0;
  const firstLoad = loading && !hasRows;
  const refetching = loading && hasRows;

  const toggleSort = (key: string) => {
    if (!onSortChange) return;
    if (sort?.key !== key) onSortChange({ key, direction: "asc" });
    else if (sort.direction === "asc") onSortChange({ key, direction: "desc" });
    else onSortChange(null);
  };

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <div className="absolute inset-x-0 top-0 z-[2] h-0.5">{refetching && <ProgressBar label="Refreshing" className="rounded-none" />}</div>
      <Table aria-busy={loading || undefined}>
        {caption && <TableCaption className="sr-only">{caption}</TableCaption>}
        <TableHeader>
          <TableRow>
            {columns.map((column) => {
              const sorted = sort?.key === column.key ? sort.direction : undefined;
              return (
                <TableHead
                  key={column.key}
                  scope="col"
                  aria-sort={sorted ? (sorted === "asc" ? "ascending" : "descending") : undefined}
                  className={cn(alignClass[column.align ?? "left"], column.hideBelow && hideClass[column.hideBelow], column.className)}
                >
                  {column.sortable && onSortChange ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(column.key)}
                      className={cn(
                        "motion-host -mx-1.5 inline-flex items-center gap-1 rounded px-1.5 py-1 transition-colors hover:bg-surface-hover hover:text-fg",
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
          </TableRow>
        </TableHeader>
        <TableBody className={cn("transition-opacity duration-[var(--duration-base)]", refetching && "opacity-60")}>
          {firstLoad &&
            Array.from({ length: skeletonRows }, (_, i) => (
              <TableRow key={`s${i}`} className="hover:bg-transparent">
                {columns.map((column) => (
                  <TableCell key={column.key} className={cn(column.hideBelow && hideClass[column.hideBelow])}>
                    <Skeleton className={cn("h-3.5", i % 2 ? "w-2/3" : "w-4/5")} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          {!loading && !!error && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={columns.length} className="h-auto whitespace-normal">
                <ErrorState error={error} onRetry={onRetry} compact />
              </TableCell>
            </TableRow>
          )}
          {!loading && !error && !hasRows && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={columns.length} className="h-auto whitespace-normal">
                {empty ?? <EmptyState icon={SearchX} title="No results" description="Nothing matches the current filters." compact />}
              </TableCell>
            </TableRow>
          )}
          {hasRows &&
            !(error && !loading) &&
            rows.map((row) => (
              <TableRow
                key={getRowId(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(onRowClick && "cursor-pointer")}
              >
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    className={cn(alignClass[column.align ?? "left"], column.hideBelow && hideClass[column.hideBelow], column.className)}
                  >
                    {column.cell ? column.cell(row) : String((row as Record<string, unknown>)[column.key] ?? "")}
                  </TableCell>
                ))}
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </div>
  );
}
