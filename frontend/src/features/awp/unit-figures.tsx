"use client";

import { cn } from "@/lib/cn";
import { STATUSES, type Activity } from "./api";
import { unitStyle } from "./ui";

// en-CA gives YYYY-MM-DD in the computer's own time zone, the same shape as due_date.
const thisMonth = () => new Intl.DateTimeFormat("en-CA").format(new Date()).slice(0, 7);

/** One rule per filter, so a card's number and the rows it shows always agree. */
export const FILTERS: Record<string, { label: string; test: (r: Activity) => boolean }> = {
  all: { label: "All statuses", test: () => true },
  month: { label: "Due this month", test: (r) => r.due_date?.slice(0, 7) === thisMonth() },
  open: { label: "Not yet complete", test: (r) => r.status !== "done" },
  ...Object.fromEntries(STATUSES.map((s) => [s.id, { label: s.label, test: (r: Activity) => r.status === s.id }])),
  overdue: { label: "Overdue", test: (r) => r.overdue },
  high: { label: "High priority", test: (r) => r.priority === "High" },
};

const CARDS: [string, string, string?][] = [
  ["all", "Total activities"],
  ["month", "Due this month"],
  ["done", "Completed", "text-success-soft-fg"],
  ["open", "Not yet complete"],
  ["in_progress", "In progress", "text-info-soft-fg"],
  ["not_started", "Not yet start"],
  ["high", "High priority", "text-warning-soft-fg"],
  ["overdue", "Overdue", "text-danger"],
];

/** A unit's own dashboard. Headings are not activities, so they are not counted. */
export function UnitFigures({ unit, rows, filter, onFilter }: { unit: number; rows: Activity[]; filter: string; onFilter: (filter: string) => void }) {
  const activities = rows.filter((r) => !r.heading);
  const month = new Intl.DateTimeFormat("en-GB", { month: "long" }).format(new Date());

  return (
    <section aria-label="Unit figures" style={unitStyle(unit)} className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-8">
      {CARDS.map(([id, label, tone]) => {
        const list = activities.filter(FILTERS[id].test);
        const open = list.filter(FILTERS.open.test).length;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            // A second click on the chosen card goes back to everything.
            onClick={() => onFilter(filter === id ? "all" : id)}
            className={cn(
              "flex flex-col items-start rounded-xl border border-t-[6px] border-border border-t-(--unit) bg-[color-mix(in_srgb,var(--unit)_8%,var(--surface))] p-3 text-left hover:border-(--unit)",
              filter === id && id !== "all" && "ring-2 ring-(--unit)",
            )}
          >
            <span className="text-xs text-fg-muted">{label}</span>
            <span className={cn("text-2xl font-bold tabular-nums", tone)}>{list.length}</span>
            <span className="text-xs text-fg-muted">
              {id === "month" ? `${month}: ${open} not complete` : id === "high" ? `${open} not complete` : `${activities.length ? Math.round((100 * list.length) / activities.length) : 0}% of total`}
            </span>
          </button>
        );
      })}
    </section>
  );
}
