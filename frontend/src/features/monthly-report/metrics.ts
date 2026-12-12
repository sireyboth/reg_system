import type { MetricKey } from "./api";

/** Figures where a rise is bad news: their increase is shown in red, their decrease in green. */
export const UP_IS_BAD = new Set<MetricKey>(["unpaid", "drop", "campus_move_out", "deferred", "dropout", "other", "absent"]);

/** "good" / "bad" / "none" for a change in `metric`. */
export function verdict(metric: MetricKey, change: number): "good" | "bad" | "none" {
  if (change === 0) return "none";
  return change > 0 !== UP_IS_BAD.has(metric) ? "good" : "bad";
}

/** Change as a percentage of `before`, one decimal; null when there was nothing before. */
export function percentChange(before: number, after: number): number | null {
  return before > 0 ? Math.round(((after - before) / before) * 1000) / 10 : null;
}
