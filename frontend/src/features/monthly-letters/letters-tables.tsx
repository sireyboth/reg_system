import { cn } from "@/lib/cn";
import type { LetterCounts, LetterTable, MonthlyLetters } from "./api";

const nf = new Intl.NumberFormat("en-US");

export const COUNT_COLUMNS: { key: keyof LetterCounts; label: string }[] = [
  { key: "taken", label: "Documents" },
  { key: "done", label: "Done" },
  { key: "in_progress", label: "In progress" },
  { key: "cancelled", label: "Cancelled" },
  { key: "reissued", label: "Reissued" },
];

const MONTH_COLUMNS = COUNT_COLUMNS.filter((c) => c.key === "taken" || c.key === "done" || c.key === "cancelled");

type Row = { key: string; label: string; values: number[] };

/** `paper` keeps black-on-white colours on the print page, whatever the app theme. */
function FiguresTable({ lead, columns, rows, total, paper }: { lead: string; columns: string[]; rows: Row[]; total?: number[]; paper?: boolean }) {
  const line = paper ? "border-[#cfcfcf]" : "border-border";
  const muted = paper ? "text-[#555]" : "text-fg-muted";
  // On a phone the table scrolls sideways; the first column stays in view.
  const first = cn("sticky left-0 py-2 pl-4 pr-4 text-left max-sm:pr-2", paper ? "bg-white" : "bg-card");
  const cell = "px-3 py-2 text-right tabular-nums";

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className={cn("border-b text-xs", line, muted)}>
            <th scope="col" className={cn(first, "font-semibold")}>{lead}</th>
            {columns.map((c) => (
              <th key={c} scope="col" className={cn(cell, "whitespace-nowrap font-semibold")}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={cn("border-b last:border-0", line)}>
              <th scope="row" className={cn(first, "font-normal")}>{row.label}</th>
              {row.values.map((v, i) => (
                <td key={i} className={cn(cell, v === 0 && muted)}>{nf.format(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
        {total && (
          <tfoot>
            <tr className={cn("border-t-2 font-bold", line)}>
              <th scope="row" className={first}>Total</th>
              {total.map((v, i) => (
                <td key={i} className={cell}>{nf.format(v)}</td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function CountsTable({ lead, table, paper }: { lead: string; table: LetterTable; paper?: boolean }) {
  return (
    <FiguresTable
      lead={lead}
      paper={paper}
      columns={COUNT_COLUMNS.map((c) => c.label)}
      rows={table.rows.map((r) => ({ key: r.key, label: r.label, values: COUNT_COLUMNS.map((c) => r[c.key]) }))}
      total={COUNT_COLUMNS.map((c) => table.total[c.key])}
    />
  );
}

export function MonthsTable({ months, paper }: { months: MonthlyLetters["by_month"]; paper?: boolean }) {
  return (
    <FiguresTable
      lead="Month"
      paper={paper}
      columns={MONTH_COLUMNS.map((c) => c.label)}
      rows={months.map((m) => ({ key: m.month, label: m.label, values: [m.taken, m.done, m.cancelled] }))}
    />
  );
}

export const undatedNote = (n: number) => `${nf.format(n)} imported letters have no date and are not counted`;
