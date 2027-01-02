"use client";

import { useState } from "react";
import { FileSpreadsheet, RefreshCw } from "@/components/icons";
import { Button, Card, Input, Skeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { dailyApi, type DayReport, type DayStudent, type Short } from "./api";
import { shortDate } from "./format";

export type Grouping = "batch" | "faculty" | "major";

const GROUPS: { id: Grouping; label: string }[] = [
  { id: "batch", label: "By batch" },
  { id: "faculty", label: "By faculty" },
  { id: "major", label: "By major" },
];

const KINDS: { id: keyof Short; label: string; tone: string }[] = [
  { id: "new", label: "New", tone: "text-success" },
  { id: "in", label: "Came in", tone: "text-primary" },
  { id: "out", label: "Left", tone: "text-danger" },
];

/** "2 New · B24 · Year 1 · Morning": the day's students counted by what a reader asks first. */
function headlines(students: DayStudent[]) {
  const lines = new Map<string, { kind: keyof Short; text: string; count: number }>();
  for (const s of students) {
    const text = [s.type, s.batch, s.year ? `Year ${s.year}` : null, s.shift].filter(Boolean).join(" · ");
    const line = lines.get(text) ?? { kind: s.kind, text, count: 0 };
    line.count += 1;
    lines.set(text, line);
  }
  return [...lines.values()];
}

/**
 * The short report of one day, shown on every report page: how many are new, came in or left, in which batch,
 * year and shift, and (opened) the same by faculty and major with the students behind it.
 */
export function TodayReport({ group = "batch", batchId, campusId, startOpen = false }: { group?: Grouping; batchId?: string; campusId?: string; startOpen?: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const [date, setDate] = useState("");
  const [open, setOpen] = useState(startOpen);
  const [by, setBy] = useState<Grouping>(group);
  const filters = { date: date || undefined, batch_id: batchId, campus_id: campusId };
  const { data, loading, error, refetch } = useRequest((signal) => dailyApi.day(filters, signal), filters);
  const excel = useAsyncAction(() => dailyApi.exportDay(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });

  if (error && !data) {
    return (
      <Card>
        <p className="text-sm text-fg-muted">
          Today&apos;s report could not be loaded. <button className="font-semibold text-primary underline" onClick={() => refetch()}>Try again</button>
        </p>
      </Card>
    );
  }
  if (!data) return <Skeleton className="h-24 rounded-xl" />;

  const isToday = data.date === data.today;
  const lines = headlines(data.students);

  return (
    <Card className={cn("transition-opacity", loading && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h2 className="text-base font-bold">
          {isToday ? "Today" : "Daily report"} · {shortDate(data.date)}
        </h2>
        <dl className="flex gap-5">
          {KINDS.map((k) => (
            <div key={k.id} className="flex items-baseline gap-1.5">
              <dd className={cn("text-2xl font-extrabold tabular-nums", data.total.today[k.id] ? k.tone : "text-fg-muted")}>{data.total.today[k.id]}</dd>
              <dt className="text-sm text-fg-muted">{k.label}</dt>
            </div>
          ))}
        </dl>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Input aria-label="Day" type="date" value={date || data.date} max={data.today} onChange={(e) => setDate(e.target.value)} />
          <Button variant="outline" size="sm" leftIcon={RefreshCw} loading={loading} loadingText="Updating…" onClick={() => refetch()}>
            Update data
          </Button>
          <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? "Hide details" : "Show details"}
          </Button>
        </div>
      </div>

      {lines.length === 0 ? (
        <p className="mt-2 text-sm text-fg-muted">No new student, nobody came in and nobody left on this day.</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {lines.map((l) => (
            <li key={l.text} className="rounded-lg border border-border bg-surface-muted px-3 py-1 text-sm">
              <b className={KINDS.find((k) => k.id === l.kind)?.tone}>{l.count}</b> {l.text}
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-center gap-2">
            {GROUPS.map((g) => (
              <Button key={g.id} size="sm" variant={by === g.id ? "primary" : "outline"} aria-pressed={by === g.id} onClick={() => setBy(g.id)}>
                {g.label}
              </Button>
            ))}
            {can("monthly-report.export") && (
              <Button className="ml-auto" size="sm" variant="outline" leftIcon={FileSpreadsheet} loading={excel.pending} loadingText="Exporting…" onClick={() => void excel.run()}>
                Excel
              </Button>
            )}
          </div>
          <Progress data={data} by={by} />
          {data.students.length > 0 && <Students students={data.students} />}
          <p className="text-xs text-fg-muted">
            New = registered that day (Unpaid not included). Came in = re-enrolled, transferred, campus move in. Left = drop out, deferred, campus move out. Month = from the 1st to this
            day. Studying = active now, Unpaid included.
          </p>
        </div>
      )}
    </Card>
  );
}

const cell = "border-b border-border px-2.5 py-1.5 text-center tabular-nums";

function Figures({ values }: { values: Short }) {
  return KINDS.map((k) => (
    <td key={k.id} className={cn(cell, values[k.id] ? cn("font-bold", k.tone) : "text-fg-muted")}>
      {values[k.id] || "–"}
    </td>
  ));
}

function Progress({ data, by }: { data: DayReport; by: Grouping }) {
  const rows = { batch: data.by_batch, faculty: data.by_faculty, major: data.by_major }[by];

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="text-fg-muted">
          <tr>
            <th rowSpan={2} className={cn(cell, "text-left")}>
              {{ batch: "Batch", faculty: "Faculty", major: "Major" }[by]}
            </th>
            <th colSpan={3} className={cell}>
              That day
            </th>
            <th colSpan={3} className={cell}>
              Month
            </th>
            <th rowSpan={2} className={cell}>
              Studying
            </th>
          </tr>
          <tr>
            {[0, 1].flatMap((n) =>
              KINDS.map((k) => (
                <th key={`${n}-${k.id}`} className={cn(cell, "font-semibold")}>
                  {k.label}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td className={cn(cell, "text-left font-semibold")}>{r.label}</td>
              <Figures values={r.today} />
              <Figures values={r.month} />
              <td className={cell}>{r.studying || "–"}</td>
            </tr>
          ))}
          <tr className="bg-surface-muted font-bold">
            <td className={cn(cell, "text-left")}>Total</td>
            <Figures values={data.total.today} />
            <Figures values={data.total.month} />
            <td className={cell}>{data.total.studying}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Students({ students }: { students: DayStudent[] }) {
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="text-fg-muted">
          <tr>
            {["Student ID", "Name", "Type", "Batch", "Year", "Shift", "Faculty", "Major", "Campus"].map((h) => (
              <th key={h} className={cn(cell, "sticky top-0 bg-surface text-left")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {students.map((s, i) => (
            <tr key={`${s.code}-${i}`}>
              {[s.code, s.name, s.type, s.batch, s.year ?? "—", s.shift, s.faculty, s.major, s.campus].map((v, j) => (
                <td key={j} className={cn(cell, "whitespace-nowrap text-left")}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
