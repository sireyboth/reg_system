/**
 * A minimal external store backed by localStorage, designed for `useSyncExternalStore`.
 *
 * - `getServerSnapshot` always returns the fallback so server HTML and the hydration render agree.
 * - After hydration React re-reads the client snapshot, so components pick up the persisted value
 *   without a hydration mismatch. The inline script in the root layout applies the same value to
 *   <html> before first paint, so there is no visual flash in between.
 * - Changes made in another tab are picked up through the `storage` event.
 */
export type PersistedStore<T extends string> = {
  get: () => T;
  getServerSnapshot: () => T;
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createPersistedStore<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
): PersistedStore<T> {
  const listeners = new Set<() => void>();
  let cached: T | undefined;

  const read = (): T => {
    try {
      const raw = window.localStorage.getItem(key);
      return allowed.includes(raw as T) ? (raw as T) : fallback;
    } catch {
      return fallback;
    }
  };

  const emit = () => listeners.forEach((listener) => listener());

  const onStorage = (event: StorageEvent) => {
    if (event.key !== key) return;
    cached = read();
    emit();
  };

  return {
    get: () => (cached ??= read()),
    getServerSnapshot: () => fallback,
    set(value) {
      cached = value;
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Storage can be unavailable (private mode, quota). The in-memory value still applies.
      }
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) window.removeEventListener("storage", onStorage);
      };
    },
  };
}
