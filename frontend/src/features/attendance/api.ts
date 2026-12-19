import { publicLangHeaders } from "@/components/public/public-language";
import { api } from "@/lib/api";
import { downloadFile, type Paginated } from "@/features/students/api";

export type AttendanceStatus = "present" | "late" | "excused" | "unexcused";

/**
 * Same order, letters and words as backend config/attendance.php `statuses`, and the same colours
 * as the registrar's sheet: P green, L blue, E yellow, U red.
 */
export const STATUSES: { id: AttendanceStatus; letter: string; en: string; kh: string; className: string }[] = [
  { id: "present", letter: "P", en: "Present", kh: "វត្តមាន", className: "bg-success-soft text-success-soft-fg" },
  { id: "late", letter: "L", en: "Late", kh: "យឺត", className: "bg-info-soft text-info-soft-fg" },
  { id: "excused", letter: "E", en: "Excused", kh: "អវត្តមានមានច្បាប់", className: "bg-warning-soft text-warning-soft-fg" },
  { id: "unexcused", letter: "U", en: "Unexcused", kh: "អវត្តមានឥតច្បាប់", className: "bg-danger-soft text-danger-soft-fg" },
];

export const statusInfo = (id: AttendanceStatus | null | undefined) => STATUSES.find((s) => s.id === id);

export const WEEKDAYS = [
  { id: 1, short: "Mon" },
  { id: 2, short: "Tue" },
  { id: 3, short: "Wed" },
  { id: 4, short: "Thu" },
  { id: 5, short: "Fri" },
  { id: 6, short: "Sat" },
  { id: 7, short: "Sun" },
];

type Named = { id: number; label: string; name: string } | null;
export type Totals = Record<AttendanceStatus, number>;

/** U+E count alerts: 6 warning, 13 2nd supplementary exam, 16 retake the course (backend AbsenceRules). */
export type AbsenceAlert = { from: number; key: "warning" | "supplementary_exam" | "retake_course"; en: string; kh: string } | null;

export type AttendanceClass = {
  id: number;
  subject: string;
  campus: Named;
  batch: Named;
  shift: Named;
  major: Named;
  class_group: Named;
  lecturer: { id: number; code: string; name: string; name_kh: string | null } | null;
  academic_year_id: number | null;
  year_level: number;
  semester: number;
  room: string | null;
  weekdays: number[];
  start_time: string;
  end_time: string;
  late_after_minutes: number;
  periods_per_meeting: number;
  starts_on: string;
  ends_on: string;
  makeup_starts_on: string | null;
  makeup_ends_on: string | null;
  faculty: Named;
  students_count?: number;
  sessions_count?: number;
};

export type ClassStudent = {
    id: number;
    student_code: string;
    name_en: string | null;
    name_kh: string | null;
    gender: string | null;
    major: string | null;
    degree: string | null;
    class_group: string | null;
    added_by_hand: boolean;
    remark: string | null;
    removed_from_list: boolean;
    /** One list per session (same order as `sessions`), one mark per period. */
    marks: (AttendanceStatus | null)[][];
    totals: Totals;
    absences: number;
    alert: AbsenceAlert;
    /** Out of 10, from the periods held so far; null before the first meeting. */
    score: number | null;
};

export type ClassDetail = AttendanceClass & {
  periods_held: number;
  students: ClassStudent[];
  sessions: { id: number; date: string; week: number; starts_at: string; is_open: boolean; closed_at: string | null; totals: Totals }[];
};

export type SessionStudent = {
  student_id: number;
  student_code: string;
  name_en: string | null;
  name_kh: string | null;
  gender: string | null;
  status: AttendanceStatus | null;
  /** One mark per period (null = none yet). */
  marks: (AttendanceStatus | null)[];
  source: "scan" | "manual" | "closed" | null;
  scanned_at: string | null;
  distance_m: number | null;
  note: string | null;
  changed_by: string | null;
};

export type SessionDetail = {
  id: number;
  periods: number;
  date: string;
  starts_at: string;
  ends_at: string;
  late_at: string;
  is_open: boolean;
  opened_at: string | null;
  closed_at: string | null;
  class: AttendanceClass;
  totals: Totals & { not_scanned: number; students: number };
  students: SessionStudent[];
};

export type ClassInput = {
  campus_id: number | null;
  academic_year_id: number | null;
  batch_id: number | null;
  shift_id: number | null;
  major_id: number | null;
  class_group_id: number | null;
  year_level: number;
  semester: number;
  subject: string;
  lecturer_id: number | null;
  room: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  late_after_minutes: number;
  periods_per_meeting: number;
  starts_on: string;
  ends_on: string;
  makeup_starts_on: string | null;
  makeup_ends_on: string | null;
};

export type AttendanceSettings = {
  default_radius_m: number;
  campuses: { id: number; label: string; latitude: number | null; longitude: number | null; radius_m: number | null }[];
  lecturers: { id: number; code: string; name: string; name_kh: string | null; user_id: number | null }[];
  users: { id: number; label: string }[];
};

export type ClassFilters = { campus_id?: string; batch_id?: string; shift_id?: string; lecturer_id?: string; search?: string; page?: number; per_page?: number };

export const attendanceApi = {
  classes: (query: ClassFilters, signal?: AbortSignal) => api.get<Paginated<AttendanceClass>>("/attendance/classes", { query, signal }),
  class: (id: number, signal?: AbortSignal) => api.get<{ data: ClassDetail }>(`/attendance/classes/${id}`, { signal }).then((r) => r.data),
  createClass: (input: ClassInput) => api.post<{ data: ClassDetail }>("/attendance/classes", input).then((r) => r.data),
  updateClass: (id: number, input: ClassInput) => api.put<{ data: ClassDetail }>(`/attendance/classes/${id}`, input).then((r) => r.data),
  deleteClass: (id: number) => api.delete<null>(`/attendance/classes/${id}`),
  fill: (id: number) => api.post<{ added: number; data: ClassDetail }>(`/attendance/classes/${id}/fill`),
  addStudent: (id: number, student_code: string) => api.post<{ data: ClassDetail }>(`/attendance/classes/${id}/students`, { student_code }).then((r) => r.data),
  removeStudent: (id: number, studentId: number) => api.delete<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}`).then((r) => r.data),
  remark: (id: number, studentId: number, remark: string | null) =>
    api.put<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}/remark`, { remark: remark || null }).then((r) => r.data),
  /** The class sheet in the registrar's layout (.xlsx). Google Sheets opens it via File → Import. */
  export: (id: number) => downloadFile(`/attendance/classes/${id}/export`, {}, `attendance-${id}.xlsx`),

  openToday: (classId: number) => api.post<{ data: SessionDetail }>(`/attendance/classes/${classId}/sessions`).then((r) => r.data),
  session: (id: number, signal?: AbortSignal) => api.get<{ data: SessionDetail }>(`/attendance/sessions/${id}`, { signal }).then((r) => r.data),
  qr: (id: number, signal?: AbortSignal) => api.get<{ data: { url: string; expires_at: string; seconds: number } }>(`/attendance/sessions/${id}/qr`, { signal }).then((r) => r.data),
  close: (id: number) => api.post<{ data: SessionDetail }>(`/attendance/sessions/${id}/close`).then((r) => r.data),
  /** No period = every period of the meeting. */
  mark: (id: number, studentId: number, status: AttendanceStatus, period?: number | null, note?: string | null) =>
    api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/students/${studentId}`, { status, period: period ?? null, note: note || null }).then((r) => r.data),

  settings: (signal?: AbortSignal) => api.get<{ data: AttendanceSettings }>("/attendance/settings", { signal }).then((r) => r.data),
  saveCampus: (id: number, body: { latitude: number | null; longitude: number | null; radius_m: number | null }) =>
    api.put<{ data: AttendanceSettings }>(`/attendance/settings/campuses/${id}`, body).then((r) => r.data),
  linkLecturer: (id: number, user_id: number | null) => api.put<{ data: AttendanceSettings }>(`/attendance/settings/lecturers/${id}`, { user_id }).then((r) => r.data),
  device: (code: string) =>
    api.get<{ data: { student_code: string; device_label: string | null; linked_at: string; last_used_at: string | null } | null }>(`/attendance/devices/${encodeURIComponent(code)}`).then((r) => r.data),
  unlinkDevice: (code: string) => api.delete<null>(`/attendance/devices/${encodeURIComponent(code)}`),
};

// ---- Student side (public /attend page) ------------------------------------------------------

/** The phone's attendance token, kept on this phone only. It is what links the phone to the student ID. */
export const phoneToken = {
  key: "attendance-phone",
  load(): { token: string; student_code: string; name_en: string | null; name_kh: string | null } | null {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? "null");
    } catch {
      return null;
    }
  },
  save(value: { token: string; student_code: string; name_en: string | null; name_kh: string | null }) {
    localStorage.setItem(this.key, JSON.stringify(value));
  },
  clear() {
    localStorage.removeItem(this.key);
  },
};

export type ScanResult = {
  status: AttendanceStatus;
  already: boolean;
  scanned_at: string | null;
  student: { student_code: string; name_en: string | null; name_kh: string | null };
  class: { subject: string; room: string | null; lecturer: string | null; lecturer_kh: string | null; starts_at: string; late_at: string };
};

const publicOptions = (token?: string) =>
  ({ skipAuthRedirect: true, headers: { ...publicLangHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }) as const;

export const publicAttendanceApi = {
  signIn: (student_code: string, password: string, token?: string) =>
    api
      .post<{ data: { token: string; student_code: string; name_en: string | null; name_kh: string | null } }>("/public/attendance/sign-in", { student_code, password }, publicOptions(token))
      .then((r) => r.data),
  scan: (token: string, body: { session: string; token: string; latitude: number; longitude: number; accuracy: number }) =>
    api.post<{ data: ScanResult }>("/public/attendance/scan", body, publicOptions(token)).then((r) => r.data),
};
