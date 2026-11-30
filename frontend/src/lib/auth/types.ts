export type User = {
  id: number | string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  /** Holds a super role: every permission. The backend already expands `permissions` for these users. */
  is_super?: boolean;
  roles?: { id: number; name: string }[];
  /**
   * Permission keys "<menu>.<action>" (e.g. "users.create") from the backend. The UI uses them to
   * hide menus and block routes; the backend enforces the same keys on every API call.
   */
  permissions?: string[];
};

export type LoginCredentials = {
  email: string;
  password: string;
  remember?: boolean;
};

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

/** Why the user ended up signed out — shown as a notice on the login page. */
export type SignedOutReason = "expired" | "logged-out";
