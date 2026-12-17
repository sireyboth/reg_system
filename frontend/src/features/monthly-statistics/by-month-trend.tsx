"use client";

import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { Callout } from "@/features/exams/ui";
import type { MetricKey } from "@/features/monthly-report/api";
import { percentChange, verdict } from "@/features/monthly-report/metrics";
import { LineChart } from "@/features/monthly-report/trend-charts";
import type { ByMonth } from "./api";

const nf = new Intl.NumberFormat("en-US");

/** Line colour by figure group: Active and its parts green, Drop and its parts red, the rest blue. */
const GROUP_COLOR = { active: "var(--chart-green)", drop: "var(--chart-rose)", none: "var(--chart-blue)" } as const;

/** "+12 (+3.4%)" style change, coloured green for good news and red for bad (a rise in Drop is bad). */
function Change({ metric, before, after, compact }: { metric: MetricKey; before: number; after: number; compact?: boolean }) {
  const change = after - before;
  const pct = percentChange(before, after);
  const v = verdict(metric, change);
  const sign = change > 0 ? "+" : change < 0 ? "−" : "±";
  return (
    <span className={cn("font-semibold tabular-nums", v === "good" ? "text-success" : v === "bad" ? "text-danger" : "text-fg-muted", compact ? "text-[11px]" : "text-xs")}>
      {sign}
      {nf.format(Math.abs(change))}
      {pct !== null && ` (${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct)}%)`}
    </span>
  );
}

/**
 * Every Monthly Report figure month by month, for management: one small chart per figure with its latest
 * value and the change from the month before, then the full table with the % change of each month.
 */
export function ByMonthTrend({ data }: { data: ByMonth }) {
  const { metrics, months } = data;
  const labels = months.map((m) => (m.live ? `${m.label} (now)` : m.label));
  const last = months.at(-1)!;
  const before = months.length > 1 ? months.at(-2)! : null;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-bold">Every status, month by month</h2>
        <p className="text-sm text-fg-muted">
          Saved months are the Monthly Report&apos;s figures; {last.label} is counted live from the student list with the same rules.
          {before && ` Changes compare ${last.label} with ${before.label}.`}
        </p>
      </div>

      {months.length < 2 && (
        <Callout tone="info" title="Save each month to see the trend">
          Only {last.label} is shown. After importing every campus, save the month on the Monthly Report page: each saved month becomes a point on these charts.
        </Callout>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {metrics.map((m) => (
          <Card key={m.key}>
            <div className="flex items-start justify-between gap-2" title={m.description}>
              <div className="min-w-0">
                <p className={cn("truncate text-[13px]", m.part ? "text-fg-muted" : "font-semibold")}>{m.label}</p>
                <p className="text-[11px] text-fg-muted">{m.label_kh}</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold leading-none tabular-nums">{nf.format(last.values[m.key])}</p>
                {before && <Change metric={m.key} before={before.values[m.key]} after={last.values[m.key]} />}
              </div>
            </div>
            {months.length > 1 && (
              <div className="mt-2">
                <LineChart labels={labels} height={150} series={[{ key: m.key, label: m.label, color: GROUP_COLOR[m.group ?? "none"], values: months.map((mo) => mo.values[m.key]) }]} />
              </div>
            )}
          </Card>
        ))}
      </div>

      <Card title="Month by month" description="Each figure, with the change and the % change from the month before (green = good news, red = needs attention)">
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-max border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-fg-muted">
                <th className="sticky left-0 bg-card py-2 pl-4 pr-4 font-semibold">Figure</th>
                {months.map((mo) => (
                  <th key={mo.month} className="px-3 py-2 text-right font-semibold">
                    {mo.label}
                    {mo.live && <span className="ml-1 font-normal">(now)</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.key} className={cn("border-b border-border last:border-0", !m.part && "bg-surface-muted/50")}>
                  <td className={cn("sticky left-0 bg-card py-2 pr-4", m.part ? "pl-8 text-fg-muted" : "pl-4 font-semibold")} title={m.description}>
                    {m.label}
                  </td>
                  {months.map((mo, i) => (
                    <td key={mo.month} className="px-3 py-2 text-right align-top">
                      <span className={cn("tabular-nums", !m.part && "font-semibold")}>{nf.format(mo.values[m.key])}</span>
                      {i > 0 && (
                        <span className="block">
                          <Change metric={m.key} before={months[i - 1].values[m.key]} after={mo.values[m.key]} compact />
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
