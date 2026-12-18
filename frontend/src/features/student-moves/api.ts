import { api } from "@/lib/api";

/** Who moves: one batch in one year + semester (campus, major and shift narrow it down). */
export type MoveFrom = {
  batch_id: number;
  year_level: number;
  semester: number;
  campus_id: number | null;
  major_id: number | null;
  shift_id: number | null;
};

export type MoveTo = { to_year_level: number; to_semester: number };

/** Why a student does not move. `not_found`: no longer in that semester (moved meanwhile, other campus). */
export type SkipReason = "already" | "not_active" | "not_found";

export type MoveCandidate = {
  id: number;
  student_code: string;
  name_en: string;
  name_kh: string;
  gender: "M" | "F";
  major: string | null;
  shift: string | null;
  campus: string | null;
  current_status: string | null;
  skip_reason: SkipReason | null;
};

export type MovePreview = { total: number; moving: number; students: MoveCandidate[] };

export type MoveResult = { moved: number; skipped: { id: number; skip_reason: SkipReason }[] };

/** Drops empty filters so the query string only has what was chosen. */
const clean = (query: MoveFrom & MoveTo) =>
  Object.fromEntries(Object.entries(query).filter(([, v]) => v !== null && v !== undefined)) as Record<string, number>;

export const studentMovesApi = {
  preview: (query: MoveFrom & MoveTo, signal?: AbortSignal) => api.get<MovePreview>("/student-moves/preview", { query: clean(query), signal }),
  move: (query: MoveFrom & MoveTo, input: { status: string; registered_at: string; student_ids: number[] }) =>
    api.post<MoveResult>("/student-moves", { ...clean(query), ...input }, { timeoutMs: 5 * 60_000 }),
};
