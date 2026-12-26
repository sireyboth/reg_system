import { KHMER_MONTHS } from "@/features/exams/roster-sheet";
import type { AcademicEvent, EventKind, Holiday } from "./api";

/**
 * Names (English / Khmer) and colour of each kind of date. Full class names on purpose: Tailwind only
 * builds the classes it can read in the source.
 */
export const KINDS: Record<EventKind, { en: string; km: string; className: string; dot: string }> = {
  term: { en: "Classes", km: "ការសិក្សា", className: "bg-cal-term/18 text-fg", dot: "bg-cal-term" },
  makeup: { en: "Make-up classes", km: "ការសិក្សាសង", className: "bg-cal-makeup/18 text-fg", dot: "bg-cal-makeup" },
  admission_notice: { en: "Exam admission announced", km: "ប្រកាសការចុះឈ្មោះប្រឡង", className: "bg-cal-notice/18 text-fg", dot: "bg-cal-notice" },
  admission: { en: "Exam admission", km: "ចុះឈ្មោះប្រឡង", className: "bg-cal-admission/18 text-fg", dot: "bg-cal-admission" },
  exam: { en: "Exam", km: "ប្រឡង", className: "bg-cal-exam/18 text-fg", dot: "bg-cal-exam" },
  result: { en: "Results", km: "លទ្ធផល", className: "bg-cal-result/18 text-fg", dot: "bg-cal-result" },
  appeal: { en: "Result appeal", km: "ការតវ៉ាលទ្ធផល", className: "bg-cal-appeal/18 text-fg", dot: "bg-cal-appeal" },
  scholarship: { en: "Scholarship", km: "អាហារូបករណ៍", className: "bg-cal-scholarship/18 text-fg", dot: "bg-cal-scholarship" },
  staff: { en: "Staff (e-grade, exam papers)", km: "សម្រាប់បុគ្គលិក", className: "bg-cal-staff/18 text-fg", dot: "bg-cal-staff" },
  other: { en: "Other", km: "ផ្សេងៗ", className: "bg-cal-other/18 text-fg", dot: "bg-cal-other" },
  holiday: { en: "Public holiday", km: "ថ្ងៃឈប់សម្រាក", className: "bg-cal-holiday/22 text-fg", dot: "bg-cal-holiday" },
};

/** When one day has several dates, the first of these colours it in the year view. */
export const KIND_PRIORITY: EventKind[] = ["holiday", "exam", "result", "admission", "term", "makeup", "appeal", "admission_notice", "scholarship", "other", "staff"];

/** Today in Phnom Penh as Y-m-d, whatever the clock of the device says about time zones. */
export const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh" }).format(new Date());

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** "Today", "In 3 days" or "5 days ago". */
export function whenText(today: string, date: string) {
  const days = daysBetween(today, date);
  if (!days) return "Today";
  const count = `${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"}`;
  return days > 0 ? `In ${count}` : `${count} ago`;
}

export function dateText(iso: string, lang: "en" | "km" = "en", options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  // Many phones and browsers have no Khmer date names and would print English ones.
  if (lang === "km") return `${Number(iso.slice(8))} ${KHMER_MONTHS[Number(iso.slice(5, 7)) - 1]}${options.year ? ` ${iso.slice(0, 4)}` : ""}`;
  return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/** A holiday as a calendar date of every batch. The id is negative so it never equals an event's. */
export const holidayEvent = (h: Holiday): AcademicEvent => ({ id: -h.id, batch_id: 0, year_level: 0, semester: 0, study: "", intake: 0, kind: "holiday", phase: "", sitting: 0, title: h.name_en, name_km: h.name_km, date: h.date });

/** "B22 Y3S1" — who a date is for, with weekend and intake when it matters. */
export function groupText(e: AcademicEvent, batch: string) {
  const term = e.year_level ? ` Y${e.year_level}S${e.semester}` : "";
  return `${batch}${term}${e.study === "weekend" ? " WK" : e.study === "weekday" ? " WD" : ""}${e.intake ? ` (${e.intake})` : ""}`;
}

/** The class weeks of one group of students in one semester, from the start and end events. */
export type Semester = { key: string; batch_id: number; year_level: number; semester: number; study: AcademicEvent["study"]; intake: number; start?: string; end?: string; makeupStart?: string; makeupEnd?: string };

export function semesters(events: AcademicEvent[]): Semester[] {
  const found = new Map<string, Semester>();
  for (const e of events) {
    if ((e.kind !== "term" && e.kind !== "makeup") || !e.year_level) continue;
    const key = `${e.batch_id}-${e.year_level}-${e.semester}-${e.study}-${e.intake}`;
    const row = found.get(key) ?? { key, batch_id: e.batch_id, year_level: e.year_level, semester: e.semester, study: e.study, intake: e.intake };
    if (e.phase === "start") row[e.kind === "term" ? "start" : "makeupStart"] = e.date;
    if (e.phase === "end") row[e.kind === "term" ? "end" : "makeupEnd"] = e.date;
    found.set(key, row);
  }
  return [...found.values()].sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
}

export const studyText = (s: Pick<Semester, "study" | "intake">) => [s.study === "weekend" ? "Weekend" : s.study === "weekday" ? "Weekday" : "", s.intake ? `Intake ${s.intake}` : ""].filter(Boolean).join(" · ");

/** The words written inside a day, clearer than the registrar's short ones ("WD MU End"). */
export function eventName(e: AcademicEvent) {
  if (e.kind === "holiday") return e.title;
  const who = [e.study === "weekend" ? "WK" : e.study === "weekday" ? "WD" : "", e.intake ? `(${e.intake})` : ""].filter(Boolean).join(" ");
  const edge = e.phase === "start" ? " starts" : e.phase === "end" ? " ends" : "";
  // In the registrar's sheet "S1" and "S2" are the supplementary exams.
  const supplementary = e.sitting ? `Supplementary exam ${e.sitting}` : "";
  const names: Partial<Record<EventKind, string>> = {
    term: "Term",
    makeup: "Make-up class",
    admission_notice: supplementary ? `${supplementary} admission announced` : "Admission announced",
    admission: supplementary ? `${supplementary} admission` : "Exam admission",
    exam: supplementary || "Exam",
    result: supplementary ? `${supplementary} result` : "Result announcement",
    appeal: supplementary ? `${supplementary} result appeal` : "Result appeal",
    scholarship: "Scholarship",
  };
  // Staff and other dates have no fixed name: keep the sheet's words, without the batch and semester.
  const name = names[e.kind] ?? (e.title.replace(/^B\s*\d+\s*(Y\s*\d\s*S\s*\d)?\s*(\(\d\))?\s*/i, "") || e.title);
  return `${name}${names[e.kind] ? edge : ""}${who ? ` · ${who}` : ""}`;
}

/** The dates students see; the server decides (AcademicEvent::shownToStudents), this only labels them for staff. */
export const studentsSee = (e: Pick<AcademicEvent, "kind" | "phase" | "sitting">) =>
  ((e.kind === "term" || e.kind === "makeup") && !!e.phase) || e.kind === "result" || (e.kind === "admission" && e.sitting > 0);
