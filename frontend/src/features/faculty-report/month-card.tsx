"use client";

import { Fragment, useState } from "react";
import { cellTone, reportTable as t } from "@/components/report-table";
import { Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { byYearApi, type ByYear, type ByYearFilters, type FacultyMonths, type Pair } from "@/features/enrollment-by-year/api";
import { SegmentedTabs } from "@/features/exams/ui";
import { facultyColor } from "@/features/monthly-report/chart-colors";
import { ChoiceSelect } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";

const nf = new Intl.NumberFormat("en-US");

type Row = FacultyMonths["rows"][number];
type Figure = "studying" | "dropped";

const total = (rows: Row[], month: string, figure: Figure): Pair =>
  rows.reduce<Pair>((sum, r) => (r.month === month ? [sum[0] + r[figure][0], sum[1] + r[figure][1]] : sum), [0, 0]);

/** A month's figure with its rise or fall from the month before: green is good news, red bad. */
function Value({ now, before, figure }: { now: Pair; before?: Pair; figure: Figure }) {
  const diff = before ? now[0] - before[0] : 0;
  const good = diff > 0 !== (figure === "dropped");
  return (
    <>
      <span className="block text-lg font-bold">{nf.format(now[0])}</span>
      <span className="block text-[13px] font-normal text-fg-muted">♀ {nf.format(now[1])}</span>
      {before && (
        <span className={cn("block text-sm font-bold", diff === 0 ? "text-fg-muted" : good ? "text-success" : "text-danger")}>
          {diff === 0 ? "–" : `${diff > 0 ? "▲" : "▼"} ${nf.format(Math.abs(diff))}`}
        </span>
      )}
    </>
  );
}

/** Each faculty and major over the saved months: a range to see the trend, or one month against the one before. */
export function MonthCard({ filters, options }: { filters: ByYearFilters & { degree_type_id?: string }; options: ByYear["options"] }) {
  const { data, error, refetch } = useRequest((signal) => byYearApi.months(filters, signal), filters);
  const [view, setView] = useState<"trend" | "one">("trend");
  const [figure, setFigure] = useState<Figure>("studying");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [month, setMonth] = useState("");

  const saved = data?.months ?? [];
  const index = (value: string, fallback: number) => {
    const i = saved.findIndex((m) => m.month === value);
    return i < 0 ? fallback : i;
  };
  const picked = index(month, saved.length - 1);
  // Without a choice, the latest twelve saved months.
  const end = index(to, saved.length - 1);
  const start = index(from, Math.max(0, end - 11));
  const shown = view === "one" ? saved.slice(Math.max(0, picked - 1), picked + 1) : saved.slice(Math.min(start, end), Math.max(start, end) + 1);
  const months = saved.map((m) => ({ value: m.month, label: m.label }));

  const rows = data?.rows ?? [];
  const inShown = rows.filter((r) => shown.some((m) => m.month === r.month) && r[figure][0] > 0);
  const faculties = [...options.faculty, { id: null, label: "No faculty", color: null, rank: 999 }].filter((f) => inShown.some((r) => r.faculty_id === f.id));

  const cells = (mine: Row[]) =>
    shown.map((m, i) => (
      <td key={m.month} className={t.td}>
        <Value now={total(mine, m.month, figure)} before={i > 0 ? total(mine, shown[i - 1].month, figure) : undefined} figure={figure} />
      </td>
    ));

  return (
    <Card flush title="By month" description="From the saved months. The arrow is the change from the month before it.">
      <div className="flex flex-wrap items-end gap-3 p-3">
        <SegmentedTabs<"trend" | "one">
          items={[
            { id: "trend", label: "Trend" },
            { id: "one", label: "One month" },
          ]}
          value={view}
          onChange={setView}
        />
        <SegmentedTabs<Figure>
          items={[
            { id: "studying", label: "Studying" },
            { id: "dropped", label: "Dropped" },
          ]}
          value={figure}
          onChange={setFigure}
        />
        {view === "trend" ? (
          <>
            <ChoiceSelect id="fm-from" label="From" emptyLabel="Last 12 months" value={from} onChange={setFrom} options={months} containerClassName="w-40" />
            <ChoiceSelect id="fm-to" label="To" emptyLabel="Latest" value={to} onChange={setTo} options={months} containerClassName="w-40" />
          </>
        ) : (
          <ChoiceSelect id="fm-month" label="Month" emptyLabel="Latest" value={month} onChange={setMonth} options={months} containerClassName="w-40" />
        )}
      </div>
      {error && !data ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !data ? (
        <Skeleton className="m-3 h-40 rounded-xl" />
      ) : saved.length === 0 || inShown.length === 0 ? (
        <EmptyState title="Nothing to show" description={saved.length === 0 ? "No month is saved yet. Save one on the Monthly Report page." : "Clear a filter or pick another month."} />
      ) : (
        <>
          {saved.length === 1 && <p className="px-3 pb-2 text-sm text-fg-muted">Only {saved[0].label} is saved. The trend and changes appear when the next month is saved.</p>}
          <div className={t.wrap}>
            <table className={cn(t.table, "text-base")}>
              <thead>
                <tr>
                  <th className={t.th}>Faculty / Major</th>
                  {shown.map((m) => (
                    <th key={m.month} className={cn(t.th, "text-sm")}>
                      {m.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {faculties.map((f) => {
                  const mine = rows.filter((r) => r.faculty_id === f.id);
                  const color = facultyColor(f.id === null ? undefined : f);
                  const majors = options.major.filter((m) => inShown.some((r) => r.faculty_id === f.id && r.major_id === m.id));
                  return (
                    <Fragment key={f.id ?? "none"}>
                      <tr className="font-bold">
                        <td className={cn(t.td, "!whitespace-normal min-w-40 max-w-72")} style={{ ...cellTone(color, 16), boxShadow: `inset 4px 0 0 ${color}` }}>
                          {f.label}
                        </td>
                        {cells(mine)}
                      </tr>
                      {majors.map((major) => (
                        <tr key={major.id} className={t.tr}>
                          <td className={cn(t.td, "!whitespace-normal min-w-40 max-w-72 !pl-6 !font-normal")} style={{ boxShadow: `inset 4px 0 0 ${color}` }}>
                            {major.label}
                          </td>
                          {cells(mine.filter((r) => r.major_id === major.id))}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
                <tr className={t.total}>
                  <td className={t.td}>Total</td>
                  {cells(rows)}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
