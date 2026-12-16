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
  /** The accepted values, or a check for free-form values such as a list of ids. */
  allowed: readonly T[] | ((raw: string) => boolean),
): PersistedStore<T> {
  const listeners = new Set<() => void>();
  let cached: T | undefined;

  const isAllowed = (raw: string | null): raw is T =>
    raw !== null && (typeof allowed === "function" ? allowed(raw) : allowed.includes(raw as T));

  const read = (): T => {
    try {
      const raw = window.localStorage.getItem(key);
      return isAllowed(raw) ? raw : fallback;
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
