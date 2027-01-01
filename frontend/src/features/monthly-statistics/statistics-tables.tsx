"use client";

import { Female } from "@/components/female";
import { ShiftViewTabs, type ShiftView } from "@/components/shift-view";
import { useState } from "react";
import { BAND_COLORS, cellTone, reportTable as t, SHIFT_COLORS } from "@/components/report-table";
import { Button, Card } from "@/components/ui";
import { SegmentedTabs } from "@/features/exams/ui";
import { cn } from "@/lib/cn";
import type { MonthlyStatistics, StatTable, StatTableKey } from "./api";

const nf = new Intl.NumberFormat("en-US");

type Topic = "summary" | "current" | "drop" | "new" | "payment" | "absent" | "more";

/** The sheet's tables grouped by the question they answer, each with a short plain title. */
const TOPICS: Record<Topic, { label: string; tables: [StatTableKey, string, string?][] }> = {
  summary: {
    label: "Summary",
    tables: [
      ["movement", "Active and dropped by batch"],
      ["movement_compare", "Change since last month"],
    ],
  },
  current: {
    label: "Studying",
    tables: [
      ["current", "Studying now, by shift"],
      ["active_faculty", "Studying now, by faculty"],
      ["monthly", "This month"],
      ["status", "Start, dropped, now"],
      ["statistics", "Active and drop rate"],
    ],
  },
  drop: {
    label: "Dropped",
    tables: [
      ["drop_month", "Dropped this month, by shift"],
      ["drop_yearly", "Dropped, by study year"],
      ["drop_faculty", "Dropped, by faculty"],
    ],
  },
  new: {
    label: "New",
    tables: [
      ["new_month", "New this month, by shift"],
      ["in_faculty", "Came in, by faculty", "Re-enrolled, moved in or transferred"],
    ],
  },
  payment: {
    label: "Unpaid & paid",
    tables: [
      ["unpaid_shift", "Unpaid, by shift"],
      ["unpaid_faculty", "Unpaid, by faculty"],
      ["paid_shift", "Paid, by shift"],
    ],
  },
  absent: {
    label: "Absent",
    tables: [
      ["absent_shift", "Absent, by shift"],
      ["absent_faculty", "Absent, by faculty"],
    ],
  },
  more: {
    label: "More",
    tables: [
      ["yearly", "Studying, by semester"],
      ["groups", "Students by group"],
      ["rooms", "Rooms used"],
      ["other_status", "Add / retake subject (optional)", "Not counted in the figures above"],
    ],
  },
};

const SHIFT_COLUMNS = ["MOR", "AFT", "EVE", "WK"];
const TONE_COLORS: Record<StatTable["tone"], string> = { navy: "#2563eb", green: "#16a34a", maroon: "#e11d48", brown: "#d97706", darkgreen: "#0f766e", purple: "#9333ea", gold: "#a16207" };

/** The colour that keeps a column apart from its neighbours: its header group, its shift, or in turn. */
function columnColor(table: StatTable, j: number): string {
  let end = 0;
  for (const g of table.groups ?? []) {
    end += g.span;
    if (j < end) return TONE_COLORS[g.tone];
  }
  const shift = SHIFT_COLUMNS.findIndex((s) => table.columns[j].toUpperCase().startsWith(s));
  if (shift >= 0) return SHIFT_COLORS[shift];
  // "Y1S1", "Y1S2": one colour per year. Anything else alternates.
  const year = /^Y(\d)/.exec(table.columns[j])?.[1];
  return BAND_COLORS[(year ? Number(year) - 1 : j) % BAND_COLORS.length];
}

const isShiftColumn = (column: string) => SHIFT_COLUMNS.some((s) => column.toUpperCase().startsWith(s));

const batchNumber = (label: string) => /^B(\d+)$/i.exec(label)?.[1];

/** The same figures as the printed sheet, laid out for reading on screen. */
export function StatisticsTables({ data }: { data: MonthlyStatistics }) {
  const [topic, setTopic] = useState<Topic>("summary");
  const [showOlder, setShowOlder] = useState(false);
  const [shiftView, setShiftView] = useState<ShiftView>("all");
  const from = Number(batchNumber(data.detail_from_batch ?? "") ?? 0);
  const isOlder = (label: string) => {
    const n = batchNumber(label);
    return n !== undefined && Number(n) < from;
  };
  const tables = TOPICS[topic].tables.filter(([key]) => data.tables[key]);
  const shiftColumns = [...new Set(tables.flatMap(([key]) => data.tables[key].columns.filter(isShiftColumn)))];
  const hasOlder = tables.some(([key]) => data.tables[key].rows.some((r) => isOlder(r.label)));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <SegmentedTabs<Topic> items={(Object.keys(TOPICS) as Topic[]).map((id) => ({ id, label: TOPICS[id].label }))} value={topic} onChange={setTopic} />
        </div>
        {hasOlder && (
          <Button variant="ghost" size="sm" onClick={() => setShowOlder(!showOlder)}>
            {showOlder ? "Hide older batches" : "Show older batches"}
          </Button>
        )}
      </div>
      {shiftColumns.length > 0 && <ShiftViewTabs shifts={shiftColumns.map((c) => ({ id: c, label: c }))} value={shiftView} onChange={setShiftView} />}
      <div className={cn("grid gap-4", topic !== "summary" && "xl:grid-cols-2")}>
        {tables.map(([key, title, hint]) => (
          <Card key={key} flush title={title} description={hint} className="min-w-0">
            <ModernTable table={data.tables[key]} hidden={showOlder ? () => false : isOlder} shiftView={shiftView} />
          </Card>
        ))}
      </div>
    </div>
  );
}

const value = (v: number | string | null) => (v === null ? "–" : typeof v === "number" ? nf.format(v) : v);

/** `hidden` folds away rows; the totals always count every batch. */
function ModernTable({ table, hidden, shiftView }: { table: StatTable; hidden: (batch: string) => boolean; shiftView: ShiftView }) {
  // Which columns are drawn. Only tables split by shift are narrowed.
  const byShift = table.columns.some(isShiftColumn);
  const visible = table.columns.map((_, j) => j).filter((j) => {
    if (!byShift || shiftView === "all") return true;
    return shiftView === "total" ? !isShiftColumn(table.columns[j]) : table.columns[j] === shiftView;
  });
  const isRooms = table.rows.some((r) => r.year === "Rooms");
  const hasYear = !isRooms && table.rows.some((r) => r.year !== null);
  const changes = new Set(table.change_columns ?? []);
  const inverse = new Set(table.inverse_columns ?? []);
  const strong = new Set([...(table.highlight ?? []), ...table.columns.flatMap((c, i) => (c === "Total" ? [i] : []))]);
  // A batch with no student in this table is not listed.
  const hasStudents = (label: string) => table.rows.some((r) => r.label === label && r.values.some((v) => typeof v === "number" && v !== 0));
  const rows = table.rows.filter((r) => !hidden(r.label) && hasStudents(r.label));

  const cell = (v: number | string | null, j: number) => {
    if (changes.has(j) && typeof v === "number" && v !== 0) {
      const good = v > 0 !== inverse.has(j);
      return <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", good ? "bg-success-soft text-success-soft-fg" : "bg-danger-soft text-danger-soft-fg")}>{v > 0 ? `+${nf.format(v)}` : `−${nf.format(-v)}`}</span>;
    }
    return <span className={cn((v === 0 || v === null) && "text-fg-subtle")}>{value(v)}</span>;
  };
  const totals = [
    ...(table.total ? [{ label: "Total", values: table.total, female: table.female_total }] : []),
    ...(table.totals ?? []).map((r) => ({ label: `Total ${r.year.toLowerCase()}`, values: r.values, female: r.female })),
  ];
  // A change has no female figure of its own.
  const girls = (female: (number | null)[] | null | undefined, v: number | string | null, j: number) => (changes.has(j) ? null : <Female n={female?.[j]} of={v} />);

  return (
    <div className={t.wrap}>
      <table className={t.table}>
        <thead>
          {table.groups && (
            <tr>
              <th className={t.th} colSpan={hasYear || isRooms ? 2 : 1} />
              {table.groups.map((g) => (
                <th key={g.label} colSpan={g.span} className={cn(t.th, "!text-center text-fg")}>
                  {g.label}
                </th>
              ))}
            </tr>
          )}
          <tr>
            <th className={t.th}>Batch</th>
            {(hasYear || isRooms) && <th className={t.th}>{isRooms ? "" : "Year"}</th>}
            {visible.map((j) => (
              <th key={j} className={t.th} style={cellTone(columnColor(table, j), 14)}>
                {table.columns[j]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className={t.td} colSpan={visible.length + 2}>
                No students
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={`${r.label}-${r.year}-${i}`} className={t.tr}>
              <td className={t.td}>{r.label}</td>
              {(hasYear || isRooms) && <td className={cn(t.td, "text-fg-muted")}>{r.year}</td>}
              {visible.map((j) => [r.values[j], j] as const).map(([v, j]) => (
                <td key={j} className={cn(t.td, strong.has(j) && "font-semibold")} style={cellTone(columnColor(table, j), strong.has(j) ? 15 : 6)}>
                  {cell(v, j)}
                  {girls(r.female, v, j)}
                </td>
              ))}
            </tr>
          ))}
          {totals.map((row) => (
            <tr key={row.label} className={t.total}>
              <td className={t.td}>{row.label}</td>
              {(hasYear || isRooms) && <td className={t.td} />}
              {visible.map((j) => [row.values[j], j] as const).map(([v, j]) => (
                <td key={j} className={t.td} style={cellTone(columnColor(table, j), 15)}>
                  {cell(v, j)}
                  {girls(row.female, v, j)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
