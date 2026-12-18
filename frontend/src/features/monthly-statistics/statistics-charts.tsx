"use client";

import { useMemo, useState } from "react";
import { TrendingUp, UserPlus, Users } from "@/components/icons";
import { Card } from "@/components/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { Callout, SegmentedTabs, StatCard } from "@/features/exams/ui";
import { niceMax } from "@/features/monthly-report/axis";
import { LineChart } from "@/features/monthly-report/trend-charts";
import type { MonthlyStatistics, TrendFigures } from "./api";

const nf = new Intl.NumberFormat("en-US");

type Figure = keyof TrendFigures;

const FIGURES: Record<Figure, { label: string; color: string }> = {
  active: { label: "Active", color: "var(--chart-green)" },
  came_in: { label: "Came in (re-enrolled, transferred, move in)", color: "var(--chart-blue)" },
  drop: { label: "Drop (move out, deferred, dropout)", color: "var(--chart-rose)" },
};

const ZERO: TrendFigures = { active: 0, came_in: 0, drop: 0 };

/** Adds up the figures of the chosen batch, or of every batch. */
function pick(batches: Record<string, TrendFigures>, batchId: string): TrendFigures {
  if (batchId) return batches[batchId] ?? ZERO;
  return Object.values(batches).reduce((sum, b) => ({ active: sum.active + b.active, came_in: sum.came_in + b.came_in, drop: sum.drop + b.drop }), ZERO);
}

/**
 * Charts above the printed sheet, for management: Active / Came in / Drop over the saved months, and each
 * batch this month against the month before. Screen only; the sheet below is what prints.
 */
export function StatisticsCharts({ data }: { data: MonthlyStatistics }) {
  const [batchId, setBatchId] = useState("");
  const [figure, setFigure] = useState<Figure>("active");
  const { months, batches } = data.trend;

  const series = useMemo(() => months.map((m) => pick(m.batches, batchId)), [months, batchId]);
  const now = series.at(-1) ?? ZERO;
  const before = months.length > 1 ? series.at(-2)! : null;
  const labels = months.map((m) => (m.live ? `${m.label} (now)` : m.label));
  const change = (f: Figure) => {
    if (!before) return "No earlier month saved";
    const d = now[f] - before[f];
    return `${d > 0 ? "+" : d < 0 ? "−" : "±"}${nf.format(Math.abs(d))} since ${months.at(-2)!.label}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Active & drop by batch</h2>
          <p className="text-sm text-fg-muted">Each figure counts every student in the batch by their semester status this month.</p>
        </div>
        <div className="w-56">
          <ChoiceSelect
            id="ms-chart-batch"
            label="Batch"
            emptyLabel="All batches"
            value={batchId}
            onChange={setBatchId}
            options={batches.map((b) => ({ value: String(b.id), label: b.label }))}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard icon={Users} tone="green" label="Active" value={now.active} hint={change("active")} />
        <StatCard icon={UserPlus} tone="blue" label="Came in (part of Active)" value={now.came_in} hint={change("came_in")} />
        <StatCard icon={TrendingUp} tone="rose" label="Drop" value={now.drop} hint={change("drop")} />
      </div>

      {months.length < 2 && (
        <Callout tone="info" title="The trend needs saved months">
          Save each month on the Monthly Report page (after importing every campus). The charts then show how Active and Drop change month by month.
        </Callout>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <h3 className="text-[15px] font-bold uppercase tracking-wide">Active students by month</h3>
          <p className="text-xs text-fg-muted">Saved months, then the selected month live.</p>
          <div className="mt-3">
            <LineChart labels={labels} series={[{ key: "active", label: "Active", color: FIGURES.active.color, values: series.map((s) => s.active) }]} showPointValues />
          </div>
        </Card>
        <Card>
          <h3 className="text-[15px] font-bold uppercase tracking-wide">Came in and drop by month</h3>
          <p className="text-xs text-fg-muted">Shown apart from Active so the smaller numbers stay readable.</p>
          <div className="mt-3">
            <LineChart
              labels={labels}
              series={(["came_in", "drop"] as const).map((f) => ({ key: f, label: FIGURES[f].label, color: FIGURES[f].color, values: series.map((s) => s[f]) }))}
              showPointValues
            />
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold uppercase tracking-wide">Each batch: {before ? `${months.at(-2)!.label} vs ${months.at(-1)!.label}` : months.at(-1)?.label}</h3>
            <p className="text-xs text-fg-muted">{FIGURES[figure].label}</p>
          </div>
          <SegmentedTabs<Figure>
            items={[
              { id: "active", label: "Active" },
              { id: "came_in", label: "Came in" },
              { id: "drop", label: "Drop" },
            ]}
            value={figure}
            onChange={setFigure}
          />
        </div>
        <BatchBars data={data} figure={figure} />
      </Card>
    </div>
  );
}

/** One group per batch: the month before (light) next to this month (solid), with the change under it. */
function BatchBars({ data, figure }: { data: MonthlyStatistics; figure: Figure }) {
  const { months, batches } = data.trend;
  const now = months.at(-1);
  const before = months.length > 1 ? months.at(-2)! : null;
  const color = FIGURES[figure].color;
  const groups = batches.map((b) => ({
    label: b.label,
    before: before ? (before.batches[b.id]?.[figure] ?? 0) : null,
    now: now?.batches[b.id]?.[figure] ?? 0,
  }));
  const max = niceMax(Math.max(0, ...groups.flatMap((g) => [g.before ?? 0, g.now])));
  // For Drop, a rise is bad news.
  const good = (d: number) => (figure === "drop" ? d < 0 : d > 0);

  if (groups.length === 0) return <p className="mt-6 text-center text-sm text-fg-muted">No students</p>;

  return (
    <figure className="mt-4" aria-label={`${FIGURES[figure].label} by batch: ${groups.map((g) => `${g.label} ${g.before ?? "—"} to ${g.now}`).join(", ")}`}>
      <div className="flex h-56 items-end gap-3 overflow-x-auto border-b border-border-strong pb-px">
        {groups.map((g) => (
          <div key={g.label} className="flex h-full min-w-16 flex-1 items-end justify-center gap-1">
            {g.before !== null && (
              <Bar value={g.before} max={max} color={color} faded title={`${g.label}, ${before!.label}: ${nf.format(g.before)}`} />
            )}
            <Bar value={g.now} max={max} color={color} title={`${g.label}, ${now!.label}: ${nf.format(g.now)}`} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-3 overflow-x-auto">
        {groups.map((g) => {
          const d = g.before === null ? null : g.now - g.before;
          return (
            <div key={g.label} className="min-w-16 flex-1 text-center">
              <p className="text-sm font-bold">{g.label}</p>
              {d !== null && (
                <p className={d === 0 ? "text-xs text-fg-muted" : good(d) ? "text-xs font-semibold text-success" : "text-xs font-semibold text-danger"}>
                  {d > 0 ? "+" : d < 0 ? "−" : "±"}
                  {nf.format(Math.abs(d))}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-4 text-xs text-fg-muted">
        {before && (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm opacity-35" style={{ background: color }} aria-hidden="true" />
            {before.label}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden="true" />
          {now?.label} (now)
        </span>
      </figcaption>
    </figure>
  );
}

function Bar({ value, max, color, faded, title }: { value: number; max: number; color: string; faded?: boolean; title: string }) {
  return (
    <div className="flex h-full w-7 flex-col items-center justify-end" title={title}>
      <span className="mb-0.5 text-[11px] font-semibold tabular-nums text-fg-muted">{nf.format(value)}</span>
      <div className="w-full rounded-t" style={{ height: `${(value / max) * 88}%`, minHeight: value > 0 ? 2 : 0, background: color, opacity: faded ? 0.35 : 1 }} />
    </div>
  );
}
