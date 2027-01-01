import { cn } from "@/lib/cn";
import { dateText, daysBetween } from "@/features/calendar/events";
import { STATUSES, UNITS, type MyActivity, type PlanDate, type UnitAlert } from "./api";
import { shortDate, unitStyle } from "./ui";

type Note = { key: string; unit: number; wbs: string; name: string; date: string; type: "start" | "due" | "overdue"; focal: string | null; person: string | null };

/** Due or starting within this many days is marked urgent, as for the academic dates. */
const URGENT_DAYS = 3;

/**
 * The work plan part of the sign-in reminder, as large notes so it is not missed: what is overdue first,
 * then the coming start and due days, with who is responsible. Scrolls when the list is long.
 */
export function WorkPlanNotes({ units, dates, today, onUnit }: { units: UnitAlert[]; dates: PlanDate[]; today: string; onUnit: (unit: number) => void }) {
  const overdue: Note[] = units.flatMap((u) =>
    u.items.filter((a) => a.overdue).map((a) => ({ key: `o-${u.unit}-${a.wbs}`, unit: u.unit, wbs: a.wbs, name: a.name, date: a.due_date, type: "overdue" as const, focal: a.focal, person: a.person })),
  );
  // The server sends only a few per unit: say how many are not listed.
  const hidden = units.reduce((sum, u) => sum + u.overdue, 0) - overdue.length;
  const notes: Note[] = [...overdue, ...dates.map((a) => ({ ...a, key: `${a.type}-${a.id}` }))];

  return (
    <section aria-label="Work plan reminder" className="mb-5">
      <p className="mb-2 text-lg font-bold">
        REG-AWP work plan <span className="text-sm font-semibold text-fg-muted">({notes.length + hidden})</span>
      </p>
      <ul className="max-h-[26rem] space-y-3 overflow-y-auto p-0.5">
        {notes.map((a) => {
          const days = Math.abs(daysBetween(today, a.date));
          const late = a.type === "overdue";
          const urgent = late || days <= URGENT_DAYS;
          return (
            <li key={a.key}>
              <button
                type="button"
                onClick={() => onUnit(a.unit)}
                style={unitStyle(a.unit)}
                className={cn(
                  "flex w-full items-center gap-4 rounded-2xl border border-border bg-[color-mix(in_srgb,var(--unit)_12%,var(--surface))] p-4 text-left hover:border-(--unit)",
                  urgent && "ring-2 ring-cal-exam/60",
                )}
              >
                <span className={cn("grid size-20 shrink-0 place-items-center rounded-2xl text-center shadow-md", urgent ? "bg-cal-exam text-white" : "bg-primary text-primary-fg")}>
                  <span>
                    <span className={cn("block font-bold leading-none tabular-nums", days ? "text-3xl" : "text-lg")}>{days || "Today"}</span>
                    {days > 0 && <span className="text-xs font-semibold uppercase">{late ? "days late" : days === 1 ? "day left" : "days left"}</span>}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-xs font-bold uppercase tracking-wide", late ? "text-danger" : "text-fg-muted")}>
                    {late ? "Overdue since" : a.type === "due" ? "Due" : "Starts"} · {dateText(a.date, "en", { weekday: "long", day: "numeric", month: "long" })}
                  </span>
                  <span className="mt-1 block text-lg font-bold leading-snug">
                    {a.wbs} {a.name}
                  </span>
                  <span className="mt-1 block text-sm font-semibold">
                    Focal: {a.focal ?? "not set"}
                    {a.person && a.person !== a.focal && ` · In charge: ${a.person}`}
                  </span>
                  <span className="block text-xs text-fg-muted">{UNITS[a.unit]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && <p className="mt-1 text-sm font-semibold text-danger">{hidden} more overdue: open the work plan to see them.</p>}
    </section>
  );
}

/** Dark red, at the top of the reminder: what the signed-in person is in charge of and has to act on now. */
export function MyActivitiesAlert({ items, onUnit }: { items: MyActivity[]; onUnit: (unit: number) => void }) {
  return (
    <section role="alert" className="mb-5 rounded-2xl bg-[#7f1d1d] p-4 text-white shadow-md">
      <p className="mb-2 text-base font-bold">
        Your activities need action ({items.length})
      </p>
      <ul className="max-h-56 space-y-1 overflow-auto">
        {items.map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => onUnit(a.unit)} className="flex w-full flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/10">
              {a.priority === "High" && <span className="rounded bg-white px-1.5 text-xs font-bold text-[#7f1d1d]">HIGH</span>}
              <span className="min-w-0 flex-1 font-semibold">
                {a.wbs} {a.name}
              </span>
              <span className="text-xs">
                {STATUSES.find((s) => s.id === a.status)?.label}
                {a.due_date && ` · ${a.overdue ? "overdue since" : "due"} ${shortDate(a.due_date)}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
