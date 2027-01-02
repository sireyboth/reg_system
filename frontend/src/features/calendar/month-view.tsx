"use client";

import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button, Card, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AcademicEvent } from "./api";
import { dateText, daysBetween, eventName, KINDS, whenText } from "./events";

const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The days of a month's grid, Monday first, with the days of the months around it that fill the weeks. */
export function monthGrid(month: string): string[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), i - lead + 1)).toISOString().slice(0, 10));
}

const shiftMonth = (month: string, by: number) => {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
};

export type ViewProps = {
  events: AcademicEvent[];
  today: string;
  /** "B22 Y3S1" of an event. */
  label: (e: AcademicEvent) => string;
  /** The event's own words, without the batch and semester. */
  what: (e: AcademicEvent) => string;
};

type Props = Omit<ViewProps, "what"> & {
  month: string;
  day: string;
  onMonth: (month: string) => void;
  /** Opens the day large. */
  onDay: (day: string) => void;
};

/** A small calendar to move around, and beside it the month's dates in order, one block per day. */
export function MonthView({ events, today, label, month, day, onMonth, onDay }: Props) {
  const byDay = Map.groupBy(events, (e) => e.date);
  const days = [...byDay.keys()].filter((date) => date.startsWith(month)).sort();
  const title = dateText(`${month}-01`, "en", { month: "long", year: "numeric" });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Card
        className="lg:sticky lg:top-24"
        title={title}
        actions={
          <div className="flex items-center gap-1">
            <IconButton icon={ChevronLeft} label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))} />
            <Button variant="outline" size="sm" onClick={() => onMonth(today.slice(0, 7))}>Today</Button>
            <IconButton icon={ChevronRight} label="Next month" onClick={() => onMonth(shiftMonth(month, 1))} />
          </div>
        }
      >
        <MonthGrid month={month} today={today} byDay={byDay} day={day} onDay={onDay} />
      </Card>

      <Card title={`Dates in ${title}`}>
        {days.length === 0 ? (
          <p className="text-sm text-fg-muted">No date in this month.</p>
        ) : (
          <DayList days={days} byDay={byDay} today={today} label={label} onDay={onDay} />
        )}
      </Card>
    </div>
  );
}

type ByDay = Map<string, AcademicEvent[]>;

/** The weeks of one month, a dot for each kind of date on a day. */
export function MonthGrid({ month, today, byDay, day, onDay, marked }: { month: string; today: string; byDay: ByDay; day?: string; onDay: (day: string) => void; marked?: Set<string> }) {
  return (
    <div className="grid grid-cols-7 gap-1 text-center">
      {WEEKDAY_NAMES.map((name, i) => (
        <div key={name} className={cn("text-xs font-semibold uppercase", i > 4 ? "text-cal-exam" : "text-fg-muted")}>{name}</div>
      ))}
      {monthGrid(month).map((date) => {
        if (!date.startsWith(month)) return <span key={date} />;
        const kinds = [...new Set((byDay.get(date) ?? []).map((e) => e.kind))];
        return (
          <button
            key={date}
            type="button"
            onClick={() => onDay(date)}
            aria-pressed={day === undefined ? undefined : date === day}
            aria-label={`${dateText(date)}, dates: ${byDay.get(date)?.length ?? 0}${marked?.has(date) ? ", work plan activity" : ""}`}
            className={cn("flex aspect-square flex-col items-center justify-center gap-1 rounded-xl text-sm tabular-nums hover:bg-surface", (kinds.length > 0 || marked?.has(date)) && "bg-surface/70 font-bold", date === day && "ring-2 ring-primary", date === today && "bg-primary text-primary-fg hover:bg-primary")}
          >
            {Number(date.slice(8))}
            <span className="flex h-1.5 gap-0.5">
              {kinds.slice(0, 4).map((kind) => <span key={kind} className={cn("size-1.5 rounded-full", KINDS[kind].dot)} />)}
              {/* A square, so it is not mistaken for a kind of academic date. */}
              {marked?.has(date) && <span className="size-1.5 bg-current" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Dates in order, one block per day. */
export function DayList({ days, byDay, today, label, onDay }: { days: string[]; byDay: ByDay; today: string; label: ViewProps["label"]; onDay: (day: string) => void }) {
  // "B22 Y3S1": the name beside it already says weekday, weekend or intake.
  const tag = (e: AcademicEvent) => label(e).replace(/( W[DK])?( \(\d\))?$/, "");

  return (
    <ol className="divide-y divide-border">
      {days.map((date) => (
        <li key={date}>
          <button type="button" onClick={() => onDay(date)} className={cn("flex w-full gap-4 rounded-xl px-2 py-3 text-left hover:bg-surface", date === today && "bg-primary-soft")}>
            <span className={cn("w-12 shrink-0 text-center", date < today && "text-fg-muted")}>
              <span className="block text-2xl font-bold leading-none tabular-nums">{Number(date.slice(8))}</span>
              <span className="text-xs uppercase">{dateText(date, "en", { weekday: "short" })}</span>
              <span className="block text-xs text-fg-muted">{dateText(date, "en", { month: "short" })}</span>
            </span>
            {/* The same event of several batches is one line with a tag for each. */}
            <span className="min-w-0 flex-1 space-y-2">
              {/* The same 3 days ahead as the Telegram reminder. */}
              {date >= today && daysBetween(today, date) <= 3 && (
                <span className="inline-block rounded-full bg-primary px-2 text-xs font-bold leading-5 text-primary-fg">{whenText(today, date)}</span>
              )}
              {[...Map.groupBy(byDay.get(date)!, eventName)].map(([name, list]) => (
                <span key={name} className="flex gap-3">
                  <span className={cn("w-1.5 shrink-0 rounded-full", KINDS[list[0].kind].dot)} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{name}</span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {[...new Set(list.map(tag))].map((text) => (
                        <span key={text} className={cn("rounded-md px-2 text-xs font-semibold leading-5", KINDS[list[0].kind].className)}>{text}</span>
                      ))}
                    </span>
                  </span>
                </span>
              ))}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
