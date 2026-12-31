import { downloadFile, type Lookup } from "@/features/students/api";
import type { StudentBrief } from "@/features/students/student-picker";
import { api } from "@/lib/api";

export type CampusTransfer = {
  id: number;
  /** waiting = moved out, not registered at the new campus yet. */
  state: "waiting" | "completed";
  days_waiting: number | null;
  student: StudentBrief;
  from_campus: Lookup | null;
  /** While waiting: the campus the student said. */
  to_campus: Lookup | null;
  /** The campus the student first said; null for a move made in one step. */
  planned_campus: Lookup | null;
  from_shift: string | null;
  to_shift: string | null;
  /** The semester they left, and the one they continue in (null while waiting). */
  year_level: number;
  semester: number;
  registered_year_level: number | null;
  registered_semester: number | null;
  /** Status codes of the semester, before and after the move. */
  from_status: string;
  to_status: string;
  moved_on: string;
  reason: string;
  created_by: string | null;
  created_at: string | null;
  registered_on: string | null;
  registered_by: string | null;
  can_register: boolean;
  /** Cancel the move out, undo the registration, or undo a one-step transfer: the user's own campus, latest transfer only. */
  can_undo: boolean;
};

/** own = a campus the user works for: they can register students there. */
export type TransferCampus = Lookup & { own: boolean };

export type TransferClass = { id: number; subject: string; shift_id: number | null; shift: string | null; lecturer: string | null; room: string | null; time: string };

/** The picked student: where they are now, and the class lists the move changes. */
export type TransferStudent = {
  id: number;
  campus_id: number;
  campus: Lookup | null;
  shift_id: number | null;
  shift: Lookup | null;
  class_group: Lookup | null;
  year_level: number | null;
  semester: number | null;
  status: string | null;
  /** Why this student cannot be moved, or null. */
  problem: string | null;
  leaving: TransferClass[];
  /** Classes of the chosen campus for the same batch, year, semester and major. */
  joining: TransferClass[];
};

export type TransferStatus = "campus_move_in" | "unpaid";

/** Where the student is placed at the new campus. */
export type PlaceInput = { to_campus_id: number; to_shift_id: number; to_class_group_id: number | null; to_status: TransferStatus; class_ids: number[] };

type LeavingInput = { student_id: number; moved_on: string; reason: string };

export type TransferInput = ({ step: "move_out"; to_campus_id: number } & LeavingInput) | ({ step: "complete" } & LeavingInput & PlaceInput);

export type RegisterInput = PlaceInput & { registered_on: string; year_level: number; semester: number };

export type TermRef = { year_level: number; semester: number };

/** A waiting student for the register form. */
export type Registration = {
  /** Why this student cannot be registered, or null. */
  problem: string | null;
  from_shift_id: number | null;
  /** The semester they left, then every later one. */
  semesters: TermRef[];
  joining: TransferClass[];
};

export type TransferState = "" | "waiting" | "completed";

export type TransferFilters = { state: TransferState; search: string; from_campus_id: string; to_campus_id: string; from: string; to: string };

export type TransferPage = {
  data: CampusTransfer[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
  counts: { total: number; waiting: number; this_month: number };
  campuses: TransferCampus[];
};

/** Empty filters are left out of the address. */
const clean = (filters: TransferFilters) => Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== "")) as Partial<TransferFilters>;

export const campusTransfersApi = {
  list: (filters: TransferFilters, page: number, per_page: number, signal?: AbortSignal) =>
    api.get<TransferPage>("/campus-transfers", { query: { ...clean(filters), page, per_page }, signal }),

  student: (id: number, toCampusId: string, signal?: AbortSignal) =>
    api.get<{ data: TransferStudent }>(`/campus-transfers/student/${id}`, { query: { to_campus_id: toCampusId || undefined }, signal }).then((r) => r.data),

  create: (input: TransferInput) => api.post<{ data: CampusTransfer }>("/campus-transfers", input).then((r) => r.data),

  registration: (id: number, toCampusId: string, term: TermRef, signal?: AbortSignal) =>
    api.get<{ data: Registration }>(`/campus-transfers/${id}/registration`, { query: { to_campus_id: toCampusId || undefined, ...term }, signal }).then((r) => r.data),

  register: (id: number, input: RegisterInput) => api.post<{ data: CampusTransfer }>(`/campus-transfers/${id}/register`, input).then((r) => r.data),

  /** The student is waiting again. */
  undoRegistration: (id: number) => api.delete<{ data: CampusTransfer }>(`/campus-transfers/${id}/registration`).then((r) => r.data),

  /** Cancels a waiting move out, or takes back a one-step transfer. */
  undo: (id: number) => api.delete(`/campus-transfers/${id}`),

  /** Downloads the list as .xlsx with the same search and filters as on screen. */
  export: (filters: TransferFilters) => downloadFile("/campus-transfers/export", clean(filters), "campus-transfers.xlsx"),
};
