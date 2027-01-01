"use client";

import { useState, type CSSProperties } from "react";
import { Button, Card, ErrorState, PageSkeleton, Select } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { awpApi, DEFAULT_YEAR, STATUSES, UNIT_ORDER, UNITS, type AwpStatus, type Figures } from "./api";
import { AwpShell, shortDate, unitStyle } from "./ui";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "No date / other"];

// Solid enough for white text, so tiles, bars and table headers can share them.
const STATUS_COLORS: Record<AwpStatus, string> = { done: "#047857", in_progress: "#1d4ed8", not_started: "#64748b", on_hold: "#b45309" };
const OVERDUE_COLOR = "#b91c1c";
const TOTAL_COLOR = "#334155";

/** The progress report: the whole plan, each team, due months and what is overdue. Print gives a PDF. */
export function AwpReportView() {
  const [year, setYear] = useState(DEFAULT_YEAR);
  const [status, setStatus] = useState<AwpStatus>("not_started");
  const summary = useRequest((signal) => awpApi.summary(year, signal), ["awp-summary", year]);
  const activities = useRequest((signal) => awpApi.activities(year, undefined, signal), ["awp", year]);
  const focals = useRequest((signal) => awpApi.focals(signal), ["awp-focals"]);
  const data = summary.data;
  const overdue = (activities.data ?? []).filter((a) => a.overdue);
  const focalOf = (unit: number) => focals.data?.find((f) => f.unit === unit)?.name;
  const busiest = data ? Math.max(1, ...data.units.flatMap((u) => u.months[status])) : 1;

  return (
    <AwpShell title={`Status Report ${year}`} description="Progress of each team. Months use the due date." year={year} onYear={setYear} actions={<Button variant="outline" onClick={() => window.print()}>Print / PDF</Button>}>
      {summary.error ? (
        <ErrorState onRetry={summary.refetch} />
      ) : !data ? (
        <PageSkeleton />
      ) : (
        // Without this the browser drops every background colour when printing.
        <div className="space-y-4 [-webkit-print-color-adjust:exact] [print-color-adjust:exact]">
          <section aria-label="Whole plan" className="flex flex-col items-center gap-5 rounded-xl bg-primary p-5 text-primary-fg sm:flex-row">
            <div
              className="grid size-28 shrink-0 place-items-center rounded-full"
              style={{ background: `conic-gradient(#34d399 ${data.all.percent}%, rgb(255 255 255 / 0.2) 0)` }}
            >
              <div className="grid size-20 place-items-center rounded-full bg-primary text-2xl font-bold tabular-nums">{data.all.percent}%</div>
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <p className="text-xl font-bold">Registrar&apos;s Office work plan {year}</p>
              <p className="text-sm text-white/80">
                {data.all.total} activities · {data.all.done} done · {data.all.overdue} overdue · {data.all.due_soon} due in 30 days
              </p>
              <StatusBar figures={data.all} className="mt-3 h-4 bg-white/20" />
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 print:grid-cols-6">
            {[
              ["Total", data.all.total, TOTAL_COLOR] as const,
              ...STATUSES.map((s) => [s.label, data.all[s.id], STATUS_COLORS[s.id]] as const),
              ["Overdue", data.all.overdue, OVERDUE_COLOR] as const,
            ].map(([label, value, color]) => (
              <div key={label} className="rounded-xl p-3 text-white shadow-sm" style={{ backgroundColor: color }}>
                <p className="text-xs font-semibold text-white/85">{label}</p>
                <p className="text-3xl font-bold tabular-nums">{value}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 print:grid-cols-2">
            {data.units.map((u) => (
              <section key={u.unit} style={unitStyle(u.unit)} className="overflow-hidden rounded-xl border border-border bg-[color-mix(in_srgb,var(--unit)_8%,var(--surface))] break-inside-avoid">
                <header className="flex items-center justify-between gap-3 bg-(--unit) px-4 py-2.5 text-white">
                  <div className="min-w-0">
                    <h2 className="truncate font-bold text-white">{u.name}</h2>
                    <p className="truncate text-xs text-white/85">Focal: {focalOf(u.unit) ?? "not set yet"}</p>
                  </div>
                  <p className="text-2xl font-bold tabular-nums">{u.percent}%</p>
                </header>
                <div className="space-y-2 p-4">
                  <StatusBar figures={u} className="h-3 bg-surface-muted" />
                  <div className="flex flex-wrap gap-1.5 text-xs font-semibold text-white">
                    {STATUSES.filter((s) => u[s.id] > 0).map((s) => (
                      <span key={s.id} className="rounded-full px-2 py-0.5" style={{ backgroundColor: STATUS_COLORS[s.id] }}>
                        {s.label} {u[s.id]}
                      </span>
                    ))}
                    {u.overdue > 0 && (
                      <span className="rounded-full px-2 py-0.5" style={{ backgroundColor: OVERDUE_COLOR }}>
                        Overdue {u.overdue}
                      </span>
                    )}
                  </div>
                </div>
              </section>
            ))}
          </div>

          <Card title="By due month" actions={<Select aria-label="Status" className="w-44 print:hidden" value={status} onValueChange={(v) => setStatus(v as AwpStatus)} options={STATUSES.map((s) => ({ value: s.id, label: s.label }))} />}>
            <p className="mb-2 text-sm">
              <span className="rounded-full px-2 py-0.5 text-xs font-semibold text-white" style={{ backgroundColor: STATUS_COLORS[status] }}>
                {STATUSES.find((s) => s.id === status)?.label}
              </span>
              <span className="ml-2 text-fg-muted">The darker the square, the more activities are due.</span>
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-separate border-spacing-1 text-sm">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-surface px-2 py-1 text-left font-semibold">Name</th>
                    {MONTHS.map((m) => (
                      <th key={m} className="rounded-md bg-[#334155] px-1 py-1 text-xs font-semibold text-white">{m}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.units.map((u) => (
                    <tr key={u.unit} style={unitStyle(u.unit)}>
                      <th className="sticky left-0 z-10 rounded-md bg-(--unit) px-2 py-1.5 text-left font-medium text-white max-sm:max-w-28 max-sm:text-xs">{u.name}</th>
                      {u.months[status].map((count, i) => {
                        const share = count ? 18 + Math.round((82 * count) / busiest) : 0;
                        return (
                          <td
                            key={i}
                            className={cn("rounded-md bg-[color-mix(in_srgb,var(--unit)_var(--share),var(--surface-muted))] px-1 py-1.5 text-center font-semibold tabular-nums", share > 55 && "text-white")}
                            style={{ "--share": `${share}%` } as CSSProperties}
                          >
                            {count || ""}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <section aria-label="Overdue" className="overflow-hidden rounded-xl border border-border bg-surface">
            <h2 className="px-4 py-2.5 font-bold text-white!" style={{ backgroundColor: OVERDUE_COLOR }}>Overdue ({overdue.length})</h2>
            {overdue.length === 0 ? (
              <p className="p-4 text-sm text-fg-muted">Nothing is overdue.</p>
            ) : (
              <div className="space-y-4 p-4">
                {UNIT_ORDER.filter((unit) => overdue.some((a) => a.unit === unit)).map((unit) => (
                  <div key={unit} style={unitStyle(unit)}>
                    <h3 className="mb-1 font-bold">
                      <span aria-hidden className="mr-2 inline-block size-3 rounded-full bg-(--unit)" />
                      {UNITS[unit]} ({overdue.filter((a) => a.unit === unit).length})
                    </h3>
                    <ul className="space-y-1 text-sm">
                      {overdue.filter((a) => a.unit === unit).map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg border-l-4 border-l-(--unit) bg-[color-mix(in_srgb,var(--unit)_8%,transparent)] px-2 py-1.5 break-inside-avoid">
                          <span className="rounded-md bg-(--unit) px-1.5 text-xs font-bold leading-5 tabular-nums text-white">{a.wbs}</span>
                          <span className="min-w-0 flex-1">
                            {a.name}
                            {a.person && <span className="text-fg-muted"> · {a.person}</span>}
                          </span>
                          <span className="rounded-full px-2 text-xs font-semibold leading-5 text-white" style={{ backgroundColor: OVERDUE_COLOR }}>due {shortDate(a.due_date)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </AwpShell>
  );
}

/** One bar split by status, in the status colours. */
function StatusBar({ figures, className }: { figures: Figures; className: string }) {
  return (
    <div className={cn("flex overflow-hidden rounded-full", className)}>
      {STATUSES.map((s) =>
        figures[s.id] > 0 ? (
          <div key={s.id} title={`${s.label}: ${figures[s.id]}`} style={{ width: `${(100 * figures[s.id]) / figures.total}%`, backgroundColor: STATUS_COLORS[s.id], minWidth: 6 }} />
        ) : null,
      )}
    </div>
  );
}
