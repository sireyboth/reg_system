"use client";

import type { ReactNode } from "react";
import { useTitleInBar } from "@/hooks/use-title-in-bar";
import { cn } from "@/lib/cn";

export type PageHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  /** Page-level actions, right-aligned on desktop and stacked below on mobile. */
  actions?: ReactNode;
  /** Small content above the title, e.g. a Badge with record status. */
  eyebrow?: ReactNode;
  /** The tabs above or below already name the page, so a phone does not show the title. */
  titleInTabs?: boolean;
  className?: string;
};

export function PageHeader({ title, description, actions, eyebrow, titleInTabs = false, className }: PageHeaderProps) {
  const titleInBar = useTitleInBar(title) || titleInTabs;
  return (
    <header
      className={cn(
        "mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4",
        // Nothing left to show on a phone: no empty gap either.
        titleInBar && !description && !actions && !eyebrow && "max-md:sr-only",
        className,
      )}
    >
      <div className={cn("min-w-0 sm:flex-[1_1_16rem]", titleInBar && !description && !eyebrow && "max-md:sr-only")}>
        {eyebrow && <div className="mb-2">{eyebrow}</div>}
        <h1 className={cn("text-[22px] font-semibold leading-tight tracking-tight sm:text-[26px]", titleInBar && "max-md:sr-only")}>{title}</h1>
        {description && <p className={cn("max-w-2xl text-sm text-fg-muted", titleInBar ? "md:mt-1.5" : "mt-1.5")}>{description}</p>}
      </div>
      {actions && <div className="page-actions flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
