import { api } from "@/lib/api";

export type ClassReportFilters = { campus_id?: string; batch_id?: string; year_level?: string; semester?: string };

export type ClassRoomSlot = { campus_id: number | null; batch_id: number | null; shift_id: number; major_id: number; class_group_id: number | null };

/** GET /reports/students-by-class: live counts from the main list, and the rooms set for each class. */
export type ClassReport = {
  generated_at: string;
  academic_year: string | null;
  detail_from_batch: string;
  /** batch id => the study year most of its students are in. */
  batch_years: Record<string, number>;
  filters: { campuses: { id: number; label: string }[]; batches: { id: number; label: string }[]; year_levels: number; semesters_per_year: number };
  shifts: { id: number; label: string }[];
  campuses: Record<string, string>;
  batches: Record<string, string>;
  faculties: { id: number; label: string; code: string; rank: number; color: string | null }[];
  /** In display order. */
  majors: { id: number; label: string; code: string; faculty_id: number | null }[];
  class_groups: Record<string, string>;
  /** One per campus and batch with students, in display order. */
  blocks: { campus_id: number | null; batch_id: number | null }[];
  cells: (Omit<ClassRoomSlot, "shift_id" | "major_id"> & { major_id: number | null; shift_id: number | null; total: number; active: number; unpaid: number; female_active: number; female_unpaid: number })[];
  rooms: (ClassRoomSlot & { room: string })[];
};

export const classReportApi = {
  get: (filters: ClassReportFilters, signal?: AbortSignal) => api.get<ClassReport>("/reports/students-by-class", { query: filters, signal }),
  /** An empty room clears it. */
  saveRoom: (slot: ClassRoomSlot, room: string) => api.put<{ room: string | null }>("/reports/students-by-class/rooms", { ...slot, room }),
};

export const slotKey = (s: { campus_id: number | null; batch_id: number | null; shift_id: number | null; major_id: number | null; class_group_id: number | null }) =>
  `${s.campus_id ?? ""}|${s.batch_id ?? ""}|${s.shift_id ?? ""}|${s.major_id ?? ""}|${s.class_group_id ?? ""}`;
