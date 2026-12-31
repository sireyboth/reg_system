import { dateText, daysBetween, KINDS } from "./events";
import type { AcademicEvent, MyCalendar } from "./api";

/** One step of a student's semester: a single date, or a start and its end. */
export type Step = { key: string; kind: AcademicEvent["kind"]; sitting: number; from: string; to: string; /** The first class day of the semester after the student's own. */ nextSemester: boolean };
type Say = (en: string, km: string) => string;

export const semesterOf = (e: AcademicEvent) => `${e.year_level}-${e.semester}`;

/** The intakes of a batch that has more than one: each has its own dates, and only the student knows theirs. */
export const intakesOf = (events: AcademicEvent[]) => [...new Set(events.map((e) => e.intake).filter(Boolean))].sort();

export const ofIntake = (events: AcademicEvent[], intake: number) => events.filter((e) => !e.intake || e.intake === intake);

export type Placement = Pick<MyCalendar, "year_level" | "semester">;

export function steps(events: AcademicEvent[], { year_level, semester }: Placement): Step[] {
  const found = new Map<string, Step>();
  for (const e of events) {
    // A start and its end share a key; single dates each get their own.
    const key = `${semesterOf(e)}-${e.kind}-${e.sitting}${e.phase ? "" : `-${e.date}`}`;
    const step = found.get(key);
    if (!step) found.set(key, { key, kind: e.kind, sitting: e.sitting, from: e.date, to: e.date, nextSemester: !!year_level && !!semester && (e.year_level !== year_level || e.semester !== semester) });
    else {
      if (e.date < step.from) step.from = e.date;
      if (e.date > step.to) step.to = e.date;
    }
  }
  return [...found.values()].sort((a, b) => a.from.localeCompare(b.from));
}

/** S1 and S2 of the registrar's sheet are the supplementary exams. */
export function stepName({ kind, sitting, nextSemester }: Step, t: Say) {
  if (nextSemester) return t("Next semester starts", "ចាប់ផ្តើមឆមាសបន្ទាប់");
  if (kind === "admission") return t(`Registration, supplementary exam ${sitting}`, `ចុះឈ្មោះប្រឡងសង លើកទី${sitting}`);
  if (kind === "result") return sitting ? t(`Result, supplementary exam ${sitting}`, `លទ្ធផលប្រឡងសង លើកទី${sitting}`) : t("Exam results", "ប្រកាសលទ្ធផលប្រឡង");
  return t(KINDS[kind].en, KINDS[kind].km);
}

/** The same step before it begins: "Classes start". */
export function comingName(step: Step, t: Say) {
  if (step.nextSemester) return stepName(step, t);
  if (step.kind === "term") return t("Classes start", "ចាប់ផ្តើមការសិក្សា");
  if (step.kind === "makeup") return t("Make-up classes start", "ចាប់ផ្តើមការសិក្សាសង");
  return stepName(step, t);
}

export const isNow = (s: Step, today: string) => s.from <= today && today <= s.to;

/** What is going on today, and what comes after it. */
export const nowAndNext = (list: Step[], today: string) => ({ now: list.find((s) => isNow(s, today)), coming: list.filter((s) => s.from > today) });

export function daysLeftText(days: number, t: Say) {
  return t(days === 1 ? "1 day left" : `${days} days left`, `នៅសល់ ${days} ថ្ងៃ`);
}

export const dayMonth = (iso: string, lang: "en" | "km", month: "short" | "long" = "short") => dateText(iso, lang, { day: "numeric", month });

const KHMER_WEEKDAYS = ["អាទិត្យ", "ច័ន្ទ", "អង្គារ", "ពុធ", "ព្រហស្បតិ៍", "សុក្រ", "សៅរ៍"];

/** Full date with its weekday. dateText prints no weekday in Khmer, so it is added here. */
export function longDate(iso: string, lang: "en" | "km") {
  const weekday = lang === "km" ? `ថ្ងៃ${KHMER_WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ` : "";
  return `${weekday}${dateText(iso, lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`;
}

export { daysBetween };
