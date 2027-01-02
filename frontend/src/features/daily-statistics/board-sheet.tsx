import { cn } from "@/lib/cn";
import type { Board } from "./api";
import { monthName, shortDate } from "./format";

export const BOARD_WIDTH = 1040;

/** One colour per campus, in campus order, so a campus is followed by eye. */
const COLOURS = ["#2457a7", "#b7791f", "#2f855a", "#6b46c1", "#0e7c86", "#b83263", "#5a6478"];

const NAVY = "#17365f";
const number = (value: number | null | undefined) => (value === null || value === undefined ? "–" : value.toLocaleString("en-US"));
const percent = (value: number | null) => (value === null ? "–" : `${value.toFixed(2)}%`);
const weekday = (date: string) => new Date(`${date}T00:00:00`).toLocaleString("en-GB", { weekday: "short" });
const cell = "whitespace-nowrap border-b border-[#e3e6ee] px-2 py-1 text-center tabular-nums";

/** The Year 1 payment board: enrolled today and in all, for every campus; then the plan, earlier years and day by day. */
export function BoardSheet({ board, onPick }: { board: Board; onPick?: (date: string) => void }) {
  const isToday = board.date === board.today;
  const source = board.closed
    ? board.source === "closed"
      ? `Season closed ${shortDate(board.closed.date)} · final figures`
      : `Season closed ${shortDate(board.closed.date)}`
    : board.source === "live" ? "Live figures" : board.source === "saved" ? `Saved record · ${board.saved_at}` : "Not saved that day: counted from Date Register";
  // An intake nobody is in is left off.
  const intakes = board.intakes.filter((i) => (i.total ?? 0) > 0);
  const campuses = board.campuses.map((c, i) => ({
    key: String(c.id),
    id: c.id,
    name: c.label,
    colour: COLOURS[i % COLOURS.length],
    all: false,
    today: board.paid_today.values[c.id] ?? 0,
    femaleToday: board.female_today?.values[c.id],
    paid: board.total.values[c.id],
    female: board.female_total?.values[c.id],
    plan: board.target.values[c.id] ?? null,
    percent: board.percent.values[c.id] ?? null,
    intakes: intakes.map((row) => ({ label: row.label, value: row.values[c.id] })),
  }));
  const whole = {
    key: "total",
    id: 0,
    name: "All campuses",
    colour: NAVY,
    all: true,
    today: board.paid_today.total ?? 0,
    femaleToday: board.female_today?.total,
    paid: board.total.total,
    female: board.female_total?.total,
    plan: board.target.total,
    percent: board.percent.total,
    intakes: intakes.map((row) => ({ label: row.label, value: row.total })),
  };
  const female = (value: number | null | undefined) => (value === null || value === undefined ? null : `Female ${number(value)}`);

  return (
    <div className="@container w-full bg-white p-3 text-[13px] text-[#16213e] sm:p-5">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b-4 border-[#17365f] pb-3">
        <div>
          <h2 className="text-lg font-bold leading-relaxed text-[#17365f] @2xl:text-[26px]">Year 1 tuition payment · Batch {board.batch_number}</h2>
          <p className="text-sm font-semibold text-[#5a6478]">Daily enrolment for Year 1 · {board.batch_label}</p>
        </div>
        <div className="ml-auto text-right">
          <p className="whitespace-nowrap text-2xl font-bold leading-tight">
            {shortDate(board.date)}
            {board.time && <span className="ml-3 text-lg font-semibold text-[#5a6478]">{board.time}</span>}
          </p>
          <p className={cn("mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold", board.source === "calculated" ? "bg-[#fdf1cf] text-[#7a5300]" : "bg-[#dcebd7] text-[#23603a]")}>
            {source}
          </p>
        </div>
      </header>

      <section className="keep mt-4 flex flex-col gap-3 @3xl:flex-row">
        {[whole].map((c) => (
          <article key={c.key} className="rounded-xl bg-[#17365f] p-3 text-center text-white @3xl:w-[250px] @3xl:shrink-0">
            <h3 className="text-base font-bold leading-relaxed text-white">{c.name}</h3>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-white/90">{isToday ? "Enrolled today" : "Enrolled that day"}</p>
            <p className="text-[68px] font-bold leading-none tabular-nums text-[#ffd666]">{number(c.today)}</p>
            <p className="min-h-5 text-sm font-semibold text-white/85">{female(c.femaleToday)}</p>
            <div className="mt-3 border-t border-white/25 pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/90">Total {board.batch_label} since enrolment started</p>
              <p className="text-[36px] font-bold leading-tight tabular-nums">{number(c.paid)}</p>
              <p className="min-h-5 font-semibold text-white/85">{female(c.female)}</p>
              <Intakes rows={c.intakes} />
            </div>
            <div className="mt-3 border-t border-white/25 pt-3">
              <Plan plan={c.plan} percent={c.percent} colour="#ffd666" />
            </div>
          </article>
        ))}
        <div className="grid flex-1 grid-cols-2 gap-2 @xl:grid-cols-4 @2xl:gap-3 @3xl:grid-cols-2 @5xl:grid-cols-4">
          {campuses.map((c) => (
            <article key={c.key} className="flex flex-col gap-2 rounded-xl border border-[#d5d9e4] p-3 text-center" style={{ borderTop: `6px solid ${c.colour}` }}>
              {/* Two lines high for every campus, so a long name wraps and the figures stay level. */}
              <h3 className="flex min-h-10 items-center justify-center text-base font-bold leading-tight">{c.name}</h3>
              <p className="text-[52px] font-bold leading-none tabular-nums @2xl:text-[64px]" style={{ color: c.today ? c.colour : "#aab1c2" }}>
                {number(c.today)}
              </p>
              <p className="min-h-5 text-sm font-semibold text-[#5a6478]">{female(c.femaleToday)}</p>
              <div className="border-t border-[#e3e6ee] pt-2">
                <p className="text-xs font-semibold uppercase text-[#7a8299]">Total since start</p>
                <p className="text-[30px] font-bold leading-tight tabular-nums @2xl:text-[34px]">{number(c.paid)}</p>
                <p className="min-h-5 text-sm text-[#5a6478]">{female(c.female)}</p>
                <Intakes rows={c.intakes} />
              </div>
              <div className="mt-auto border-t border-[#e3e6ee] pt-2">
                <Plan plan={c.plan} percent={c.percent} colour={c.colour} />
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-5">
        <div className="keep min-w-0">
          <h3 className="mb-1.5 text-sm font-bold">Year 1 in earlier years</h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <Head first="Year" board={board} last="Total" />
              <tbody>
                {[board.total, ...board.previous].map((row, index) => (
                  <tr key={row.label} className={cn(index === 0 && "bg-[#eef3fb] font-bold text-[#17365f]")}>
                    <th scope="row" className={cn(cell, "text-left")}>
                      {row.year ?? row.label}
                      <span className="ml-1.5 text-[11px] font-normal text-[#7a8299]">{row.label}</span>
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
          </div>
        </div>
      </section>

      <section className="mt-6">
        <h3 className="mb-2 text-sm font-bold">Day by day: Year 1 paid, all campuses · {monthName(board.date.slice(0, 7))}</h3>
        <ol className="flex flex-col gap-2">
          {board.days.map((day) => (
            <Day key={day.date} day={day} campuses={board.campuses} chosen={day.date === board.date} onPick={onPick} />
          ))}
        </ol>
        {board.days.some((d) => d.source === "calculated") && (
          <p className="mt-1.5 text-xs text-[#7a8299]">* No record was saved that day: counted from Date Register with today&apos;s student statuses.</p>
        )}
      </section>

      {board.dates.length > 0 && (
        <section className="keep mt-5">
          <h3 className="mb-1.5 text-sm font-bold">Class start dates</h3>
          <div className="grid gap-3 @xl:grid-cols-2">
            {board.dates.map((row, i) => (
              <div key={i} className="rounded-lg border border-[#d5d9e4] bg-[#f6f7fa] px-3 py-2">
                <p className="font-bold">{row.label}</p>
                <p className="flex flex-wrap gap-x-4">
                  <span>
                    Intake 1: <b>{shortDate(row.first)}</b>
                  </span>
                  <span>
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

function Bar({ value, colour }: { value: number | null; colour: string }) {
  return (
    <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#e3e6ee]">
      <div className="h-full rounded-full" style={{ width: `${Math.min(value ?? 0, 100)}%`, background: colour }} />
    </div>
  );
}

/** One day: how many registered, each campus's total that evening, and who they are by campus, shift and major. */
function Day({ day, campuses, chosen, onPick }: { day: Board["days"][number]; campuses: Board["campuses"]; chosen: boolean; onPick?: (date: string) => void }) {
  const added = day.registered.reduce((sum, row) => sum + row.total, 0);
  const title = (
    <>
      {shortDate(day.date)} <span className="text-sm font-semibold text-[#7a8299]">{weekday(day.date)}</span>
      {day.source === "calculated" && <span className="text-[#b7791f]">*</span>}
    </>
  );

  return (
    <li className={cn("keep overflow-hidden rounded-xl border", chosen ? "border-[#d9a400]" : "border-[#d5d9e4]")}>
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2", chosen ? "bg-[#fff6d8]" : "bg-[#f3f5fa]")}>
        {onPick ? (
          <button type="button" className="text-[15px] font-bold" onClick={() => onPick(day.date)}>
            {title}
          </button>
        ) : (
          <p className="text-[15px] font-bold">{title}</p>
        )}
        <p className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", added ? "bg-[#8c1c13] text-white" : "bg-[#e3e6ee] text-[#7a8299]")}>
          {added ? `${number(added)} new` : "No new student"}
        </p>
        <p className="ml-auto text-[13px] text-[#5a6478]">
          Total <b className="text-[15px] tabular-nums text-[#17365f]">{number(day.total)}</b>
          <Change value={day.total_change} />
          {day.percent !== null && <span className="ml-2">{percent(day.percent)} of plan</span>}
        </p>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-px bg-[#e3e6ee]">
        {campuses.map((c) => (
          <div key={c.id} className="bg-white px-3 py-1.5">
            <dt className="truncate text-xs font-semibold text-[#5a6478]">{c.label}</dt>
            <dd className="text-[15px] font-bold tabular-nums">
              {number(day.values[c.id])}
              <Change value={day.change[c.id] ?? 0} />
            </dd>
          </div>
        ))}
      </dl>
      {day.registered.length > 0 && (
        <div className="overflow-x-auto border-t border-[#e3e6ee]">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="text-left text-xs uppercase text-[#7a8299]">
                <th scope="col" className="px-3 py-1 font-semibold">Campus</th>
                <th scope="col" className="px-3 py-1 font-semibold">Shift</th>
                <th scope="col" className="px-3 py-1 font-semibold">Major</th>
                <th scope="col" className="w-16 px-3 py-1 text-center font-semibold">New</th>
                <th scope="col" className="w-16 px-3 py-1 text-center font-semibold">Female</th>
              </tr>
            </thead>
            <tbody>
              {day.registered.map((row) => (
                <tr key={`${row.campus_id}-${row.shift}-${row.major}`} className="border-t border-[#eef0f5]">
                  <td className="whitespace-nowrap px-3 py-1.5 font-semibold">{campuses.find((c) => c.id === row.campus_id)?.label}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{row.shift}</td>
                  <td className="px-3 py-1.5">{row.major}</td>
                  <td className="px-3 py-1.5 text-center font-bold tabular-nums text-[#8c1c13]">{row.total}</td>
                  <td className="px-3 py-1.5 text-center tabular-nums">{row.female || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}

/** The plan and how far the total has reached it. */
function Plan({ plan, percent: reached, colour }: { plan: number | null; percent: number | null; colour: string }) {
  return (
    <>
      <p className="flex items-baseline justify-between gap-2 text-sm">
        <span>Plan</span>
        <b className="text-lg tabular-nums">{number(plan)}</b>
      </p>
      <p className="mt-1 text-[26px] font-bold leading-none tabular-nums">{percent(reached)}</p>
      <p className="mb-1 text-xs font-semibold uppercase opacity-70">of plan reached</p>
      <Bar value={reached} colour={colour} />
    </>
  );
}

/** The intakes with students, small under a total. */
function Intakes({ rows: all }: { rows: { label: string; value: number | null | undefined }[] }) {
  // A campus with nobody in an intake does not show it.
  const rows = all.filter((row) => (row.value ?? 0) > 0);
  if (rows.length === 0) return null;
  return (
    <dl className="mt-1 flex flex-wrap justify-center gap-x-3 text-[13px]">
      {rows.map((row) => (
        <div key={row.label} className="flex gap-1">
          <dt className="opacity-75">{row.label}</dt>
          <dd className="font-bold tabular-nums">{number(row.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Head({ first, board, last }: { first: string; board: Board; last: string }) {
  return (
    <thead>
      <tr className="bg-[#17365f] text-white">
        <th scope="col" className="px-2 py-1.5 text-left font-semibold @2xl:w-40">
          {first}
        </th>
        {board.campuses.map((c) => (
          <th key={c.id} scope="col" className="px-2 py-1.5 text-center font-semibold">
            {c.label}
          </th>
        ))}
        <th scope="col" className="px-2 py-1.5 text-center font-semibold">
          {last}
        </th>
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
