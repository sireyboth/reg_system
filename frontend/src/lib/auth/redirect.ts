import { authConfig } from "@/config/app";
import type { SignedOutReason } from "./types";

/**
 * Only allow same-origin relative paths as post-login destinations. Prevents open redirects such as
 * `/login?next=https://evil.example` or protocol-relative `//evil.example`.
 */
export function safeRedirectPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return authConfig.routes.home;
  }
  if (value === authConfig.routes.login || value.startsWith(`${authConfig.routes.login}?`)) {
    return authConfig.routes.home;
  }
  return value;
}

export function buildLoginUrl(next?: string, reason?: SignedOutReason): string {
  const params = new URLSearchParams();
  if (next && next !== authConfig.routes.home) params.set("next", next);
  if (reason) params.set("reason", reason);
  const query = params.toString();
  return query ? `${authConfig.routes.login}?${query}` : authConfig.routes.login;
}
