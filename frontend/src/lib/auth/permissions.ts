import type { User } from "./types";

/**
 * Permission keys mirror backend/config/permissions.php: "<menu>.<action>".
 * Keep the two in sync when adding a menu.
 */
export type PermissionAction = "view" | "create" | "update" | "delete";

export function hasPermission(user: User | null | undefined, key: string | undefined): boolean {
  if (!key) return true;
  if (!user) return false;
  // A lecturer has the lecturer portal only, whatever else their role can read.
  if (user.is_lecturer && !key.startsWith("attendance.")) return false;
  return !!user.is_super || !!user.permissions?.includes(key);
}

export function hasAnyPermission(user: User | null | undefined, keys: string[]): boolean {
  return keys.some((key) => hasPermission(user, key));
}
