import type { ComponentProps, ReactNode } from "react";
import {
  Card as ShadCard,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/shadcn/card";
import { cn } from "@/lib/cn";

export type CardProps = Omit<ComponentProps<"div">, "title"> & {
  title?: ReactNode;
  description?: ReactNode;
  /** Right side of the header: buttons, a dropdown, a badge. */
  actions?: ReactNode;
  footer?: ReactNode;
  /** Remove body padding, e.g. for an edge-to-edge DataTable. */
  flush?: boolean;
};

/** shadcn/ui Card composed from header / content / footer slots. */
export function Card({ title, description, actions, footer, flush = false, className, children, ...props }: CardProps) {
  const hasHeader = title || description || actions;
  return (
    // min-w-0 (in the base Card) lets cards shrink inside grid/flex layouts so wide content scrolls.
    <ShadCard className={cn("gap-0 py-0", className)} {...props}>
      {hasHeader && (
        <CardHeader className={cn("pt-4", flush ? "border-b border-border pb-4" : "pb-0")}>
          {title && <CardTitle>{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
          {actions && <CardAction className="flex items-center gap-2">{actions}</CardAction>}
        </CardHeader>
      )}
      <CardContent className={cn("flex-1", flush ? "px-0" : "py-4")}>{children}</CardContent>
      {footer && (
        <CardFooter className="justify-end gap-2 rounded-b-[inherit] border-t border-border bg-surface-muted py-3">{footer}</CardFooter>
      )}
    </ShadCard>
  );
}
