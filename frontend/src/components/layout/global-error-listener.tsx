"use client";

import { useEffect } from "react";
import { useToast } from "@/components/ui/toast";
import { ApiError, isAbortError } from "@/lib/api/errors";
import { reportError } from "@/lib/report-error";

/** The same error is toasted at most once in this window, so a failing loop cannot flood the screen. */
const REPEAT_WINDOW_MS = 10_000;

/** After a new deploy, an open tab asks for page code that no longer exists on the server. */
const STALE_BUILD = /ChunkLoadError|Loading (CSS )?chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/i;

/** Browser noise that is not an application bug. */
const IGNORED = /ResizeObserver loop|Script error\.?$|Non-Error promise rejection captured/i;

/**
 * Safety net for errors no component caught:
 * - unhandled promise rejections (an `await` without try/catch in an event handler)
 * - uncaught script errors outside React rendering (React rendering errors go to error.tsx)
 * - a stale build after a deploy → asks to reload instead of failing silently
 * - going offline / back online
 * Every message uses a fixed toast id, so repeats replace the toast instead of stacking.
 */
export function GlobalErrorListener() {
  const toast = useToast();

  useEffect(() => {
    const lastShown = new Map<string, number>();
    const recentlyShown = (key: string) => {
      const now = Date.now();
      const last = lastShown.get(key);
      lastShown.set(key, now);
      return last !== undefined && now - last < REPEAT_WINDOW_MS;
    };

    const handle = (error: unknown, source: "unhandled" | "window") => {
      if (isAbortError(error)) return;
      const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
      if (IGNORED.test(message)) return;

      if (STALE_BUILD.test(message) || (error instanceof Error && error.name === "ChunkLoadError")) {
        toast.info("A new version of the system is available", {
          id: "stale-build",
          description: "Reload the page to continue.",
          duration: 0,
          action: { label: "Reload", onClick: () => window.location.reload() },
        });
        return;
      }

      if (error instanceof ApiError) {
        // Expired session and missing permission already have their own handling (redirect / re-read).
        if (error.isUnauthenticated || error.isForbidden) return;
        reportError(error, source);
        if (recentlyShown(`api:${error.status}:${error.message}`)) return;
        toast.error(error.isNetworkError ? "Connection problem" : "Request failed", {
          id: `api-${error.status}`,
          description: error.message,
        });
        return;
      }

      reportError(error, source);
      if (recentlyShown(`js:${message}`)) return;
      toast.error("Something went wrong", {
        id: "unexpected-error",
        description: "That action could not finish. Please try again; if it keeps happening, reload the page.",
      });
    };

    const onRejection = (event: PromiseRejectionEvent) => handle(event.reason, "unhandled");
    const onError = (event: ErrorEvent) => {
      // Errors thrown by browser extensions or other origins carry no useful detail.
      if (event.filename && !event.filename.startsWith(window.location.origin)) return;
      handle(event.error ?? event.message, "window");
    };

    const onOffline = () =>
      toast.warning("You are offline", {
        id: "network-status",
        description: "Check your internet connection. Changes cannot be saved until you are back online.",
        duration: 0,
      });
    const onOnline = () => toast.success("Back online", { id: "network-status", duration: 3000 });

    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("error", onError);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    if (!navigator.onLine) onOffline();

    return () => {
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("error", onError);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [toast]);

  return null;
}
