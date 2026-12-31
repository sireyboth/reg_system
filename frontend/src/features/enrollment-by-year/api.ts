import { api } from "@/lib/api";

export type ByYearFilters = { campus_id?: string; major_id?: string; shift_id?: string; batch_id?: string };
export type GroupName = "campus" | "major" | "shift" | "batch";

/** [all students, female students] */
export type Pair = [number, number];
export type YearCounts = { years: Pair[]; total: Pair };
/** [studying, female, dropped, female dropped]; null = nothing recorded for that semester. */
export type TermCell = [number, number, number, number] | null;

export type Section = {
  /** "all" or a degree type id. */
  key: string;
  label: string;
  now: YearCounts;
  groups: Record<GroupName, (YearCounts & { id: number; label: string })[]>;
  batches: { id: number; label: string; older: boolean; terms: TermCell[] }[];
};

/** GET /reports/enrollment-by-year */
export type ByYear = {
  terms: string[];
  year_levels: number;
  semesters_per_year: number;
  options: Record<GroupName, { id: number; label: string }[]>;
  sections: Section[];
};

export const byYearApi = {
  get: (filters: ByYearFilters, signal?: AbortSignal) => api.get<ByYear>("/reports/enrollment-by-year", { query: filters, signal }),
};
