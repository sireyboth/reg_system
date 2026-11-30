export type ValidationErrors = Record<string, string[]>;

/**
 * Normalised error for every failed API call. `status` is 0 when the server could not be reached.
 * Components should branch on the helpers below instead of parsing status codes themselves.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly errors: ValidationErrors;
  readonly retryAfterSeconds?: number;
  readonly data: unknown;

  constructor(
    message: string,
    options: {
      status: number;
      errors?: ValidationErrors;
      retryAfterSeconds?: number;
      data?: unknown;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.errors = options.errors ?? {};
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.data = options.data;
  }

  get isNetworkError() {
    return this.status === 0;
  }
  /** 401 = not authenticated, 419 = Laravel CSRF token / session expired. */
  get isUnauthenticated() {
    return this.status === 401 || this.status === 419;
  }
  get isForbidden() {
    return this.status === 403;
  }
  get isValidation() {
    return this.status === 422;
  }
  get isRateLimited() {
    return this.status === 429;
  }

  /** First message for a field, convenient for form inputs. */
  fieldError(field: string): string | undefined {
    return this.errors[field]?.[0];
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** Human-readable message for any thrown value. */
export function getErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof ApiError) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
