import { Icon, LoaderCircle } from "@/components/icons";
import { cn } from "@/lib/cn";

type LoadingSpinnerProps = {
  size?: number;
  /** Announced to screen readers. Pass `null` when a parent already announces the busy state. */
  label?: string | null;
  className?: string;
};

export function LoadingSpinner({ size = 18, label = "Loading", className }: LoadingSpinnerProps) {
  return (
    <span role={label ? "status" : undefined} className={cn("inline-flex items-center justify-center", className)}>
      <Icon icon={LoaderCircle} size={size} className="spinner" />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

/** Centered loader for whole-page states (session check, route bootstrapping). */
export function PageLoader({ label = "Loading", fullScreen = false }: { label?: string; fullScreen?: boolean }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 text-fg-muted animate-[fade-in_var(--duration-slow)_var(--ease-out)_120ms_both]",
        fullScreen ? "min-h-dvh" : "min-h-[50vh]",
      )}
    >
      <LoadingSpinner size={24} label={null} className="text-primary" />
      <p role="status" className="text-sm">
        {label}
      </p>
    </div>
  );
}

export type ProgressBarProps = {
  className?: string;
  label?: string;
  /** Omit for an indeterminate bar (background refresh). Set for a determinate bar, e.g. 3 of 4. */
  value?: number;
  max?: number;
};

/**
 * Without `value`: thin indeterminate bar for background refreshes where a spinner would be too loud.
 * With `value`: a determinate progress bar (documents uploaded, seats filled). Size it with className.
 */
export function ProgressBar({ className, label = "Loading", value, max = 100 }: ProgressBarProps) {
  if (value === undefined) {
    return (
      <div
        role="progressbar"
        aria-label={label}
        className={cn("progress-bar-indeterminate relative h-0.5 w-full overflow-hidden rounded-full bg-primary-soft", className)}
      />
    );
  }
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-active", className)}
    >
      <div className="h-full rounded-full bg-primary transition-[width] duration-[var(--duration-slow)]" style={{ width: `${pct}%` }} />
    </div>
  );
}
