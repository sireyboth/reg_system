import { api } from "@/lib/api";
import { downloadFile } from "@/features/students/api";

export type MonthlyReportFilters = {
  campus_id?: string;
  faculty_id?: string;
  major_id?: string;
  shift_id?: string;
  batch_id?: string;
  degree_type_id?: string;
  year_level?: string;
  semester?: string;
  /** "YYYY-MM": months shown in the month-by-month table. Empty = the latest 12 saved months. */
  from?: string;
  to?: string;
  /** "YYYY-MM": the two months compared. Empty = latest month and the one saved before it. */
  base?: string;
  target?: string;
};

/**
 * Report figures, in two groups. Active (total) = Active + Re-enrolled + Campus move in + Unpaid students
 * (transferred in, unpaid and paid are counted among them). Drop out (total) = Campus moved out + Dropped
 * out + Deferred.
 */
export type MetricKey =
  | "total"
  | "active"
  | "re_enrolled"
  | "transfer"
  | "unpaid"
  | "paid"
  | "campus_move_in"
  | "drop"
  | "campus_move_out"
  | "deferred"
  | "dropout"
  | "other"
  | "absent";

export type MetricValues = Record<MetricKey, number>;

type Option = { id: number; label: string };

export type SavedMonth = {
  id: number;
  month: string;
  label: string;
  row_count: number;
  note: string | null;
  taken_at: string | null;
  taken_by: string | null;
};

/** Campus × batch × shift counts of the compared months (the registration office's sheet layout). */
export type ReportGrid = {
  shifts: { id: number; label: string; short: string }[];
  /** Newest batch first. */
  batches: { id: number; label: string }[];
  /** `campus_only`: students who moved to another campus, counted as Move Out here but not in "All campuses". */
  rows: { month: string; campus_id: number; batch_id: number | null; shift_id: number | null; campus_only: boolean; values: MetricValues; female: MetricValues }[];
};

export type CampusCount = { id: number; label: string; total: number };

/** GET /monthly-report */
export type MonthlyReport = {
  generated_at: string;
  /** In display order. `group`: the group a figure belongs to; `part`: a part of that group's total (the total itself is not). */
  metrics: { key: MetricKey; label: string; label_kh: string; description: string; group: "active" | "drop" | null; part: boolean }[];
  /** Every saved month, newest first. */
  snapshots: SavedMonth[];
  /** Saved months in the range, oldest first. `change` is against the month before (null for the first). */
  months: { month: string; label: string; values: MetricValues; female: MetricValues; change: MetricValues | null; excluded: { label: string; total: number }[] }[];
  /** Per saved month: registrations left out because of their degree (Master, Doctoral...). */
  excluded: Record<string, { label: string; total: number }[]>;
  campuses: { id: number; label: string; months: Record<string, MetricValues>; female_months: Record<string, MetricValues> }[];
  compare:
    | null
    | { base: null; target: string; target_label: string; grid: ReportGrid }
    | {
        base: string;
        base_label: string;
        target: string;
        target_label: string;
        base_values: MetricValues;
        target_values: MetricValues;
        base_female: MetricValues;
        target_female: MetricValues;
        campuses: { id: number; label: string; base: MetricValues; target: MetricValues; base_female: MetricValues; target_female: MetricValues }[];
        grid: ReportGrid;
        movement: {
          joined: number;
          left: number;
          stayed: number;
          changed_campus: number;
          net: number;
          joined_by_campus: CampusCount[];
          left_by_campus: CampusCount[];
        };
      };
  filters: {
    campuses: Option[];
    faculties: Option[];
    majors: (Option & { faculty_id: number | null })[];
    shifts: Option[];
    batches: Option[];
    degree_types: Option[];
    year_levels: number[];
  };
};

export const monthlyReportApi = {
  get: (filters: MonthlyReportFilters, signal?: AbortSignal) => api.get<MonthlyReport>("/monthly-report", { query: filters, signal }),
  saveMonth: (month: string, note?: string) =>
    api.post<{ month: string; label: string; row_count: number }>("/monthly-report/snapshots", { month, note: note || null }, { timeoutMs: 5 * 60_000 }),
  deleteMonth: (month: string) => api.delete(`/monthly-report/snapshots/${month}`),
  export: (filters: MonthlyReportFilters) => downloadFile("/monthly-report/export", filters, "monthly-report.xlsx"),
};

/* Detail by major ---------------------------------------------------------------------------- */

export type ChartColor = { subject_type: "faculty" | "major" | "shift"; subject_id: number; shift_id: number | null; color: string };

/** Bars with at least `min_students` (and fewer than the next band's) take this colour. */
export type CountBand = { min_students: number; color: string; label: string | null };

export type DetailFilters = { month?: string; campus_id?: string; batch_id?: string; year_level?: string; semester?: string };

/** GET /monthly-report/detail: one saved month by major, degree type and shift. */
export type MajorDetail = {
  month: string | null;
  month_label?: string;
  months: { month: string; label: string }[];
  campuses: { id: number; label: string }[];
  shifts: { id: number; label: string; short: string }[];
  metrics: MonthlyReport["metrics"];
  colors: ChartColor[];
  /** Sorted by min_students. Empty until an admin saves some; the app then uses its defaults. */
  count_bands: CountBand[];
  faculties?: { id: number; label: string; code: string }[];
  majors?: { id: number; label: string; code: string; faculty_id: number | null }[];
  degrees?: { id: number; label: string }[];
  /** Newest batch first. */
  batches?: { id: number; label: string }[];
  cells?: { major_id: number | null; degree_type_id: number | null; shift_id: number | null; values: MetricValues; female: MetricValues }[];
  /** Whole campus by batch and shift, whichever batch is picked. */
  batch_cells?: { batch_id: number | null; shift_id: number | null; values: MetricValues; female: MetricValues }[];
  /** Campus and batch by year level, semester and shift, whichever semester is picked. */
  term_cells?: { year_level: number | null; semester: number | null; shift_id: number | null; values: MetricValues; female: MetricValues }[];
  year_levels?: number;
  semesters_per_year?: number;
};

export const majorDetailApi = {
  get: (filters: DetailFilters, signal?: AbortSignal) => api.get<MajorDetail>("/monthly-report/detail", { query: filters, signal }),
  /** Leave out `countBands` to keep the saved ranges as they are. */
  saveColors: (colors: ChartColor[], countBands?: CountBand[]) =>
    api.put<{ colors: ChartColor[]; count_bands: CountBand[] }>("/monthly-report/colors", countBands ? { colors, count_bands: countBands } : { colors }),
};

/* Enrollment trends ----------------------------------------------------------------------------- */

export type TrendFilters = {
  campus_id?: string;
  batch_id?: string;
  faculty_id?: string;
  major_id?: string;
  shift_id?: string;
  degree_type_id?: string;
  /** "YYYY-MM": month of the daily registrations chart (default this month). */
  day_month?: string;
};

/** GET /monthly-report/trends */
export type EnrollmentTrends = {
  generated_at: string;
  metrics: MonthlyReport["metrics"];
  /** Every saved month, oldest first; by_year_level is keyed "1" ... "5" (and "none"). */
  snapshots: { month: string; label: string; values: MetricValues; by_year_level: Record<string, MetricValues>; female: MetricValues; female_by_year_level: Record<string, MetricValues> }[];
  registrations: {
    month: string;
    month_label: string;
    previous_label: string;
    /** New registrations on day 1, 2, ... of the month. */
    days: number[];
    previous_days: number[];
    /** This year and the two before; months[0] = January. */
    years: { year: number; months: number[] }[];
  };
  /** Per batch: Active and Drop in the latest saved month (null month when none is saved), and every registration. */
  by_batch: { month: string | null; month_label: string | null; rows: { id: number; label: string; active: number; drop: number; female_active: number; female_drop: number; new: number }[] };
  filters: MonthlyReport["filters"];
};

export const trendsApi = {
  get: (filters: TrendFilters, signal?: AbortSignal) => api.get<EnrollmentTrends>("/monthly-report/trends", { query: filters, signal }),
};
