import { cn } from "@/lib/cn";
import type { MonthlyStatistics, StatTable, StatTableKey } from "./api";

const nf = new Intl.NumberFormat("en-US");

/** Printed on the sheet's letterhead. Change here if the institution's name changes. */
const INSTITUTION = "Western University";

/** The page is drawn at this width (px) and scaled to fit A4 when printed. */
export const SHEET_WIDTH = 1300;

/** Header colours of the registrar's sheet. */
const TONES: Record<StatTable["tone"], { head: string; sub: string }> = {
  navy: { head: "#1e3a8a", sub: "#27449a" },
  green: { head: "#14532d", sub: "#1b6338" },
  maroon: { head: "#7f1d1d", sub: "#8f2626" },
  brown: { head: "#7c2d12", sub: "#8c3817" },
  darkgreen: { head: "#166534", sub: "#1d7440" },
  purple: { head: "#581c87", sub: "#662596" },
  gold: { head: "#a16207", sub: "#b06e0c" },
};

/**
 * Rows of the page, one topic per row: by shift on the left, by faculty in the middle, a summary on the
 * right. The tables of a row start at the same height, and three columns keep the page close to A4's
 * shape so it prints as large as possible.
 */
const LAYOUT: StatTableKey[][] = [
  // Management summary first, each across the whole page.
  ["movement"],
  ["movement_compare"],
  ["current", "statistics", "monthly"],
  ["drop_month", "drop_yearly", "drop_faculty"],
  ["new_month", "in_faculty", "status"],
  ["unpaid_shift", "unpaid_faculty", "groups"],
  ["paid_shift", "active_faculty", "yearly"],
  ["absent_shift", "absent_faculty", "rooms"],
  ["other_status"],
];

/**
 * The registrar's one-page "Monthly students statistics" as an A4 sheet: letterhead, two aligned columns
 * of tables, and the dated signature block with the office stamp. Paper colours (white, dark text) in both
 * app themes, so the screen shows exactly what prints.
 */
export function StatisticsSheet({ data }: { data: MonthlyStatistics }) {
  const campusName = data.campus ? `${data.campus.code} campus` : "All campuses";
  const reported = new Date(data.reported_at);

  return (
    <article className="statistics-sheet bg-white px-8 py-7 text-[#111]" style={{ width: SHEET_WIDTH }}>
      {/* Letterhead */}
      <header className="grid grid-cols-[1fr_auto_1fr] items-start">
        <div className="flex flex-col items-start">
          {/* eslint-disable-next-line @next/next/no-img-element -- static logo, also used when printing */}
          <img src="/logo_wu.webp" alt="" className="h-14 w-auto" />
          <p className="mt-1 text-[10px] font-bold uppercase tracking-wide">{INSTITUTION}</p>
        </div>
        <div className="text-center leading-relaxed">
          <p className="text-[13px] font-semibold">ព្រះរាជាណាចក្រកម្ពុជា</p>
          <p className="text-[12px]">ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
          <p className="mx-auto mt-0.5 w-24 border-t border-[#111]" aria-hidden="true" />
        </div>
        <div />
      </header>

      <div className="mt-3 bg-[#1e3a8a] py-1.5 text-center text-[16px] font-bold uppercase tracking-wide text-white">Monthly students statistics ({campusName})</div>
      <div className="mt-1.5 grid grid-cols-[1fr_auto_1fr] items-end text-[11px]">
        <p>
          <span className="font-semibold">From</span> {data.from} <span className="mx-1 font-semibold">to</span> {data.to}
        </p>
        <div className="text-center">
          {data.academic_year && <p className="text-[12.5px] font-bold uppercase">Academic year {data.academic_year}</p>}
          <p className="text-[12px] font-bold">for the month of {data.month_name}</p>
        </div>
        <p className="text-right text-[#555]">Reported: {reported.toLocaleString()}</p>
      </div>

      {/* Tables: one row per pair, both columns aligned at the top. */}
      <div className="mt-3 grid grid-cols-3 gap-x-4 gap-y-3">
        {LAYOUT.flatMap((row) =>
          row.map((key) => (
            // A table alone on its row spans the page.
            <div key={key} className={cn(row.length === 1 && "col-span-3")}>
              <SheetTable table={data.tables[key]} />
            </div>
          )),
        )}
      </div>

      {/* Signature and stamp */}
      <footer className="mt-5 grid grid-cols-[1fr_auto] items-end gap-6">
        <p className="max-w-[560px] text-[9.5px] leading-snug text-[#555]">
          Counted live from the main list (Bachelor and Associate), by each student&apos;s current semester status. Current / Active = Active, Unpaid, Re-enrolled, Transferred,
          Campus move in; Out / Drop = Campus move out, Deferred, Dropout; only these are counted in a batch. Add subject, Retake subject, Other... (e.g. a student of an older batch
          retaking a subject) are shown apart in Other registrations. In / Came in = Re-enrolled, Campus move in, Transferred (status or transfer record); New = registered this
          month; Unpaid = semester status Unpaid (“PAID From ACC” is the payment plan, not the payment status).
          {data.previous_month ? ` Last month = saved month ${data.previous_month}.` : " Last month needs the previous month saved on the Monthly Report page (—)."} Rooms come from Students by Class.
        </p>
        <div className="flex flex-col items-center text-center">
          <p className="text-[12px]">
            Phnom Penh, Date: {reported.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
          </p>
          <p className="text-[13px] font-bold">Registrar&apos;s Office</p>
          <div className="relative mt-2 flex h-24 w-56 items-center justify-center">
            <Stamp />
          </div>
          <p className="w-56 border-t border-[#555] pt-0.5 text-[10px] text-[#555]">Signature</p>
        </div>
      </footer>
    </article>
  );
}

/** The office's rectangular stamp: double red border, Khmer name above the English one. */
export function Stamp() {
  return (
    <div aria-label="Registrar's Office stamp" className="rounded-[2px] border-[3px] border-double border-[#b91c1c] px-4 py-1.5 text-center text-[#b91c1c]">
      <p className="font-[family-name:var(--font-moul)] text-[16px] font-normal leading-[1.9]">ការិយាល័យសិក្សា</p>
      <p className="text-[11px] font-bold tracking-[0.12em]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
        REGISTRAR&apos;S OFFICE
      </p>
    </div>
  );
}

function num(v: number | string | null) {
  if (v === null) return "—";
  return typeof v === "number" ? nf.format(v) : v;
}

function SheetTable({ table }: { table: StatTable }) {
  const tone = TONES[table.tone];
  const isRooms = table.rows.some((r) => r.year === "Rooms");
  const hasYear = !isRooms && table.rows.some((r) => r.year !== null);
  const lead = hasYear || isRooms ? 2 : 1;
  const totalCol = table.columns.at(-1) === "Total" ? table.columns.length - 1 : -1;

  const cell = "border border-[#cfcfcf] px-1 py-[3px]";
  const head = "border border-white/25 px-1 py-[3px] font-semibold";
  const highlight = new Set([...(table.highlight ?? []), ...(totalCol >= 0 ? [totalCol] : [])]);
  const changeCols = new Set(table.change_columns ?? []);
  const inverse = new Set(table.inverse_columns ?? []);
  const isDropPct = (j: number) => table.columns[j] === "% Drop";
  // Change: green when it is good news (more Active / more came in), red when bad (fewer Active, more Drop).
  const changeColor = (v: number | string | null, j: number) => {
    if (typeof v !== "number" || v === 0) return undefined;
    return (v > 0) !== inverse.has(j) ? "text-[#15803d]" : "text-[#b91c1c]";
  };
  const valueClass = (v: number | string | null, j: number) =>
    cn(
      cell,
      highlight.has(j) && "bg-[#fdf3e1] font-bold",
      changeCols.has(j) && "font-bold",
      (v === 0 || v === null) && "text-[#9aa0a8]",
      changeCols.has(j) && changeColor(v, j),
      typeof v === "string" && isDropPct(j) && v !== "0%" && "text-[#b91c1c]",
    );
  const show = (v: number | string | null, j: number) => (changeCols.has(j) && typeof v === "number" && v > 0 ? `+${num(v)}` : num(v));

  return (
    <table className="keep w-full table-fixed border-collapse self-start text-center text-[10.5px] leading-tight tabular-nums">
      <thead className="text-white">
        <tr>
          <th colSpan={table.columns.length + lead} className="border border-white/25 px-1 py-1 text-[11px] font-bold uppercase tracking-wide" style={{ background: tone.head }}>
            {table.title}
          </th>
        </tr>
        {table.groups && (
          <tr>
            <th colSpan={lead} style={{ background: tone.sub }} className="border border-white/25" />
            {table.groups.map((g) => (
              <th key={g.label} colSpan={g.span} className="border border-white/25 px-1 py-[3px] text-[10px] font-bold uppercase tracking-wide" style={{ background: TONES[g.tone].head }}>
                {g.label}
              </th>
            ))}
          </tr>
        )}
        <tr style={{ background: tone.sub }}>
          <th className={cn(head, "w-11")}>Batch</th>
          {lead === 2 && <th className={cn(head, isRooms ? "w-14" : "w-9")}>{isRooms ? "" : "Year"}</th>}
          {table.columns.map((c, j) => (
            <th key={j} className={head}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.length === 0 && (
          <tr>
            <td colSpan={table.columns.length + lead} className={cn(cell, "text-[#777]")}>
              No students
            </td>
          </tr>
        )}
        {table.rows.map((r, i) => {
          // Rooms used: the batch spans its ROOM and #STU rows, like the sheet.
          const roomsFirst = isRooms && r.year === "Rooms";
          const zebra = isRooms ? Math.floor(i / 2) % 2 : i % 2;
          return (
            <tr key={`${r.label}-${r.year}-${i}`} className={zebra ? "bg-[#f6f6f6]" : "bg-white"}>
              {(!isRooms || roomsFirst) && (
                <td rowSpan={roomsFirst ? 2 : undefined} className={cn(cell, "font-bold")}>
                  {r.label}
                </td>
              )}
              {lead === 2 && <td className={cn(cell, isRooms && "text-[9.5px] font-semibold uppercase text-[#555]")}>{isRooms ? (r.year === "Rooms" ? "Room" : "#Stu") : (r.year ?? "")}</td>}
              {r.values.map((v, j) => (
                <td key={j} className={valueClass(v, j)}>
                  {show(v, j)}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
      {(table.total || table.totals) && (
        <tfoot className="font-bold text-white" style={{ background: tone.head }}>
          {table.total && (
            <tr>
              <td colSpan={lead} className="border border-white/25 px-1 py-[3px] text-left">
                Total
              </td>
              {table.total.map((v, j) => (
                <td key={j} className={cn("border border-white/25 px-1 py-[3px]", highlight.has(j) && "text-[#fde047]")}>
                  {show(v, j)}
                </td>
              ))}
            </tr>
          )}
          {table.totals?.map((t, i) => (
            <tr key={t.year}>
              {i === 0 && (
                <td rowSpan={table.totals!.length} className="border border-white/25 px-1 py-[3px] text-left">
                  Total
                </td>
              )}
              <td className="border border-white/25 px-1 py-[3px] text-[9.5px] uppercase">{t.year === "Rooms" ? "Room" : "Stu"}</td>
              {t.values.map((v, j) => (
                <td key={j} className={cn("border border-white/25 px-1 py-[3px]", j === t.values.length - 1 && "text-[#fde047]")}>
                  {num(v)}
                </td>
              ))}
            </tr>
          ))}
        </tfoot>
      )}
    </table>
  );
}
