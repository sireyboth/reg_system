import { downloadFile } from "@/features/students/api";
import { api } from "@/lib/api";

export type ByYearFilters = { faculty_id?: string; campus_id?: string; major_id?: string; shift_id?: string; batch_id?: string };
export type GroupName = "campus" | "major" | "shift" | "batch";

/** [all students, female students] */
export type Pair = [number, number];
export type YearCounts = { years: Pair[]; total: Pair };
/** One major (all campuses, or one of them): studying now, dropped now, and who registered per batch id. */
export type MajorFigures = YearCounts & { id: number; label: string; dropped: Pair; intake: Record<string, Pair> };
export type MajorRow = MajorFigures & { code: string; faculty_id: number | null; campuses: MajorFigures[] };

/** [studying, female, dropped, female dropped]; null = nothing recorded for that semester. */
export type TermCell = [number, number, number, number] | null;

export type Section = {
  /** "all" or a degree type id. */
  key: string;
  label: string;
  now: YearCounts;
  groups: Record<GroupName, (YearCounts & { id: number; label: string })[]>;
  batches: { id: number; label: string; older: boolean; terms: TermCell[] }[];
  majors: MajorRow[];
};

/** GET /reports/enrollment-by-year */
export type ByYear = {
  terms: string[];
  year_levels: number;
  semesters_per_year: number;
  options: Record<Exclude<GroupName, "major">, { id: number; label: string }[]> & {
    faculty: { id: number; label: string; rank: number; color: string | null }[];
    major: { id: number; label: string; faculty_id: number | null }[];
  };
  sections: Section[];
};

/** GET /reports/faculty-report/months: studying and dropped per faculty and major in each saved month. */
export type FacultyMonths = {
  months: { month: string; label: string }[];
  rows: { month: string; faculty_id: number | null; major_id: number | null; studying: Pair; dropped: Pair }[];
};

export const byYearApi = {
  months: (filters: ByYearFilters & { degree_type_id?: string }, signal?: AbortSignal) => api.get<FacultyMonths>("/reports/faculty-report/months", { query: filters, signal }),
  get: (filters: ByYearFilters, signal?: AbortSignal) => api.get<ByYear>("/reports/enrollment-by-year", { query: filters, signal }),
  export: (filters: ByYearFilters) => downloadFile("/reports/faculty-report/export", filters, "faculty-report.xlsx"),
};
