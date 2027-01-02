import { downloadFile } from "@/features/students/api";
import { api } from "@/lib/api";

/** Figures keyed by campus id, and their total. */
export type CampusRow = { values: Record<string, number | null>; total: number | null };

/** GET /reports/year-one: students who paid to enter Year 1. */
export type Board = {
  batch_id: number | null;
  batch_label: string | null;
  batches: { id: number; label: string }[];
  /** The day shown. */
  date: string;
  today: string;
  /** "live" = today; "saved" = as kept that day; "calculated" = counted from Date Register; "closed" = the season's final figures. */
  source: "live" | "saved" | "calculated" | "closed";
  /** The enrolment season was closed on this day; null while it is open. */
  closed: { date: string; by: string | null } | null;
  saved_at: string | null;
  /** "4:23 PM"; null for a past day that was not saved. */
  time: string | null;
  batch_number: number;
  campuses: { id: number; label: string }[];
  paid_today: CampusRow;
  /** Missing on days saved before female students were counted. */
  female_today?: CampusRow;
  female_total?: CampusRow;
  target: CampusRow;
  percent: CampusRow;
  /** `typed` = the campuses whose figure the office typed. */
  intakes: (CampusRow & { label: string; typed?: number[] })[];
  total: CampusRow & { label: string; year: number | null };
  /** Earlier batches; `typed` = the campuses whose figure the office typed. */
  previous: (CampusRow & { batch_id: number; label: string; year: number | null; typed: number[] })[];
  dates: ScheduleDates[];
  /** The month of `date`, newest day first. */
  days: BoardDay[];
};

export type BoardDay = {
  date: string;
  source: Board["source"];
  /** Total per campus at the end of the day, and the rise since the day before. */
  values: Record<string, number>;
  change: Record<string, number>;
  total: number;
  total_change: number;
  percent: number | null;
  /** Who registered that day. */
  registered: { campus_id: number; shift: string; major: string; total: number; female: number }[];
};

export type ScheduleDates = { label: string; first: string | null; second: string | null };

export type BoardSettings = {
  batch_id: number;
  targets: Record<string, number | null>;
  previous: Record<string, Record<string, number | null>>;
  intakes: Record<string, Record<string, number | null>>;
  names: Record<string, string>;
  dates: ScheduleDates[];
};

/** One count for each metric (new, re_enrolled, ...), plus total_in and total_out. */
export type Counts = Record<string, number>;

export type BoardFilters = { batch_id?: string; date?: string };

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
  /** Campuses with something in the month: the tables. */
  campuses: CampusCounts[];
  /** Every campus in use: the big cards. */
  campus_cards: CampusCounts[];
};

export type CampusCounts = { id: number; label: string; code: string | null; today: Counts; month: Counts };

export type Short = { new: number; in: number; out: number };

export type DayLine = { label: string; today: Short; month: Short; studying: number };

export type DayStudent = {
  code: string;
  name: string;
  kind: keyof Short;
  type: string;
  batch: string;
  year: number | null;
  shift: string;
  faculty: string;
  major: string;
  campus: string;
};

export type DayFilters = { date?: string; batch_id?: string; campus_id?: string };

/** GET /reports/daily-statistics/day. */
export type DayReport = {
  date: string;
  today: string;
  total: { today: Short; month: Short; studying: number };
  by_batch: DayLine[];
  by_faculty: DayLine[];
  by_major: DayLine[];
  students: DayStudent[];
};

export type TelegramSettings = { to: string; enabled: boolean; ready: boolean; send_at: string };

export const dailyApi = {
  day: (filters: DayFilters, signal?: AbortSignal) => api.get<DayReport>("/reports/daily-statistics/day", { query: filters, signal }),
  exportDay: (filters: DayFilters) => downloadFile("/reports/daily-statistics/day/export", filters, "daily-report.xlsx"),
  board: (filters: BoardFilters, signal?: AbortSignal) => api.get<Board>("/reports/year-one", { query: filters, signal }),
  saveBoard: (settings: BoardSettings) => api.put<void>("/reports/year-one", settings),
  closeSeason: (batch_id: number) => api.post<void>("/reports/year-one/close", { batch_id }),
  reopenSeason: (batch_id: number) => api.post<void>("/reports/year-one/reopen", { batch_id }),
  daily: (filters: DailyFilters, signal?: AbortSignal) => api.get<Daily>("/reports/daily-statistics", { query: filters, signal }),
  telegram: (signal?: AbortSignal) => api.get<TelegramSettings>("/reports/daily-statistics/telegram", { signal }),
  saveTelegram: (settings: { to: string; enabled: boolean }) => api.put<TelegramSettings>("/reports/daily-statistics/telegram", settings),
  sendTelegram: () => api.post<void>("/reports/daily-statistics/telegram/send"),
};
