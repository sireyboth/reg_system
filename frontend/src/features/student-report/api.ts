import { api } from "@/lib/api";
import { downloadFile } from "@/features/students/api";

export type ReportRow = { key: string; label: string; kind: "plain" | "sub" | "total"; inverse: boolean };

/** null = not known: the month before is not saved. */
export type ReportValues = Record<string, number | null>;

export type ReportGroup = { label: string; current: ReportValues; previous: ReportValues | null };

type SavedMonth = { month: string; label: string };

/** GET /reports/student-report. `month` is null until a month has been saved on the Monthly Report. */
export type StudentReport =
  | { month: null; months: SavedMonth[] }
  | {
      month: string;
      month_label: string;
      previous_label: string | null;
      months: SavedMonth[];
      campus_codes: string[];
      reported_at: string;
      rows: ReportRow[];
      /** In order: summary by campus, one per campus (by batch), summary by batch. */
      sections: { title: string; groups: ReportGroup[] }[];
      optional: { columns: string[]; rows: { label: string; values: number[] }[] };
    };

export type SavedStudentReport = Extract<StudentReport, { month: string }>;

export type Period = "month" | "semester" | "year";
export type Dimension = "campus" | "batch" | "major" | "shift";

/** [all students, female students]; null = not known (the month before is not saved). */
export type Count = [number, number] | null;
export type Figures = Record<string, Count>;

export type Compared = { current: Figures; previous: Figures | null };
export type GroupFigures = Compared & { id: number; label: string };

export type DashboardFilters = { month?: string; period: Period; campus_id?: number; batch_id?: number; major_id?: number; shift_id?: number };

/** GET /reports/student-report/dashboard: the saved months behind the sheet, grouped for the screen. */
export type Dashboard =
  | { month: null; months: SavedMonth[] }
  | (Compared & {
      month: string;
      month_label: string;
      months: SavedMonth[];
      period: Period;
      period_label: string;
      previous_label: string | null;
      period_months: string[];
      options: Record<Dimension, { id: number; label: string }[]>;
      trend: { key: string; label: string; values: Figures }[];
      breakdowns: Record<Dimension, GroupFigures[]>;
      campuses: (GroupFigures & Record<"batch" | "major" | "shift", GroupFigures[]>)[];
    });

export type DashboardData = Extract<Dashboard, { month: string }>;

export const studentReportApi = {
  dashboard: (filters: DashboardFilters, signal?: AbortSignal) => api.get<Dashboard>("/reports/student-report/dashboard", { query: filters, signal }),
  get: (month: string | undefined, signal?: AbortSignal) => api.get<StudentReport>("/reports/student-report", { query: { month }, signal }),
  export: (month: string | undefined) => downloadFile("/reports/student-report/export", { month }, "student-report.xlsx"),
};
