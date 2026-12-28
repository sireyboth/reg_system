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

export const studentReportApi = {
  get: (month: string | undefined, signal?: AbortSignal) => api.get<StudentReport>("/reports/student-report", { query: { month }, signal }),
  export: (month: string | undefined) => downloadFile("/reports/student-report/export", { month }, "student-report.xlsx"),
};
