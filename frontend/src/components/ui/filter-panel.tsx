"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, SlidersHorizontal } from "@/components/icons";
import { cn } from "@/lib/cn";
import { Button } from "./button";

export type FilterPanelProps = {
  /** How many filters are set, shown on the button so hidden filters are never a surprise. */
  active?: number;
  children: ReactNode;
};

/**
 * Filters that fold behind one "Filters" button on phones, so the results are on the first screen.
 * From `sm` up the wrapper disappears (`sm:contents`) and the page's own layout applies.
 */
export function FilterPanel({ active = 0, children }: FilterPanelProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div data-closed={!open || undefined} className="filter-panel col-span-full flex w-full flex-col gap-3 sm:contents">
      <Button
        variant="outline"
        leftIcon={SlidersHorizontal}
        rightIcon={open ? ChevronUp : ChevronDown}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="w-full justify-center sm:hidden"
      >
        Filters{active > 0 ? ` (${active})` : ""}
      </Button>
      <div id={id} className={cn("flex-col gap-3 sm:contents", open ? "flex" : "hidden")}>
        {children}
      </div>
    </div>
  );
}
