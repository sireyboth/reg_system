"use client";

import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Card, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { dateText, KIND_PRIORITY, KINDS } from "./events";
import { monthGrid, type ViewProps } from "./month-view";

/** Twelve months at a glance; a coloured day has a date in the calendar. Tap it to open its month. */
export function YearView({ events, today, label, what, year, onYear, onOpen }: ViewProps & { year: number; onYear: (year: number) => void; onOpen: (date: string) => void }) {
  const byDay = Map.groupBy(events, (e) => e.date);

  return (
    <Card
      title={String(year)}
      actions={
        <div className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Previous year" onClick={() => onYear(year - 1)} />
          <IconButton icon={ChevronRight} label="Next year" onClick={() => onYear(year + 1)} />
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).map((month) => (
          <section key={month} aria-label={dateText(`${month}-01`, "en", { month: "long" })} className="rounded-2xl border border-white/60 bg-surface/55 p-3 backdrop-blur dark:border-white/10">
            <h3 className="mb-2 text-sm font-bold">{dateText(`${month}-01`, "en", { month: "long" })}</h3>
            <div className="grid grid-cols-7 gap-0.5 text-center text-xs tabular-nums">
              {monthGrid(month).map((date) => {
                if (!date.startsWith(month)) return <span key={date} />;
                const list = byDay.get(date) ?? [];
                const top = KIND_PRIORITY.find((k) => list.some((e) => e.kind === k));
                const names = list.map((e) => `${label(e)} ${what(e)}`).join(", ");
                return top ? (
                  <button key={date} type="button" title={names} aria-label={`${dateText(date)}: ${names}`} onClick={() => onOpen(date)} className={cn("aspect-square rounded-md font-bold text-white hover:opacity-80", KINDS[top].dot, date === today && "ring-2 ring-fg")}>
                    {Number(date.slice(8))}
                  </button>
                ) : (
                  <button key={date} type="button" aria-label={dateText(date)} onClick={() => onOpen(date)} className={cn("grid aspect-square place-items-center rounded-md text-fg-muted hover:bg-surface", date === today && "font-bold text-fg ring-2 ring-fg")}>{Number(date.slice(8))}</button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Card>
  );
}
