"use client";

import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { authConfig } from "@/config/app";
import { setForbiddenHandler, setUnauthorizedHandler } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { authService } from "@/lib/auth/auth-service";
import { hasPermission } from "@/lib/auth/permissions";
import { buildLoginUrl, rememberSignIn } from "@/lib/auth/redirect";
import type { AuthStatus, LoginCredentials, SignedOutReason, User } from "@/lib/auth/types";

type AuthState = {
  status: AuthStatus;
  user: User | null;
  error: unknown;
  /** Set when the session ended without the user asking (expired / revoked). */
  signedOutReason: SignedOutReason | null;
};

type AuthContextValue = AuthState & {
  mode: typeof authConfig.mode;
  login: (credentials: LoginCredentials) => Promise<User>;
  /** Ends the session and opens the sign-in page: `to`, or the one this user signed in on. */
  logout: (to?: string) => Promise<void>;
  /** Re-check the session (used by the "Try again" action when the backend was unreachable). */
  refresh: () => void;
  /** UI check for a permission key such as "users.create". The backend enforces the same key. */
  can: (permission: string | undefined) => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Client-side session state. The browser never sees credentials or tokens: with Sanctum the session
 * lives in an HttpOnly cookie set by Laravel, and this provider only knows "who am I" from /api/user.
 *
 * Route protection in the UI (AuthGuard) is a UX layer. Real protection is the backend rejecting
 * unauthenticated/unauthorised API calls — every protected endpoint must use auth middleware and
 * policies on the server.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    status: "loading",
    user: null,
    error: null,
    signedOutReason: null,
  });
  const [checkToken, setCheckToken] = useState(0);

  // Session probe on load and on refresh().
  useEffect(() => {
    const controller = new AbortController();
    authService
      .getCurrentUser(controller.signal)
      .then((user) => {
        if (controller.signal.aborted) return;
        setState((s) => ({
          ...s,
          status: user ? "authenticated" : "unauthenticated",
          user,
          error: null,
        }));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState((s) => ({ ...s, status: "error", user: null, error }));
      });
    return () => controller.abort();
  }, [checkToken]);

  // Any API call that returns 401/419 means the session is gone: drop the user and let the guard
  // redirect to /login with a "session expired" notice.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setState((s) =>
        s.status === "authenticated"
          ? { status: "unauthenticated", user: null, error: null, signedOutReason: "expired" }
          : s,
      );
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // A 403 usually means an administrator changed this user's roles. Re-read the user quietly so
  // the sidebar and the route guard reflect the new permissions without a page reload.
  useEffect(() => {
    let inFlight = false;
    setForbiddenHandler(() => {
      if (inFlight) return;
      inFlight = true;
      authService
        .getCurrentUser()
        .then((user) => {
          if (user) setState((s) => (s.status === "authenticated" ? { ...s, user } : s));
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    });
    return () => setForbiddenHandler(null);
  }, []);

  const login = useCallback(async (credentials: LoginCredentials) => {
    await authService.login(credentials);
    const user = await authService.getCurrentUser();
    if (!user) {
      throw new Error("Signed in, but the session could not be established. Check the backend session/cookie configuration.");
    }
    rememberSignIn(user);
    setState({ status: "authenticated", user, error: null, signedOutReason: null });
    return user;
  }, []);

  const logout = useCallback(async (to?: string) => {
    try {
      await authService.logout();
    } catch (error) {
      // 401: the session had already ended, so the user is logged out anyway. Anything else means the
      // server still has the session: going to /login would only bounce back to the dashboard, so the
      // dialog shows the error instead and the user can try again.
      if (!(error instanceof ApiError && error.isUnauthenticated)) throw error;
    }
    // A full page load clears every piece of client state, including pages preserved by
    // Next.js' <Activity> route cache, so the next user cannot see the previous user's data.
    window.location.assign(to ?? buildLoginUrl(undefined, "logged-out"));
  }, []);

  const refresh = useCallback(() => {
    setState((s) => ({ ...s, status: "loading", error: null }));
    setCheckToken((t) => t + 1);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      mode: authConfig.mode,
      login,
      logout,
      refresh,
      can: (permission) => hasPermission(state.user, permission),
    }),
    [state, login, logout, refresh],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>.");
  return ctx;
}
