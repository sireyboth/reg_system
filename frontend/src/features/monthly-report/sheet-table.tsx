"use client";

import { Female } from "@/components/female";
import { ShiftViewTabs, type ShiftView } from "@/components/shift-view";
import { Fragment, useMemo, useState } from "react";
import { Card, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import { cellTone, headTone, sheetGrid as tbl } from "@/components/report-table";
import { UP_IS_BAD } from "./metrics";
import type { MetricKey, MetricValues, MonthlyReport, ReportGrid } from "./api";

const nf = new Intl.NumberFormat("en-US");


/**
 * Column groups of the registration office's sheet, in its colours. ACTIVE and DROP OUT are the accumulated
 * totals; the groups after each are its parts.
 */
const GROUPS: Record<MetricKey, { title: string; color: string }> = {
  total: { title: "ALL STUDENTS", color: "#475569" },
  active: { title: "ACTIVE (TOTAL)", color: "#2563eb" },
  re_enrolled: { title: "RE-ENROLL", color: "#6d28d9" },
  transfer: { title: "TRANSFERRED", color: "#0f766e" },
  unpaid: { title: "UNPAID", color: "#d97706" },
  paid: { title: "PAID", color: "#16a34a" },
  campus_move_in: { title: "MOVE IN", color: "#0891b2" },
  drop: { title: "DROP OUT (TOTAL)", color: "#e11d48" },
  campus_move_out: { title: "MOVE OUT", color: "#ea580c" },
  deferred: { title: "DEFERRED", color: "#a16207" },
  dropout: { title: "DROPPED OUT", color: "#dc2626" },
  other: { title: "NO STATUS", color: "#71717a" },
  absent: { title: "ABSENCE", color: "#9333ea" },
};

/** Active and its parts, then Drop and its parts. */
const DEFAULT_GROUPS: MetricKey[] = ["active", "re_enrolled", "transfer", "unpaid", "campus_move_in", "drop", "campus_move_out", "dropout", "deferred"];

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

  const [shiftView, setShiftView] = useState<ShiftView>("all");
  // The figures still add up every shift (grid.shifts); this only picks the columns drawn.
  const shifts = grid.shifts.filter((s) => shiftView === "all" || String(s.id) === shiftView);
  const showTotal = shiftView === "all" || shiftView === "total";

  // month|batch|shift => values, for the chosen campus (or every campus together, each student once).
  const { cells, femaleCells } = useMemo(() => {
    const map = new Map<string, MetricValues>();
    const femaleMap = new Map<string, MetricValues>();
    for (const r of grid.rows) {
      if (campus === "all" ? r.campus_only : String(r.campus_id) !== campus) continue;
      const key = `${r.month}|${r.batch_id ?? 0}|${r.shift_id ?? 0}`;
      const sum = map.get(key) ?? ({} as MetricValues);
      for (const [k, v] of Object.entries(r.values) as [MetricKey, number][]) sum[k] = (sum[k] ?? 0) + v;
      map.set(key, sum);
      const female = femaleMap.get(key) ?? ({} as MetricValues);
      for (const [k, v] of Object.entries(r.female) as [MetricKey, number][]) female[k] = (female[k] ?? 0) + v;
      femaleMap.set(key, female);
    }
    return { cells: map, femaleCells: femaleMap };
  }, [grid.rows, campus]);

  const batchIds = new Set([...cells.keys()].map((k) => Number(k.split("|")[1])));
  // A batch with no student in any shown figure is left out.
  const batches = grid.batches.filter((b) => batchIds.has(b.id) && [...cells].some(([key, values]) => Number(key.split("|")[1]) === b.id && groups.some((g) => values[g])));
  if (batchIds.has(0)) batches.push({ id: 0, label: "No batch" });

  const get = (month: string, batch: number | null, shift: number | null, metric: MetricKey, from = cells) => {
    let n = 0;
    for (const b of batch === null ? batches.map((x) => x.id) : [batch]) {
      for (const s of shift === null ? grid.shifts.map((x) => x.id) : [shift]) n += from.get(`${month}|${b}|${s}`)?.[metric] ?? 0;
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
      description="Batches by shift, as on the office sheet."
      flush
    >
      {/* Below the title, not beside it: with several campuses the tabs squeezed the title to one word a line. */}
      {campuses.length > 1 && (
        <div className="overflow-x-auto px-4 pt-3">
          <Tabs
            variant="segmented"
            label="Campus"
            value={campus}
            onChange={setCampus}
            items={[{ value: "all", label: "All campuses" }, ...campuses.map((c) => ({ value: String(c.id), label: c.label }))]}
          />
        </div>
      )}
      <div className="px-4 pt-3">
        <ShiftViewTabs shifts={grid.shifts.map((s) => ({ id: String(s.id), label: s.label }))} value={shiftView} onChange={setShiftView} />
      </div>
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
                on ? "border-transparent" : "border-border text-fg-muted hover:bg-surface-hover",
              )}
              style={on ? headTone(GROUPS[m.key].color) : undefined}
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
            <table key={block.label} className={cn(tbl.table, "min-w-full border-l border-t")}>
              {/* Says which month and campus this is, without a column repeating it down the side. */}
              <caption className="mb-2 text-left text-sm font-semibold">
                <span className="sticky left-0">
                  {block.label} · {campusName}
                </span>
              </caption>
              <thead>
                <tr>
                  <th rowSpan={2} className={cn(tbl.th, "px-3 max-sm:px-1 max-sm:text-[10px]")}>
                    BATCH
                  </th>
                  {groups.map((g) => (
                    <th key={g} colSpan={shifts.length + (showTotal ? 1 : 0)} className={cn(tbl.th, "tracking-wide")} style={headTone(GROUPS[g].color)} title={metricLabel[g]}>
                      {GROUPS[g].title}
                    </th>
                  ))}
                </tr>
                <tr>
                  {groups.map((g) => (
                    <Fragment key={g}>
                      {shifts.map((s) => (
                        <th key={s.id} className={tbl.th} title={s.label}>
                          {s.short}
                        </th>
                      ))}
                      {showTotal && <th className={cn(tbl.th, "text-fg")}>TOTAL</th>}
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className={tbl.tr}>
                    <td className={cn(tbl.td, "px-3 font-semibold")}>{b.label}</td>
                    {groups.map((g) => (
                      <Fragment key={g}>
                        {shifts.map((s) => (
                          <Cell key={s.id} block={block} metric={g} now={get(target.month, b.id, s.id, g)} before={base ? get(base.month, b.id, s.id, g) : 0} get={(m) => get(m, b.id, s.id, g)} female={(m) => get(m, b.id, s.id, g, femaleCells)} />
                        ))}
                        {showTotal && <Cell block={block} metric={g} total now={get(target.month, b.id, null, g)} before={base ? get(base.month, b.id, null, g) : 0} get={(m) => get(m, b.id, null, g)} female={(m) => get(m, b.id, null, g, femaleCells)} />}
                      </Fragment>
                    ))}
                  </tr>
                ))}
                <tr className={tbl.total}>
                  <td className={cn(tbl.td, "px-3 text-[15px]")}>
                    TOTAL
                  </td>
                  {groups.map((g) => (
                    <Fragment key={g}>
                      {shifts.map((s) => (
                        <Cell key={s.id} block={block} metric={g} footer now={get(target.month, null, s.id, g)} before={base ? get(base.month, null, s.id, g) : 0} get={(m) => get(m, null, s.id, g)} female={(m) => get(m, null, s.id, g, femaleCells)} />
                      ))}
                      {showTotal && <Cell block={block} metric={g} footer total now={get(target.month, null, null, g)} before={base ? get(base.month, null, null, g) : 0} get={(m) => get(m, null, null, g)} female={(m) => get(m, null, null, g, femaleCells)} />}
                    </Fragment>
                  ))}
                </tr>
              </tbody>
            </table>
          ))}
          {base && (
            <p className="text-xs text-fg-muted">
              In the change block, <span className="font-semibold text-success">green</span> is good news and <span className="font-semibold text-danger">red</span> needs attention (for example more dropouts, or fewer active students).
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
  female,
  total,
  footer,
}: {
  block: Block;
  metric: MetricKey;
  now: number;
  before: number;
  get: (month: string) => number;
  female: (month: string) => number;
  total?: boolean;
  footer?: boolean;
}) {
  const style = cn(tbl.td, total && "font-bold");
  // The whole group is tinted, its total more strongly, so neighbouring groups stay apart.
  const tone = cellTone(GROUPS[metric].color, total ? (footer ? 18 : 13) : 5);

  if (block.kind === "month") {
    const value = get(block.month);
    // Most of the sheet is zeros; grey them so the real figures stand out (totals keep their colours).
    return (
      <td className={cn(style, value === 0 && !total && !footer && tbl.zero)} style={tone}>
        {nf.format(value)}
        <Female n={female(block.month)} of={value} />
      </td>
    );
  }

  const change = now - before;
  const good = change !== 0 && (change > 0) !== UP_IS_BAD.has(metric);
  return (
    <td className={cn(style, change !== 0 && "font-bold", change === 0 ? tbl.zero : good ? "text-success" : "text-danger")} style={tone} title={`${nf.format(before)} → ${nf.format(now)}`}>
      {change === 0 ? "0" : `${change > 0 ? "▲ +" : "▼ −"}${nf.format(Math.abs(change))}`}
    </td>
  );
}
