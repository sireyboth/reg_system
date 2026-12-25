/**
 * Central runtime configuration. Only `NEXT_PUBLIC_*` variables are readable in the browser, and
 * they are inlined at build time, so never put secrets in them.
 */
const trimSlash = (value: string) => value.replace(/\/+$/, "");

const apiUrl = trimSlash(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api");

export const appConfig = {
  name: "Reg System",
  shortName: "Reg",
  description: "Registration management system",

  /** Laravel API base, e.g. http://localhost:8000/api */
  apiUrl,
  /** Laravel app origin, used for Sanctum's /sanctum/csrf-cookie and the session login/logout routes. */
  backendUrl: trimSlash(process.env.NEXT_PUBLIC_BACKEND_URL ?? apiUrl.replace(/\/api$/, "")),

  /** Abort API requests that take longer than this. */
  requestTimeoutMs: 20_000,
} as const;

/**
 * `sanctum`: real cookie-based session auth against the Laravel backend.
 * `mock`:    development-only stand-in so the shell can be built before the backend auth endpoints
 *            exist. It is forced off in production builds and provides NO security.
 */
export type AuthMode = "sanctum" | "mock";

export const authConfig = {
  mode: (process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_AUTH_MODE === "mock"
    ? "mock"
    : "sanctum") as AuthMode,
  endpoints: {
    csrfCookie: "/sanctum/csrf-cookie", // backendUrl
    login: "/login", // backendUrl
    lecturerLogin: "/lecturer/login", // backendUrl
    logout: "/logout", // backendUrl
    currentUser: "/user", // apiUrl
    password: "/user/password", // apiUrl
  },
  routes: {
    login: "/login",
    lecturerLogin: "/lecturer",
    studentLogin: "/student",
    home: "/",
  },
} as const;
