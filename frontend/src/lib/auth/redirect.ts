import { authConfig } from "@/config/app";
import type { SignedOutReason, User } from "./types";

/**
 * Only allow same-origin relative paths as post-login destinations. Prevents open redirects such as
 * `/login?next=https://evil.example` or protocol-relative `//evil.example`.
 */
export function safeRedirectPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return authConfig.routes.home;
  }
  if ([authConfig.routes.login, authConfig.routes.lecturerLogin].includes(value.split("?")[0] as "/login")) {
    return authConfig.routes.home;
  }
  return value;
}

/** The two sign-in pages: /lecturer and /login (office staff). Students only scan the QR code. */
export type SignInRole = "lecturer" | "staff";

/** What a lecturer account can open; everything else in the app is for the office. */
const LECTURER_PAGES = /^\/attendance(\/(classes|sessions)\/[^/]+)?\/?(\?.*)?$/;

/** First page after sign-in: each role lands on its own, whatever address was asked for before. */
export function landingPath(user: Pick<User, "is_lecturer">, next: string | null | undefined): string {
  if (!user.is_lecturer) return safeRedirectPath(next);
  return next && LECTURER_PAGES.test(next) ? next : "/attendance";
}

// Which page signed in last on this device, so a lecturer whose session ended returns to the lecturer page.
const ROLE_KEY = "sign-in-role";

/** Set in this tab once the academic calendar reminder was closed. */
export const CALENDAR_SEEN_KEY = "calendar-reminder-seen";

export function rememberSignIn(user: Pick<User, "is_lecturer">) {
  try {
    sessionStorage.removeItem(CALENDAR_SEEN_KEY); // every new sign-in reminds again
    localStorage.setItem(ROLE_KEY, user.is_lecturer ? "lecturer" : "staff");
  } catch {
    /* private mode: they pick the tab themselves */
  }
}

/** The sign-in page of whoever used this device last. */
export function signInPage(): string {
  try {
    return localStorage.getItem(ROLE_KEY) === "lecturer" ? authConfig.routes.lecturerLogin : authConfig.routes.login;
  } catch {
    return authConfig.routes.login;
  }
}

export function buildLoginUrl(next?: string, reason?: SignedOutReason): string {
  const params = new URLSearchParams();
  if (next && next !== authConfig.routes.home) params.set("next", next);
  if (reason) params.set("reason", reason);
  const query = params.toString();
  return query ? `${signInPage()}?${query}` : signInPage();
}
