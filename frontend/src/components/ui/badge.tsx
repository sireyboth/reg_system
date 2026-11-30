import type { ReactNode } from "react";
import { Badge as ShadBadge } from "@/components/shadcn/badge";
import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

const dotColors: Record<BadgeTone, string> = {
  neutral: "bg-fg-subtle",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
};

export type BadgeProps = {
  tone?: BadgeTone;
  /** Leading status dot, useful for states such as Active / Pending. */
  dot?: boolean;
  className?: string;
  children: ReactNode;
};

/** shadcn/ui Badge in one of the app's soft status tones. */
export function Badge({ tone = "neutral", dot = false, className, children }: BadgeProps) {
  return (
    <ShadBadge variant={tone} className={className}>
      {dot && <span className={cn("size-1.5 rounded-full", dotColors[tone])} aria-hidden="true" />}
      {children}
    </ShadBadge>
  );
}
