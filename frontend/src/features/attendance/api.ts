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

/** U+E count alerts: 6 warning, 10 2nd warning, 13 2nd supplementary exam, 16 retake the course (backend AbsenceRules). */
export type AbsenceAlert = { from: number; key: "warning" | "second_warning" | "supplementary_exam" | "retake_course"; en: string; kh: string } | null;

export type AttendanceClass = {
  id: number;
  subject: string;
  campus: Named;
  batch: Named;
  shift: Named;
  /** The one major of the class; null when it has several (see major_ids) or every major. */
  major: Named;
  major_ids: number[];
  /** Note from the office, shown to the lecturer. */
  admin_note: string | null;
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
  /** Only on the class list: today's session, null when it was not opened yet. */
  today_session?: { id: number; is_open: boolean } | null;
};

export type AttendanceSummary = {
  /** Today in Phnom Penh. */
  date: string;
  classes: number;
  students: number;
  /** Classes that meet today. */
  today: number;
  open_today: number;
  /** Sessions of earlier days nobody closed. */
  open_earlier: number;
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
    /** Attendance counts from this day. */
    joined_on: string | null;
    admin_note: string | null;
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
  /** Students who moved shift, major… or stopped; their marks are kept. */
  left: { id: number; student_code: string; name_en: string | null; name_kh: string | null; left_on: string }[];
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
  admin_note: string | null;
  note: string | null;
  changed_by: string | null;
};

export type SessionDetail = {
  id: number;
  periods: number;
  /** The session of the day running now (1, 2 …); 1 once the day is closed. */
  period: number;
  date: string;
  starts_at: string;
  ends_at: string;
  /** Null until the QR code of this session was shown. */
  late_at: string | null;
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
  major_ids: number[];
  admin_note: string | null;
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
  /** Usual class time per shift code: [start, end]. */
  shift_times: Record<string, [string, string]>;
  /** own_account: signs in with the lecturer ID, so there is no staff user to link. */
  lecturers: { id: number; code: string; name: string; name_kh: string | null; user_id: number | null; own_account: boolean }[];
  users: { id: number; label: string }[];
};

export type ScheduleInput = { weekdays: number[]; start_time: string; end_time: string; room: string };

export type GradeField = "attendance" | "homework_1" | "homework_2" | "homework_3" | "assignment" | "midterm" | "final";

/** Scores of one student in one class. Everything after the typed parts is worked out by the server. */
export type GradeResult = {
  /** From the marks; null before the first one. */
  attendance_counted: number | null;
  /** Typed by the lecturer instead of the counted one. */
  attendance_typed: number | null;
  attendance: number | null;
  homework_1: number | null;
  homework_2: number | null;
  homework_3: number | null;
  homework: number | null;
  assignment: number | null;
  midterm: number | null;
  final: number | null;
  total: number;
  letter: string;
  grade_point: number;
  passed: boolean;
  remark: string | null;
  alert: AbsenceAlert;
};

export type GradeStudent = GradeResult & { id: number; student_code: string; name_en: string | null; name_kh: string | null; gender: string | null; major: string | null; degree: string };
export type GradeSheet = { max: Record<"attendance" | "homework" | "assignment" | "midterm" | "final", number>; students: GradeStudent[] };

export type Term = { year_level: number; semester: number };
export type ReportCardData = Term & {
  student: { id: number; student_code: string; name_en: string | null; name_kh: string | null; major: string | null; faculty: string | null; batch: string | null };
  academic_year: string | null;
  room: string | null;
  time: string;
  date: string;
  subjects: (GradeResult & {
    class_id: number;
    subject: string;
    lecturer: string | null;
    totals: Totals;
    attendance_remark: string | null;
    /** Today's letters ("P P"), "-" = no mark yet, null = no class today. */
    today: string | null;
  })[];
};

export type AccountStatus = "none" | "staff" | "locked" | "disabled" | "first_password" | "ready";
export type LecturerRow = {
  id: number;
  code: string | null;
  name: string;
  name_kh: string | null;
  phone: string | null;
  classes: number;
  account: AccountStatus;
  last_login_at: string | null;
};
export type LecturerImportReport = {
  dry_run: boolean;
  fatal: string | null;
  total_rows: number;
  lecturers_created: number;
  lecturers_updated: number;
  accounts_created: number;
  classes_created: number;
  classes_updated: number;
  problems: { row: number; message: string }[];
};

export type ClassFilters = { campus_id?: string; batch_id?: string; shift_id?: string; lecturer_id?: string; today?: 1; search?: string; page?: number; per_page?: number };

export const attendanceApi = {
  summary: (signal?: AbortSignal) => api.get<{ data: AttendanceSummary }>("/attendance/summary", { signal }).then((r) => r.data),
  classes: (query: ClassFilters, signal?: AbortSignal) => api.get<Paginated<AttendanceClass>>("/attendance/classes", { query, signal }),
  class: (id: number, signal?: AbortSignal) => api.get<{ data: ClassDetail }>(`/attendance/classes/${id}`, { signal }).then((r) => r.data),
  createClass: (input: ClassInput) => api.post<{ data: ClassDetail }>("/attendance/classes", input).then((r) => r.data),
  updateClass: (id: number, input: ClassInput) => api.put<{ data: ClassDetail }>(`/attendance/classes/${id}`, input).then((r) => r.data),
  deleteClass: (id: number) => api.delete<null>(`/attendance/classes/${id}`),
  fill: (id: number) => api.post<{ added: number; removed: number; data: ClassDetail }>(`/attendance/classes/${id}/fill`),
  addStudent: (id: number, student_code: string) => api.post<{ data: ClassDetail }>(`/attendance/classes/${id}/students`, { student_code }).then((r) => r.data),
  removeStudent: (id: number, studentId: number) => api.delete<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}`).then((r) => r.data),
  remark: (id: number, studentId: number, remark: string | null) =>
    api.put<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}/remark`, { remark: remark || null }).then((r) => r.data),
  studentNote: (id: number, studentId: number, admin_note: string | null) =>
    api.put<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}/note`, { admin_note: admin_note || null }).then((r) => r.data),
  schedule: (id: number, input: ScheduleInput) => api.put<{ data: ClassDetail }>(`/attendance/classes/${id}/schedule`, input).then((r) => r.data),

  grades: (id: number, signal?: AbortSignal) => api.get<{ data: GradeSheet }>(`/attendance/classes/${id}/grades`, { signal }).then((r) => r.data),
  saveGrade: (id: number, studentId: number, scores: Partial<Record<GradeField, number | null>> & { remark?: string | null }) =>
    api.put<{ data: GradeResult & { id: number } }>(`/attendance/classes/${id}/grades/${studentId}`, scores).then((r) => r.data),
  exportGrades: (id: number) => downloadFile(`/attendance/classes/${id}/grades/export`, {}, `e-grade-${id}.xlsx`),
  reportCards: (query: { student_code?: string; class_id?: number; year_level?: number; semester?: number }) =>
    api.get<{ data: ReportCardData[]; terms: Term[] }>("/attendance/report-cards", { query }),

  lecturers: (query: { search?: string; locked?: 1; page?: number; per_page?: number }, signal?: AbortSignal) =>
    api.get<Paginated<LecturerRow> & { locked: number }>("/attendance/lecturers", { query, signal }),
  resetPassword: (id: number, password: string | null) => api.post<{ message: string }>(`/attendance/lecturers/${id}/reset-password`, { password }),
  lecturerTemplate: () => downloadFile("/attendance/lecturers/template", {}, "lecturer-list-template.xlsx"),
  importLecturers: (input: { file: File; starts_on: string; ends_on: string; academic_year_id: number | null }, dryRun: boolean) => {
    const body = new FormData();
    body.append("file", input.file);
    body.append("starts_on", input.starts_on);
    body.append("ends_on", input.ends_on);
    if (input.academic_year_id) body.append("academic_year_id", String(input.academic_year_id));
    body.append("dry_run", dryRun ? "1" : "0");
    return api.post<LecturerImportReport>("/attendance/lecturers/import", body, { timeoutMs: 5 * 60_000 });
  },

  /** The class sheet in the registrar's layout (.xlsx). Google Sheets opens it via File → Import. */
  export: (id: number) => downloadFile(`/attendance/classes/${id}/export`, {}, `attendance-${id}.xlsx`),

  openToday: (classId: number) => api.post<{ data: SessionDetail }>(`/attendance/classes/${classId}/sessions`).then((r) => r.data),
  session: (id: number, signal?: AbortSignal) => api.get<{ data: SessionDetail }>(`/attendance/sessions/${id}`, { signal }).then((r) => r.data),
  qr: (id: number, signal?: AbortSignal) => api.get<{ data: { url: string; expires_at: string; seconds: number; period: number; late_at: string | null; next_at: string | null } }>(`/attendance/sessions/${id}/qr`, { signal }).then((r) => r.data),
  /** A class day whose QR code was forgotten. */
  addByHand: (classId: number, date: string) => api.post<{ data: SessionDetail }>(`/attendance/classes/${classId}/sessions/by-hand`, { date }).then((r) => r.data),
  /** The same mark for every student who has none yet (no period = every session of the day). */
  markRest: (id: number, status: AttendanceStatus, period?: number | null) =>
    api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/rest`, { status, period: period ?? null }).then((r) => r.data),
  close: (id: number) => api.post<{ data: SessionDetail }>(`/attendance/sessions/${id}/close`).then((r) => r.data),
  /** No period = every period of the meeting. */
  mark: (id: number, studentId: number, status: AttendanceStatus, period?: number | null, note?: string | null) =>
    api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/students/${studentId}`, { status, period: period ?? null, note: note || null }).then((r) => r.data),

  settings: (signal?: AbortSignal) => api.get<{ data: AttendanceSettings }>("/attendance/settings", { signal }).then((r) => r.data),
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
  /** Which session of the day this scan was for. */
  period: number;
  periods: number;
  /** The student's marks in this class so far, and the alert they have reached. */
  totals: Totals;
  absences: number;
  alert: AbsenceAlert;
  scanned_at: string | null;
  student: { student_code: string; name_en: string | null; name_kh: string | null };
  class: { subject: string; room: string | null; lecturer: string | null; lecturer_kh: string | null; late_at: string | null; next_at: string | null };
};

const publicOptions = (token?: string) =>
  ({ skipAuthRedirect: true, headers: { ...publicLangHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }) as const;

export const publicAttendanceApi = {
  signIn: (student_code: string, password: string, token?: string) =>
    api
      .post<{ data: { token: string; student_code: string; name_en: string | null; name_kh: string | null } }>("/public/attendance/sign-in", { student_code, password }, publicOptions(token))
      .then((r) => r.data),
  scan: (token: string, body: { session: string; token: string }) =>
    api.post<{ data: ScanResult }>("/public/attendance/scan", body, publicOptions(token)).then((r) => r.data),
  report: (token: string, signal?: AbortSignal) => api.get<{ data: ReportCardData; downloads_left: number }>("/public/attendance/report", { ...publicOptions(token), signal }),
  /** Counts as one of the 3 downloads of the semester. */
  downloadReport: (token: string) => api.post<{ data: ReportCardData; downloads_left: number }>("/public/attendance/report/download", undefined, publicOptions(token)),
};
