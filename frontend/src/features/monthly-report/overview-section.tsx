"use client";

import { Female } from "@/components/female";
import { cellTone, reportTable as t } from "@/components/report-table";
import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MetricKey, MetricValues, MonthlyReport } from "./api";

const nf = new Intl.NumberFormat("en-US");

/** The three figures the office follows. Active includes Unpaid; Drop = move out, deferred and dropout. */
const FIGURES: { key: MetricKey; color: string; label: string; tile: string; text: string; upIsBad: boolean }[] = [
  { key: "active", color: "#16a34a", label: "Active", tile: "bg-tile-green", text: "text-chart-green", upIsBad: false },
  { key: "unpaid", color: "#d97706", label: "Unpaid", tile: "bg-tile-orange", text: "text-chart-orange", upIsBad: true },
  { key: "drop", color: "#e11d48", label: "Dropped", tile: "bg-tile-rose", text: "text-chart-rose", upIsBad: true },
];

function Change({ now, before, upIsBad }: { now?: number; before?: number; upIsBad: boolean }) {
  if (now === undefined || before === undefined || now === before) return null;
  const diff = now - before;
  return (
    <span className={cn("ml-1.5 text-xs font-semibold", diff > 0 === upIsBad ? "text-danger" : "text-success")}>
      {diff > 0 ? "▲" : "▼"}
      {nf.format(Math.abs(diff))}
    </span>
  );
}

/** Active, Unpaid and Dropped of every campus, month by month. The page's filters (campus, batch...) apply. */
export function OverviewSection({ data, upTo }: { data: MonthlyReport; upTo?: string }) {
  // Newest first, ending at the month picked in the filters.
  const months = data.months.filter((m) => !upTo || m.month <= upTo).reverse();
  const latest = months[0];
  if (!latest) return <Card>No saved months in this range.</Card>;

  const scopes: { id: string; label: string; of: (month: string) => MetricValues | undefined; female: (month: string) => MetricValues | undefined }[] = [
    ...(data.campuses.length > 1 ? [{ id: "all", label: "All campuses", of: (month: string) => data.months.find((m) => m.month === month)?.values, female: (month: string) => data.months.find((m) => m.month === month)?.female }] : []),
    ...data.campuses.map((c) => ({ id: String(c.id), label: c.label, of: (month: string) => c.months[month], female: (month: string) => c.female_months[month] })),
  ];
  const before = months[1];

  return (
    <div className="flex flex-col gap-5">
      <section aria-label={`Totals for ${latest.label}`}>
        <h2 className="mb-3 text-[15px] font-semibold">{latest.label}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {scopes.map((s) => (
            <div key={s.id} className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <p className="truncate text-sm font-semibold">{s.label}</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">{nf.format(s.of(latest.month)?.total ?? 0)}</p>
              <p className="text-xs text-fg-muted">students · ♀ {nf.format(s.female(latest.month)?.total ?? 0)} female</p>
              <dl className="mt-3 grid grid-cols-3 gap-2">
                {FIGURES.map((f) => (
                  <div key={f.key} className={cn("rounded-lg px-2 py-2 text-center", f.tile)}>
                    <dd className={cn("text-lg font-bold tabular-nums", f.text)}>{nf.format(s.of(latest.month)?.[f.key] ?? 0)}</dd>
                    <dt className="text-[11px] text-fg-muted">{f.label}</dt>
                    <dd><Female n={s.female(latest.month)?.[f.key] ?? 0} /></dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-fg-muted">Active includes Unpaid.{before && ` ▲▼ below: change from the month before.`}</p>
      </section>

      {scopes.map((s) => (
        <Card key={s.id} flush title={s.label}>
          <div className={t.wrap}>
            <table className={t.table}>
              <thead>
                <tr>
                  <th className={t.th}>Month</th>
                  {FIGURES.map((f) => (
                    <th key={f.key} className={t.th} style={cellTone(f.color, 14)}>
                      {f.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map((m, i) => (
                  <tr key={m.month} className={t.tr}>
                    <td className={t.td}>{m.label}</td>
                    {FIGURES.map((f) => (
                      <td key={f.key} className={t.td} style={cellTone(f.color, 6)}>
                        <span className="font-semibold">{nf.format(s.of(m.month)?.[f.key] ?? 0)}</span>
                        <Change now={s.of(m.month)?.[f.key]} before={months[i + 1] ? s.of(months[i + 1].month)?.[f.key] : undefined} upIsBad={f.upIsBad} />
                        <Female n={s.female(m.month)?.[f.key] ?? 0} of={s.of(m.month)?.[f.key] ?? 0} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}
