"use client";

import { useState, type ReactNode } from "react";
import { CircleX, Icon, RefreshCw, ShieldCheck, type IconComponent } from "@/components/icons";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { Button } from "./button";

export type ErrorStateProps = {
  title?: ReactNode;
  /** An Error/ApiError (message is derived) or custom text. */
  error?: unknown;
  description?: ReactNode;
  /** Shows a "Try again" button. May return a promise; the button shows loading until it settles. */
  onRetry?: () => void | Promise<void>;
  icon?: IconComponent;
  compact?: boolean;
  className?: string;
};

export function ErrorState({
  title,
  error,
  description,
  onRetry,
  icon,
  compact = false,
  className,
}: ErrorStateProps) {
  const [retrying, setRetrying] = useState(false);
  const forbidden = error instanceof ApiError && error.isForbidden;
  const message = description ?? (error !== undefined ? getErrorMessage(error) : "An unexpected error occurred.");

  const retry = async () => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center text-center animate-[fade-in_var(--duration-slow)_var(--ease-out)]",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      <span className="inline-flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger">
        <Icon icon={icon ?? (forbidden ? ShieldCheck : CircleX)} size={22} />
      </span>
      <div className="max-w-md">
        <h3 className="text-base font-semibold">{title ?? (forbidden ? "Access denied" : "Something went wrong")}</h3>
        <p className="mt-1 text-sm text-fg-muted">{message}</p>
      </div>
      {onRetry && !forbidden && (
        <Button variant="outline" size="sm" leftIcon={RefreshCw} iconMotion="spin" loading={retrying} onClick={retry} className="mt-2">
          Try again
        </Button>
      )}
    </div>
  );
}
