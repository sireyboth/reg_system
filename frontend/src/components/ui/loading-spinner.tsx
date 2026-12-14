import type { CSSProperties } from "react";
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

/** Small (18 KB) copy of /Logo-registrar.png made for the loader, so it paints at once. */
export const LOADER_LOGO_SRC = "/logo-registrar-loader.webp";

type LogoLoaderProps = {
  /** Diameter of the seal in px. */
  size?: number;
  className?: string;
};

/**
 * The Registrar Office seal with a breathing scale, a spinning arc and a soft halo. Decorative only:
 * pair it with visible or screen-reader text. Motion stops under prefers-reduced-motion (globals.css).
 */
export function LogoLoader({ size = 72, className }: LogoLoaderProps) {
  return (
    <span aria-hidden="true" className={cn("logo-loader", className)} style={{ "--logo-loader-size": `${size}px` } as CSSProperties}>
      <span className="logo-loader-halo" />
      <span className="logo-loader-ring" />
      {/* Plain <img>: a tiny static asset that must show before any JS-driven image pipeline. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={LOADER_LOGO_SRC} alt="" width={size} height={size} decoding="async" fetchPriority="high" className="logo-loader-img" />
    </span>
  );
}

/** "Checking your session…" → "Checking your session" + three animated dots. */
function LoaderLabel({ label }: { label: string }) {
  const text = label.replace(/(\.{3}|…)\s*$/, "");
  return (
    <p role="status" className="text-sm font-medium text-fg-muted">
      {text}
      <span className="loader-dots" aria-hidden="true">
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </p>
  );
}

/**
 * Centered Registrar-logo loader for whole-page states (session check, route loading, redirects).
 * Fades in after a short delay, so fast loads never flash it.
 */
export function PageLoader({ label = "Loading", fullScreen = false }: { label?: string; fullScreen?: boolean }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-5 px-6 text-center animate-[fade-in_var(--duration-slow)_var(--ease-out)_150ms_both]",
        fullScreen ? "min-h-dvh" : "min-h-[50vh]",
      )}
    >
      <LogoLoader size={fullScreen ? 88 : 72} />
      <LoaderLabel label={label} />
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
