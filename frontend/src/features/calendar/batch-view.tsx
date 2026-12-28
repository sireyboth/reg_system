"use client";

import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AcademicEvent, Holiday } from "./api";
import { dateText, daysBetween, eventName, semesters, studyText, type Semester } from "./events";

const range = (from?: string, to?: string) => (from || to ? `${from ? dateText(from) : "?"} – ${to ? dateText(to) : "?"}` : "—");

/** Is this date for this group of students? A date without weekday/weekend or intake is for both. */
const belongsTo = (e: AcademicEvent, s: Semester) =>
  e.batch_id === s.batch_id && e.year_level === s.year_level && e.semester === s.semester && (!e.study || !s.study || e.study === s.study) && (!e.intake || !s.intake || e.intake === s.intake);

const lastDay = (s: Semester) => s.makeupEnd ?? s.end ?? s.start ?? "";

function status(s: Semester, today: string) {
  if (s.start && s.start > today) return { text: `Starts in ${daysBetween(today, s.start)} days`, className: "bg-cal-admission/18 text-fg" };
  if (lastDay(s) >= today) return { text: s.end && today > s.end ? "Make-up weeks" : "Studying now", className: "bg-cal-term/22 text-fg" };
  return { text: "Finished", className: "bg-cal-staff/18 text-fg-muted" };
}

/**
 * One card per batch: when each group of students starts next (the date to give a student who returns from
 * a suspension or transfers in), then every semester.
 */
export function BatchView({ events, holidays, today, batches, detailed }: { events: AcademicEvent[]; holidays: Holiday[]; today: string; batches: { id: number; code: string }[]; detailed?: boolean /** Also name the holidays and result dates of each semester. */ }) {
  const all = semesters(events);
  const shown = batches.filter((b) => all.some((s) => s.batch_id === b.id));
  if (!shown.length) return <Card><p className="text-sm text-fg-muted">No semester dates for this search.</p></Card>;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {shown.map((batch) => {
        const rows = all.filter((s) => s.batch_id === batch.id);
        // The first start still ahead, for each group of students.
        const next = [...new Map(rows.filter((s) => s.start && s.start >= today).reverse().map((s) => [`${s.study}-${s.intake}`, s])).values()]
          .sort((a, b) => a.start!.localeCompare(b.start!));
        return (
          <Card key={batch.id} title={batch.code}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-fg-muted">Next term starts</h3>
            {next.length === 0 ? (
              <p className="mb-4 rounded-xl bg-cal-makeup/18 px-3 py-2 text-sm">No start date ahead. Add the next semester to the calendar.</p>
            ) : (
              <ul className="mb-4 grid gap-2 sm:grid-cols-2">
                {next.map((s) => (
                  <li key={s.key} className="rounded-2xl border border-white/60 bg-linear-to-br from-cal-admission/25 to-cal-result/25 px-3 py-2 backdrop-blur dark:border-white/10">
                    <p className="text-lg font-bold tabular-nums">{dateText(s.start!)}</p>
                    <p className="text-sm">Year {s.year_level} · Semester {s.semester}</p>
                    <p className="text-xs text-fg-muted">{studyText(s) || "All students"} · in {daysBetween(today, s.start!)} days</p>
                  </li>
                ))}
              </ul>
            )}
            <ul className="space-y-2">
              {rows.map((s) => {
                const state = status(s, today);
                const inTerm = s.start && s.end ? holidays.filter((h) => h.date >= s.start! && h.date <= s.end!) : [];
                const off = inTerm.length;
                const results = detailed ? events.filter((e) => e.kind === "result" && belongsTo(e, s)).sort((a, b) => a.date.localeCompare(b.date)) : [];
                const total = s.start && s.end ? daysBetween(s.start, s.end) : 0;
                const done = total > 0 ? Math.min(100, Math.max(0, (daysBetween(s.start!, today) / total) * 100)) : 0;
                return (
                  <li key={s.key} className="rounded-xl border border-white/60 bg-surface/55 p-3 dark:border-white/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">
                        Year {s.year_level} · Semester {s.semester}
                        {studyText(s) && <span className="ml-2 text-xs font-medium text-fg-muted">{studyText(s)}</span>}
                      </p>
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", state.className)}>{state.text}</span>
                    </div>
                    <p className="mt-1 text-sm tabular-nums">Term: {range(s.start, s.end)}</p>
                    {off > 0 && <p className="text-sm text-fg-muted">Public holidays in term: {off} {off === 1 ? "day" : "days"}</p>}
                    {detailed && off > 0 && (
                      <ul className="ml-3 text-sm text-fg-muted">
                        {inTerm.map((h) => <li key={h.id}><span className="tabular-nums">{dateText(h.date)}</span> · {h.name_en}</li>)}
                      </ul>
                    )}
                    {(s.makeupStart || s.makeupEnd) && <p className="text-sm tabular-nums text-fg-muted">Make-up: {range(s.makeupStart, s.makeupEnd)}</p>}
                    {results.map((e) => <p key={e.id} className="text-sm font-semibold">{eventName(e)}: <span className="tabular-nums">{dateText(e.date)}</span></p>)}
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-fg/10" aria-hidden="true">
                      <div className="h-full rounded-full bg-linear-to-r from-cal-term to-cal-admission" style={{ width: `${done}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
