export type User = {
  id: number | string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  /** Holds a super role: every permission. The backend already expands `permissions` for these users. */
  is_super?: boolean;
  /** The campuses this user is limited to; empty = every campus. */
  campus_ids?: number[];
  /** The REG-AWP unit whose part of the work plan this user edits. */
  awp_units?: number[];
  roles?: { id: number; name: string }[];
  /**
   * Permission keys "<menu>.<action>" (e.g. "users.create") from the backend. The UI uses them to
   * hide menus and block routes; the backend enforces the same keys on every API call.
   */
  permissions?: string[];
  /** Signs in with a lecturer ID (the email is a made-up one). */
  is_lecturer?: boolean;
};

export type LoginCredentials = {
  password: string;
  remember?: boolean;
} & ({ email: string; code?: undefined } | { /** Lecturer ID. */ code: string; email?: undefined });

export type PasswordChange = { current_password: string; password: string; password_confirmation: string };

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

/** Why the user ended up signed out — shown as a notice on the login page. */
export type SignedOutReason = "expired";
