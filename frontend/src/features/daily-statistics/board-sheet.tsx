import { cn } from "@/lib/cn";
import type { Board } from "./api";
import { monthName, shortDate } from "./format";

export const BOARD_WIDTH = 1040;

/** Each campus column, then the total column: background and the colour of the intake 1 figures, as on the registrar's sheet. */
const COLUMNS = [
  { bg: "#d3dee3", intake: "#6b8fdc" },
  { bg: "#fdf2cf", intake: "#8474b8" },
  { bg: "#dbe8d5", intake: "#638d9a" },
  { bg: "#d8d2e7", intake: "#b9809b" },
  { bg: "#e4e7ee", intake: "#5a6478" },
];
const TOTAL = { bg: "#f9e4d0", intake: "#d99a52" };

const OLIVE = "#7b5f1e";
const NAVY = "#17365f";
const KHMER_MONTHS = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];

const number = (value: number | null | undefined) => (value === null || value === undefined ? "–" : value.toLocaleString("en-US"));
const percent = (value: number | null) => (value === null ? "–" : `${value.toFixed(2)}%`);
const weekday = (date: string) => new Date(`${date}T00:00:00`).toLocaleString("en-GB", { weekday: "short" });
const khmerDigits = (value: number) => String(value).replace(/\d/g, (d) => "០១២៣៤៥៦៧៨៩"[Number(d)]);
const khmerDate = (date: string | null) => {
  if (!date) return "–";
  const [year, month, day] = date.split("-");
  return `ថ្ងៃទី ${day}-${KHMER_MONTHS[Number(month) - 1]}-${year}`;
};
/** "Intake 1" as the sheet writes it; any other intake keeps its name. */
const intakeName = (label: string) => {
  const found = /^intake\s*(\d+)$/i.exec(label);
  return found ? `វគ្គទី${khmerDigits(Number(found[1]))}` : label;
};

const cell = "border-b border-[#e3e6ee] px-2 py-1 text-center tabular-nums";
const box = "border-2 border-[#1d1246] px-2 py-1 text-center tabular-nums";

/** One row of the sheet: its name, each campus and the total. */
function SheetRow({ label, labelColour = OLIVE, board, value, total, className, colour }: { label: React.ReactNode; labelColour?: string; board: Board; value: (id: number, i: number) => React.ReactNode; total: React.ReactNode; className?: string; colour?: (i: number) => string }) {
  return (
    <tr>
      <th scope="row" className={cn(box, "text-[22px] font-semibold text-white")} style={{ background: labelColour }}>
        {label}
      </th>
      {board.campuses.map((c, i) => (
        <td key={c.id} className={cn(box, "font-bold", className)} style={{ background: COLUMNS[i % COLUMNS.length].bg, color: colour?.(i) }}>
          {value(c.id, i)}
        </td>
      ))}
      <td className={cn(box, "font-bold", className)} style={{ background: TOTAL.bg, color: colour?.(-1) }}>
        {total}
      </td>
    </tr>
  );
}

/** A figure with the female students under it, smaller. */
function WithFemale({ value, female }: { value: number | null | undefined; female: number | null | undefined }) {
  return (
    <>
      <span className="block leading-none">{number(value)}</span>
      {female !== null && female !== undefined && <span className="mt-1 block text-[15px] font-semibold leading-tight text-[#3d4458]">ស្រី {number(female)}</span>}
    </>
  );
}

/** The Year 1 payment board as the registrar's sheet, then the month day by day. */
export function BoardSheet({ board, onPick }: { board: Board; onPick?: (date: string) => void }) {
  const note = board.source === "saved" ? "Saved record of that day" : board.source === "calculated" ? "Not saved that day: counted from Date Register" : null;

  return (
    <div className="bg-white p-5 text-[13px] text-[#16213e]" style={{ width: BOARD_WIDTH }}>
      <section className="keep">
        <header className="flex items-center justify-between gap-4 border-2 border-[#1d1246] px-5 py-3 text-white" style={{ background: NAVY }}>
          <h2 className="text-[28px] font-bold leading-relaxed text-white">និស្សិតបង់ថ្លៃសិក្សាចូលឆ្នាំទី១ ជំនាន់ទី{khmerDigits(board.batch_number)}</h2>
          <p className="flex gap-6 whitespace-nowrap text-[28px] text-[#fdf65a]">
            <span>{shortDate(board.date)}</span>
            {board.time && <span>{board.time}</span>}
          </p>
        </header>

        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr>
              <th scope="col" className={cn(box, "w-[190px] py-2 text-lg font-semibold text-white")} style={{ background: OLIVE }}>
                បង់ថ្លៃសិក្សា
              </th>
              {board.campuses.map((c, i) => (
                <th key={c.id} scope="col" className={cn(box, "text-2xl font-bold leading-relaxed")} style={{ background: COLUMNS[i % COLUMNS.length].bg }}>
                  {c.label_kh || c.label}
                </th>
              ))}
              <th scope="col" className={cn(box, "text-xl font-bold leading-relaxed")} style={{ background: TOTAL.bg }}>
                សរុបបង់ថ្លៃ
              </th>
            </tr>
          </thead>
          <tbody>
            <SheetRow
              label={<span className="text-[34px]">{board.date === board.today ? "TODAY" : "THAT DAY"}</span>}
              board={board}
              className="text-[88px]"
              colour={() => "#8c1c13"}
              value={(id) => <WithFemale value={board.paid_today.values[id] ?? 0} female={board.female_today?.values[id]} />}
              total={<WithFemale value={board.paid_today.total ?? 0} female={board.female_today?.total} />}
            />
            <SheetRow
              label="ផែនការ"
              board={board}
              className="text-2xl"
              colour={() => "#8c1c13"}
              value={(id) => (
                <>
                  <span className="block">{number(board.target.values[id])}</span>
                  <span className="block border-t border-[#1d1246] pt-0.5">{percent(board.percent.values[id] ?? null)}</span>
                </>
              )}
              total={
                <>
                  <span className="block">{number(board.target.total)}</span>
                  <span className="block border-t border-[#1d1246] pt-0.5">{percent(board.percent.total)}</span>
                </>
              }
            />
            {board.intakes.map((intake, index) => (
              <SheetRow
                key={intake.label}
                label={intakeName(intake.label)}
                labelColour={index === 0 ? "#264480" : "#5b0f07"}
                board={board}
                className="text-[44px]"
                colour={(i) => (index > 0 ? "#24508c" : i < 0 ? TOTAL.intake : COLUMNS[i % COLUMNS.length].intake)}
                value={(id) => number(intake.values[id])}
                total={number(intake.total)}
              />
            ))}
            <SheetRow
              label={`ឆ្នាំ ${board.total.year ?? board.total.label}`}
              board={board}
              className="text-[44px]"
              colour={() => NAVY}
              value={(id) => <WithFemale value={board.total.values[id]} female={board.female_total?.values[id]} />}
              total={<WithFemale value={board.total.total} female={board.female_total?.total} />}
            />
            {board.previous.map((row) => (
              <SheetRow
                key={row.batch_id}
                label={`ឆ្នាំ ${row.year ?? row.label}`}
                board={board}
                className="text-[40px]"
                colour={() => "#4a74d0"}
                value={(id) => number(row.values[id])}
                total={number(row.total)}
              />
            ))}
          </tbody>
        </table>

        {board.dates.length > 0 && (
          <table className="w-full table-fixed border-collapse text-lg text-white">
            <tbody>
              <tr>
                <th rowSpan={3} scope="rowgroup" className={cn(box, "w-[280px] text-2xl font-bold leading-relaxed text-[#16213e]")} style={{ background: "#e9c353" }}>
                  កាលបរិច្ឆេទចូលរៀន
                </th>
                {board.dates.map((row, i) => (
                  <th key={i} colSpan={2} className={cn(box, "font-semibold")} style={{ background: i % 2 ? "#17333d" : "#264480" }}>
                    {row.label}
                  </th>
                ))}
              </tr>
              <tr>
                {board.dates.flatMap((_, i) =>
                  ["វគ្គទី១", "វគ្គទី២"].map((name) => (
                    <td key={`${i}-${name}`} className={box} style={{ background: i % 2 ? "#17333d" : "#264480" }}>
                      {name}
                    </td>
                  )),
                )}
              </tr>
              <tr>
                {board.dates.flatMap((row, i) =>
                  [row.first, row.second].map((date, n) => (
                    <td key={`${i}-${n}`} className={cn(box, "text-base")} style={{ background: i % 2 ? "#17333d" : "#264480" }}>
                      {khmerDate(date)}
                    </td>
                  )),
                )}
              </tr>
            </tbody>
          </table>
        )}
        {note && <p className="mt-1 text-[11px] text-[#7a8299]">{note}.</p>}
      </section>

      <section className="mt-5">
        <h3 className="mb-1.5 text-sm font-bold">Day by day: Year 1 paid, all campuses · {monthName(board.date.slice(0, 7))}</h3>
        <table className="w-full border-collapse">
          <Head first="Date" board={board} last="Total" extra="Plan reached" />
          <tbody>
            {board.days.map((day) => (
              <tr
                key={day.date}
                onClick={onPick ? () => onPick(day.date) : undefined}
                className={cn(onPick && "cursor-pointer hover:bg-[#f3f5fa]", day.date === board.date && "bg-[#fff6d8] hover:bg-[#fff6d8]")}
              >
                <th scope="row" className={cn(cell, "text-left font-semibold")}>
                  {onPick ? (
                    <button type="button" className="font-semibold" onClick={() => onPick(day.date)}>
                      {shortDate(day.date)}
                    </button>
                  ) : (
                    shortDate(day.date)
                  )}
                  <span className="ml-1.5 text-[11px] font-normal text-[#7a8299]">{weekday(day.date)}</span>
                  {day.source === "calculated" && <span className="ml-0.5 text-[#b7791f]">*</span>}
                </th>
                {board.campuses.map((c) => (
                  <td key={c.id} className={cell}>
                    {number(day.values[c.id])}
                    <Change value={day.change[c.id] ?? 0} />
                  </td>
                ))}
                <td className={cn(cell, "font-bold")}>
                  {number(day.total)}
                  <Change value={day.total_change} />
                </td>
                <td className={cell}>{percent(day.percent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {board.days.some((d) => d.source === "calculated") && (
          <p className="mt-1 text-[11px] text-[#7a8299]">* No record was saved that day: counted from Date Register with today&apos;s student statuses.</p>
        )}
      </section>
    </div>
  );
}

function Head({ first, board, last, extra }: { first: string; board: Board; last: string; extra?: string }) {
  return (
    <thead>
      <tr className="bg-[#17365f] text-white">
        <th scope="col" className="w-40 px-2 py-1.5 text-left font-semibold">
          {first}
        </th>
        {board.campuses.map((c) => (
          <th key={c.id} scope="col" className="px-2 py-1.5 text-center font-semibold">
            {c.label_kh || c.label}
          </th>
        ))}
        <th scope="col" className="px-2 py-1.5 text-center font-semibold">
          {last}
        </th>
        {extra && (
          <th scope="col" className="w-28 px-2 py-1.5 text-center font-semibold">
            {extra}
          </th>
        )}
      </tr>
    </thead>
  );
}

/** The rise since the day before, beside the figure; nothing on a day with no change. */
function Change({ value }: { value: number }) {
  return (
    <span className={cn("ml-1.5 inline-block min-w-8 text-left text-[11px] font-bold", value > 0 ? "text-[#23824a]" : "text-[#b42318]")}>
      {value > 0 ? `+${value}` : value < 0 ? value : ""}
    </span>
  );
}
