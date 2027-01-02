import { api } from "@/lib/api";

/** Figures keyed by campus id, and their total. */
export type CampusRow = { values: Record<string, number | null>; total: number | null };

/** GET /reports/year-one: students who paid to enter Year 1. */
export type Board = {
  batch_id: number | null;
  batch_label: string | null;
  batches: { id: number; label: string }[];
  today: string;
  campuses: { id: number; label: string; label_kh: string | null }[];
  paid_today: CampusRow;
  target: CampusRow;
  percent: CampusRow;
  intakes: (CampusRow & { label: string })[];
  total: CampusRow & { label: string; year: number | null };
  /** Earlier batches; `typed` = the campuses whose figure the office typed. */
  previous: (CampusRow & { batch_id: number; label: string; year: number | null; typed: number[] })[];
  dates: ScheduleDates[];
};

export type ScheduleDates = { label: string; first: string | null; second: string | null };

export type BoardSettings = {
  batch_id: number;
  targets: Record<string, number | null>;
  previous: Record<string, Record<string, number | null>>;
  dates: ScheduleDates[];
};

/** One count for each metric (new, re_enrolled, ...), plus total_in and total_out. */
export type Counts = Record<string, number>;

export type DailyFilters = { month?: string; batch_id?: string; campus_id?: string };

/** GET /reports/daily-statistics. */
export type Daily = {
  month: string;
  today: string;
  batches: { id: number; label: string }[];
  campus_options: { id: number; label: string }[];
  in: Record<string, string>;
  out: Record<string, string>;
  days: (Counts & { date: string })[];
  total: Counts;
  campuses: { id: number; label: string; code: string | null; today: Counts; month: Counts }[];
};

export type TelegramSettings = { to: string; enabled: boolean; ready: boolean; send_at: string };

export const dailyApi = {
  board: (batchId: string | undefined, signal?: AbortSignal) => api.get<Board>("/reports/year-one", { query: { batch_id: batchId }, signal }),
  saveBoard: (settings: BoardSettings) => api.put<void>("/reports/year-one", settings),
  daily: (filters: DailyFilters, signal?: AbortSignal) => api.get<Daily>("/reports/daily-statistics", { query: filters, signal }),
  telegram: (signal?: AbortSignal) => api.get<TelegramSettings>("/reports/daily-statistics/telegram", { signal }),
  saveTelegram: (settings: { to: string; enabled: boolean }) => api.put<TelegramSettings>("/reports/daily-statistics/telegram", settings),
  sendTelegram: () => api.post<void>("/reports/daily-statistics/telegram/send"),
};
