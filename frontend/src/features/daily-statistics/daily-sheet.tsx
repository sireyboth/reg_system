import { cn } from "@/lib/cn";
import type { Counts, Daily } from "./api";
import { monthName, shortDate } from "./format";

export const DAILY_WIDTH = 1040;

const cell = "border border-[#c9ced8] px-1.5 py-[3px] text-center tabular-nums";

/** A zero is printed as a dash, so the days with something stand out. */
const shown = (value: number) => (value === 0 ? <span className="text-[#b6bcc8]">–</span> : value);

/**
 * The daily record: what happened today, the month campus by campus, then day by day.
 * Green columns are students coming in, red ones going out.
 */
export function DailySheet({ data, scope }: { data: Daily; scope: string }) {
  const ins = Object.entries(data.in);
  const outs = Object.entries(data.out);
  const columns = [
    { key: "new", label: "New", tone: "bg-[#e7eefb]" },
    ...ins.map(([key, label]) => ({ key, label, tone: "bg-[#eef7ee]" })),
    { key: "total_in", label: "Total in", tone: "bg-[#cfe8cf] font-bold" },
    ...outs.map(([key, label]) => ({ key, label, tone: "bg-[#fdf0ef]" })),
    { key: "total_out", label: "Total out", tone: "bg-[#f6d2cf] font-bold" },
  ];
  const head = (first: string) => (
    <thead>
      <tr className="bg-[#17365f] text-white">
        <th scope="col" className={cn(cell, "w-40 text-left")}>
          {first}
        </th>
        {columns.map((c) => (
          <th key={c.key} scope="col" className={cn(cell, "text-[11px] font-semibold leading-tight")}>
            {c.label}
          </th>
        ))}
      </tr>
    </thead>
  );
  const row = (label: React.ReactNode, counts: Counts, key: string | number, strong = false) => (
    <tr key={key} className={cn(strong && "border-t-2 border-[#17365f] text-[15px] font-bold")}>
      <th scope="row" className={cn(cell, "whitespace-nowrap text-left", strong ? "bg-[#fbe3cc]" : "font-semibold")}>
        {label}
      </th>
      {columns.map((c) => (
        <td key={c.key} className={cn(cell, c.tone)}>
          {shown(counts[c.key] ?? 0)}
        </td>
      ))}
    </tr>
  );
  const add = (period: "today" | "month") =>
    Object.fromEntries(columns.map((c) => [c.key, data.campuses.reduce((sum, campus) => sum + (campus[period][c.key] ?? 0), 0)]));
  const todayTotal = add("today");
  const inThisMonth = data.month === data.today.slice(0, 7);

  return (
    <div className="bg-white p-4 text-[13px] text-[#16213e]" style={{ width: DAILY_WIDTH }}>
      <header className="flex items-end justify-between gap-3 border-b-4 border-[#17365f] pb-2">
        <div>
          <h2 className="text-2xl font-bold">ស្ថិតិនិស្សិតប្រចាំថ្ងៃ · Daily Student Statistics</h2>
          <p className="text-sm font-medium text-[#4a5470]">
            {monthName(data.month)} · {scope}
          </p>
        </div>
        <p className="text-right text-sm font-semibold">{shortDate(data.today)}</p>
      </header>

      {data.campuses.length === 0 ? (
        <p className="py-10 text-center text-[#4a5470]">Nothing was recorded in this month.</p>
      ) : (
        <>
          {inThisMonth && (
            <section className="keep mt-3">
              <h3 className="mb-1 font-bold">Today, {shortDate(data.today)}</h3>
              <table className="w-full border-collapse">
                {head("Campus")}
                <tbody>
                  {data.campuses.map((c) => row(c.label, c.today, c.id))}
                  {row("TOTAL", todayTotal, "total", true)}
                </tbody>
              </table>
            </section>
          )}
          <section className="keep mt-4">
            <h3 className="mb-1 font-bold">Month total by campus</h3>
            <table className="w-full border-collapse">
              {head("Campus")}
              <tbody>
                {data.campuses.map((c) => row(c.label, c.month, c.id))}
                {row("TOTAL", add("month"), "total", true)}
              </tbody>
            </table>
          </section>
          <section className="mt-4">
            <h3 className="mb-1 font-bold">Day by day</h3>
            <table className="w-full border-collapse">
              {head("Date")}
              <tbody>
                {data.days.map((day) =>
                  row(
                    <>
                      {shortDate(day.date)} <span className="text-[11px] font-normal text-[#6b7490]">{new Date(`${day.date}T00:00:00`).toLocaleString("en-GB", { weekday: "short" })}</span>
                    </>,
                    day,
                    day.date,
                  ),
                )}
                {row("MONTH", data.total, "month", true)}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

/** "All batches · All campuses", for the heading. */
export function scopeLabel(data: Daily, batchId?: string, campusId?: string): string {
  const batch = data.batches.find((b) => String(b.id) === batchId)?.label;
  const campus = data.campus_options.find((c) => String(c.id) === campusId)?.label;
  return `${batch ?? "All batches"} · ${campus ?? "All campuses"}`;
}
