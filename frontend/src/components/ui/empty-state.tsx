import type { ReactNode } from "react";
import { Icon, Inbox, type IconComponent } from "@/components/icons";
import { cn } from "@/lib/cn";

export type EmptyStateProps = {
  icon?: IconComponent;
  title: ReactNode;
  description?: ReactNode;
  /** Primary next step, e.g. a "Create" button or "Clear filters". */
  action?: ReactNode;
  compact?: boolean;
  className?: string;
};

export function EmptyState({ icon = Inbox, title, description, action, compact = false, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center animate-[fade-in_var(--duration-slow)_var(--ease-out)]",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      <span className="inline-flex size-12 items-center justify-center rounded-xl bg-surface-active text-fg-muted">
        <Icon icon={icon} size={22} />
      </span>
      <div className="max-w-sm">
        <h3 className="text-base font-bold">{title}</h3>
        {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
