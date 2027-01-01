import { cn } from "@/lib/cn";
import { STATUSES, type MyActivity, type PlanDate, type UnitAlert } from "./api";
import { shortDate, unitStyle } from "./ui";

/** The work plan part of the sign-in reminder: per unit, what is due soon or overdue. */
export function WorkPlanReminderList({ units, onUnit }: { units: UnitAlert[]; onUnit: (unit: number) => void }) {
  return (
    <section aria-label="Work plan reminder">
      <p className="mb-2 font-bold">REG-AWP work plan</p>
      <div className="grid gap-3 md:grid-cols-2">
        {units.map((u) => (
          <button key={u.unit} type="button" onClick={() => onUnit(u.unit)} style={unitStyle(u.unit)} className="flex flex-col items-stretch justify-start rounded-xl border border-l-[6px] border-border border-l-(--unit) bg-[color-mix(in_srgb,var(--unit)_10%,var(--surface))] p-3 text-left hover:border-(--unit)">
            <span className="block text-sm font-bold">
              {u.name}
            </span>
            <span className="block text-xs">
              {u.overdue > 0 && <span className="font-semibold text-danger">{u.overdue} overdue</span>}
              {u.overdue > 0 && u.due_soon > 0 && " · "}
              {u.due_soon > 0 && <span className="font-semibold text-warning-soft-fg">{u.due_soon} due in 14 days</span>}
            </span>
            {u.items.map((a) => (
              <span key={a.wbs} className="mt-1 flex gap-2 text-sm">
                <span className={cn("w-20 shrink-0 text-xs tabular-nums leading-5", a.overdue ? "text-danger" : "text-fg-muted")}>{shortDate(a.due_date)}</span>
                <span className="min-w-0">
                  {a.wbs} {a.name}
                  {a.person && <span className="text-fg-muted"> · {a.person}</span>}
                </span>
              </span>
            ))}
          </button>
        ))}
      </div>
    </section>
  );
}

/** The coming start and due days of the work plan, in date order, with who is responsible. */
export function PlanDateList({ items, onUnit }: { items: PlanDate[]; onUnit: (unit: number) => void }) {
  return (
    <section aria-label="Work plan dates">
      <p className="mb-2 font-bold">REG-AWP activities</p>
      <ul className="max-h-80 space-y-2 overflow-auto">
        {items.map((a) => (
          <li key={`${a.id}-${a.type}`}>
            <button type="button" onClick={() => onUnit(a.unit)} style={unitStyle(a.unit)} className="flex w-full items-start gap-3 rounded-xl border border-l-[6px] border-border border-l-(--unit) p-2.5 text-left hover:border-(--unit)">
              <span className="w-14 shrink-0 text-center">
                <span className="block text-sm font-bold tabular-nums">{shortDate(a.date)}</span>
                <span className={cn("block text-xs font-semibold uppercase", a.type === "due" ? "text-danger" : "text-success")}>{a.type}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">
                  {a.wbs} {a.name}
                </span>
                <span className="block text-xs text-fg-muted">
                  Focal: {a.focal ?? "not set"}
                  {a.person && a.person !== a.focal && ` · In charge: ${a.person}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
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
