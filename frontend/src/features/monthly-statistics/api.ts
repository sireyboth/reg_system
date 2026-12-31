import { api } from "@/lib/api";
import { downloadFile } from "@/features/students/api";
import type { MetricValues, MonthlyReport } from "@/features/monthly-report/api";

export type StatisticsFilters = { campus_id?: string; month?: string };

/** One table of the sheet: batches down the side; `year` is the study year ("Y4") or a row kind ("Rooms"). */
export type StatTable = {
  title: string;
  tone: "navy" | "green" | "maroon" | "brown" | "darkgreen" | "purple" | "gold";
  columns: string[];
  rows: { label: string; year: string | null; values: (number | string | null)[]; female?: (number | null)[] | null }[];
  total: (number | string | null)[] | null;
  female_total?: (number | null)[];
  /** Rooms used: separate totals for rooms and students. */
  totals?: { label: string; year: string; values: (number | null)[]; female?: (number | null)[] | null }[];
  /** A header row above the columns grouping them (e.g. Active / Drop); spans add up to the columns. */
  groups?: { label: string; span: number; tone: StatTable["tone"] }[];
  /** Subtotal columns, highlighted like a Total column. */
  highlight?: number[];
  /** Change columns, shown as +n / -n in green or red. */
  change_columns?: number[];
  /** Change columns where a rise is bad news (Drop): coloured red instead of green. */
  inverse_columns?: number[];
};

export type StatTableKey =
  /** Management summary: Active and Drop by batch, and the same compared with the month before. */
  | "movement" | "movement_compare"
  | "current" | "statistics" | "monthly" | "drop_month" | "drop_yearly" | "new_month" | "in_faculty" | "unpaid_shift" | "unpaid_faculty"
  | "paid_shift" | "active_faculty" | "absent_shift" | "absent_faculty" | "drop_faculty" | "yearly" | "rooms" | "status" | "groups"
  /** Add Subject, Retake Subject, Other...: not counted in the batch tables. */
  | "other_status";

/** GET /reports/monthly-statistics */
export type MonthlyStatistics = {
  campus: { id: number; label: string; code: string } | null;
  month: string;
  month_name: string;
  /** Batches before this code are folded away on screen. */
  detail_from_batch: string | null;
  from: string;
  to: string;
  academic_year: string | null;
  /** The saved month "last month" figures come from, if any. */
  previous_month: string | null;
  reported_at: string;
  campuses: { id: number; label: string }[];
  tables: Record<StatTableKey, StatTable>;
  /** Saved months (oldest first) then the selected month live: Active / Came in / Drop per batch id. */
  trend: {
    months: { month: string; label: string; live: boolean; batches: Record<string, TrendFigures> }[];
    batches: { id: number; label: string }[];
  };
  by_month: ByMonth;
};

export type TrendFigures = { active: number; came_in: number; drop: number };

/**
 * Every Monthly Report figure month by month: saved months (the Monthly Report's own numbers) then the
 * selected month counted live.
 */
export type ByMonth = {
  metrics: MonthlyReport["metrics"];
  months: { month: string; label: string; live: boolean; values: MetricValues; female?: MetricValues | null }[];
};

export const statisticsApi = {
  get: (filters: StatisticsFilters, signal?: AbortSignal) => api.get<MonthlyStatistics>("/reports/monthly-statistics", { query: filters, signal }),
  export: (filters: StatisticsFilters) => downloadFile("/reports/monthly-statistics/export", filters, "monthly-statistics.xlsx"),
};
