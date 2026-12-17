import { api } from "@/lib/api";

export type StatisticsFilters = { campus_id?: string; month?: string };

/** One table of the sheet: batches down the side; `year` is the study year ("Y4") or a row kind ("Rooms"). */
export type StatTable = {
  title: string;
  tone: "navy" | "green" | "maroon" | "brown" | "darkgreen" | "purple" | "gold";
  columns: string[];
  rows: { label: string; year: string | null; values: (number | string | null)[] }[];
  total: (number | string | null)[] | null;
  /** Rooms used: separate totals for rooms and students. */
  totals?: { label: string; year: string; values: (number | null)[] }[];
};

export type StatTableKey =
  | "current" | "statistics" | "monthly" | "drop_month" | "drop_yearly" | "new_month" | "in_faculty" | "unpaid_shift" | "unpaid_faculty"
  | "paid_shift" | "active_faculty" | "absent_shift" | "absent_faculty" | "drop_faculty" | "yearly" | "rooms" | "status" | "groups"
  /** Add Subject, Retake Subject, Other...: not counted in the batch tables. */
  | "other_status";

/** GET /reports/monthly-statistics */
export type MonthlyStatistics = {
  campus: { id: number; label: string; code: string } | null;
  month: string;
  month_name: string;
  from: string;
  to: string;
  academic_year: string | null;
  /** The saved month "last month" figures come from, if any. */
  previous_month: string | null;
  reported_at: string;
  campuses: { id: number; label: string }[];
  tables: Record<StatTableKey, StatTable>;
};

export const statisticsApi = {
  get: (filters: StatisticsFilters, signal?: AbortSignal) => api.get<MonthlyStatistics>("/reports/monthly-statistics", { query: filters, signal }),
};
