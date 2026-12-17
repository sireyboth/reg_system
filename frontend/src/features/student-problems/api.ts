import { api } from "@/lib/api";
import type { ImportReport } from "@/features/students/api";
import type { StudentBrief } from "@/features/students/student-picker";

export type StudentProblem = {
  id: number;
  note: string;
  solved: boolean;
  solved_at: string | null;
  /** Name of the user who marked it solved. */
  solved_by: string | null;
  created_by: string | null;
  created_at: string | null;
  student?: StudentBrief;
};

export type ProblemState = "open" | "solved" | "all";

type Paginated<T> = {
  data: T[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export const problemsApi = {
  list: (query: { search: string; state: ProblemState; page: number; per_page: number }, signal?: AbortSignal) =>
    api.get<Paginated<StudentProblem>>("/student-problems", { query, signal }),
  create: (studentId: number, note: string) => api.post<{ data: StudentProblem }>(`/students/${studentId}/problems`, { note }),
  update: (studentId: number, id: number, input: { note?: string; solved?: boolean }) =>
    api.put<{ data: StudentProblem }>(`/students/${studentId}/problems/${id}`, input),
  remove: (studentId: number, id: number) => api.delete(`/students/${studentId}/problems/${id}`),
  /** The "Student's Problem" sheet. dryRun = preview only; createStudents = register students not in the list. */
  import: (file: File, dryRun: boolean, createStudents = false) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", dryRun ? "1" : "0");
    body.append("create_students", createStudents ? "1" : "0");
    return api.post<ImportReport>("/student-problems/import", body, { timeoutMs: 5 * 60_000 });
  },
};
