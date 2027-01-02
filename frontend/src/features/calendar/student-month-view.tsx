"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { usePublicLang } from "@/components/public";
import { cn } from "@/lib/cn";
import { KHMER_MONTHS } from "@/features/exams/roster-sheet";
import { comingName, isNow, longDate, stepName, type Step } from "./student-steps";

/** Monday first. */
export const WEEKDAYS = [
  ["M", "ច"],
  ["T", "អ"],
  ["W", "ព"],
  ["T", "ព្រ"],
  ["F", "សុ"],
  ["S", "ស"],
  ["S", "អា"],
];
/** Background of a day inside a period. Full class names on purpose: Tailwind only builds what it can read. */
const PERIOD: Partial<Record<Step["kind"], string>> = { term: "bg-(--st-term)", makeup: "bg-(--st-makeup)", admission: "bg-(--st-admission)" };
const RESULT = "bg-(--st-result) font-bold text-(--app-on)";

const monthOf = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
const isoOf = (month: number, day: number) => new Date(Date.UTC(Math.floor(month / 12), month % 12, day)).toISOString().slice(0, 10);

/** One month with the student's periods in colour; tapping a day says what is on it. */
export function MonthView({ list, today }: { list: Step[]; today: string }) {
  const { t, lang } = usePublicLang();
  const [month, setMonth] = useState(monthOf(today));
  const [picked, setPicked] = useState(today);
  const first = Math.min(monthOf(today), ...list.map((s) => monthOf(s.from)));
  const last = Math.max(monthOf(today), ...list.map((s) => monthOf(s.to)));

  const year = Math.floor(month / 12);
  const size = new Date(Date.UTC(year, (month % 12) + 1, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(year, month % 12, 1)).getUTCDay() + 6) % 7; // weeks start on Monday
  const name = lang === "km" ? `${KHMER_MONTHS[month % 12]} ${year}` : new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(year, month % 12, 1));
  const on = (day: string) => list.filter((s) => isNow(s, day));

  const go = (to: number) => {
    setMonth(to);
    // Today in this month; elsewhere the first date of the month, so the box below is not empty.
    setPicked(to === monthOf(today) ? today : (list.find((s) => monthOf(s.from) === to)?.from ?? isoOf(to, 1)));
  };
  const arrow = "grid size-[46px] place-items-center rounded-full bg-surface-muted hover:bg-surface-hover disabled:opacity-35";

  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className={arrow} disabled={month <= first} onClick={() => go(month - 1)} aria-label={t("Previous month", "ខែមុន")}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <h2 className="text-xl leading-[1.7] font-bold" aria-live="polite">
          {name}
        </h2>
        <button type="button" className={arrow} disabled={month >= last} onClick={() => go(month + 1)} aria-label={t("Next month", "ខែបន្ទាប់")}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-y-1">
        {WEEKDAYS.map(([en, km], i) => (
          <span key={i} aria-hidden="true" className="text-center text-sm leading-[2] text-fg-muted">
            {t(en, km)}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`blank-${i}`} />
        ))}
        {Array.from({ length: size }, (_, i) => {
          const n = i + 1;
          const day = isoOf(month, n);
          const column = (lead + i) % 7;
          const steps = on(day);
          const period = steps.find((s) => s.from !== s.to);
          const single = steps.find((s) => s.from === s.to);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={day === picked}
              aria-label={[longDate(day, lang), ...steps.map((s) => stepName(s, t))].join(", ")}
              onClick={() => setPicked(day)}
              className={cn(
                "grid h-[46px] place-items-center text-[17px] lg:h-[60px]",
                period && PERIOD[period.kind],
                period && (day === period.from || column === 0 || n === 1) && "rounded-l-full",
                period && (day === period.to || column === 6 || n === size) && "rounded-r-full",
              )}
            >
              <span
                className={cn(
                  "grid size-[38px] place-items-center rounded-full lg:size-[46px]",
                  single && (PERIOD[single.kind] ?? RESULT),
                  day === today && "bg-primary font-bold text-primary-fg",
                  day === picked && "outline-[2.5px] -outline-offset-1 outline-fg outline-solid",
                )}
              >
                {n}
              </span>
            </button>
          );
        })}
      </div>

      <div aria-live="polite" className="mt-3.5 rounded-[18px] bg-surface-muted px-4 py-3">
        <p className="text-sm leading-[1.7] text-fg-muted">{longDate(picked, lang)}</p>
        {on(picked).map((s) => (
          <p key={s.key} className="text-base leading-[1.7] font-semibold">
            {picked === s.from && s.from !== s.to ? comingName(s, t) : stepName(s, t)}
          </p>
        ))}
        {on(picked).length === 0 && <p className="text-base leading-[1.7]">{t("Nothing on this day", "គ្មានព្រឹត្តិការណ៍ក្នុងថ្ងៃនេះ")}</p>}
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm xl:grid-cols-4 leading-[1.7]">
        {[
          [PERIOD.term, t("Classes", "ការសិក្សា")],
          [PERIOD.makeup, t("Make-up classes", "ការសិក្សាសង")],
          [PERIOD.admission, t("Exam registration", "ចុះឈ្មោះប្រឡងសង")],
          [RESULT, t("Results", "លទ្ធផល")],
        ].map(([colour, label]) => (
          <li key={label} className="flex items-center gap-2">
            <span aria-hidden="true" className={cn("size-[18px] shrink-0 rounded-md", colour)} />
            {label}
          </li>
        ))}
      </ul>
    </>
  );
}
