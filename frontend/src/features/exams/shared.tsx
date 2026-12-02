import { Badge } from "@/components/ui";
import type { ExamPeriodStatus } from "./api";

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const weekdayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });

const parse = (date: string) => new Date(`${date}T00:00:00`);

/** True when every word typed in the search box appears in at least one of the fields (case-insensitive). */
export function matches(query: string, ...fields: (string | number | null | undefined)[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = fields.filter((f) => f !== null && f !== undefined).join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

/** "3 Oct 2026" or "3 – 7 Oct 2026". */
export function formatRange(start: string, end: string): string {
  if (start === end) return dayFormat.format(parse(start));
  return `${dayFormat.format(parse(start))} – ${dayFormat.format(parse(end))}`;
}

/** "Sat 3 Oct" */
export function formatDay(date: string): string {
  return weekdayFormat.format(parse(date));
}

/** Every date from start to end, as YYYY-MM-DD. */
export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const d = parse(start);
  const last = parse(end);
  while (d <= last && out.length < 100) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export function StatusBadge({ status }: { status: ExamPeriodStatus }) {
  switch (status) {
    case "locked":
      return <Badge tone="primary" dot>Locked</Badge>;
    case "closed":
      return <Badge dot>Closed</Badge>;
    default:
      return <Badge tone="info" dot>Draft</Badge>;
  }
}
