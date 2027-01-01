"use client";

import { useState } from "react";
import { Card, EmptyState, ErrorState, PageSkeleton, Select } from "@/components/ui";
import { CalendarDays } from "@/components/icons";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { awpApi, UNIT_ORDER, UNITS } from "./api";
import { shortDate, unitStyle } from "./ui";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The Gantt chart of one unit at a time, shown under the dashboard. */
export function GanttChart({ year }: { year: number }) {
  const [unit, setUnit] = useState(String(UNIT_ORDER[0]));
  const request = useRequest((signal) => awpApi.activities(year, Number(unit), signal), ["awp", year, unit]);
  const from = Date.UTC(year, 0, 1);
  const length = Date.UTC(year + 1, 0, 1) - from;
  /** Where a date falls in the plan year, in percent; dates outside it stop at the edge. */
  const at = (date: string, plusDays = 0) => Math.min(100, Math.max(0, (100 * (Date.parse(`${date}T00:00:00Z`) + plusDays * 86_400_000 - from)) / length));
  const rows = (request.data ?? []).filter((r) => r.start_date && r.due_date && at(r.due_date, 1) > 0 && at(r.start_date) < 100);

  return (
    <section aria-label="Gantt chart" className="mt-6">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-bold">
          Gantt chart {year} <span className="text-sm font-normal text-fg-muted">· activities with a start date and days</span>
        </h2>
        <Select aria-label="Team" className="w-full md:w-80" value={unit} onValueChange={setUnit} options={UNIT_ORDER.map((n) => ({ value: String(n), label: UNITS[n] }))} />
      </div>
      {request.error ? (
        <ErrorState onRetry={request.refetch} />
      ) : !request.data ? (
        <PageSkeleton />
      ) : rows.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Nothing to draw" description={`No activity of this team has dates in ${year}.`} />
      ) : (
        <Card flush>
          <p className="border-b border-border px-3 py-2 text-xs text-fg-muted">Solid band: main activity · Coloured bar: activity · Faded with ✓: done · Red outline: overdue</p>
          <div className="max-h-[70dvh] overflow-auto" style={unitStyle(Number(unit))}>
            <div className="min-w-[980px] text-sm max-sm:min-w-[760px]">
              <div className="sticky top-0 z-10 flex bg-surface-muted text-xs font-semibold uppercase text-fg-muted">
                <div className="sticky left-0 z-10 w-80 shrink-0 bg-surface-muted px-3 py-2 max-sm:w-36">Activity</div>
                <div className="grid flex-1 grid-cols-12">
                  {MONTHS.map((m) => (
                    <div key={m} className="border-l border-border py-2 text-center">{m}</div>
                  ))}
                </div>
              </div>
              {rows.map((r) => (
                <div key={r.id} className={cn("flex border-t border-border", r.heading ? "border-t-4 border-t-surface bg-(--unit) font-bold text-white" : "even:bg-[color-mix(in_srgb,var(--unit)_9%,transparent)]")}>
                  <div className={cn("sticky left-0 z-[1] w-80 shrink-0 truncate border-l-[6px] border-l-(--unit) px-3 py-1.5 max-sm:w-36 max-sm:px-2 max-sm:text-xs", r.heading ? "bg-(--unit) py-2 text-[15px]" : "bg-surface")} title={`${r.wbs} ${r.name}`}>
                    {r.status === "done" && !r.heading && "✓ "}
                    {r.wbs} {r.name}
                  </div>
                  <div className="relative flex-1">
                    <div
                      title={`${shortDate(r.start_date)} to ${shortDate(r.due_date)} · ${r.percent}%`}
                      className={cn("absolute top-1.5 h-4 min-w-1 rounded-sm bg-(--unit)", r.heading && "top-3 bg-white", !r.heading && r.status === "done" && "opacity-45", !r.heading && r.overdue && "ring-2 ring-danger")}
                      style={{ left: `${at(r.start_date!)}%`, width: `${at(r.due_date!, 1) - at(r.start_date!)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}
    </section>
  );
}
