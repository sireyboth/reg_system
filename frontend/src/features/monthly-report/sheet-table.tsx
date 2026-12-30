"use client";

import { Fragment, useMemo, useState } from "react";
import { Card, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import { UP_IS_BAD } from "./metrics";
import type { MetricKey, MetricValues, MonthlyReport, ReportGrid } from "./api";

const nf = new Intl.NumberFormat("en-US");


/**
 * Column groups of the registration office's sheet, in its colours. ACTIVE and DROP OUT are the accumulated
 * totals; the groups after each are its parts.
 */
const GROUPS: Record<MetricKey, { title: string; head: string; total: string }> = {
  total: { title: "ALL STUDENTS", head: "bg-[#334155]", total: "bg-[#1e293b] text-[#fde047]" },
  active: { title: "ACTIVE (TOTAL)", head: "bg-[#1e40af]", total: "bg-[#1e3a8a] text-[#fde047]" },
  re_enrolled: { title: "RE-ENROLL", head: "bg-[#3b2a85]", total: "bg-[#2e206a] text-white" },
  transfer: { title: "TRANSFERRED", head: "bg-[#14332e]", total: "bg-[#0f2a26] text-white" },
  unpaid: { title: "UNPAID", head: "bg-[#1e3a5f]", total: "bg-[#1e3a8a] text-[#fde047]" },
  paid: { title: "PAID", head: "bg-[#166534]", total: "bg-[#14532d] text-[#fde047]" },
  campus_move_in: { title: "MOVE IN", head: "bg-[#0e7490]", total: "bg-[#155e75] text-white" },
  drop: { title: "DROP OUT (TOTAL)", head: "bg-[#991b1b]", total: "bg-[#7f1d1d] text-[#fde047]" },
  campus_move_out: { title: "MOVE OUT", head: "bg-[#9a3412]", total: "bg-[#7c2d12] text-white" },
  deferred: { title: "DEFERRED", head: "bg-[#6b3e12]", total: "bg-[#5a330e] text-white" },
  dropout: { title: "DROPPED OUT", head: "bg-[#b91c1c]", total: "bg-[#991b1b] text-white" },
  other: { title: "NO STATUS", head: "bg-[#52525b]", total: "bg-[#3f3f46] text-white" },
  absent: { title: "ABSENCE", head: "bg-[#6b21a8]", total: "bg-[#581c87] text-white" },
};

/** Active and its parts, then Drop and its parts. */
const DEFAULT_GROUPS: MetricKey[] = ["active", "re_enrolled", "transfer", "unpaid", "campus_move_in", "drop", "campus_move_out", "dropout", "deferred"];

/** Row colours, one per batch in turn, as in the sheet. */
const ROW_BG = ["bg-[#fdf6d8]", "bg-[#f6dada]", "bg-[#dbe7f0]", "bg-[#e6e0f0]"];

type Block = { kind: "month"; month: string; label: string } | { kind: "change"; label: string };

/**
 * The monthly figures laid out like the registration office's sheet: for each month, batches down the
 * side and every figure split by shift (Morning, Afternoon, Evening, Weekend) plus a total. When two
 * months are compared, a third block shows the change.
 */
export function SheetTable({ data, grid, target, base }: { data: MonthlyReport; grid: ReportGrid; target: { month: string; label: string }; base?: { month: string; label: string } }) {
  const [campus, setCampus] = useState("all");
  const [groups, setGroups] = useState<MetricKey[]>(DEFAULT_GROUPS);
  const metricLabel = Object.fromEntries(data.metrics.map((m) => [m.key, m.label])) as Record<MetricKey, string>;

  const campuses = useMemo(() => {
    const ids = new Set(grid.rows.map((r) => r.campus_id));
    return data.filters.campuses.filter((c) => ids.has(c.id));
  }, [grid.rows, data.filters.campuses]);

  // month|batch|shift => values, for the chosen campus (or every campus together, each student once).
  const cells = useMemo(() => {
    const map = new Map<string, MetricValues>();
    for (const r of grid.rows) {
      if (campus === "all" ? r.campus_only : String(r.campus_id) !== campus) continue;
      const key = `${r.month}|${r.batch_id ?? 0}|${r.shift_id ?? 0}`;
      const sum = map.get(key) ?? ({} as MetricValues);
      for (const [k, v] of Object.entries(r.values) as [MetricKey, number][]) sum[k] = (sum[k] ?? 0) + v;
      map.set(key, sum);
    }
    return map;
  }, [grid.rows, campus]);

  const batchIds = new Set([...cells.keys()].map((k) => Number(k.split("|")[1])));
  const batches = grid.batches.filter((b) => batchIds.has(b.id));
  if (batchIds.has(0)) batches.push({ id: 0, label: "No batch" });

  const get = (month: string, batch: number | null, shift: number | null, metric: MetricKey) => {
    let n = 0;
    for (const b of batch === null ? batches.map((x) => x.id) : [batch]) {
      for (const s of shift === null ? grid.shifts.map((x) => x.id) : [shift]) n += cells.get(`${month}|${b}|${s}`)?.[metric] ?? 0;
    }
    return n;
  };

  const blocks: Block[] = [{ kind: "month", month: target.month, label: target.label }];
  if (base) blocks.push({ kind: "month", month: base.month, label: base.label }, { kind: "change", label: `Change ${base.label} → ${target.label}` });

  const campusName = campus === "all" ? "All campuses" : (campuses.find((c) => String(c.id) === campus)?.label ?? "");
  const toggle = (key: MetricKey) => setGroups((g) => (g.includes(key) ? g.filter((x) => x !== key) : data.metrics.map((m) => m.key).filter((k) => k === key || g.includes(k))));

  return (
    <Card
      title="Batch and shift sheet"
      description="Same layout as the registration office's sheet: batches down the side, each figure split by shift."
      flush
      actions={
        campuses.length > 1 ? (
          <Tabs
            variant="segmented"
            label="Campus"
            value={campus}
            onChange={setCampus}
            items={[{ value: "all", label: "All campuses" }, ...campuses.map((c) => ({ value: String(c.id), label: c.label }))]}
          />
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 px-4 py-3">
        <span className="mr-1 text-xs font-medium text-fg-muted">Columns:</span>
        {data.metrics.map((m) => {
          const on = groups.includes(m.key);
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => toggle(m.key)}
              aria-pressed={on}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
                on ? cn(GROUPS[m.key].head, "border-transparent text-white") : "border-border text-fg-muted hover:bg-surface-hover",
              )}
            >
              {GROUPS[m.key].title}
            </button>
          );
        })}
      </div>

      {groups.length === 0 ? (
        <p className="px-4 pb-6 text-sm text-fg-muted">Pick at least one column above.</p>
      ) : (
        <div className="flex flex-col gap-6 overflow-x-auto px-4 pb-5">
          {blocks.map((block) => (
            <table key={block.label} className="w-full min-w-max border-collapse text-center text-[13px] text-[#111]">
              <thead className="text-white">
                <tr>
                  <th rowSpan={2} className="border border-white/30 bg-[#7f1d1d] px-3 py-2 font-bold">
                    CAMPUS
                  </th>
                  <th rowSpan={2} className="border border-white/30 bg-[#7f1d1d] px-3 py-2 font-bold">
                    MONTH
                  </th>
                  <th rowSpan={2} className="border border-white/30 bg-[#7f1d1d] px-3 py-2 font-bold">
                    BATCH
                  </th>
                  {groups.map((g) => (
                    <th key={g} colSpan={grid.shifts.length + 1} className={cn("border border-white/30 px-2 py-1.5 font-bold tracking-wide", GROUPS[g].head)} title={metricLabel[g]}>
                      {GROUPS[g].title}
                    </th>
                  ))}
                </tr>
                <tr>
                  {groups.map((g) => (
                    <Fragment key={g}>
                      {grid.shifts.map((s) => (
                        <th key={s.id} className={cn("border border-white/30 px-2 py-1 text-[11.5px] font-medium", GROUPS[g].head)} title={s.label}>
                          {s.short}
                        </th>
                      ))}
                      <th className={cn("border border-white/30 px-2 py-1 text-[11.5px] font-bold", GROUPS[g].total)}>TOTAL</th>
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {batches.map((b, i) => (
                  <tr key={b.id} className={ROW_BG[i % ROW_BG.length]}>
                    {i === 0 && (
                      <>
                        <td rowSpan={batches.length} className="border border-white bg-[#f1d0d0] px-3 py-2 text-[15px] font-bold uppercase">
                          {campusName}
                        </td>
                        <td rowSpan={batches.length} className={cn("border border-white px-3 py-2 text-[15px] font-bold", block.kind === "change" ? "bg-[#fde68a]" : "bg-[#c9ebd9]")}>
                          {block.kind === "change" ? "CHANGE" : block.label.toUpperCase()}
                        </td>
                      </>
                    )}
                    <td className="border border-white px-3 py-2 font-medium">{b.label}</td>
                    {groups.map((g) => (
                      <Fragment key={g}>
                        {grid.shifts.map((s) => (
                          <Cell key={s.id} block={block} metric={g} now={get(target.month, b.id, s.id, g)} before={base ? get(base.month, b.id, s.id, g) : 0} get={(m) => get(m, b.id, s.id, g)} />
                        ))}
                        <Cell block={block} metric={g} total now={get(target.month, b.id, null, g)} before={base ? get(base.month, b.id, null, g) : 0} get={(m) => get(m, b.id, null, g)} />
                      </Fragment>
                    ))}
                  </tr>
                ))}
                <tr className="bg-[#5c0f0f] font-bold text-white">
                  <td colSpan={3} className="border border-white/30 px-3 py-2 text-[15px]">
                    TOTAL
                  </td>
                  {groups.map((g) => (
                    <Fragment key={g}>
                      {grid.shifts.map((s) => (
                        <Cell key={s.id} block={block} metric={g} footer now={get(target.month, null, s.id, g)} before={base ? get(base.month, null, s.id, g) : 0} get={(m) => get(m, null, s.id, g)} />
                      ))}
                      <Cell block={block} metric={g} footer total now={get(target.month, null, null, g)} before={base ? get(base.month, null, null, g) : 0} get={(m) => get(m, null, null, g)} />
                    </Fragment>
                  ))}
                </tr>
              </tbody>
            </table>
          ))}
          {base && (
            <p className="text-xs text-fg-muted">
              In the change block, <span className="font-semibold text-[#15803d]">green</span> is good news and <span className="font-semibold text-[#b91c1c]">red</span> needs attention (for example more dropouts, or fewer active students).
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

function Cell({
  block,
  metric,
  now,
  before,
  get,
  total,
  footer,
}: {
  block: Block;
  metric: MetricKey;
  now: number;
  before: number;
  get: (month: string) => number;
  total?: boolean;
  footer?: boolean;
}) {
  const style = cn("border px-2 py-2 tabular-nums", footer ? "border-white/30" : "border-white", total && (footer ? "text-[#fde047]" : GROUPS[metric].total + " font-bold"));

  if (block.kind === "month") {
    const value = get(block.month);
    // Most of the sheet is zeros; grey them so the real figures stand out (totals and footer keep their colours).
    return <td className={cn(style, value === 0 && !total && !footer && "text-[#4b5563]")}>{nf.format(value)}</td>;
  }

  const change = now - before;
  const good = change !== 0 && (change > 0) !== UP_IS_BAD.has(metric);
  // On dark cells the colours need to be lighter to read.
  const dark = footer || total;
  return (
    <td
      className={cn(style, change !== 0 && "font-bold", change === 0 ? (dark ? "" : "text-[#4b5563]") : good ? (dark ? "text-[#86efac]" : "text-[#15803d]") : dark ? "text-[#fca5a5]" : "text-[#b91c1c]")}
      title={`${nf.format(before)} → ${nf.format(now)}`}
    >
      {change === 0 ? "0" : `${change > 0 ? "▲ +" : "▼ −"}${nf.format(Math.abs(change))}`}
    </td>
  );
}
