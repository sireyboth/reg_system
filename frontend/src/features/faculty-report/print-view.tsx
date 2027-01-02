"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { Printer } from "@/components/icons";
import { Button, ErrorState, Skeleton, Switch } from "@/components/ui";
import { byYearApi, type ByYearFilters, type FacultyCompare, type FacultySheet, type Pair } from "@/features/enrollment-by-year/api";
import { ChoiceSelect } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { SegmentedTabs } from "@/features/exams/ui";
import { cn } from "@/lib/cn";
import { DetailPages } from "./print-detail";
import { band, cell, head, Letterhead, MajorHead, MajorRows, nf, Num, percent, sum, type Row } from "./print-parts";

/*
 * "Students by Faculty and Major" on paper (A4 landscape): one page for each batch by study year, then one
 * page of who is studying now. Blue, with red for dropped students only. The "Dean's detail" layout
 * (print-detail.tsx) is the registrar's full sheet instead: every campus, degree and year, on A3.
 */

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
  const [layout, setLayout] = useState<"summary" | "detail">(params.get("layout") === "detail" ? "detail" : "summary");
  const [showOlder, setShowOlder] = useState(false);
  const { data, error, refetch } = useRequest((signal) => byYearApi.sheet(filters, signal), filters);
  // "" = the live list; otherwise a saved month, optionally beside another one.
  const [month, setMonth] = useState(params.get("month") ?? "");
  const [base, setBase] = useState(params.get("base") ?? "");
  // Saved months have totals only, so the Dean's detail is for the live list.
  const detail = layout === "detail" && !month;
  const compareQuery = { ...filters, month: month || undefined, base: base || undefined };
  const compare = useRequest((signal) => byYearApi.compare(compareQuery, signal), compareQuery);
  const saved = compare.data?.months ?? [];
  const monthOptions = [...saved].reverse().map((m) => ({ value: m.month, label: m.label }));

  // Filtering narrows what the lists hold, so each keeps the choices it had before anything was picked.
  const [choices, setChoices] = useState<Pick<FacultySheet, "campuses" | "shifts" | "faculties" | "majors" | "batches">>();
  if (data && !choices) setChoices({ campuses: data.campuses, shifts: data.shifts, faculties: data.faculties, majors: data.majors, batches: data.batches });

  // A page that is still too tall (many majors or years) is shrunk to fit one sheet: A4 landscape less 8 mm margins.
  useEffect(() => {
    const sheets = () => document.querySelectorAll<HTMLElement>(".sheet-page");
    // A3 for the Dean's detail, A4 otherwise.
    const height = ((detail ? 281 : 194) / 25.4) * 96 - 8;
    const fit = () => sheets().forEach((el) => (el.style.zoom = String(Math.min(1, height / (el.scrollHeight - 48)))));
    const reset = () => sheets().forEach((el) => (el.style.zoom = ""));
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
    };
  }, [detail]);

  const set = (key: keyof ByYearFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value || undefined }));
  const options = (items: { id: number; label: string }[] | undefined) => (items ?? []).map((i) => ({ value: String(i.id), label: i.label }));

  const number = (label: string) => Number(/^B(\d+)$/i.exec(label)?.[1] ?? 0);
  // Oldest batch first, as on the paper report. Earlier batches get no page unless asked; the last page has them.
  const batches = (data?.batches ?? [])
    .filter((b) => data!.history.some((r) => r.batch_id === b.id))
    .filter((b) => showOlder || filters.batch_id !== undefined || number(b.label) === 0 || number(b.label) >= number(data!.detail_from_batch))
    .reverse();

  const picked = (items: { id: number; label: string }[] | undefined, id: string | undefined) => items?.find((i) => String(i.id) === id)?.label;
  const subtitleFor = (campus: string) => [
    picked(data?.faculties, filters.faculty_id),
    picked(data?.majors, filters.major_id),
    campus,
    filters.shift_id ? `${picked(choices?.shifts, filters.shift_id)} shift` : "All shifts",
    data && !month ? `As of ${data.generated_on.split("-").reverse().join("/")}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const pickedCampus = picked(choices?.campuses, filters.campus_id);
  const subtitle = subtitleFor(pickedCampus ?? "All campuses");

  return (
    <div className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`.sheet-page { width: ${detail ? 1520 : 1060}px; margin: 0 auto 16px; background: #fff; padding: 24px; box-sizing: content-box; } .sheet-page tr, .keep { break-inside: avoid; } @media print { @page { size: ${detail ? "A3" : "A4"} landscape; margin: 8mm; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .sheet-page { margin: 0 auto; padding: 0; box-shadow: none; } .sheet-page + .sheet-page { break-before: page; } }`}</style>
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
        <div className="w-56">
          {/* A dean picks their faculty; its majors are then the only ones offered. */}
          <ChoiceSelect id="fp-faculty" label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={(v) => setFilters((f) => ({ ...f, faculty_id: v || undefined, major_id: undefined }))} options={options(choices?.faculties)} />
        </div>
        <div className="w-56">
          <ChoiceSelect id="fp-major" label="Major" emptyLabel="All majors" value={filters.major_id ?? ""} onChange={set("major_id")} options={options(choices?.majors.filter((m) => !filters.faculty_id || String(m.faculty_id) === filters.faculty_id))} />
        </div>
        <div className="w-32">
          <ChoiceSelect id="fp-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={options(choices?.batches)} />
        </div>
        <div className="w-40">
          <ChoiceSelect id="fp-shift" label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={set("shift_id")} options={options(choices?.shifts)} />
        </div>
        {!month && (
          <SegmentedTabs<"summary" | "detail">
            items={[
              { id: "summary", label: "Summary (A4)" },
              { id: "detail", label: "Dean's detail (A3)" },
            ]}
            value={layout}
            onChange={setLayout}
          />
        )}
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
        ) : detail ? (
          <DetailPages data={data} batches={batches} codeOnly={codeOnly} subtitle={subtitleFor} campus={pickedCampus} />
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
