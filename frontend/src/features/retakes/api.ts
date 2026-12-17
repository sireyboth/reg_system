import { api } from "@/lib/api";
import type { ImportReport } from "@/features/students/api";
import type { StudentBrief } from "@/features/students/student-picker";

export type RetakeType = "retake" | "add";

export const RETAKE_TYPES: { id: RetakeType; en: string; kh: string }[] = [
  { id: "retake", en: "Retake Subject", kh: "រៀនសងមុខវិជ្ជា" },
  { id: "add", en: "Add Subject", kh: "បន្ថែមមុខវិជ្ជា" },
];

/** Year 1 to 5, the same years as the registration sheet (config students.sheet_year_levels). */
export const RETAKE_YEARS = [1, 2, 3, 4, 5] as const;

export type RetakeLine = {
  id: number;
  type: RetakeType;
  year_level: number;
  semester: number;
  /** Null for lines imported from Excel: the sheet has no subject names (they are in the note). */
  subject: string | null;
  with_batch_id: number | null;
  /** Batch code, e.g. "B24". */
  with_batch: string | null;
  note: string | null;
  created_at: string | null;
};

export type RetakeStudent = StudentBrief & { retake_count: number; add_count: number };

export type RetakeInput = {
  type: RetakeType;
  year_level: number;
  subject: string;
  with_batch_id: number | null;
  note: string | null;
};

type Paginated<T> = {
  data: T[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export type RetakeListQuery = {
  search: string;
  type: RetakeType | "";
  year_level: number | "";
  with_batch_id: number | "";
  page: number;
  per_page: number;
};

export const retakesApi = {
  list: (query: RetakeListQuery, signal?: AbortSignal) => api.get<Paginated<RetakeStudent>>("/retakes", { query, signal }),
  subjects: (signal?: AbortSignal) => api.get<{ data: string[] }>("/retakes/subjects", { signal }).then((r) => r.data),
  forStudent: (studentId: number, signal?: AbortSignal) =>
    api.get<{ data: RetakeLine[] }>(`/students/${studentId}/retakes`, { signal }).then((r) => r.data),
  /** One subject for semester 1, 2 or both: the server saves one line per semester. */
  create: (studentId: number, input: RetakeInput & { semesters: number[] }) =>
    api.post<{ data: RetakeLine[] }>(`/students/${studentId}/retakes`, input),
  update: (studentId: number, id: number, input: RetakeInput & { semester: number }) =>
    api.put<{ data: RetakeLine }>(`/students/${studentId}/retakes/${id}`, input),
  remove: (studentId: number, id: number) => api.delete(`/students/${studentId}/retakes/${id}`),
  /** The "Retake & Add Subject" sheet. dryRun = preview only; createStudents = register students not in the list. */
  import: (file: File, dryRun: boolean, withBatchId: number | null, createStudents = false) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", dryRun ? "1" : "0");
    body.append("create_students", createStudents ? "1" : "0");
    if (withBatchId) body.append("with_batch_id", String(withBatchId));
    return api.post<ImportReport>("/retakes/import", body, { timeoutMs: 5 * 60_000 });
  },
};
