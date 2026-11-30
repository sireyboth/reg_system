"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isAbortError } from "@/lib/api/errors";

type RequestState<T> = {
  data: T | undefined;
  error: unknown;
  /** True while a request is in flight (first load or refetch). */
  loading: boolean;
};

/**
 * Client-side data loading with automatic cancellation.
 *
 * - The fetcher receives an AbortSignal; pass it to `api.get(..., { signal })`.
 * - When `key` changes (e.g. a debounced search term or page number) the previous request is
 *   aborted, so a slow old response can never overwrite a newer one.
 * - Requests are aborted on unmount and when the page is hidden by <Activity>.
 * - Previous data is kept while refetching so tables can dim instead of flashing a skeleton.
 */
export function useRequest<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  key: unknown,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const [state, setState] = useState<RequestState<T>>({ data: undefined, error: null, loading: enabled });
  const [reloadToken, setReloadToken] = useState(0);
  const fetcherRef = useRef(fetcher);
  useLayoutEffect(() => {
    fetcherRef.current = fetcher;
  });

  const serializedKey = JSON.stringify(key);

  // Mark as loading during render when the inputs change, instead of in the effect.
  const [lastInputs, setLastInputs] = useState({ serializedKey, reloadToken, enabled });
  if (
    lastInputs.serializedKey !== serializedKey ||
    lastInputs.reloadToken !== reloadToken ||
    lastInputs.enabled !== enabled
  ) {
    setLastInputs({ serializedKey, reloadToken, enabled });
    if (enabled) setState((s) => ({ ...s, loading: true, error: null }));
  }

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetcherRef
      .current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ data, error: null, loading: false });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        setState((s) => ({ ...s, error, loading: false }));
      });
    return () => controller.abort();
  }, [serializedKey, reloadToken, enabled]);

  const refetch = useCallback(() => setReloadToken((t) => t + 1), []);

  return { ...state, refetch };
}
