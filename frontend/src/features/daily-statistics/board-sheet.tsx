import { cn } from "@/lib/cn";
import type { Board } from "./api";
import { monthName, shortDate } from "./format";

export const BOARD_WIDTH = 1040;

/** One colour per campus, in campus order, so a campus is followed by eye. */
const COLOURS = ["#2457a7", "#b7791f", "#2f855a", "#6b46c1", "#0e7c86", "#b83263", "#5a6478"];

const number = (value: number | null | undefined) => (value === null || value === undefined ? "–" : value.toLocaleString("en-US"));
const percent = (value: number | null) => (value === null ? "–" : `${value.toFixed(2)}%`);
const weekday = (date: string) => new Date(`${date}T00:00:00`).toLocaleString("en-GB", { weekday: "short" });

const cell = "border-b border-[#e3e6ee] px-2 py-1 text-center tabular-nums";

/** The Year 1 payment board: the day's figures, each campus, earlier batches and the month day by day. */
export function BoardSheet({ board, onPick }: { board: Board; onPick?: (date: string) => void }) {
  const isToday = board.date === board.today;
  const newLabel = isToday ? "New today" : "New that day";
  const source =
    board.source === "live" ? "Live figures" : board.source === "saved" ? `Saved record · ${board.saved_at}` : "Not saved that day: counted from Date Register";

  return (
    <div className="bg-white p-5 text-[13px] text-[#16213e]" style={{ width: BOARD_WIDTH }}>
      <header className="flex items-end justify-between gap-4 border-b-4 border-[#17365f] pb-3">
        <div>
          <h2 className="text-[26px] font-bold leading-snug text-[#17365f]">និស្សិតបង់ថ្លៃសិក្សាចូលឆ្នាំទី១</h2>
          <p className="text-sm font-semibold text-[#5a6478]">Students who paid to enter Year 1 · {board.batch_label}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold leading-tight">{shortDate(board.date)}</p>
          <p className={cn("mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold", board.source === "calculated" ? "bg-[#fdf1cf] text-[#7a5300]" : "bg-[#dcebd7] text-[#23603a]")}>
            {source}
          </p>
        </div>
      </header>

      <section className="keep mt-4 grid grid-cols-4 gap-3">
        <Figure label="Paid students" value={number(board.total.total)} tone="bg-[#17365f] text-white" />
        <Figure label={newLabel} value={`+${number(board.paid_today.total ?? 0)}`} tone="bg-[#8c1c13] text-white" />
        <Figure label="ផែនការ · Plan" value={number(board.target.total)} tone="border border-[#d5d9e4] bg-[#f6f7fa]" />
        <Figure label="Plan reached" value={percent(board.percent.total)} tone="border border-[#d5d9e4] bg-[#f6f7fa]">
          <Bar value={board.percent.total} colour="#17365f" />
        </Figure>
      </section>

      <section className="keep mt-4 grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(board.campuses.length, 1), 4)}, minmax(0, 1fr))` }}>
        {board.campuses.map((campus, i) => {
          const colour = COLOURS[i % COLOURS.length];
          const plan = board.target.values[campus.id] ?? null;
          return (
            <article key={campus.id} className="rounded-lg border border-[#d5d9e4] p-3" style={{ borderTop: `5px solid ${colour}` }}>
              <h3 className="truncate text-sm font-bold">{campus.label_kh || campus.label}</h3>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <p className="text-[32px] font-bold leading-tight tabular-nums" style={{ color: colour }}>
                  {number(board.total.values[campus.id])}
                </p>
                <p className={cn("rounded-full px-2 py-0.5 text-sm font-bold", board.paid_today.values[campus.id] ? "bg-[#8c1c13] text-white" : "bg-[#eef0f5] text-[#7a8299]")}>
                  +{board.paid_today.values[campus.id] ?? 0}
                </p>
              </div>
              <Bar value={board.percent.values[campus.id] ?? null} colour={colour} />
              <p className="mt-1 text-[11px] text-[#5a6478]">{plan === null ? "No plan set" : `${percent(board.percent.values[campus.id] ?? null)} of ${number(plan)}`}</p>
              {board.intakes.length > 0 && (
                <dl className="mt-2 border-t border-[#e3e6ee] pt-1.5">
                  {board.intakes.map((intake) => (
                    <div key={intake.label} className="flex justify-between">
                      <dt className="text-[#5a6478]">{intake.label}</dt>
                      <dd className="font-bold tabular-nums">{number(intake.values[campus.id])}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </article>
          );
        })}
      </section>

      <section className="keep mt-5">
        <h3 className="mb-1.5 text-sm font-bold">Compared with earlier batches in Year 1</h3>
        <table className="w-full border-collapse">
          <Head first="Batch" board={board} last="Total" />
          <tbody>
            {[board.total, ...board.previous].map((row, index) => (
              <tr key={row.label} className={cn(index === 0 && "bg-[#eef3fb] text-[15px] font-bold")}>
                <th scope="row" className={cn(cell, "text-left")}>
                  {row.label}
                  {row.year !== null && <span className="ml-1 font-normal text-[#7a8299]">{row.year}</span>}
                </th>
                {board.campuses.map((c) => (
                  <td key={c.id} className={cell}>
                    {number(row.values[c.id])}
                  </td>
                ))}
                <td className={cn(cell, "font-bold")}>{number(row.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mt-5">
        <h3 className="mb-1.5 text-sm font-bold">Day by day · {monthName(board.date.slice(0, 7))}</h3>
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

      {board.dates.length > 0 && (
        <section className="keep mt-5">
          <h3 className="mb-1.5 text-sm font-bold">កាលបរិច្ឆេទចូលរៀន · Class start dates</h3>
          <div className="grid grid-cols-2 gap-3">
            {board.dates.map((row, i) => (
              <div key={i} className="flex items-center justify-between gap-2 rounded-lg border border-[#d5d9e4] bg-[#f6f7fa] px-3 py-2">
                <p className="font-bold">{row.label}</p>
                <p className="text-right">
                  Intake 1: <b>{shortDate(row.first)}</b>
                  <span className="ml-3">
                    Intake 2: <b>{shortDate(row.second)}</b>
                  </span>
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Figure({ label, value, tone, children }: { label: string; value: string; tone: string; children?: React.ReactNode }) {
  return (
    <div className={cn("rounded-lg px-4 py-3", tone)}>
      <p className="text-xs font-semibold opacity-80">{label}</p>
      <p className="text-[34px] font-bold leading-tight tabular-nums">{value}</p>
      {children}
    </div>
  );
}

function Bar({ value, colour }: { value: number | null; colour: string }) {
  return (
    <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#e3e6ee]">
      <div className="h-full rounded-full" style={{ width: `${Math.min(value ?? 0, 100)}%`, background: colour }} />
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
