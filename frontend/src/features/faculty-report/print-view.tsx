"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { Printer } from "@/components/icons";
import { Button, ErrorState, Skeleton, Switch } from "@/components/ui";
import { byYearApi, type ByYearFilters, type FacultyCompare, type FacultySheet, type Pair } from "@/features/enrollment-by-year/api";
import { ChoiceSelect } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";

/*
 * "Students by Faculty and Major" on paper (A4 landscape): one page for each batch by study year, then one
 * page of who is studying now. Blue, with red for dropped students only.
 */

const nf = new Intl.NumberFormat("en-US");

type Row = FacultySheet["history"][number] | FacultySheet["now"][number];
type Figure = [number, number];

/** [students, female] of the rows that pass. */
function sum(rows: Row[], match: (r: Row) => boolean): Figure {
  const total: Figure = [0, 0];
  for (const r of rows) {
    if (!match(r)) continue;
    total[0] += r.n;
    total[1] += r.female;
  }
  return total;
}

/** Dropped ÷ everyone who started that year, as on the registrar's sheet. */
const percent = (dropped: number, started: number) => (started > 0 ? `${Math.round((dropped / started) * 1000) / 10}%` : "—");

const cell = "border border-[#93acd6] px-1.5 py-[2px] text-center leading-4 whitespace-nowrap";
const head = "border border-[#93acd6] bg-[#dbe7fb] px-1.5 py-1 text-center font-bold";
const band = "border border-[#93acd6] bg-[#1e4fa3] px-1.5 py-1 text-center font-bold text-white";

/** A figure with its female students beside it; zero is left as a faint dash. */
function Num({ value, red, strong, className }: { value: Figure; red?: boolean; strong?: boolean; className?: string }) {
  return (
    <td className={cn(cell, strong && "bg-[#eef4fd] font-bold", className)}>
      {value[0] === 0 ? (
        <span className="text-[#aaa]">–</span>
      ) : (
        <>
          <span className={cn("text-[13px] font-semibold", red && "text-[#c00000]")}>{nf.format(value[0])}</span>
          {value[1] > 0 && <span className="ml-1 text-[10px] text-[#666]">♀{nf.format(value[1])}</span>}
        </>
      )}
    </td>
  );
}

/** The majors that have a figure, under their faculty, numbered through. */
type Names = Pick<FacultySheet, "majors" | "faculties">;

function groups(data: Names, rows: { major_id: number }[]) {
  const used = new Set(rows.map((r) => r.major_id));
  const majors = data.majors.filter((m) => used.has(m.id)) as { id: number; label: string; code: string; faculty_id: number | null }[];
  if (used.has(0)) majors.push({ id: 0, label: "No major", code: "—", faculty_id: null });
  const list: { id: number | null; label: string; majors: ((typeof majors)[number] & { no: number })[] }[] = [];
  majors.forEach((m, i) => {
    let group = list.at(-1);
    if (!group || group.id !== m.faculty_id) {
      group = { id: m.faculty_id, label: data.faculties.find((f) => f.id === m.faculty_id)?.label ?? "No faculty", majors: [] };
      list.push(group);
    }
    group.majors.push({ ...m, no: i + 1 });
  });
  return list;
}

function Letterhead({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="mb-2 flex items-center gap-3 border-b-2 border-[#1e4fa3] pb-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- static logo, also used when printing */}
      <img src="/logo_wu.webp" alt="" className="h-12 w-auto" />
      <div>
        <p className="font-[family-name:var(--font-moul)] text-[13px] leading-[1.9]">សាកលវិទ្យាល័យវេស្ទើន</p>
        <p className="text-[11px] font-semibold uppercase tracking-wide">Western University</p>
      </div>
      <div className="ml-auto text-right">
        <h2 className="text-[17px] font-bold text-[#1e4fa3]">{title}</h2>
        <p className="text-[12px] text-[#444]">{subtitle}</p>
      </div>
    </header>
  );
}

/** The major rows of a table: number, name (or code only), then the caller's figures. */
function MajorRows({ data, rows, codeOnly, columns, figures }: { data: Names; rows: { major_id: number }[]; codeOnly: boolean; columns: number; figures: (majorId: number | null) => React.ReactNode }) {
  return (
    <>
      {groups(data, rows).map((group) => (
        <Fragment key={group.id ?? "none"}>
          <tr>
            <td colSpan={columns} className="border border-[#93acd6] bg-[#eef4fd] px-2 py-[2px] text-left text-[11px] font-bold uppercase">
              {group.label}
            </td>
          </tr>
          {group.majors.map((m) => (
            <tr key={m.id}>
              <td className={cn(cell, "text-[#666]")}>{m.no}</td>
              {!codeOnly && <td className={cn(cell, "!whitespace-normal text-left font-semibold")}>{m.label}</td>}
              <td className={cn(cell, "font-bold")}>{m.code}</td>
              {figures(m.id)}
            </tr>
          ))}
        </Fragment>
      ))}
      <tr className="border-t-2 border-[#1e4fa3]">
        <td colSpan={codeOnly ? 2 : 3} className={cn(cell, "bg-[#dbe7fb] text-left font-bold")}>
          TOTAL · សរុបរួម
        </td>
        {figures(null)}
      </tr>
    </>
  );
}

function MajorHead({ codeOnly, rowSpan }: { codeOnly: boolean; rowSpan: number }) {
  return (
    <>
      <th rowSpan={rowSpan} className={cn(head, "w-8")}>No</th>
      {!codeOnly && <th rowSpan={rowSpan} className={cn(head, "text-left")}>Major · មុខជំនាញ</th>}
      <th rowSpan={rowSpan} className={cn(head, "w-14")}>Code</th>
    </>
  );
}

/** One batch: every study year it has reached, studying and dropped. */
function BatchPage({ data, batch, codeOnly, subtitle }: { data: FacultySheet; batch: { id: number; label: string }; codeOnly: boolean; subtitle: string }) {
  const history = data.history.filter((r) => r.batch_id === batch.id);
  const now = data.now.filter((r) => r.batch_id === batch.id);
  const years = Array.from({ length: Math.max(...history.map((r) => r.year)) }, (_, i) => i + 1);
  const of = (rows: Row[], kind: Row["kind"] | "start", year: number | null, match: (r: Row) => boolean = () => true) =>
    sum(rows, (r) => r.kind === kind && (year === null || r.year === year) && match(r));
  const studying = of(now, "active", null);
  const dropped = of(now, "drop", null);
  const unpaid = of(now, "unpaid", null);
  const columns = (codeOnly ? 3 : 4) + years.length * 2;

  // The summary reads across, one row for each study year, so it stays short enough for the same page.
  const summary: { label: string; match: (r: Row) => boolean; strong?: boolean }[] = [
    { label: "Active", match: () => true, strong: true },
    ...(data.degrees.length > 1
      ? data.degrees.filter((d) => history.some((r) => r.degree_type_id === d.id)).map((d) => ({ label: d.label, match: (r: Row) => r.degree_type_id === d.id }))
      : []),
    ...data.shifts.map((s) => ({ label: s.label, match: (r: Row) => r.shift_id === s.id })),
  ];

  return (
    <section className="sheet-page">
      <Letterhead title={`Students by Faculty and Major · ${batch.label}`} subtitle={subtitle} />
      <p className="mb-1.5 text-[13px]">
        Active now <b className="text-[17px]">{nf.format(studying[0])}</b> (♀ {nf.format(studying[1])}) · Dropped now{" "}
        <b className="text-[17px] text-[#c00000]">{nf.format(dropped[0])}</b> (♀ {nf.format(dropped[1])}) · Unpaid <b>{nf.format(unpaid[0])}</b>
      </p>
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr>
            <MajorHead codeOnly={codeOnly} rowSpan={2} />
            <th rowSpan={2} className={cn(head, "w-20")}>Active now</th>
            <th colSpan={years.length} className={band}>Active in</th>
            <th colSpan={years.length} className={cn(band, "!bg-[#c00000]")}>Dropped in</th>
          </tr>
          <tr>
            {["a", "d"].flatMap((k) =>
              years.map((y) => (
                <th key={`${k}${y}`} className={head}>
                  Year {y}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          <MajorRows
            data={data}
            rows={[...history, ...now]}
            codeOnly={codeOnly}
            columns={columns}
            figures={(major) => {
              const mine = (r: Row) => major === null || r.major_id === major;
              return (
                <>
                  <Num value={of(now, "active", null, mine)} strong />
                  {years.map((y) => (
                    <Num key={`a${y}`} value={of(history, "active", y, mine)} />
                  ))}
                  {years.map((y) => (
                    <Num key={`d${y}`} value={of(history, "drop", y, mine)} red />
                  ))}
                </>
              );
            }}
          />
        </tbody>
      </table>

      <table className="keep mt-3 w-full border-collapse text-[12px]">
        <thead>
          <tr>
            <th className={cn(head, "text-left")}>{batch.label} summary</th>
            {summary.map((c) => (
              <th key={c.label} className={head}>
                {c.label}
              </th>
            ))}
            <th className={cn(head, "text-[#c00000]")}>Dropped</th>
            <th className={cn(head, "text-[#c00000]")}>Drop %</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => (
            <tr key={y}>
              <td className={cn(cell, "text-left font-semibold")}>Year {y}</td>
              {summary.map((c) => (
                <Num key={c.label} value={of(history, "active", y, c.match)} strong={c.strong} />
              ))}
              <Num value={of(history, "drop", y)} red strong />
              <td className={cn(cell, "text-[13px] font-semibold text-[#c00000]")}>{percent(of(history, "drop", y)[0], of(history, "start", y)[0])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Who is studying now, every batch together, by the year they are in. */
function NowPage({ data, codeOnly, subtitle }: { data: FacultySheet; codeOnly: boolean; subtitle: string }) {
  const now = data.now.filter((r) => r.kind !== "unpaid");
  const years = Array.from({ length: Math.max(4, ...now.filter((r) => r.kind === "active").map((r) => r.year)) }, (_, i) => i + 1);
  const campuses = data.campuses.length > 1 ? data.campuses.filter((c) => now.some((r) => r.campus_id === c.id)) : [];
  const columns = (codeOnly ? 3 : 4) + years.length + campuses.length + 1;
  const active = (match: (r: Row) => boolean) => sum(now, (r) => r.kind === "active" && match(r));

  return (
    <section className="sheet-page">
      <Letterhead title="Current Students · និស្សិតកំពុងសិក្សា" subtitle={subtitle} />
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr>
            <MajorHead codeOnly={codeOnly} rowSpan={2} />
            <th colSpan={years.length + 1} className={band}>Active now</th>
            {campuses.length > 0 && <th colSpan={campuses.length} className={cn(band, "!bg-[#3b74c9]")}>By campus</th>}
            <th rowSpan={2} className={cn(band, "!bg-[#c00000]")}>Dropped now</th>
          </tr>
          <tr>
            {years.map((y) => (
              <th key={y} className={head}>
                Year {y}
              </th>
            ))}
            <th className={head}>Total</th>
            {campuses.map((c) => (
              <th key={c.id} className={head}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <MajorRows
            data={data}
            rows={now}
            codeOnly={codeOnly}
            columns={columns}
            figures={(major) => {
              const mine = (r: Row) => major === null || r.major_id === major;
              return (
                <>
                  {years.map((y) => (
                    <Num key={y} value={active((r) => mine(r) && r.year === y)} />
                  ))}
                  <Num value={active(mine)} strong />
                  {campuses.map((c) => (
                    <Num key={c.id} value={active((r) => mine(r) && r.campus_id === c.id)} />
                  ))}
                  <Num value={sum(now, (r) => r.kind === "drop" && mine(r))} red />
                </>
              );
            }}
          />
        </tbody>
      </table>

      {data.shifts.length > 0 && (
        <div className="keep mt-3">
          <table className="border-collapse text-[12px]">
            <thead>
              <tr>
                <th className={cn(head, "min-w-40 text-left")}>By shift</th>
                {years.map((y) => (
                  <th key={y} className={cn(head, "min-w-20")}>
                    Year {y}
                  </th>
                ))}
                <th className={cn(head, "min-w-20")}>Total</th>
              </tr>
            </thead>
            <tbody>
              {data.shifts.map((s) => (
                <tr key={s.id}>
                  <td className={cn(cell, "text-left font-semibold")}>{s.label}</td>
                  {years.map((y) => (
                    <Num key={y} value={active((r) => r.shift_id === s.id && r.year === y)} />
                  ))}
                  <Num value={active((r) => r.shift_id === s.id)} strong />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-2 text-[10px] text-[#555]">
        ♀ = female students. Active in a year = active in that year&apos;s first semester; dropped in a year = moved out, deferred or dropped out in either semester. Active
        and dropped now = the current semester. Unpaid students are counted as active. Add Subject and Retake Subject are not counted. Drop % = dropped ÷ everyone who started that year (active or dropped).
      </p>
    </section>
  );
}

/** How far a figure moved: green when that is good news, red when it is bad. */
function Change({ from, to, upIsGood }: { from: number; to: number; upIsGood: boolean }) {
  const diff = to - from;
  if (diff === 0) return <td className={cn(cell, "text-[#aaa]")}>–</td>;
  return (
    <td className={cn(cell, "text-[13px] font-bold", diff > 0 === upIsGood ? "text-[#15803d]" : "text-[#c00000]")}>
      {diff > 0 ? "▲" : "▼"} {nf.format(Math.abs(diff))}
    </td>
  );
}

/** Rows with somebody active or dropped; a major or batch with neither is left off. */
const counted = (r: FacultyCompare["rows"][number]) => r.active[0] + r.drop[0] > 0;

/** One saved month for one batch (or all of them), beside the month it is compared with. */
function MonthPage({ data, batch, codeOnly, subtitle }: { data: FacultyCompare; batch?: { id: number; label: string }; codeOnly: boolean; subtitle: string }) {
  const rows = (batch ? data.rows.filter((r) => r.batch_id === batch.id) : data.rows).filter(counted);
  const name = (month: string | null) => data.months.find((m) => m.month === month)?.label ?? "";
  const of = (month: string | null, figure: "active" | "drop" | "unpaid", major: number | null): Pair =>
    rows.reduce<Pair>((t, r) => (r.month === month && (major === null || r.major_id === major) ? [t[0] + r[figure][0], t[1] + r[figure][1]] : t), [0, 0]);
  const { month, base } = data;
  const groupsOf = base ? 3 : 1;

  return (
    <section className="sheet-page">
      <Letterhead title={`${base ? `${name(base)} → ${name(month)}` : name(month)} · ${batch?.label ?? "All batches"}`} subtitle={subtitle} />
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr>
            <MajorHead codeOnly={codeOnly} rowSpan={2} />
            <th colSpan={groupsOf} className={band}>Active</th>
            <th colSpan={groupsOf} className={cn(band, "!bg-[#c00000]")}>Dropped</th>
            {!base && <th rowSpan={2} className={head}>Unpaid</th>}
          </tr>
          <tr>
            {["active", "drop"].map((figure) =>
              base ? (
                <Fragment key={figure}>
                  <th className={head}>{name(base)}</th>
                  <th className={head}>{name(month)}</th>
                  <th className={head}>Change</th>
                </Fragment>
              ) : (
                <th key={figure} className={head}>
                  {name(month)}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          <MajorRows
            data={data}
            rows={rows}
            codeOnly={codeOnly}
            columns={(codeOnly ? 2 : 3) + groupsOf * 2 + (base ? 0 : 1)}
            figures={(major) => (
              <>
                {base && <Num value={of(base, "active", major)} />}
                <Num value={of(month, "active", major)} strong />
                {base && <Change from={of(base, "active", major)[0]} to={of(month, "active", major)[0]} upIsGood />}
                {base && <Num value={of(base, "drop", major)} red />}
                <Num value={of(month, "drop", major)} red strong />
                {base ? <Change from={of(base, "drop", major)[0]} to={of(month, "drop", major)[0]} upIsGood={false} /> : <Num value={of(month, "unpaid", major)} />}
              </>
            )}
          />
        </tbody>
      </table>
      <p className="mt-2 text-[10px] text-[#555]">
        Saved monthly figures, as on the Monthly Report. ♀ = female students.{base && " ▲▼ = change between the two months: green is better, red is worse."}
      </p>
    </section>
  );
}

export function FacultyPrintView() {
  const params = useSearchParams();
  const [filters, setFilters] = useState<ByYearFilters>(() => {
    const pick = (key: keyof ByYearFilters) => params.get(key) ?? undefined;
    return { faculty_id: pick("faculty_id"), major_id: pick("major_id"), campus_id: pick("campus_id"), shift_id: pick("shift_id"), batch_id: pick("batch_id") };
  });
  const [codeOnly, setCodeOnly] = useState(false);
  const [showOlder, setShowOlder] = useState(false);
  const { data, error, refetch } = useRequest((signal) => byYearApi.sheet(filters, signal), filters);
  // "" = the live list; otherwise a saved month, optionally beside another one.
  const [month, setMonth] = useState(params.get("month") ?? "");
  const [base, setBase] = useState(params.get("base") ?? "");
  const compareQuery = { ...filters, month: month || undefined, base: base || undefined };
  const compare = useRequest((signal) => byYearApi.compare(compareQuery, signal), compareQuery);
  const saved = compare.data?.months ?? [];
  const monthOptions = [...saved].reverse().map((m) => ({ value: m.month, label: m.label }));

  // Filtering narrows what the lists hold, so each keeps the choices it had before anything was picked.
  const [choices, setChoices] = useState<Pick<FacultySheet, "campuses" | "shifts">>();
  if (data && !choices) setChoices({ campuses: data.campuses, shifts: data.shifts });

  // A page that is still too tall (many majors or years) is shrunk to fit one sheet: A4 landscape less 8 mm margins.
  useEffect(() => {
    const sheets = () => document.querySelectorAll<HTMLElement>(".sheet-page");
    const height = (194 / 25.4) * 96 - 8;
    const fit = () => sheets().forEach((el) => (el.style.zoom = String(Math.min(1, height / (el.scrollHeight - 48)))));
    const reset = () => sheets().forEach((el) => (el.style.zoom = ""));
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
    };
  }, []);

  const set = (key: keyof ByYearFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value || undefined }));
  const options = (items: { id: number; label: string }[] | undefined) => (items ?? []).map((i) => ({ value: String(i.id), label: i.label }));

  const number = (label: string) => Number(/^B(\d+)$/i.exec(label)?.[1] ?? 0);
  // Oldest batch first, as on the paper report. Earlier batches get no page unless asked; the last page has them.
  const batches = (data?.batches ?? [])
    .filter((b) => data!.history.some((r) => r.batch_id === b.id))
    .filter((b) => showOlder || filters.batch_id !== undefined || number(b.label) === 0 || number(b.label) >= number(data!.detail_from_batch))
    .reverse();

  const picked = (items: { id: number; label: string }[] | undefined, id: string | undefined) => items?.find((i) => String(i.id) === id)?.label;
  const subtitle = [
    picked(data?.faculties, filters.faculty_id),
    picked(data?.majors, filters.major_id),
    picked(choices?.campuses, filters.campus_id) ?? "All campuses",
    filters.shift_id ? `${picked(choices?.shifts, filters.shift_id)} shift` : "All shifts",
    data && !month ? `As of ${data.generated_on.split("-").reverse().join("/")}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`.sheet-page { width: 1060px; margin: 0 auto 16px; background: #fff; padding: 24px; box-sizing: content-box; } .sheet-page tr, .keep { break-inside: avoid; } @media print { @page { size: A4 landscape; margin: 8mm; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .sheet-page { width: 1060px; margin: 0 auto; padding: 0; box-shadow: none; } .sheet-page + .sheet-page { break-before: page; } }`}</style>
      <div className="sticky top-0 z-10 flex flex-wrap items-end gap-3 bg-[#1e4fa3] px-4 py-2.5 text-white print:hidden [&_label]:text-white">
        <div className="w-40">
          <ChoiceSelect id="fp-month" label="Month" emptyLabel="Today (live)" value={month} onChange={setMonth} options={monthOptions} />
        </div>
        {month && (
          <div className="w-48">
            <ChoiceSelect
              id="fp-base"
              label="Compare with"
              emptyLabel={saved.length > 1 ? "No comparison" : "No other month saved"}
              value={base}
              onChange={setBase}
              options={monthOptions.filter((m) => m.value !== month)}
            />
          </div>
        )}
        <div className="w-48">
          <ChoiceSelect id="fp-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={options(choices?.campuses)} />
        </div>
        <div className="w-40">
          <ChoiceSelect id="fp-shift" label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={set("shift_id")} options={options(choices?.shifts)} />
        </div>
        <Switch label="Code only" checked={codeOnly} onChange={setCodeOnly} />
        <Switch label="Earlier batches" checked={showOlder} onChange={setShowOlder} />
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()} disabled={!data}>
          Print
        </Button>
        <Link href="/monthly-report/faculty" className="ml-auto text-sm text-white/80 underline hover:text-white">
          Back to the app
        </Link>
      </div>
      <div className="overflow-x-auto p-4 print:overflow-visible print:p-0">
        {error && !data ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : !data ? (
          <Skeleton className="mx-auto h-[700px] max-w-[1060px]" />
        ) : month ? (
          !compare.data || compare.data.month !== month ? (
            <Skeleton className="mx-auto h-[700px] max-w-[1060px]" />
          ) : (
            [undefined, ...compare.data.batches.filter((b) => compare.data!.rows.some((r) => r.batch_id === b.id && counted(r))).filter((b) => showOlder || filters.batch_id !== undefined || number(b.label) === 0 || number(b.label) >= number(data.detail_from_batch))].map((b) => (
              <MonthPage key={b?.id ?? "all"} data={compare.data!} batch={b} codeOnly={codeOnly} subtitle={subtitle} />
            ))
          )
        ) : data.history.length === 0 ? (
          <p className="text-center">No students match.</p>
        ) : (
          <>
            {batches.map((b) => (
              <BatchPage key={b.id} data={data} batch={b} codeOnly={codeOnly} subtitle={subtitle} />
            ))}
            <NowPage data={data} codeOnly={codeOnly} subtitle={subtitle} />
          </>
        )}
      </div>
    </div>
  );
}
