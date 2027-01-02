import { cn } from "@/lib/cn";
import type { Board, CampusRow } from "./api";
import { shortDate } from "./format";

export const BOARD_WIDTH = 1040;

/** One soft colour per campus column, in campus order, so a column is followed by eye. */
const TINTS = ["bg-[#dbe7f3]", "bg-[#fdf1cf]", "bg-[#dcebd7]", "bg-[#dfd8ee]", "bg-[#d6ecee]", "bg-[#f3dede]"];

const number = (value: number | null) => (value === null ? "–" : value.toLocaleString("en-US"));
const percent = (value: number | null) => (value === null ? "–" : `${value.toFixed(2)}%`);

/** The Year 1 payment board, laid out as the registrar's sheet: a column per campus, then the total. */
export function BoardSheet({ board }: { board: Board }) {
  const line = (label: React.ReactNode, row: CampusRow, options: { className?: string; format?: (v: number | null) => string; labelClass?: string; key?: string } = {}) => (
    <tr key={options.key}>
      <th scope="row" className={cn("border border-[#221b52] px-2 py-1 text-center font-semibold text-white", options.labelClass ?? "bg-[#7a641d]")}>
        {label}
      </th>
      {board.campuses.map((campus, i) => (
        <td key={campus.id} className={cn("border border-[#221b52] px-2 py-1 text-center font-bold tabular-nums", TINTS[i % TINTS.length], options.className)}>
          {(options.format ?? number)(row.values[campus.id] ?? null)}
        </td>
      ))}
      <td className={cn("border border-[#221b52] bg-[#fbe3cc] px-2 py-1 text-center font-bold tabular-nums", options.className)}>{(options.format ?? number)(row.total)}</td>
    </tr>
  );
  const year = (row: { label: string; year: number | null }) => (
    <>
      <span className="block text-lg leading-tight">{row.year ? `ឆ្នាំ ${row.year}` : row.label}</span>
      {row.year !== null && <span className="block text-[11px] font-medium opacity-80">{row.label}</span>}
    </>
  );

  return (
    <div className="bg-white p-3 text-[#16213e]" style={{ width: BOARD_WIDTH }}>
      <div className="flex items-center justify-between gap-3 bg-[#17365f] px-4 py-3 text-white">
        <h2 className="text-2xl font-bold text-white">និស្សិតបង់ថ្លៃសិក្សាចូលឆ្នាំទី១ · {board.batch_label}</h2>
        <p className="text-2xl font-semibold text-[#ffe94d]">{shortDate(board.today)}</p>
      </div>
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <th className="w-36 border border-[#221b52] bg-[#7a641d] px-2 py-2 font-semibold text-white">បង់ថ្លៃសិក្សា</th>
            {board.campuses.map((campus, i) => (
              <th key={campus.id} scope="col" className={cn("border border-[#221b52] px-1 py-2 text-lg font-bold leading-tight", TINTS[i % TINTS.length])}>
                {campus.label_kh || campus.label}
              </th>
            ))}
            <th scope="col" className="border border-[#221b52] bg-[#fbe3cc] px-1 py-2 text-lg font-bold">
              សរុប
            </th>
          </tr>
        </thead>
        <tbody>
          {line(<span className="text-2xl">TODAY</span>, board.paid_today, { className: "text-6xl leading-tight text-[#8c1c13]" })}
          {line("ផែនការ · Plan", board.target, { className: "text-xl text-[#8c1c13]" })}
          {line("% of plan", board.percent, { className: "text-xl text-[#8c1c13]", format: percent })}
          {board.intakes.map((intake, i) => line(intake.label, intake, { key: intake.label, className: "text-3xl text-[#24508f]", labelClass: i % 2 ? "bg-[#5e1008]" : "bg-[#27417f]" }))}
          {line(year(board.total), board.total, { className: "text-3xl text-[#17365f]" })}
          {board.previous.map((row) => line(year(row), row, { key: String(row.batch_id), className: "text-3xl text-[#4672c9]" }))}
        </tbody>
      </table>
      {board.dates.length > 0 && (
        <table className="mt-2 w-full border-collapse text-center text-white">
          <caption className="border border-[#221b52] bg-[#e8c252] py-1.5 text-xl font-bold text-[#16213e]">កាលបរិច្ឆេទចូលរៀន · Class start dates</caption>
          <thead>
            <tr className="bg-[#27417f]">
              <th className="border border-[#221b52] px-2 py-1" />
              <th className="border border-[#221b52] px-2 py-1 font-semibold">វគ្គទី១ · Intake 1</th>
              <th className="border border-[#221b52] px-2 py-1 font-semibold">វគ្គទី២ · Intake 2</th>
            </tr>
          </thead>
          <tbody>
            {board.dates.map((row, i) => (
              <tr key={i} className={i % 2 ? "bg-[#17343b]" : "bg-[#27417f]"}>
                <th scope="row" className="border border-[#221b52] px-2 py-1 font-semibold">
                  {row.label}
                </th>
                <td className="border border-[#221b52] px-2 py-1">{shortDate(row.first)}</td>
                <td className="border border-[#221b52] px-2 py-1">{shortDate(row.second)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
