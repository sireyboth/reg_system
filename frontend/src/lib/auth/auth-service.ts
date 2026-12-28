import { authConfig } from "@/config/app";
import { api, ensureCsrfCookie } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { LoginCredentials, PasswordChange, User } from "./types";

/**
 * Transport for authentication. Swapping auth strategy (Sanctum cookies today, something else later)
 * only changes this file; AuthProvider and the UI depend on these functions.
 */
export type AuthService = {
  getCurrentUser: (signal?: AbortSignal) => Promise<User | null>;
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (input: PasswordChange) => Promise<void>;
};

const sanctumAuthService: AuthService = {
  async getCurrentUser(signal) {
    try {
      return await api.get<User>(authConfig.endpoints.currentUser, { signal, skipAuthRedirect: true });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthenticated) return null;
      throw error;
    }
  },

  async login(credentials) {
    // Always refresh the CSRF token before login: Laravel regenerates the session on sign-in.
    await ensureCsrfCookie(true);
    await api.post(credentials.code !== undefined ? authConfig.endpoints.lecturerLogin : authConfig.endpoints.login, credentials, { base: "backend", skipAuthRedirect: true });
  },

  async logout() {
    await api.post(authConfig.endpoints.logout, undefined, { base: "backend", skipAuthRedirect: true });
  },

  async changePassword(input) {
    await api.put(authConfig.endpoints.password, input);
  },
};

/* -------------------------------------------------------------------------------------------------
 * Development-only mock. Lets the application shell be built and reviewed before the backend auth
 * endpoints exist. It stores a flag in sessionStorage — it is NOT authentication and is disabled in
 * production builds by `authConfig.mode`.
 * -----------------------------------------------------------------------------------------------*/
const MOCK_KEY = "reg.mock-session";
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const mockAuthService: AuthService = {
  async getCurrentUser() {
    await delay(250);
    try {
      const raw = sessionStorage.getItem(MOCK_KEY);
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null;
    }
  },
  async login({ email, code, password }) {
    await delay(700);
    email ??= code;
    if (!email || !password) {
      throw new ApiError("Please correct the highlighted fields.", {
        status: 422,
        errors: {
          ...(email ? {} : { email: ["The email field is required."] }),
          ...(password ? {} : { password: ["The password field is required."] }),
        },
      });
    }
    // Super user: the mock has no backend to ask for permissions, so every menu is shown.
    const user: User = { id: 1, name: "Development User", email, is_super: true, roles: [], permissions: [] };
    sessionStorage.setItem(MOCK_KEY, JSON.stringify(user));
  },
  async logout() {
    await delay(400);
    sessionStorage.removeItem(MOCK_KEY);
  },
  async changePassword() {
    await delay(400);
  },
};

export const authService: AuthService = authConfig.mode === "mock" ? mockAuthService : sanctumAuthService;
