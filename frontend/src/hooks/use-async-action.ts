"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

type Options<TResult> = {
  onSuccess?: (result: TResult) => void;
  onError?: (error: unknown) => void;
};

/**
 * Wraps a mutation (form submit, delete, save) with pending/error state and a synchronous lock.
 *
 * The lock is a ref, not state, so a second call in the same tick (double-click, Enter + click) is
 * rejected before React re-renders the disabled button. This prevents accidental duplicate requests
 * from this tab only — it is a UX safeguard, not abuse protection. Sensitive endpoints still need
 * server-side validation, rate limiting and idempotency keys.
 */
export function useAsyncAction<TArgs extends unknown[], TResult>(
  action: (...args: TArgs) => Promise<TResult>,
  options: Options<TResult> = {},
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lockRef = useRef(false);

  const latest = useRef({ action, options });
  useLayoutEffect(() => {
    latest.current = { action, options };
  });

  const run = useCallback(async (...args: TArgs): Promise<TResult | undefined> => {
    if (lockRef.current) return undefined;
    lockRef.current = true;
    setPending(true);
    setError(null);
    try {
      const result = await latest.current.action(...args);
      latest.current.options.onSuccess?.(result);
      return result;
    } catch (err) {
      setError(err);
      latest.current.options.onError?.(err);
      return undefined;
    } finally {
      lockRef.current = false;
      setPending(false);
    }
  }, []);

  const reset = useCallback(() => setError(null), []);

  return { run, pending, error, reset };
}
