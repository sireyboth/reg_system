import { downloadFile } from "@/features/students/api";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api/errors";

/** Same numbers, names and statuses as backend config/awp.php. */
export const UNITS: Record<number, string> = {
  1: "Enrollment and Statistics",
  3: "Grading",
  4: "Exam Affairs",
  5: "Certificate and ID Card",
  6: "Registrar Office Management",
};

/** The units in A-Z order of their names: an object's number keys would list them by number. */
export const UNIT_ORDER = Object.keys(UNITS).map(Number).sort((a, b) => UNITS[a].localeCompare(UNITS[b]));

export type AwpStatus = "not_started" | "in_progress" | "done" | "on_hold";

export const STATUSES: { id: AwpStatus; label: string; tone: "neutral" | "info" | "success" | "warning" }[] = [
  { id: "not_started", label: "Not yet start", tone: "neutral" },
  { id: "in_progress", label: "In progress", tone: "info" },
  { id: "done", label: "Done", tone: "success" },
  { id: "on_hold", label: "On hold", tone: "warning" },
];

export const PRIORITIES = ["High", "Medium", "Low"];
export const YEARS = [2026, 2027, 2028];
export const DEFAULT_YEAR = 2027;

export type Activity = {
  id: number;
  unit: number;
  wbs: string;
  name: string;
  /** A heading (1, 1.2): its dates and percent come from the activities under it. */
  heading: boolean;
  expense: string | null;
  person: string | null;
  person_user_id: number | null;
  needs_action: boolean;
  priority: string | null;
  status: AwpStatus | null;
  start_date: string | null;
  duration_days: number | null;
  due_date: string | null;
  finalized_on: string | null;
  concern_note: string | null;
  percent: number;
  overdue: boolean;
};

export type ActivityInput = Pick<Activity, "name" | "expense" | "person" | "person_user_id" | "priority" | "start_date" | "duration_days" | "finalized_on" | "concern_note"> & { status: AwpStatus };

/** What can be changed from the table. `due_date` is turned into days from the start by the server. */
export type QuickInput = { priority?: string; status?: AwpStatus; start_date?: string; due_date?: string; duration_days?: number };

export type MyActivity = { id: number; unit: number; wbs: string; name: string; priority: string | null; status: AwpStatus; due_date: string | null; overdue: boolean };

export type Figures = Record<AwpStatus, number> & {
  total: number;
  percent: number;
  overdue: number;
  due_soon: number;
  /** Per status: January to December, then "no due date or another year". */
  months: Record<AwpStatus, number[]>;
};

export type Summary = { units: (Figures & { unit: number; name: string })[]; all: Figures };
/** An activity already in the plan under the same name. */
export type Duplicate = { wbs: string; unit: number; name: string; person: string | null };

export const duplicatesOf = (error: unknown): Duplicate[] => (error instanceof ApiError && error.status === 409 ? ((error.data as { duplicates?: Duplicate[] } | null)?.duplicates ?? []) : []);

export type UnitAlert = {
  unit: number;
  name: string;
  overdue: number;
  due_soon: number;
  items: { wbs: string; name: string; person: string | null; focal: string | null; due_date: string; overdue: boolean }[];
};

/** One day of the sign-in pop-up's calendar: an activity starting or due on it. */
export type PlanDate = { id: number; date: string; type: "start" | "due"; unit: number; wbs: string; name: string; person: string | null; focal: string | null };

/** One big note of the sign-in pop-up. */
export type PlanNote = { id: number; unit: number; name: string; priority: string | null; date: string; type: "start" | "due" | "overdue"; person: string | null; focal: string | null };

export type Member = { id: number; name: string; email: string; unit: number | null };

export type Focal = { unit: number; user_id: number | null; name: string };

export type ImportReport = { added: number; updated: number; unchanged: number; other_units: number; problems: string[] };

export const awpApi = {
  export: (year: number, unit?: number) => downloadFile("/awp/export", { year: String(year), unit: unit ? String(unit) : undefined }, `work-plan-${year}${unit ? `-${UNITS[unit].toLowerCase().replaceAll(" ", "-")}` : ""}.xlsx`),
  import: (file: File, year: number, unit: number | undefined, dryRun: boolean) => {
    const body = new FormData();
    body.append("file", file);
    body.append("year", String(year));
    if (unit) body.append("unit", String(unit));
    body.append("dry_run", dryRun ? "1" : "0");
    return api.post<{ data: ImportReport }>("/awp/import", body, { timeoutMs: 120_000 }).then((r) => r.data);
  },
  focals: (signal?: AbortSignal) => api.get<{ data: Focal[] }>("/awp/focals", { signal }).then((r) => r.data),
  setFocal: (unit: number, focal: { user_id: number | null; name: string }) => api.put(`/awp/focals/${unit}`, focal),
  activities: (year: number, unit: number | undefined, signal?: AbortSignal) => api.get<{ data: Activity[] }>("/awp/activities", { query: { year, unit }, signal }).then((r) => r.data),
  summary: (year: number, signal?: AbortSignal) => api.get<{ data: Summary }>("/awp/summary", { query: { year }, signal }).then((r) => r.data),
  /** One unit's page also gets the work of other units given to its people (`assigned`). */
  plan: (year: number, unit: number | undefined, signal?: AbortSignal) => api.get<{ data: Activity[]; assigned: Activity[] }>("/awp/activities", { query: { year, unit }, signal }),
  quick: (id: number, input: QuickInput) => api.patch(`/awp/activities/${id}`, input),
  create: (year: number, unit: number, parent: string, input: ActivityInput, allow_duplicate: boolean) => api.post("/awp/activities", { year, unit, parent, ...input, allow_duplicate }),
  people: (unit: number, signal?: AbortSignal) => api.get<{ data: { id: number; name: string; unit: number | null }[] }>("/awp/people", { query: { unit }, signal }).then((r) => r.data),
  update: (id: number, input: ActivityInput, allow_duplicate: boolean) => api.put(`/awp/activities/${id}`, { ...input, allow_duplicate }),
  remove: (id: number) => api.delete(`/awp/activities/${id}`),
  alerts: (signal?: AbortSignal) => api.get<{ data: { mine: MyActivity[]; units: UnitAlert[]; calendar: PlanDate[]; notes: { items: PlanNote[]; older_overdue: number } } }>("/awp/alerts", { signal }).then((r) => r.data),
  members: (signal?: AbortSignal) => api.get<{ data: Member[] }>("/awp/members", { signal }).then((r) => r.data),
  assign: (userId: number, unit: number | null) => api.put(`/awp/members/${userId}`, { unit }),
};
