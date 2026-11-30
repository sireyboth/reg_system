import Link from "next/link";
import { Fragment } from "react";
import {
  Breadcrumb as ShadBreadcrumb,
  BreadcrumbItem as ShadBreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/shadcn/breadcrumb";
import { cn } from "@/lib/cn";

export type BreadcrumbItem = { label: string; href?: string };

/** shadcn/ui Breadcrumb from a list of items. On phones only the current page is shown. */
export function Breadcrumb({ items, className }: { items: BreadcrumbItem[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <ShadBreadcrumb aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-1.5">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <Fragment key={`${item.label}-${index}`}>
              <ShadBreadcrumbItem className={cn("min-w-0", !last && "hidden sm:inline-flex")}>
                {item.href && !last ? (
                  <BreadcrumbLink asChild className="truncate">
                    <Link href={item.href}>{item.label}</Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className={cn("truncate", last ? "font-medium" : "text-muted-foreground")}>{item.label}</BreadcrumbPage>
                )}
              </ShadBreadcrumbItem>
              {!last && <BreadcrumbSeparator className="hidden text-fg-subtle sm:block" />}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </ShadBreadcrumb>
  );
}
