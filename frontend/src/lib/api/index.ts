import { appConfig } from "@/config/app";
import { apiRequest, type RequestOptions } from "./client";

export { api, apiRequest, ensureCsrfCookie, setUnauthorizedHandler } from "./client";
export type { RequestOptions } from "./client";
export { ApiError, getErrorMessage, isAbortError } from "./errors";
export type { ValidationErrors } from "./errors";

/** Kept for compatibility with the original `@/lib/api` module. */
export const API_URL = appConfig.apiUrl;
export const apiFetch = <T>(path: string, options?: RequestOptions) => apiRequest<T>(path, options);
