"use client";

import { useEffect } from "react";
import { House } from "@/components/icons";
import { ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { reportError } from "@/lib/report-error";
import { cn } from "@/lib/cn";

type RouteErrorProps = {
  error: unknown;
  retry: () => void;
  title?: string;
  description?: string;
  /** Link shown next to "Try again"; omit to show none. */
  home?: { href: string; label: string };
  fullScreen?: boolean;
};

/**
 * Body of every error.tsx boundary: logs the error once and offers "Try again" (re-renders the
 * segment) plus a way out. The raw message is never shown: in production it can be a generic
 * server digest, and in development it may expose internals to whoever is looking at the screen.
 */
export function RouteError({
  error,
  retry,
  title = "This page failed to load",
  description = "An unexpected error occurred. Please try again. If it keeps happening, reload the page or contact the Registrar Office.",
  home,
  fullScreen = false,
}: RouteErrorProps) {
  useEffect(() => {
    reportError(error, "route");
  }, [error]);

  const digest = error instanceof Error && "digest" in error ? String((error as { digest?: unknown }).digest ?? "") : "";

  return (
    <div className={cn("flex flex-col items-center justify-center p-6", fullScreen ? "min-h-dvh" : "min-h-[50vh]")}>
      <ErrorState title={title} description={description} onRetry={retry} />
      {home && (
        <ButtonLink href={home.href} variant="ghost" size="sm" leftIcon={House} className="-mt-8">
          {home.label}
        </ButtonLink>
      )}
      {digest && <p className="mt-4 font-mono text-xs text-fg-subtle">Error reference: {digest}</p>}
    </div>
  );
}
