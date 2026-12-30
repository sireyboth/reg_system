import { ViewTransition, type ReactNode } from "react";
import { cn } from "@/lib/cn";

const widths = {
  narrow: "max-w-3xl",
  // Lines up with the floating top bar, which spans the content area.
  default: "max-w-[1600px]",
  full: "max-w-none",
};

export type PageContainerProps = {
  width?: keyof typeof widths;
  className?: string;
  children: ReactNode;
};

/**
 * Wrap every page's content in this. It sets consistent width/padding and opts the page into the
 * route transition: React's <ViewTransition> animates enter/exit when Next.js navigates (navigations
 * are React transitions). It lives in pages, not the layout, because layouts persist across
 * navigations and would never enter or exit. CSS for `.page-enter` / `.page-exit` is in globals.css.
 */
export function PageContainer({ width = "default", className, children }: PageContainerProps) {
  return (
    <ViewTransition enter="page-enter" exit="page-exit" default="none">
      <div className={cn("mx-auto w-full px-3 py-4 sm:px-6 sm:py-6 lg:px-8", widths[width], className)}>{children}</div>
    </ViewTransition>
  );
}
