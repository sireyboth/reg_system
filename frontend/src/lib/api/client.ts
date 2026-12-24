import { appConfig, authConfig } from "@/config/app";
import { ApiError, type ValidationErrors } from "./errors";

type QueryValue = string | number | boolean | null | undefined;

export type RequestOptions = Omit<RequestInit, "body" | "method"> & {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Plain objects are sent as JSON; FormData / Blob / string are sent as-is. */
  body?: unknown;
  query?: Record<string, QueryValue | QueryValue[]>;
  /** `api` → NEXT_PUBLIC_API_URL, `backend` → app origin (Sanctum / session routes). */
  base?: "api" | "backend";
  timeoutMs?: number;
  /**
   * Sends an `Idempotency-Key` header so the backend can drop duplicates of sensitive operations
   * (payments, registrations). Pass a stable key per logical operation, or `true` to generate one.
   * The backend must implement the check; the header alone does nothing.
   */
  idempotencyKey?: string | true;
  /** Skip the global "session expired" handling, e.g. for the initial session probe. */
  skipAuthRedirect?: boolean;
  /**
   * POST/PUT/PATCH/DELETE only. While a request is in flight, an identical one (same method, URL
   * and body) gets the first one's result instead of hitting the server again. Default true; pass
   * false for the rare call that really must be sent twice at once.
   */
  dedupe?: boolean;
};

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const XSRF_COOKIE = "XSRF-TOKEN";

type UnauthorizedHandler = (error: ApiError) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** Registered by AuthProvider. Called when any request reports the session is no longer valid. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

let forbiddenHandler: UnauthorizedHandler | null = null;

/**
 * Registered by AuthProvider. Called on any 403: the user's permissions probably changed on the
 * server, so the provider re-reads them and the sidebar/route guard update without a reload.
 */
export function setForbiddenHandler(handler: UnauthorizedHandler | null) {
  forbiddenHandler = handler;
}

function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

let csrfRequest: Promise<void> | null = null;

/** Requests already re-sent once after a 419, so a token that keeps failing cannot loop. */
const csrfRetried = new WeakSet<RequestOptions>();

/**
 * Laravel Sanctum SPA auth: GET /sanctum/csrf-cookie sets the XSRF-TOKEN cookie, which is echoed
 * back in the X-XSRF-TOKEN header on state-changing requests. Concurrent callers share one request.
 */
export function ensureCsrfCookie(force = false): Promise<void> {
  if (authConfig.mode === "mock") return Promise.resolve();
  if (!force && readCookie(XSRF_COOKIE)) return Promise.resolve();
  if (csrfRequest) return csrfRequest;
  // Time-limited like every other call: on a stalled phone connection this request would otherwise
  // never finish, and the page waiting for it would show its loading state forever.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), appConfig.requestTimeoutMs);
  csrfRequest = fetch(`${appConfig.backendUrl}${authConfig.endpoints.csrfCookie}`, {
    credentials: "include",
    headers: { Accept: "application/json" },
    signal: controller.signal,
  })
    .then((res) => {
      if (!res.ok) throw new ApiError("Could not initialise a secure session.", { status: res.status });
    })
    .catch((error: unknown) => {
      if (error instanceof ApiError) throw error;
      throw new ApiError("Unable to reach the server. Check your connection and try again.", { status: 0 });
    })
    .finally(() => {
      clearTimeout(timer);
      csrfRequest = null;
    });
  return csrfRequest;
}

function buildUrl(path: string, base: "api" | "backend", query?: RequestOptions["query"]) {
  const root = base === "api" ? appConfig.apiUrl : appConfig.backendUrl;
  const url = new URL(/^https?:\/\//.test(path) ? path : `${root}${path.startsWith("/") ? "" : "/"}${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      const values = Array.isArray(value) ? value : [value];
      for (const v of values) {
        if (v !== undefined && v !== null && v !== "") url.searchParams.append(key, String(v));
      }
    }
  }
  return url.toString();
}

function isJsonBody(body: unknown) {
  return (
    body !== undefined &&
    body !== null &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof URLSearchParams) &&
    typeof body !== "string"
  );
}

async function parseBody(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    try {
      return await res.json();
    } catch {
      return undefined;
    }
  }
  const text = await res.text();
  return text || undefined;
}

function toApiError(res: Response, data: unknown): ApiError {
  const payload = (data && typeof data === "object" ? data : {}) as {
    message?: string;
    errors?: ValidationErrors;
  };
  const retryAfter = Number(res.headers.get("retry-after"));
  const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;

  const defaults: Record<number, string> = {
    401: "Your session has ended. Please sign in again.",
    403: "You do not have permission to perform this action.",
    404: "The requested resource was not found.",
    419: "Your session has expired. Please sign in again.",
    422: "Please correct the highlighted fields.",
    429: retryAfterSeconds
      ? `Too many requests. Please wait ${retryAfterSeconds} seconds and try again.`
      : "Too many requests. Please wait a moment and try again.",
  };
  const message =
    (res.status === 429 ? defaults[429] : payload.message) ||
    defaults[res.status] ||
    (res.status >= 500 ? "The server encountered an error. Please try again later." : `Request failed (${res.status}).`);

  return new ApiError(message, {
    status: res.status,
    errors: payload.errors,
    retryAfterSeconds,
    data,
  });
}

/** Mutations currently in flight, by fingerprint (see mutationKey). */
const inFlight = new Map<string, Promise<unknown>>();

/** Fingerprint of a mutation: method + URL + body. Files count by name, size and date, not content. */
function mutationKey(path: string, options: RequestOptions): string | null {
  const { method = "GET", body, query, base = "api" } = options;
  let payload: string;
  if (body === undefined || body === null) payload = "";
  else if (typeof body === "string") payload = body;
  else if (body instanceof FormData) {
    payload = JSON.stringify(
      [...body.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `file:${v.name}:${v.size}:${v.lastModified}`]),
    );
  } else if (body instanceof URLSearchParams) payload = body.toString();
  else if (body instanceof Blob) return null; // no cheap way to tell two blobs apart
  else {
    try {
      payload = JSON.stringify(body);
    } catch {
      return null;
    }
  }
  return `${method} ${buildUrl(path, base, query)} ${payload}`;
}

/**
 * Single entry point for HTTP calls to the Laravel backend.
 * Handles: JSON encoding, cookies + CSRF header, timeouts, caller cancellation (AbortSignal),
 * error normalisation, global session-expiry handling, and double-submit protection: an identical
 * mutation sent while the first is still running (double click, Enter + click, two tabs of code
 * reacting to the same event) shares the first request instead of creating a duplicate record.
 */
export function apiRequest<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  if (!MUTATING.has(method) || options.dedupe === false) return send<T>(path, options);

  const key = mutationKey(path, options);
  if (key === null) return send<T>(path, options);
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;

  const request = send<T>(path, options).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

async function send<T>(path: string, options: RequestOptions): Promise<T> {
  const {
    method = "GET",
    body,
    query,
    base = "api",
    timeoutMs = appConfig.requestTimeoutMs,
    idempotencyKey,
    skipAuthRedirect,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- taken out so it is not passed to fetch()
    dedupe,
    headers: extraHeaders,
    signal: callerSignal,
    ...init
  } = options;

  if (MUTATING.has(method)) await ensureCsrfCookie();

  const headers = new Headers(extraHeaders);
  headers.set("Accept", "application/json");
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (isJsonBody(body)) headers.set("Content-Type", "application/json");
  const xsrf = readCookie(XSRF_COOKIE);
  if (xsrf && MUTATING.has(method)) headers.set("X-XSRF-TOKEN", xsrf);
  if (idempotencyKey) {
    headers.set("Idempotency-Key", idempotencyKey === true ? crypto.randomUUID() : idempotencyKey);
  }

  // Combine the caller's signal with our timeout without relying on AbortSignal.any.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) controller.abort(callerSignal.reason);
  else callerSignal?.addEventListener("abort", forwardAbort, { once: true });

  let res: Response;
  try {
    res = await fetch(buildUrl(path, base, query), {
      credentials: "include",
      ...init,
      method,
      headers,
      body: isJsonBody(body) ? JSON.stringify(body) : (body as BodyInit | undefined),
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new ApiError("The request took too long. Please try again.", { status: 0 });
    }
    if (callerSignal?.aborted) {
      throw new DOMException("The request was cancelled.", "AbortError");
    }
    throw new ApiError("Unable to reach the server. Check your connection and try again.", {
      status: 0,
      data: error,
    });
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", forwardAbort);
  }

  // 419: the XSRF-TOKEN cookie is stale (the session behind it expired or was replaced). Laravel
  // rejected the request before doing anything, so it is safe to fetch a fresh token and send it once more.
  if (res.status === 419 && MUTATING.has(method) && !csrfRetried.has(options)) {
    await ensureCsrfCookie(true);
    const retry = { ...options };
    csrfRetried.add(retry);
    // send(), not apiRequest(): the original request still holds the in-flight slot for this key.
    return send<T>(path, retry);
  }

  const data = await parseBody(res);
  if (!res.ok) {
    const error = toApiError(res, data);
    if (error.isUnauthenticated && !skipAuthRedirect) unauthorizedHandler?.(error);
    if (error.isForbidden) forbiddenHandler?.(error);
    throw error;
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "POST", body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, "method">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
};
