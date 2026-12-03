import { api } from "@/lib/api";

export type RoleSummary = { id: number; name: string };

export type AdminUser = {
  id: number;
  name: string;
  email: string;
  is_active: boolean;
  is_super: boolean;
  last_login_at: string | null;
  created_at: string | null;
  roles: RoleSummary[];
  /** Campuses the user is limited to. Empty = every campus. */
  campus_ids: number[];
  campuses: { id: number; name_en: string; name_kh: string | null }[];
};

export type Role = {
  id: number;
  name: string;
  description: string | null;
  is_super: boolean;
  users_count?: number;
  permissions: string[];
};

export type PermissionMenu = { key: string; label: string; group: string; actions: string[] };
export type PermissionCatalog = { menus: PermissionMenu[]; action_labels: Record<string, string> };

type Paginated<T> = {
  data: T[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export type UserInput = {
  name: string;
  email: string;
  password?: string;
  is_active: boolean;
  role_ids: number[];
  campus_ids: number[];
};

export type RoleInput = { name: string; description: string; permissions: string[] };

export const adminApi = {
  listUsers: (query: { search: string; page: number; per_page: number }, signal?: AbortSignal) =>
    api.get<Paginated<AdminUser>>("/admin/users", { query, signal }),
  createUser: (input: UserInput) => api.post<{ data: AdminUser }>("/admin/users", input),
  updateUser: (id: number, input: UserInput) => api.put<{ data: AdminUser }>(`/admin/users/${id}`, input),
  deleteUser: (id: number) => api.delete(`/admin/users/${id}`),

  listRoles: (signal?: AbortSignal) => api.get<{ data: Role[] }>("/admin/roles", { signal }).then((r) => r.data),
  permissionCatalog: (signal?: AbortSignal) => api.get<PermissionCatalog>("/admin/permissions", { signal }),
  createRole: (input: RoleInput) => api.post<{ data: Role }>("/admin/roles", input),
  updateRole: (id: number, input: RoleInput) => api.put<{ data: Role }>(`/admin/roles/${id}`, input),
  deleteRole: (id: number) => api.delete(`/admin/roles/${id}`),
};
