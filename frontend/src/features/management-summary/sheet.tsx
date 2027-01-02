import { Stamp } from "@/features/monthly-statistics/statistics-sheet";
import { cn } from "@/lib/cn";
import type { Headline, SavedSummary, SummaryPage, SummaryTable } from "./api";

/** The page is drawn at this width (px) and shrunk to fit one A4 landscape sheet. */
export const SUMMARY_WIDTH = 1400;

const nf = new Intl.NumberFormat("en-US");
const show = (v: string | number | null) => (v === null ? "—" : typeof v === "number" ? nf.format(v) : v);

const GREEN = "#274e13";
const MAROON = "#660000";
const NAVY = "#073763";

const ROW_STYLE = {
  plain: undefined,
  new: { background: GREEN, color: "#fff" },
  drop: { background: "#990000", color: "#fff" },
  total: { background: NAVY, color: "#ffe599" },
  percent: { background: "#fff2cc" },
};

function Table({ table, color }: { table: SummaryTable; color: string }) {
  return (
    <table className="keep w-full border-collapse text-center text-[12px] tabular-nums">
      <thead>
        <tr>
          <th colSpan={table.columns.length} className="border border-[#555] px-1 py-1 text-[13px] font-bold uppercase text-white" style={{ background: color }}>
            {table.title}
          </th>
        </tr>
        <tr>
          {table.columns.map((c) => (
            <th key={c} className="border border-[#555] px-1 py-[3px] font-bold" style={{ background: "#9ff3ff" }}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, i) => (
          <tr key={i} className={cn((row.kind === "total" || row.kind === "new" || row.kind === "drop") && "font-bold")} style={ROW_STYLE[row.kind]}>
            {row.cells.map((cell, j) => (
              <td key={j} className={cn("border border-[#999] px-1.5 py-[3px]", j === 0 && "whitespace-nowrap text-left", j === row.cells.length - 1 && "font-bold")}>
                {show(cell)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Figure({ figure }: { figure: Headline }) {
  const diff = figure.current === null || figure.previous === null ? null : figure.current - figure.previous;
  return (
    <div className="border border-[#999] px-3 py-2 text-center">
      <p className="text-[11px] font-bold uppercase text-[#555]">{figure.label}</p>
      <p className="text-[26px] font-extrabold leading-tight tabular-nums">{show(figure.current)}</p>
      <p className={cn("text-[11px] font-semibold", !diff ? "text-[#777]" : diff > 0 !== figure.inverse ? "text-[#15803d]" : "text-[#b91c1c]")}>
        {diff === null ? "no earlier figure" : diff === 0 ? "same as last month" : `${diff > 0 ? "▲" : "▼"} ${nf.format(Math.abs(diff))} since last month`}
      </p>
    </div>
  );
}

/** The summary as a sheet of paper (white in both app themes, so it shows what prints). */
export function SummarySheet({ data, page }: { data: SavedSummary; page: SummaryPage }) {
  const t = page.tables;
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Phnom_Penh" }).format(new Date(data.reported_at));

  return (
    <article className="bg-white p-5 text-[#111]" style={{ width: SUMMARY_WIDTH }}>
      <header className="text-center">
        <h2 className="text-[24px] font-extrabold uppercase leading-tight">Western University</h2>
        <p className="text-[15px] font-bold">
          MONTHLY SUMMARY REPORT, {data.month_label} ({page.campus_label})
        </p>
        <p className="text-right text-[10px] text-[#555]">Exported {date}</p>
      </header>
      <div className="mb-3 mt-1 grid grid-cols-5 gap-2">
        {page.headline.map((f) => (
          <Figure key={f.label} figure={f} />
        ))}
      </div>
      <div className="grid grid-cols-3 items-start gap-3">
        <Table table={t.current} color={GREEN} />
        <Table table={t.movement_year} color={GREEN} />
        <Table table={t.movement_shift} color={GREEN} />
        <Table table={t.dropped_batch} color={MAROON} />
        <Table table={t.dropped_status} color={MAROON} />
        <Table table={t.statistics} color={GREEN} />
      </div>
      <div className="keep mt-3 flex items-start gap-6">
        <div className="min-w-0 flex-1">
          {t.campuses && <Table table={t.campuses} color={NAVY} />}
          <p className="mt-2 text-[10px] leading-snug text-[#555]">
            Saved monthly figures. Current = studying (Unpaid included). New = Transferred, Re-enrolled and Campus move in since last month; New drop = Campus move out,
            Deferred and Dropout since last month. Out = has a drop status now. % Active = Current ÷ All; % Drop = Out ÷ (Current + Out). A batch with nobody studying this month or last month is not shown or counted.
          </p>
        </div>
        <div className="w-72 text-center text-[11px]">
          <p>Phnom Penh, Date: {date}</p>
          <p className="text-[13px] font-bold">Registrar&apos;s Office</p>
          <div className="mt-1 flex h-20 items-center justify-center">
            <Stamp />
          </div>
          <p className="border-t border-[#555] pt-1 text-[#555]">Signature</p>
        </div>
      </div>
    </article>
  );
}
