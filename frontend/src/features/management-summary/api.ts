import { api } from "@/lib/api";
import { downloadFile } from "@/features/students/api";

export type SummaryFilters = { month?: string; campus_id?: string };

export type SummaryTable = {
  title: string;
  columns: string[];
  rows: { cells: (string | number | null)[]; kind: "plain" | "new" | "drop" | "total" | "percent" }[];
};

/** null = not known: the month before is not saved. */
export type Headline = { label: string; inverse: boolean; current: number | null; previous: number | null };

export type SummaryPage = {
  campus_label: string;
  headline: Headline[];
  tables: {
    current: SummaryTable;
    movement_year: SummaryTable;
    movement_shift: SummaryTable;
    dropped_batch: SummaryTable;
    dropped_status: SummaryTable;
    statistics: SummaryTable;
    /** Only on the "All campuses" page. */
    campuses: SummaryTable | null;
  };
};

type Choices = { months: { month: string; label: string }[]; campuses: { id: number; label: string }[] };

/** GET /reports/management-summary. `month` is null until a month has been saved on the Monthly Report. */
export type Summary =
  | (Choices & { month: null })
  | (Choices & {
      month: string;
      month_label: string;
      previous_label: string | null;
      reported_at: string;
      /** One per campus, then all campuses together; only one when a campus is chosen. */
      sheets: SummaryPage[];
    });

export type SavedSummary = Extract<Summary, { month: string }>;

export const summaryApi = {
  get: (filters: SummaryFilters, signal?: AbortSignal) => api.get<Summary>("/reports/management-summary", { query: filters, signal }),
  export: (filters: SummaryFilters) => downloadFile("/reports/management-summary/export", filters, "summary-report.xlsx"),
};
