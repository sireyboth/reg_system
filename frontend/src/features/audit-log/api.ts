import { downloadFile } from "@/features/students/api";
import { api } from "@/lib/api";

export type AuditArea = "students" | "exams" | "attendance" | "setup" | "users" | "student-home" | "sign-ins";

export type AuditEvent =
  | "created"
  | "updated"
  | "deleted"
  | "restored"
  | "login"
  | "login_failed"
  | "logout"
  | "imported"
  | "exported"
  | "pruned";

export type AuditEntry = {
  id: number;
  event: AuditEvent;
  record_type: string;
  record_id: number;
  area: AuditArea | null;
  /** The record the line is filed under (a student, an exam period, a user...). */
  subject: {
    type: "student" | "exam_period" | "user" | "role" | "other";
    id: number;
    label: string;
    /** Student ID, for student lines. */
    code: string | null;
    /** False once the record was permanently deleted: nothing to link to. */
    exists: boolean;
    /** True when the changed row is this record itself; false for one of its related rows (a semester...). */
    is_record: boolean;
  };
  old: Record<string, unknown> | null;
  new: Record<string, unknown> | null;
  /** For a semester line: which year and semester it is. Null when that semester no longer exists. */
  term: { year_level: number; semester: number } | null;
  /** For a new or restored student: the major, batch, campus and shift they were registered in. */
  placement: Record<string, unknown> | null;
  /** Null = no signed-in user (an artisan command, a student on a public page, a failed sign-in). */
  causer: { id: number | null; name: string; deleted: boolean } | null;
  ip_address: string | null;
  created_at: string;
};

/** The tabs: one kind of student change each. */
export type AuditCategory = "enrollment" | "shift" | "major" | "batch" | "campus" | "status" | "scholarship" | "deleted";

export type AuditFilters = {
  category: AuditCategory | "";
  search: string;
  user_id: string;
  area: string;
  event: string;
  /** ISO instants (start of the first day, start of the day after the last). */
  from: string;
  to: string;
  page: number;
};

export type AuditSummary = {
  stats: { day_total: number; day_users: number; week_total: number; week_deleted: number; week_failed_logins: number };
  users: { id: number; name: string }[];
};

type Paginated<T> = {
  data: T[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

/** Drops empty filters so the URL the API sees stays short. */
const clean = (filters: AuditFilters) =>
  Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== "" && v !== null && v !== undefined));

export const auditLogApi = {
  list: (filters: AuditFilters, signal?: AbortSignal) =>
    api.get<Paginated<AuditEntry>>("/admin/audit-logs", { query: { ...clean(filters), per_page: 30 }, signal }),
  /** Downloads the open tab as .xlsx, every page of it, with the same search and filters as on screen. */
  export: (filters: AuditFilters) => downloadFile("/admin/audit-logs/export", { ...clean(filters), page: undefined }, "audit-log.xlsx"),
  summary: (signal?: AbortSignal) => api.get<AuditSummary>("/admin/audit-logs/summary", { signal }),
};
