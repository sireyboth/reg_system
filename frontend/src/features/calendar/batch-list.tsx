"use client";

import { useState } from "react";
import { CalendarDays } from "@/components/icons";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AcademicEvent, EventKind, Holiday } from "./api";
import { dateText, daysBetween, eventName, holidayEvent, KINDS, semesters, studentsSee, studyText, whenText } from "./events";

type Props = {
  code: string;
  /** This batch only, every kind. */
  events: AcademicEvent[];
  holidays: Holiday[];
  /** The kind picked in the colour legend, or "" for all. */
  kind: EventKind | "";
  today: string;
  onOpen: (date: string) => void;
  onCalendar: () => void;
};

const semesterOf = (e: AcademicEvent) => `${e.year_level}-${e.semester}`;
const termName = (key: string) => {
  const [year, semester] = key.split("-");
  return year === "0" ? "Before year 1" : `Year ${year} · Semester ${semester}`;
};

/** One batch's dates and nothing else: semester by semester, each in date order. */
export function BatchList({ code, events, holidays, kind, today, onOpen, onCalendar }: Props) {
  const [chosen, setChosen] = useState(""); // "3-1" = year 3 semester 1; "" = everything
  const terms = [...new Set(events.map(semesterOf))].sort();
  const shown = terms.includes(chosen) ? chosen : "";
  const next = semesters(events).filter((s) => s.start && s.start >= today);
  const pill = (on: boolean) => cn("min-h-9 shrink-0 rounded-full border px-3 text-sm font-semibold", on ? "border-primary bg-primary text-primary-fg" : "border-white/70 bg-surface/60 hover:bg-surface dark:border-white/10");

  const groups = terms.filter((term) => !shown || term === shown).map((term) => {
    const own = events.filter((e) => semesterOf(e) === term);
    // Holidays during this semester's classes.
    const classes = own.filter((e) => e.kind === "term").map((e) => e.date).sort();
    const off = classes.length ? holidays.filter((h) => h.date >= classes[0] && h.date <= classes.at(-1)!).map(holidayEvent) : [];
    return { term, rows: [...own, ...off].filter((e) => !kind || e.kind === kind).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id) };
  }).filter((g) => g.rows.length);

  return (
    <div className="space-y-4">
      <Card title={`${code} dates`} actions={<Button variant="outline" size="sm" leftIcon={CalendarDays} onClick={onCalendar}>Calendar</Button>}>
        <div className="tab-strip flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Semester">
          <button type="button" aria-pressed={!shown} className={pill(!shown)} onClick={() => setChosen("")}>All semesters</button>
          {terms.map((term) => (
            <button key={term} type="button" aria-pressed={term === shown} className={pill(term === shown)} onClick={() => setChosen(term)}>{termName(term)}</button>
          ))}
        </div>
        {next.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {next.map((s) => (
              <li key={s.key} className="rounded-xl bg-cal-term/18 px-3 py-2 text-sm">
                <b>{termName(`${s.year_level}-${s.semester}`)} starts {dateText(s.start!)}</b>
                <span className="block text-xs text-fg-muted">{studyText(s) || "All students"} · in {daysBetween(today, s.start!)} days</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {groups.length === 0 && <Card><p className="text-sm text-fg-muted">No dates to show for {code}.</p></Card>}
      {groups.map(({ term, rows }) => {
        const upcoming = rows.find((e) => e.date >= today)?.date;
        return (
          <Card key={term} title={termName(term)}>
            <ol className="divide-y divide-border">
              {rows.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => onOpen(e.date)} className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface", e.date === upcoming && "bg-primary-soft")}>
                    <span className={cn("w-32 shrink-0 text-sm font-semibold tabular-nums", e.date < today && "text-fg-muted")}>{dateText(e.date, "en", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}</span>
                    <span className={cn("h-8 w-1.5 shrink-0 rounded-full", KINDS[e.kind].dot)} />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-sm font-semibold", e.date < today && "text-fg-muted")}>{eventName(e)}</span>
                      {e.kind !== "holiday" && !studentsSee(e) && <span className="text-xs text-fg-muted">Staff only</span>}
                    </span>
                    {e.date === upcoming && <span className="shrink-0 text-xs font-semibold text-primary">{whenText(today, e.date)}</span>}
                  </button>
                </li>
              ))}
            </ol>
          </Card>
        );
      })}
    </div>
  );
}
