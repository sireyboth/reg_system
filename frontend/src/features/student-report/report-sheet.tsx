import { cn } from "@/lib/cn";
import { Stamp } from "@/features/monthly-statistics/statistics-sheet";
import type { ReportGroup, ReportRow, SavedStudentReport } from "./api";

/** The page is drawn at this width (px) and scaled to fit the screen or A4. */
export const REPORT_WIDTH = 1100;

/** Printed on the letterhead. */
const INSTITUTION = "Western University";

/** At most four campuses or batches side by side, as on the registrar's sheet; more start a new table. */
const PER_TABLE = 4;

/** Colours of the column groups, left to right: red, green, blue, plum. */
const GROUP_TONES = [
  { head: "#8f1d14", fill: "#f4d3d0" },
  { head: "#2f4d1c", fill: "#dcead0" },
  { head: "#24427f", fill: "#d6e3f5" },
  { head: "#4a1736", fill: "#ecd9e4" },
];

/** Colours of the block titles: campus summary, then each campus, then the batch summary (always brown). */
const TITLE_COLORS = ["#2e1a6b", "#22184f", "#8f1d14", "#3f3a12"];
const BATCH_SUMMARY_COLOR = "#6b3a10";
const LABEL_HEAD = "#1f3560";

const nf = new Intl.NumberFormat("en-US");

const show = (n: number | null | undefined) => (n == null ? "—" : nf.format(n));

/** ▲ / ▼ with the size of the change: green when it is good news, red when bad. */
function Change({ now, before, inverse }: { now: number | null; before: number | null | undefined; inverse: boolean }) {
  if (now == null || before == null) return <span className="text-[#777]">—</span>;
  const diff = now - before;
  if (diff === 0) return <span className="text-[#777]">–</span>;
  const good = diff > 0 !== inverse;
  return (
    <span className={good ? "text-[#15803d]" : "text-[#b91c1c]"}>
      {diff > 0 ? "▲" : "▼"} {nf.format(Math.abs(diff))}
    </span>
  );
}

function BlockTable({ title, color, rows, groups, months }: { title: string; color: string; rows: ReportRow[]; groups: ReportGroup[]; months: [string, string] }) {
  const head = "border border-white/30 px-1 py-[3px] font-bold text-white";
  // Short tables (e.g. one batch) keep the column width of a full one.
  const empty = PER_TABLE - groups.length;

  return (
    <table className="w-full table-fixed border-collapse text-right text-[11px] leading-tight tabular-nums">
      <colgroup>
        <col style={{ width: "19%" }} />
        {Array.from({ length: PER_TABLE * 3 }, (_, i) => (
          <col key={i} />
        ))}
      </colgroup>
      <thead className="text-center">
        <tr>
          <th colSpan={1 + PER_TABLE * 3} className="px-1 py-1 text-[13px] font-bold uppercase tracking-wide text-white" style={{ background: color }}>
            {title}
          </th>
        </tr>
        <tr>
          <th rowSpan={2} className={head} style={{ background: LABEL_HEAD }}>
            Category
          </th>
          {groups.map((g, i) => (
            <th key={g.label} colSpan={3} className={head} style={{ background: GROUP_TONES[i].head }}>
              {g.label}
            </th>
          ))}
          {empty > 0 && <th colSpan={empty * 3} rowSpan={2} />}
        </tr>
        <tr>
          {groups.map((g, i) =>
            [months[0], months[1], "Change"].map((label, j) => (
              <th key={`${g.label}-${j}`} className={head} style={{ background: GROUP_TONES[i].head }}>
                {label}
              </th>
            )),
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const total = row.kind === "total";
          const cell = cn("border border-dotted border-[#8a8a8a] px-1.5 py-[2px]", total && "font-bold");
          return (
            <tr key={row.key}>
              <td className={cn(cell, "text-left", row.kind === "sub" && "pl-4", total && "bg-[#dbe4f5]")}>{row.label}</td>
              {groups.map((g, i) => {
                const now = g.current[row.key];
                const before = g.previous?.[row.key];
                const fill = { background: GROUP_TONES[i].fill };
                return [
                  <td key={`${g.label}-now`} className={cell} style={fill}>
                    {show(now)}
                  </td>,
                  <td key={`${g.label}-before`} className={cell} style={fill}>
                    {show(before)}
                  </td>,
                  <td key={`${g.label}-change`} className={cn(cell, "font-semibold")} style={fill}>
                    <Change now={now} before={before} inverse={row.inverse} />
                  </td>,
                ];
              })}
              {empty > 0 && <td colSpan={empty * 3} />}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The registrar's Student Report as a sheet of paper (white in both app themes, so it shows what prints). */
export function ReportSheet({ data }: { data: SavedStudentReport }) {
  const months: [string, string] = [data.month_label, data.previous_label ?? "Last month"];
  const reported = new Date(data.reported_at);
  const last = data.sections.length - 1;

  const tables = data.sections.flatMap((section, s) =>
    Array.from({ length: Math.ceil(section.groups.length / PER_TABLE) }, (_, i) => ({
      key: `${s}-${i}`,
      title: section.title,
      color: s === last ? BATCH_SUMMARY_COLOR : TITLE_COLORS[s % TITLE_COLORS.length],
      groups: section.groups.slice(i * PER_TABLE, (i + 1) * PER_TABLE),
    })),
  );

  return (
    <article className="student-report-sheet bg-white px-6 py-6 text-[#111]" style={{ width: REPORT_WIDTH }}>
      <header className="text-center">
        <h2 className="text-[28px] font-extrabold uppercase leading-tight">{INSTITUTION}</h2>
        <p className="text-[14px] font-bold">
          STUDENT REPORT, {data.month_label} ({data.campus_codes.join(", ")})
        </p>
        <p className="text-right text-[10px] text-[#555]">{reported.toLocaleString("en-US")}</p>
      </header>

      {/* Plain blocks, not flex: browsers ignore "do not split" on the children of a flex column when printing. */}
      <div className="mt-1 space-y-4">
        {tables.map((t) => (
          <div key={t.key} className="keep">
            <BlockTable title={t.title} color={t.color} rows={data.rows} groups={t.groups} months={months} />
          </div>
        ))}
      </div>

      <footer className="keep mt-3 flex items-start justify-between gap-6 text-[11px]">
        <div>
          <p className="flex items-center gap-4">
            Note: <span className="text-[#15803d]">▼ 1</span> Good change <span className="text-[#b91c1c]">▲ 2</span> Bad change
          </p>
          <table className="mt-2 border-collapse whitespace-nowrap text-right tabular-nums">
            <thead className="text-white" style={{ background: LABEL_HEAD }}>
              <tr>
                <th className="border border-white/30 px-2 py-1 text-left">Optional (this month)</th>
                {data.optional.columns.map((c) => (
                  <th key={c} className="border border-white/30 px-2 py-1">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.optional.rows.map((r) => (
                <tr key={r.label} className="last:font-bold">
                  <td className="border border-[#bbb] px-2 py-[2px] text-left">{r.label}</td>
                  {r.values.map((v, i) => (
                    <td key={i} className="border border-[#bbb] px-2 py-[2px]">
                      {nf.format(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 max-w-[520px] text-[9.5px] leading-snug text-[#555]">
            Active = paid students; Unpaid is counted apart. New total = Transferred + Re-enrolled + Campus move in since last month. New drop = students who left since last month.
            {data.previous_label ? "" : " They need the month before to be saved (—)."}
          </p>
        </div>
        <div className="flex flex-col items-center text-center">
          <p>Phnom Penh, Date: {reported.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p>
          <p className="text-[13px] font-bold">Registrar&apos;s Office</p>
          <div className="mt-2 flex h-24 w-56 items-center justify-center">
            <Stamp />
          </div>
        </div>
      </footer>
    </article>
  );
}
