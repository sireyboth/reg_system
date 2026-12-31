"use client";

import { useState } from "react";
import { Card, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { EnrollmentTrends } from "./api";
import { niceMax } from "./axis";

const nf = new Intl.NumberFormat("en-US");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Group = "month" | "year" | "batch";
type SeriesKey = "active" | "drop" | "new";

/** Same colours as the rest of the trends page: Active blue, Drop rose; New green. */
const SERIES: { key: SeriesKey; label: string; color: string; hint: string }[] = [
  { key: "active", label: "Active", color: "#2563eb", hint: "Studying, from the saved month" },
  { key: "drop", label: "Drop out", color: "#e11d48", hint: "Moved out + dropped out + deferred, from the saved month" },
  { key: "new", label: "New enrolments", color: "#059669", hint: "From each student's register date" },
];

type Column = { key: string; label: string; values: Record<SeriesKey, number | null> };

/** Columns for each grouping. Active and Drop exist only for saved months; New comes from register dates. */
function columnsFor(data: EnrollmentTrends, group: Group): { columns: Column[]; note: string } {
  const snapshotByMonth = new Map(data.snapshots.map((s) => [s.month, s]));
  const regs = new Map(data.registrations.years.map((y) => [y.year, y.months]));

  if (group === "month") {
    // The 12 months up to the registrations month (this month by default).
    const [y, m] = data.registrations.month.split("-").map(Number);
    const columns: Column[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(y, m - 1 - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const snap = snapshotByMonth.get(key);
      columns.push({
        key,
        label: `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
        values: {
          active: snap ? snap.values.active : null,
          drop: snap ? snap.values.drop : null,
          new: regs.get(d.getFullYear())?.[d.getMonth()] ?? 0,
        },
      });
    }
    return { columns, note: "Last 12 months. Active and Drop show only for months saved on the Monthly Report page; New counts students by their register date." };
  }

  if (group === "year") {
    const columns = data.registrations.years.map(({ year, months }) => {
      // Active and Drop are head counts, so a year shows its latest saved month (they do not add up).
      const last = data.snapshots.filter((s) => s.month.startsWith(`${year}-`)).at(-1);
      return {
        key: String(year),
        label: last ? `${year} (${last.label.split(" ")[0]})` : String(year),
        values: { active: last ? last.values.active : null, drop: last ? last.values.drop : null, new: months.reduce((a, b) => a + b, 0) },
      };
    });
    return { columns, note: "New is every registration in the year. Active and Drop are head counts, so each year shows its latest saved month (in brackets)." };
  }

  const b = data.by_batch;
  return {
    // A batch with no student at all is left out.
    columns: b.rows.filter((r) => r.active + r.drop + r.new > 0).map((r) => ({ key: String(r.id), label: r.label, values: { active: b.month ? r.active : null, drop: b.month ? r.drop : null, new: r.new } })),
    note: b.month
      ? `Active and Drop in ${b.month_label} (the latest saved month). New is every student registered in the batch.`
      : "No month saved yet, so only New (every student registered in the batch) is shown.",
  };
}


/** Active, Drop and New side by side for each month, year or batch. */
export function ComparisonCard({ data }: { data: EnrollmentTrends }) {
  const [group, setGroup] = useState<Group>("month");
  const [hidden, setHidden] = useState<Set<SeriesKey>>(new Set());
  const { columns, note } = columnsFor(data, group);
  const shown = SERIES.filter((s) => !hidden.has(s.key));
  const max = niceMax(Math.max(0, ...columns.flatMap((c) => shown.map((s) => c.values[s.key] ?? 0))));
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((t) => Math.round(max * t));

  const toggle = (key: SeriesKey) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(key)) next.delete(key);
      else if (next.size < SERIES.length - 1) next.add(key); // keep at least one series
      return next;
    });

  return (
    <Card
      title="Active, drop and new enrolments"
      description="Click a legend name to hide or show it."
      actions={
        <Tabs<Group>
          variant="segmented"
          label="Group by"
          value={group}
          onChange={setGroup}
          items={[
            { value: "month", label: "By month" },
            { value: "year", label: "By year" },
            { value: "batch", label: "By batch" },
          ]}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <ul className="flex flex-wrap gap-2" aria-label="Series">
          {SERIES.map((s) => {
            const off = hidden.has(s.key);
            return (
              <li key={s.key}>
                <button
                  type="button"
                  aria-pressed={!off}
                  title={s.hint}
                  onClick={() => toggle(s.key)}
                  className={cn("inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-sm transition-colors hover:bg-surface-hover", off && "opacity-45")}
                >
                  <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
                  <span className="font-medium">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {columns.length === 0 ? (
          <p className="py-10 text-center text-sm text-fg-muted">Nothing to compare yet for these filters.</p>
        ) : (
          <figure
            role="img"
            aria-label={`Active, drop and new enrolments by ${group}: ${columns
              .map((c) => `${c.label}: ${shown.map((s) => `${s.label} ${c.values[s.key] ?? "not saved"}`).join(", ")}`)
              .join("; ")}`}
            className="flex"
          >
            <div aria-hidden="true" className="mt-5 flex h-64 flex-col justify-between pr-2 text-right text-[11px] text-fg-muted">
              {ticks.map((t, i) => (
                <span key={i} className="-translate-y-1/2 leading-none tabular-nums">
                  {nf.format(t)}
                </span>
              ))}
            </div>
            {/* Top padding leaves room for the value above the tallest bar, which the scroll box would clip. */}
            <div className="min-w-0 flex-1 overflow-x-auto pt-5">
              <div className="min-w-[36rem]">
                <div className="relative h-64">
                  <div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between">
                    {ticks.map((_, i) => (
                      <span key={i} className="border-t border-dashed border-border" />
                    ))}
                  </div>
                  <div className="absolute inset-0 flex items-end gap-2 px-1 sm:gap-3">
                    {columns.map((c) => (
                      <div key={c.key} className="flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 rounded-sm hover:bg-surface-hover/60">
                        {shown.map((s) => {
                          const v = c.values[s.key];
                          return (
                            <div
                              key={s.key}
                              className="flex h-full min-w-0 max-w-8 flex-1 flex-col items-center justify-end"
                              title={`${c.label} · ${s.label}: ${v === null ? "month not saved" : nf.format(v)}`}
                            >
                              {/* The value sits above the bar, outside its height, so bar tops line up with the gridlines. */}
                              <span className="relative block w-full" style={{ height: v === null ? 0 : `${(v / max) * 100}%`, minHeight: v ? 3 : 1 }}>
                                {v !== null && <span className="absolute inset-0 rounded-t-[3px]" style={{ background: s.color }} />}
                                <span
                                  className={cn(
                                    "absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 text-[10px] font-semibold tabular-nums",
                                    v ? "text-fg" : "font-normal text-fg-subtle",
                                  )}
                                >
                                  {v === null ? "–" : nf.format(v)}
                                </span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
                <div aria-hidden="true" className="flex gap-2 px-1 pt-2 sm:gap-3">
                  {columns.map((c) => (
                    <span key={c.key} className="min-w-0 flex-1 truncate text-center text-[11px] text-fg-muted" title={c.label}>
                      {c.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </figure>
        )}
        <p className="text-xs text-fg-muted">{note} A dash (–) means that month was not saved.</p>
      </div>
    </Card>
  );
}
