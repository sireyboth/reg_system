import { api } from "@/lib/api";
import { downloadFile } from "@/features/students/api";

export type LettersFilters = { campus_id?: string; month?: string };

export type LetterCounts = { taken: number; done: number; in_progress: number; cancelled: number; reissued: number };

/** One table by letter type or by campus; `key` is the type code or campus id ("" = none). */
export type LetterTable = { rows: (LetterCounts & { key: string; label: string })[]; total: LetterCounts };

/** GET /reports/monthly-letters */
export type MonthlyLetters = {
  month: string;
  month_name: string;
  /** This month in Cambodia, the latest one that can be picked. */
  current_month: string;
  campus: { id: number; label: string } | null;
  campuses: { id: number; label: string }[];
  totals: LetterCounts;
  by_type: LetterTable;
  by_campus: LetterTable;
  by_month: { month: string; label: string; taken: number; done: number; cancelled: number }[];
  /** Imported letters with no date, left out of every count. */
  undated: number;
};

export const monthlyLettersApi = {
  get: (filters: LettersFilters, signal?: AbortSignal) => api.get<MonthlyLetters>("/reports/monthly-letters", { query: filters, signal }),
  export: (filters: LettersFilters) => downloadFile("/reports/monthly-letters/export", filters, "certificate-letters.xlsx"),
};
