"use client";

import { useState } from "react";
import { Check } from "@/components/icons";
import { usePublicLang } from "@/components/public";
import { Segments } from "@/components/student";
import { cn } from "@/lib/cn";
import type { AcademicEvent } from "./api";
import { dayMonth, daysBetween, daysLeftText, isNow, semesterOf, stepName, steps, type Placement, type Step } from "./student-steps";

/**
 * The student's semester as a list from top to bottom: finished, now and still to come, then the day the next
 * semester starts. A record without a year and semester gets every semester of the batch, one at a time.
 */
export function PlanView({ events, placement, today, onOpen }: { events: AcademicEvent[]; placement: Placement; today: string; onOpen: (step: Step) => void }) {
  const { t, lang } = usePublicLang();
  const everySemester = !placement.year_level || !placement.semester;
  const semesters = [...new Set([...events].sort((a, b) => a.year_level - b.year_level || a.semester - b.semester).map(semesterOf))];
  // Opens on the latest semester that has started; before the first one, on the first.
  const started = semesters.filter((s) => events.some((e) => semesterOf(e) === s && e.date <= today));
  const [chosen, setChosen] = useState(started.at(-1) ?? semesters[0]);
  const list = steps(everySemester ? events.filter((e) => semesterOf(e) === chosen) : events, placement);
  const next = steps(events, placement).find((s) => s.from > today);

  return (
    <>
      {everySemester && (
        <div className="pt-4">
          <Segments
            label={t("Semester", "ឆមាស")}
            value={chosen}
            onChange={setChosen}
            options={semesters.map((s) => {
              const [year, semester] = s.split("-");
              return { value: s, label: t(`Year ${year} · Sem ${semester}`, `ឆ្នាំទី${year} · ឆមាសទី${semester}`) };
            })}
          />
        </div>
      )}
      <ol className="pt-5">
        {list.map((step, i) => {
          const done = step.to < today;
          const now = isNow(step, today);
          return (
            <li key={step.key} aria-current={now ? "step" : undefined}>
              <button type="button" onClick={() => onOpen(step)} className="flex w-full gap-3.5 text-left">
                <span className="flex w-[26px] flex-col items-center self-stretch">
                  <span
                    className={cn(
                      "grid size-[26px] shrink-0 place-items-center rounded-full border-[2.5px] border-border-strong",
                      done && "border-(--st-done) bg-(--st-done) text-white",
                      now && "border-8 border-primary",
                    )}
                  >
                    {done && <Check size={15} aria-hidden="true" />}
                  </span>
                  {i < list.length - 1 && <span className={cn("w-0.5 flex-1", done ? "bg-(--st-done)" : "bg-border")} />}
                </span>
                <span className="min-w-0 flex-1 pb-[18px]">
                  <span className="block text-[16.5px] leading-[1.6] font-semibold">{stepName(step, t)}</span>
                  <span className="block text-[15px] leading-[1.6] text-fg-muted">
                    {step.from === step.to ? dayMonth(step.from, lang) : `${dayMonth(step.from, lang)} – ${dayMonth(step.to, lang)}`} {step.to.slice(0, 4)}
                  </span>
                </span>
                <span
                  className={cn(
                    "self-start text-sm leading-[1.7] whitespace-nowrap text-fg-muted",
                    now && "rounded-full bg-primary px-3 py-px font-bold text-primary-fg",
                    step.key === next?.key && "font-bold text-(--st-gold)",
                  )}
                >
                  {done ? t("Finished", "បានបញ្ចប់") : now ? t("Now", "ឥឡូវនេះ") : daysLeftText(daysBetween(today, step.from), t)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
