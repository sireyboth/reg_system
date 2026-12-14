import { ApiError, isAbortError } from "@/lib/api/errors";

/**
 * One place every caught-but-unexpected error goes through (error boundaries, the global
 * unhandled-error listener). It only logs today; plug an error-reporting service in here.
 * Returns false for errors that are not worth reporting (cancelled requests).
 */
export function reportError(error: unknown, source: "route" | "global" | "unhandled" | "window"): boolean {
  if (isAbortError(error)) return false;
  // Expected API failures (validation, permission, expired session) are shown by the page itself.
  if (error instanceof ApiError && error.status > 0 && error.status < 500) return false;
  console.error(`[${source}]`, error);
  return true;
}
