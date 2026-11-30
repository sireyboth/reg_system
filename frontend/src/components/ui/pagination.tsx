"use client";

import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button as ShadButton } from "@/components/shadcn/button";
import {
  Pagination as ShadPagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from "@/components/shadcn/pagination";
import { cn } from "@/lib/cn";
import { IconButton } from "./icon-button";

export type PaginationProps = {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** When provided, renders "Showing 11–20 of 134". */
  total?: number;
  pageSize?: number;
  /** Disable while the next page is loading to avoid stacking requests. */
  disabled?: boolean;
  className?: string;
};

/** Page numbers with ellipses: 1 … 4 5 6 … 20 */
export function getPageRange(page: number, pageCount: number): (number | "ellipsis")[] {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const pages = new Set([1, pageCount, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (page >= pageCount - 2) [pageCount - 3, pageCount - 2, pageCount - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
  const result: (number | "ellipsis")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) result.push("ellipsis");
    result.push(p);
  });
  return result;
}

/** shadcn/ui Pagination with buttons (pages are app state, not URLs) and a results summary. */
export function Pagination({ page, pageCount, onPageChange, total, pageSize, disabled = false, className }: PaginationProps) {
  if (pageCount <= 1 && total === undefined) return null;
  const go = (next: number) => {
    if (next < 1 || next > pageCount || next === page || disabled) return;
    onPageChange(next);
  };
  const from = total && pageSize ? (page - 1) * pageSize + 1 : 0;
  const to = total && pageSize ? Math.min(page * pageSize, total) : 0;

  return (
    <ShadPagination aria-label="Pagination" className={cn("mx-0 flex-wrap items-center justify-between gap-3", className)}>
      <p className="text-sm text-fg-muted">
        {total !== undefined && pageSize
          ? total === 0
            ? "No results"
            : `Showing ${from}–${to} of ${total}`
          : `Page ${page} of ${pageCount}`}
      </p>
      {pageCount > 1 && (
        <PaginationContent>
          <PaginationItem>
            <IconButton icon={ChevronLeft} label="Previous page" size="sm" motion="nudge-left" disabled={disabled || page <= 1} onClick={() => go(page - 1)} />
          </PaginationItem>
          {getPageRange(page, pageCount).map((item, i) =>
            item === "ellipsis" ? (
              <PaginationItem key={`e${i}`} className="hidden sm:block">
                <PaginationEllipsis className="size-8 text-fg-subtle" />
              </PaginationItem>
            ) : (
              <PaginationItem key={item} className="hidden sm:block">
                <ShadButton
                  variant={item === page ? "default" : "ghost"}
                  size="icon-sm"
                  onClick={() => go(item)}
                  disabled={disabled}
                  aria-current={item === page ? "page" : undefined}
                  aria-label={`Page ${item}`}
                  className="min-w-8 w-auto px-2 text-sm"
                >
                  {item}
                </ShadButton>
              </PaginationItem>
            ),
          )}
          <PaginationItem className="px-2 text-sm text-fg-muted sm:hidden">
            {page} / {pageCount}
          </PaginationItem>
          <PaginationItem>
            <IconButton icon={ChevronRight} label="Next page" size="sm" motion="nudge" disabled={disabled || page >= pageCount} onClick={() => go(page + 1)} />
          </PaginationItem>
        </PaginationContent>
      )}
    </ShadPagination>
  );
}
