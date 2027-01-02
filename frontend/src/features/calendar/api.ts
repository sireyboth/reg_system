import { publicLangHeaders } from "@/components/public/public-language";
import { downloadFile } from "@/features/students/api";
import { api } from "@/lib/api";

export const EVENT_KINDS = ["term", "makeup", "admission_notice", "admission", "exam", "result", "appeal", "scholarship", "staff", "other"] as const;
/** "holiday" is only for showing: holidays are their own records, for every batch (batch_id 0). */
export type EventKind = (typeof EVENT_KINDS)[number] | "holiday";
export type Study = "" | "weekday" | "weekend";

/** One date of the academic calendar of one batch (backend AcademicEvent). intake 0 = the batch has one intake. */
export type AcademicEvent = {
  id: number;
  batch_id: number;
  year_level: number;
  semester: number;
  study: Study;
  intake: number;
  kind: EventKind;
  phase: "" | "start" | "end";
  sitting: number;
  title: string;
  date: string;
  /** Holidays only. */
  name_km?: string;
};

export type Holiday = { id: number; date: string; name_en: string; name_km: string };
export type HolidayInput = Omit<Holiday, "id">;

export type EventInput = Omit<AcademicEvent, "id">;
export type Calendar = { data: AcademicEvent[]; holidays: Holiday[]; batches: { id: number; code: string }[] };

/** A date of the file that looks wrong; the office confirms each one before anything is saved. */
export type ImportIssue = { row: number; title: string; date: string; problem: string; suggestion: string | null; can_be_exam: boolean };
export type ImportReport = { fatal: string | null; events: number; terms: number; batches: string[]; issues: ImportIssue[]; problems: { row: number; message: string }[] };

/** year_level and semester: the student's own; null when their record has none yet (then every semester of the batch comes). */
export type MyCalendar = { batch: string; study: Study; year_level: number | null; semester: number | null; events: AcademicEvent[]; default_password: boolean };
export type StudentAccount = { student_code: string; own_password: boolean; failed_sign_ins: number; locked: boolean; last_login_at: string | null; exists: boolean };

export const calendarApi = {
  all: (signal?: AbortSignal) => api.get<Calendar>("/academic-calendar", { signal }),
  add: (input: EventInput) => api.post("/academic-calendar", input),
  update: (id: number, input: EventInput) => api.put(`/academic-calendar/${id}`, input),
  remove: (id: number) => api.delete(`/academic-calendar/${id}`),
  addHoliday: (input: HolidayInput) => api.post("/holidays", input),
  updateHoliday: (id: number, input: HolidayInput) => api.put(`/holidays/${id}`, input),
  removeHoliday: (id: number) => api.delete(`/holidays/${id}`),
  import: (file: File, dryRun: boolean, fixes: Record<number, string> = {}, examRows: number[] = []) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", dryRun ? "1" : "0");
    Object.entries(fixes).forEach(([row, date]) => body.append(`fixes[${row}]`, date));
    examRows.forEach((row) => body.append("exam_rows[]", String(row)));
    return api.post<ImportReport>("/academic-calendar/import", body, { timeoutMs: 120_000 });
  },
  export: (batchId?: number) => downloadFile("/academic-calendar/export", { batch_id: batchId ? String(batchId) : undefined }, "academic-calendar.xlsx"),
  /** The student's page: ID and password, their own batch only. */
  mine: (studentCode: string, password: string) =>
    api
      .post<{ data: MyCalendar & { key: string } }>("/public/academic-calendar/lookup", { student_code: studentCode, password }, { headers: publicLangHeaders(), skipAuthRedirect: true })
      .then((r) => r.data),
  /** The same dates with the key of an earlier sign-in, kept on the phone (student-calendar-store.ts). */
  mineByKey: (key: string, signal?: AbortSignal) =>
    api
      .get<{ data: MyCalendar }>("/public/academic-calendar/mine", { headers: { ...publicLangHeaders(), Authorization: `Bearer ${key}` }, skipAuthRedirect: true, signal })
      .then((r) => r.data),
  /** Also gives a new key: the old one stops working with the old password. */
  changePassword: (studentCode: string, current: string, next: string) =>
    api.post<{ message: string; key: string }>("/public/academic-calendar/password", { student_code: studentCode, current_password: current, password: next }, { headers: publicLangHeaders(), skipAuthRedirect: true }),
  /** Locked student sign-ins, or the one of a student ID. */
  accounts: (studentCode: string, signal?: AbortSignal) => api.get<{ data: StudentAccount[] }>("/student-accounts", { query: { student_code: studentCode }, signal }).then((r) => r.data),
  openAccount: (studentCode: string, action: "unlock" | "reset") => api.put<{ data: StudentAccount }>(`/student-accounts/${encodeURIComponent(studentCode)}`, { action }),
};
