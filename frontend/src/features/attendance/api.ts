import { publicLangHeaders } from "@/components/public/public-language";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api/errors";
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

/** A class held on another date than its schedule (backend config/attendance.php `day_kinds`). */
export type DayKind = "makeup" | "substitute" | "time_change";
export const DAY_KINDS: Record<DayKind, { en: string; kh: string }> = {
  makeup: { en: "Make-up", kh: "រៀនសង" },
  time_change: { en: "Changed time", kh: "ប្ដូរម៉ោង" },
  substitute: { en: "Substitute", kh: "បង្រៀនជំនួស" },
};
export type DayInput = { kind: DayKind | null; kind_note: string | null };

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
  disabled: boolean;
  subject: string;
  campus: Named;
  batch: Named;
  shift: Named;
  /** The one major of the class; null when it has several (see major_ids) or every major. */
  major: Named;
  major_ids: number[];
  /** Set up by its own lecturer, who may then edit all of it. */
  /** Note from the office, shown to the lecturer. */
  admin_note: string | null;
  /** true: the list follows the main student list; false: the office picks every student. */
  auto_fill: boolean;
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
  /** Only on the list of deleted classes. deleted_by: null when that account is gone. */
  deleted_at?: string;
  deleted_by?: string | null;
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
    /** Current semester is Unpaid: listed, but cannot scan, and the lecturer cannot change anything. */
    see_office: boolean;
    /** The office only. */
    parent_telegram?: string | null;
    /** Office only: "session id-period" of each scan refused because the student is Unpaid (the red P). */
    blocked?: string[];
    /** Attendance counts from this day. */
    joined_on: string | null;
    admin_note: string | null;
    remark: string | null;
    removed_from_list: boolean;
    /** Came from another campus this semester. A lecturer gets the old attendance of their own subject only. */
    moved_from: { campus: string | null; moved_on: string; attendance: BeforeTransfer[] } | null;
    /** One list per session (same order as `sessions`), one mark per period. */
    marks: (AttendanceStatus | null)[][];
    totals: Totals;
    /** E + U, with those of the same subject at the old campus (`absences_before`) after a campus transfer. */
    absences: number;
    absences_before: number;
    alert: AbsenceAlert;
    /** Out of 10, from the periods held so far; null before the first meeting. */
    score: number | null;
};

export type ClassDetail = AttendanceClass & {
  /** Days the office let the lecturer mark by hand. */
  unlocks: { date: string; reason: string }[];
  periods_held: number;
  /** The most sessions the list holds in a semester, make-up and substitute days included. */
  sessions_max: number;
  students: ClassStudent[];
  /** Students who moved shift, major… or stopped; their marks are kept. */
  left: { id: number; student_code: string; name_en: string | null; name_kh: string | null; left_on: string }[];
  sessions: { id: number; date: string; kind: DayKind | null; kind_note: string | null; week: number; starts_at: string; is_open: boolean; closed_at: string | null; totals: Totals }[];
};

export type SessionStudent = {
  student_id: number;
  student_code: string;
  name_en: string | null;
  name_kh: string | null;
  gender: string | null;
  major: string | null;
  status: AttendanceStatus | null;
  see_office: boolean;
  /** Why the running session refused their scan. */
  block: "other_phone" | "other_id" | null;
  /** Sessions checked in from another student's phone, after an unlock. */
  other_phone_periods: number[];
  /** Office only: periods this Unpaid student tried to scan. */
  blocked?: number[];
  /** One mark per period (null = none yet). */
  marks: (AttendanceStatus | null)[];
  /** Sessions scanned from a browser this student ID never used before. */
  new_browser: number[];
  /** Allowed to scan once more, and has not done it yet. */
  can_rescan: boolean;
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
  /** Sessions whose QR code was shown: closing gives U to students without a mark in these only. */
  started: number[];
  date: string;
  kind: DayKind | null;
  kind_note: string | null;
  starts_at: string;
  ends_at: string;
  /** Null until the QR code of this session was shown. */
  late_at: string | null;
  is_open: boolean;
  /** A lecturer may not change the marks: no QR code was shown that day and the office has not unlocked it. */
  locked: boolean;
  manual_reason: string | null;
  opened_at: string | null;
  closed_at: string | null;
  class: AttendanceClass;
  totals: Totals & { not_scanned: number; students: number };
  students: SessionStudent[];
};

/** Another class at the same time with the same lecturer or in the same room; "same": the office already set this class up. */
export type Clash = { type: "lecturer" | "room" | "same"; class_id: number; message: string };
export type TimetableClass = AttendanceClass & { clashes: Clash[] };

/** The clashes of a refused save; the office may send it again with allow_clash. */
export function clashesOf(error: unknown): Clash[] {
  return error instanceof ApiError && error.status === 409 ? ((error.data as { clashes?: Clash[] } | null)?.clashes ?? []) : [];
}

/** A student of the main list, to pick for a class. */
export type Candidate = {
  id: number;
  student_code: string;
  name_en: string | null;
  name_kh: string | null;
  gender: string | null;
  major: string | null;
  batch: string | null;
  shift: string | null;
  campus: string | null;
  year_level: number | null;
  semester: number | null;
  /** Already on the class list. */
  listed: boolean;
};
export type CandidateFilters = { search?: string; campus_id?: string; batch_id?: string; shift_id?: string; major_id?: string; year_level?: string; semester?: string; active?: 1; page?: number; per_page?: number };

export type ClassInput = {
  /** A lecturer's choice when the batch has two intakes (the office's choice is in the dates it sends). */
  calendar_intake?: number;
  campus_id: number | null;
  academic_year_id: number | null;
  batch_id: number | null;
  shift_id: number | null;
  major_ids: number[];
  admin_note: string | null;
  auto_fill: boolean;
  /** Save although the lecturer or the room is busy at that time. */
  allow_clash?: boolean;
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

/** The dates of a semester. */
export type TermDates = { starts_on: string; ends_on: string; makeup_starts_on: string | null; makeup_ends_on: string | null };
/** One line of the office's academic calendar. year_level 0 = every year. classes_count: classes that use its dates. */
export type CalendarTerm = TermGroup & { classes_count: number };
/** Whose dates these are. batch_id 0 = typed for every batch; otherwise from the calendar, for one batch. */
export type TermGroup = TermDates & { id: number; academic_year_id: number; academic_year: string | null; batch_id: number; study: "" | "weekday" | "weekend"; intake: number; semester: number; year_level: number };

export type ScheduleInput = { weekdays: number[]; start_time: string; end_time: string; room: string };

export type GradeField = "attendance" | "homework_1" | "homework_2" | "homework_3" | "assignment" | "midterm" | "final";

/** Scores of one student in one class. Everything after the typed parts is worked out by the server. */
export type GradeResult = {
  /** Out of 10, from the marks; null before the first one. */
  attendance_score: number | null;
  /** P + L + 0.5 E - U - 1 for every 3 L, and the sessions it is out of (30 in a full semester). */
  attendance_points: number;
  attendance_sessions: number;
  /** The same, as the marks attendance gives in this class. */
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
  /** E + U that the alert goes by, with `absences_before` from the same subject at the old campus. */
  absences: number;
  absences_before: number;
  alert: AbsenceAlert;
};

export type GradeStudent = GradeResult & { see_office?: boolean; id: number; student_code: string; name_en: string | null; name_kh: string | null; gender: string | null; major: string | null; degree: string };
/** The most each part gives, 100 together. A lecturer may change it for their class. */
export type GradeMax = Record<"attendance" | "homework" | "assignment" | "midterm" | "final", number>;
/** sample: made-up students that show what a filled E-Grade looks like. */
export type GradeSheet = { max: GradeMax; standard_max: GradeMax; students: GradeStudent[]; sample: GradeStudent[] };

export type Term = { year_level: number; semester: number };
/** One message to a parent, as recorded when the office confirmed it. */
export type ParentSend = { id: number; kind: "report" | "attendance"; year_level: number; semester: number; subject: string | null; sent_to: string; sent_by: string | null; sent_at: string };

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
    max: GradeMax;
    totals: Totals;
    attendance_remark: string | null;
    /** Make-up and substitute days the student has a mark for. */
    changed_days: { date: string; kind: DayKind }[];
    /** Today's letters ("P P"), "-" = no mark yet, null = no class today. */
    today: string | null;
  })[];
  /** Classes of the old campus the student left by a campus transfer this semester. Only the absences of the same subject are added to `subjects`. */
  before_transfer: BeforeTransfer[];
};

export type BeforeTransfer = { class_id: number; subject: string; campus: { name_en: string; name_kh: string | null } | null; left_on: string; totals: Totals; absences: number; /** Same subject as a class at the new campus: these absences are added there. */ counted: boolean };

/** What the student's page gets: the card, and the registrar's numbers the page explains (backend config/attendance.php). */
export type StudentReport = { data: ReportCardData; downloads_left: number; sessions_total: number; absence_rules: { from: number; key: NonNullable<AbsenceAlert>["key"] }[] };

export type AccountStatus = "none" | "staff" | "locked" | "disabled" | "first_password" | "ready";
export type LecturerRow = {
  id: number;
  code: string | null;
  name: string;
  name_kh: string | null;
  phone: string | null;
  is_active: boolean;
  classes: number;
  account: AccountStatus;
  last_login_at: string | null;
};
export type LecturerInput = { code: string; name_en: string; name_kh: string | null; phone: string | null; is_active: boolean };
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

/** What importing one lecturer's attendance file does (dry_run: would do). */
export type SheetImportReport = {
  /** skipped: not an attendance file, or a copy. refused: nothing of it can be imported, `reason` says why. */
  status: "ready" | "refused" | "skipped";
  reason: string | null;
  class: string | null;
  new_class: boolean;
  students: number;
  added: number;
  same: number;
  /** Marks that are different in the system. The system's stay. */
  kept: number;
  days: number;
  makeup: number;
  fixed: string[];
  problems: string[];
};

export const attendanceApi = {
  summary: (signal?: AbortSignal) => api.get<{ data: AttendanceSummary }>("/attendance/summary", { signal }).then((r) => r.data),
  classes: (query: ClassFilters, signal?: AbortSignal) => api.get<Paginated<AttendanceClass>>("/attendance/classes", { query, signal }),
  class: (id: number, signal?: AbortSignal) => api.get<{ data: ClassDetail }>(`/attendance/classes/${id}`, { signal }).then((r) => r.data),
  createClass: (input: ClassInput) => api.post<{ data: ClassDetail }>("/attendance/classes", input).then((r) => r.data),
  updateClass: (id: number, input: ClassInput) => api.put<{ data: ClassDetail }>(`/attendance/classes/${id}`, input).then((r) => r.data),
  setClassDisabled: (id: number, disabled: boolean) => api.put<{ message: string }>(`/attendance/classes/${id}/disabled`, { disabled }),
  deleteClass: (id: number) => api.delete<null>(`/attendance/classes/${id}`),
  deletedClasses: (query: ClassFilters, signal?: AbortSignal) => api.get<Paginated<AttendanceClass>>("/attendance/classes/deleted", { query, signal }),
  /** Refused with its clashes (409, see clashesOf) when the same class was made again, unless allow_clash. */
  restoreClass: (id: number, allow_clash: boolean) => api.put<{ message: string }>(`/attendance/classes/${id}/restore`, { allow_clash }),
  fill: (id: number) => api.post<{ added: number; removed: number; data: ClassDetail }>(`/attendance/classes/${id}/fill`),
  /** The office's timetable: every class whose term is not over. */
  timetable: (signal?: AbortSignal) => api.get<{ data: TimetableClass[] }>("/attendance/timetable", { signal }).then((r) => r.data),
  assignLecturer: (id: number, lecturer_id: number | null, allow_clash: boolean) =>
    api.put<{ data: ClassDetail }>(`/attendance/classes/${id}/lecturer`, { lecturer_id, allow_clash }).then((r) => r.data),
  candidates: (id: number, query: CandidateFilters, signal?: AbortSignal) => api.get<Paginated<Candidate>>(`/attendance/classes/${id}/candidates`, { query, signal }),
  addStudents: (id: number, student_ids: number[]) => api.post<{ added: number; data: ClassDetail }>(`/attendance/classes/${id}/students`, { student_ids }),
  removeStudent: (id: number, studentId: number) => api.delete<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}`).then((r) => r.data),
  remark: (id: number, studentId: number, remark: string | null) =>
    api.put<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}/remark`, { remark: remark || null }).then((r) => r.data),
  studentNote: (id: number, studentId: number, admin_note: string | null) =>
    api.put<{ data: ClassDetail }>(`/attendance/classes/${id}/students/${studentId}/note`, { admin_note: admin_note || null }).then((r) => r.data),
  unlock: (id: number, date: string, reason: string) => api.post<{ data: ClassDetail }>(`/attendance/classes/${id}/unlocks`, { date, reason }).then((r) => r.data),
  removeUnlock: (id: number, date: string) => api.delete<{ data: ClassDetail }>(`/attendance/classes/${id}/unlocks?date=${date}`).then((r) => r.data),

  grades: (id: number, signal?: AbortSignal) => api.get<{ data: GradeSheet }>(`/attendance/classes/${id}/grades`, { signal }).then((r) => r.data),
  saveGradeMax: (id: number, max: GradeMax) => api.put<{ data: GradeSheet }>(`/attendance/classes/${id}/grade-max`, max).then((r) => r.data),
  saveGrade: (id: number, studentId: number, scores: Partial<Record<GradeField, number | null>> & { remark?: string | null }) =>
    api.put<{ data: GradeResult & { id: number } }>(`/attendance/classes/${id}/grades/${studentId}`, scores).then((r) => r.data),
  reportCards: (query: { student_code?: string; class_id?: number; year_level?: number; semester?: number }) =>
    api.get<{ data: ReportCardData[]; terms: Term[]; parent_telegram?: string | null; sends?: ParentSend[]; parent_bot?: string | null }>("/attendance/report-cards", { query }),
  /** The office bot sends the PDF to the parent; the history line is written only when Telegram took it. */
  sendReportCard: (studentId: number, input: { parent_telegram: string; year_level: number; semester: number; file: File }) => {
    const form = new FormData();
    Object.entries(input).forEach(([key, value]) => form.append(key, value instanceof File ? value : String(value)));
    return api.post<{ data: ParentSend[] }>(`/attendance/report-cards/${studentId}/sends`, form).then((r) => r.data);
  },
  /** For a message the office sent itself: saves the Telegram and writes the history line. */
  sendToParent: (studentId: number, input: { parent_telegram: string; year_level: number; semester: number; attendance_class_id?: number }) =>
    api.post<{ data: ParentSend[] }>(`/attendance/report-cards/${studentId}/sends`, input).then((r) => r.data),

  lecturers: (query: { search?: string; locked?: 1; page?: number; per_page?: number }, signal?: AbortSignal) =>
    api.get<Paginated<LecturerRow> & { locked: number }>("/attendance/lecturers", { query, signal }),
  /** A new lecturer also gets a sign-in with the first password (123). */
  saveLecturer: (id: number | null, input: LecturerInput) =>
    id ? api.put<{ message: string }>(`/attendance/lecturers/${id}`, input) : api.post<{ message: string }>("/attendance/lecturers", input),
  deleteLecturer: (id: number) => api.delete<null>(`/attendance/lecturers/${id}`),
  resetPassword: (id: number, password: string | null) => api.post<{ message: string }>(`/attendance/lecturers/${id}/reset-password`, { password }),
  lecturerTemplate: () => downloadFile("/attendance/lecturers/template", {}, "lecturer-list-template.xlsx"),
  importLecturers: (input: { file: File; starts_on: string; ends_on: string; academic_year_id: number | null }, dryRun: boolean) => {
    const body = new FormData();
    body.append("file", input.file);
    // No dates: the server takes them from the academic calendar.
    if (input.starts_on) body.append("starts_on", input.starts_on);
    if (input.ends_on) body.append("ends_on", input.ends_on);
    if (input.academic_year_id) body.append("academic_year_id", String(input.academic_year_id));
    body.append("dry_run", dryRun ? "1" : "0");
    return api.post<LecturerImportReport>("/attendance/lecturers/import", body, { timeoutMs: 5 * 60_000 });
  },

  /** The class sheet in the registrar's layout (.xlsx). Google Sheets opens it via File → Import. */
  /** One Excel file: the attendance list and the E-Grade, a sheet each. */
  export: (id: number) => downloadFile(`/attendance/classes/${id}/export`, {}, `attendance-e-grade-${id}.xlsx`),

  /** One lecturer's own attendance file, as downloaded from Google Sheets. */
  importSheet: (file: File, dryRun: boolean) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", dryRun ? "1" : "0");
    return api.post<SheetImportReport>("/attendance/sheets/import", body, { timeoutMs: 2 * 60_000 });
  },

  /** On a day outside the schedule, `day` says whether it is a make-up or a substitute class. */
  openToday: (classId: number, day?: DayInput) => api.post<{ data: SessionDetail }>(`/attendance/classes/${classId}/sessions`, day).then((r) => r.data),
  session: (id: number, signal?: AbortSignal) => api.get<{ data: SessionDetail }>(`/attendance/sessions/${id}`, { signal }).then((r) => r.data),
  qr: (id: number, signal?: AbortSignal) => api.get<{ data: { url: string; expires_at: string; seconds: number; period: number; late_at: string | null } }>(`/attendance/sessions/${id}/qr`, { signal }).then((r) => r.data),
  /** A class day whose QR code was forgotten. */
  addByHand: (classId: number, day: DayInput & { date: string }) => api.post<{ data: SessionDetail }>(`/attendance/classes/${classId}/sessions/by-hand`, day).then((r) => r.data),
  /** The same mark for every student who has none yet (no period = every session of the day). */
  markRest: (id: number, status: AttendanceStatus, period?: number | null) =>
    api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/rest`, { status, period: period ?? null }).then((r) => r.data),
  /** Correct the date of a class day, or what kind of day it was. Marks stay. */
  changeDay: (id: number, day: DayInput & { date: string }) => api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/day`, day).then((r) => r.data),
  /** Take attendance for session 1 or 2 from now on. */
  choosePeriod: (id: number, period: number) => api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/period`, { period }).then((r) => r.data),
  close: (id: number) => api.post<{ data: SessionDetail }>(`/attendance/sessions/${id}/close`).then((r) => r.data),
  /** No period = every period of the meeting. */
  mark: (id: number, studentId: number, status: AttendanceStatus, period?: number | null, note?: string | null) =>
    api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/students/${studentId}`, { status, period: period ?? null, note: note || null }).then((r) => r.data),
  /** Lets one student scan once more in the running session, or takes that back. */
  rescan: (id: number, studentId: number, allow: boolean) =>
    api.put<{ data: SessionDetail }>(`/attendance/sessions/${id}/students/${studentId}/rescan`, { allow }).then((r) => r.data),

  /** The academic calendar. Every change answers with the whole calendar. */
  terms: (signal?: AbortSignal) => api.get<{ data: CalendarTerm[] }>("/attendance/terms", { signal }).then((r) => r.data),
  addTerm: (input: TermDates & Pick<CalendarTerm, "academic_year_id" | "semester" | "year_level">) => api.post<{ data: CalendarTerm[] }>("/attendance/terms", input).then((r) => r.data),
  updateTerm: (id: number, input: TermDates) => api.put<{ data: CalendarTerm[] }>(`/attendance/terms/${id}`, input).then((r) => r.data),
  deleteTerm: (id: number) => api.delete<{ data: CalendarTerm[] }>(`/attendance/terms/${id}`).then((r) => r.data),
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
    localStorage.setItem(`${this.key}-last`, value.token);
  },
  clear() {
    localStorage.removeItem(this.key);
  },
  /** The token of the last sign-in here, kept after clear(): with it the server refuses a second student ID on this phone. */
  last(): string | undefined {
    try {
      return localStorage.getItem(`${this.key}-last`) ?? undefined;
    } catch {
      return undefined; // storage is blocked: the phone's cookie still does the same job
    }
  },
};

export type ScanResult = {
  status: AttendanceStatus;
  already: boolean;
  /** Which session of the day this scan was for. */
  period: number;
  periods: number;
  /** Each session of today with the student's mark (null = none yet). */
  today: { period: number; status: AttendanceStatus | null }[];
  /** The student's marks in this class so far, and the alert they have reached. */
  totals: Totals;
  absences: number;
  alert: AbsenceAlert;
  scanned_at: string | null;
  student: { student_code: string; name_en: string | null; name_kh: string | null };
  class: { subject: string; room: string | null; lecturer: string | null; lecturer_kh: string | null; late_at: string | null };
};

/** What kind of phone this is (screen, time zone, language); the same after a private tab forgets everything. */
const phoneType = () =>
  [`${Math.min(screen.width, screen.height)}@${window.devicePixelRatio}`, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language].join("|").slice(0, 100);

const publicOptions = (token?: string) =>
  ({ skipAuthRedirect: true, headers: { ...publicLangHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }) as const;

export const publicAttendanceApi = {
  /** With `scan` (the QR code that opened the page) no password is needed: the ID is enough to check in. */
  signIn: (student_code: string, password: string | undefined, scan?: { session: string; token: string }) =>
    api
      // checked_in: recorded from a phone that belongs to another student, which stays signed in as theirs.
      .post<{ data: { token: string; student_code: string; name_en: string | null; name_kh: string | null } | { checked_in: ScanResult } }>("/public/attendance/sign-in", { student_code, password, phone_type: phoneType(), ...scan }, publicOptions(phoneToken.last()))
      .then((r) => r.data),
  scan: (token: string, body: { session: string; token: string }) =>
    api.post<{ data: ScanResult }>("/public/attendance/scan", body, publicOptions(token)).then((r) => r.data),
  report: (token: string, signal?: AbortSignal) => api.get<StudentReport>("/public/attendance/report", { ...publicOptions(token), signal }),
  /** Counts as one of the 3 downloads of the semester. */
  downloadReport: (token: string) => api.post<StudentReport>("/public/attendance/report/download", undefined, publicOptions(token)),
};
