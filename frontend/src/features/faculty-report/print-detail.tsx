"use client";

import { Fragment } from "react";
import type { FacultySheet } from "@/features/enrollment-by-year/api";
import { cn } from "@/lib/cn";
import { band, cell, head, Letterhead, MajorHead, MajorRows, nf, percent, sum, type Row } from "./print-parts";

/*
 * "Dean's detail": the registrar's full sheet on A3. For each campus and batch, two pages: every major with
 * Active and Dropped by degree and study year (total with female beside it), then every major by shift with the
 * year tables. The same for all campuses together, then who is studying now, and last the totals of every year,
 * batch and campus in one place. Same figures as the summary layout.
 */

/** The sheet always shows Year 1 to 5. */
const YEARS = [1, 2, 3, 4, 5];

const small = cn(cell, "!px-0.5 text-[11px]");
const smallHead = cn(head, "!px-0.5 text-[10px]");

function Count({ n, red, strong }: { n: number; red?: boolean; strong?: boolean }) {
  return <td className={cn(small, strong && "bg-[#eef4fd] font-bold", red && n > 0 && "text-[#c00000]", n === 0 && "text-[#aaa]")}>{nf.format(n)}</td>;
}

type Block = { title: string; kind: "active" | "drop"; rows: Row[] };

/** Major against degree and year, one group of columns for each block (Active, Dropped). */
function DegreeTable({ data, blocks, codeOnly, allYears = false }: { data: FacultySheet; blocks: Block[]; codeOnly: boolean; allYears?: boolean }) {
  // Each degree has a column per year; the total has the year and its female students.
  const blockWidth = data.degrees.length * YEARS.length + YEARS.length * 2 + (allYears ? 2 : 0);
  const columns = (codeOnly ? 2 : 3) + blocks.length * blockWidth;

  return (
    <table className="w-full border-collapse text-[11px] tabular-nums">
      <thead>
        <tr>
          <MajorHead codeOnly={codeOnly} rowSpan={3} />
          {blocks.map((b) => (
            <th key={b.title} colSpan={blockWidth} className={cn(band, b.kind === "drop" && "!bg-[#c00000]")}>
              {b.title}
            </th>
          ))}
        </tr>
        <tr>
          {blocks.map((b) => (
            <Fragment key={b.title}>
              {data.degrees.map((d) => (
                <th key={d.id} colSpan={YEARS.length} className={smallHead}>
                  {d.label}
                </th>
              ))}
              <th colSpan={YEARS.length * 2} className={smallHead}>
                Total
              </th>
              {allYears && (
                <th colSpan={2} className={smallHead}>
                  All years
                </th>
              )}
            </Fragment>
          ))}
        </tr>
        <tr>
          {blocks.map((b) => (
            <Fragment key={b.title}>
              {data.degrees.flatMap((d) =>
                YEARS.map((y) => (
                  <th key={`${d.id}-${y}`} className={smallHead}>
                    Y{y}
                  </th>
                )),
              )}
              {YEARS.map((y) => (
                <Fragment key={y}>
                  <th className={smallHead}>Y{y}</th>
                  <th className={smallHead}>F</th>
                </Fragment>
              ))}
              {allYears && (
                <>
                  <th className={smallHead}>All</th>
                  <th className={smallHead}>F</th>
                </>
              )}
            </Fragment>
          ))}
        </tr>
      </thead>
      <tbody>
        <MajorRows
          data={data}
          rows={blocks.flatMap((b) => b.rows.filter((r) => r.kind === b.kind))}
          codeOnly={codeOnly}
          columns={columns}
          figures={(major) =>
            blocks.map((b) => {
              const of = (match: (r: Row) => boolean) => sum(b.rows, (r) => r.kind === b.kind && (major === null || r.major_id === major) && match(r));
              const red = b.kind === "drop";
              const all = of(() => true);
              return (
                <Fragment key={b.title}>
                  {data.degrees.flatMap((d) => YEARS.map((y) => <Count key={`${d.id}-${y}`} n={of((r) => r.degree_type_id === d.id && r.year === y)[0]} red={red} />))}
                  {YEARS.map((y) => {
                    const total = of((r) => r.year === y);
                    return (
                      <Fragment key={y}>
                        <Count n={total[0]} red={red} strong />
                        <Count n={total[1]} red={red} />
                      </Fragment>
                    );
                  })}
                  {allYears && (
                    <>
                      <Count n={all[0]} red={red} strong />
                      <Count n={all[1]} red={red} />
                    </>
                  )}
                </Fragment>
              );
            })
          }
        />
      </tbody>
    </table>
  );
}

type Group = { title: string; kind: "active" | "drop"; columns: { label: string; match: (r: Row) => boolean }[] };

/** Major down, any groups of columns across (shifts, or campuses and years), each counted from the same rows. */
function MajorTable({ data, rows, groups, codeOnly }: { data: FacultySheet; rows: Row[]; groups: Group[]; codeOnly: boolean }) {
  const columns = (codeOnly ? 2 : 3) + groups.reduce((sum, g) => sum + g.columns.length, 0);

  return (
    <table className="w-full border-collapse text-[11px] tabular-nums">
      <thead>
        <tr>
          <MajorHead codeOnly={codeOnly} rowSpan={2} />
          {groups.map((g) => (
            <th key={`${g.kind}-${g.title}`} colSpan={g.columns.length} className={cn(band, g.kind === "drop" && "!bg-[#c00000]")}>
              {g.title}
            </th>
          ))}
        </tr>
        <tr>
          {groups.flatMap((g) =>
            g.columns.map((c) => (
              <th key={`${g.kind}-${g.title}-${c.label}`} className={smallHead}>
                {c.label}
              </th>
            )),
          )}
        </tr>
      </thead>
      <tbody>
        <MajorRows
          data={data}
          rows={rows.filter((r) => groups.some((g) => g.kind === r.kind))}
          codeOnly={codeOnly}
          columns={columns}
          figures={(major) =>
            groups.flatMap((g) =>
              g.columns.map((c) => (
                <Count
                  key={`${g.kind}-${g.title}-${c.label}`}
                  n={sum(rows, (r) => r.kind === g.kind && (major === null || r.major_id === major) && c.match(r))[0]}
                  red={g.kind === "drop"}
                  strong={c.label === "Total"}
                />
              )),
            )
          }
        />
      </tbody>
    </table>
  );
}

type Column = { label: string; value: (year: number | null) => string | number; red?: boolean };

/** Study year down, the given figures across, with a total row (year = null). */
function YearTable({ title, columns }: { title: string; columns: Column[] }) {
  return (
    <table className="keep border-collapse text-[11px] tabular-nums">
      <thead>
        <tr>
          <th colSpan={columns.length + 1} className={band}>
            {title}
          </th>
        </tr>
        <tr>
          <th className={head}>Year</th>
          {columns.map((c) => (
            <th key={c.label} className={cn(head, "min-w-14", c.red && "text-[#c00000]")}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...YEARS, null].map((y) => (
          <tr key={y ?? "total"} className={cn(y === null && "font-bold")}>
            <td className={cn(cell, "text-left font-semibold")}>{y === null ? "Total" : `Y${y}`}</td>
            {columns.map((c) => {
              const value = c.value(y);
              return (
                <td key={c.label} className={cn(cell, c.red && "text-[#c00000]", value === 0 && "text-[#aaa]")}>
                  {typeof value === "number" ? nf.format(value) : value}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One batch at one campus (or all of them). */
function BatchSheet({ data, title, subtitle, history, now, codeOnly }: { data: FacultySheet; title: string; subtitle: string; history: Row[]; now: Row[]; codeOnly: boolean }) {
  const of = (rows: Row[], kind: string, year: number | null, shift?: number) =>
    sum(rows, (r) => r.kind === kind && (year === null || r.year === year) && (shift === undefined || r.shift_id === shift))[0];
  const byShift = (kind: "active" | "drop"): Column[] => data.shifts.map((s) => ({ label: s.label, value: (y) => of(history, kind, y, s.id), red: kind === "drop" }));

  return (
    <>
    <section className="sheet-page">
      <Letterhead title={title} subtitle={subtitle} />
      <DegreeTable
        data={data}
        codeOnly={codeOnly}
        blocks={[
          { title: "Active · និស្សិតកំពុងសិក្សា", kind: "active", rows: history },
          { title: "Dropped · និស្សិតបោះបង់ការសិក្សា", kind: "drop", rows: history },
        ]}
      />
    </section>
    <section className="sheet-page">
      <Letterhead title={`${title} · by shift`} subtitle={subtitle} />
      <MajorTable
        data={data}
        rows={now}
        codeOnly={codeOnly}
        groups={(["active", "drop"] as const).map((kind) => ({
          title: kind === "active" ? "Active now, by shift" : "Dropped now, by shift",
          kind,
          columns: [...data.shifts.map((s) => ({ label: s.label, match: (r: Row) => r.shift_id === s.id })), { label: "Total", match: () => true }],
        }))}
      />
      <div className="mt-3 flex flex-wrap items-start gap-6">
        <YearTable title="Active by shift" columns={[{ label: "Active", value: (y) => of(history, "active", y) }, { label: "Unpaid now", value: (y) => of(now, "unpaid", y) }, ...byShift("active")]} />
        <YearTable title="Dropped by shift" columns={[{ label: "Dropped", value: (y) => of(history, "drop", y), red: true }, ...byShift("drop")]} />
        <YearTable
          title="Drop rate"
          columns={[
            { label: "Active", value: (y) => of(history, "active", y) },
            { label: "Dropped", value: (y) => of(history, "drop", y), red: true },
            // Over all years there is no single "started" figure, so only each year has a rate.
            { label: "Drop %", value: (y) => (y === null ? "" : percent(of(history, "drop", y), of(history, "start", y))), red: true },
          ]}
        />
      </div>
    </section>
    </>
  );
}

/** Every year, batch and campus together: by major, then by batch. */
function TotalsPage({ data, places, codeOnly, subtitle }: { data: FacultySheet; places: Place[]; codeOnly: boolean; subtitle: string }) {
  const inPlace = (place: Place) => (r: Row) => place.id === null || r.campus_id === place.id;
  // Every batch, including the earlier ones that get no page of their own.
  const batches = data.batches.filter((b) => data.now.some((r) => r.batch_id === b.id && r.kind !== "unpaid"));
  const count = (kind: "active" | "drop", place: Place, batch: number | null) => sum(data.now, (r) => r.kind === kind && inPlace(place)(r) && (batch === null || r.batch_id === batch))[0];

  return (
    <section className="sheet-page">
      <Letterhead title="Total · All years and campuses" subtitle={subtitle} />
      <MajorTable
        data={data}
        rows={data.now}
        codeOnly={codeOnly}
        groups={[
          ...places.map((place) => ({
            title: place.label,
            kind: "active" as const,
            columns: [...YEARS.map((y) => ({ label: `Y${y}`, match: (r: Row) => r.year === y && inPlace(place)(r) })), { label: "Total", match: inPlace(place) }],
          })),
          { title: "Dropped now", kind: "drop" as const, columns: places.map((place) => ({ label: place.label, match: inPlace(place) })) },
        ]}
      />
      <table className="keep mt-3 border-collapse text-[11px] tabular-nums">
        <thead>
          <tr>
            <th rowSpan={2} className={cn(head, "min-w-20")}>Batch</th>
            {places.map((p) => (
              <th key={p.id ?? "all"} colSpan={2} className={band}>
                {p.label}
              </th>
            ))}
          </tr>
          <tr>
            {places.map((p) => (
              <Fragment key={p.id ?? "all"}>
                <th className={cn(head, "min-w-16")}>Active</th>
                <th className={cn(head, "min-w-16 text-[#c00000]")}>Dropped</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...batches, null].map((b) => (
            <tr key={b?.id ?? "total"} className={cn(b === null && "font-bold")}>
              <td className={cn(cell, "text-left font-semibold")}>{b === null ? "Total" : b.label}</td>
              {places.map((p) => (
                <Fragment key={p.id ?? "all"}>
                  <Count n={count("active", p, b?.id ?? null)} strong />
                  <Count n={count("drop", p, b?.id ?? null)} red />
                </Fragment>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[10px] text-[#555]">
        Students counted on the current semester, each once. Year = the study year they are in now. Dropped now = the current semester is moved out, deferred or dropped out. Unpaid students are
        counted as active.
      </p>
    </section>
  );
}

type Place = { id: number | null; label: string };

export function DetailPages({ data, batches, codeOnly, subtitle, campus }: { data: FacultySheet; batches: { id: number; label: string }[]; codeOnly: boolean; subtitle: (campus: string) => string; campus?: string }) {
  const campuses = data.campuses.filter((c) => data.history.some((r) => r.campus_id === c.id));
  // Each campus on its own, then all together. With one campus (or one picked) there is nothing to add up.
  const places: Place[] = campuses.length > 1 ? [...campuses, { id: null, label: "All campuses" }] : [{ id: null, label: campus ?? campuses[0]?.label ?? "All campuses" }];
  const inPlace = (place: number | null) => (r: Row) => place === null || r.campus_id === place;

  return (
    <>
      {places.flatMap((place) =>
        batches.map((batch) => {
          const mine = (r: Row) => r.batch_id === batch.id && inPlace(place.id)(r);
          const history = data.history.filter(mine);
          return history.length === 0 ? null : (
            <BatchSheet
              key={`${place.id}-${batch.id}`}
              data={data}
              title={`${place.label} · ${batch.label}`}
              subtitle={subtitle(place.label)}
              history={history}
              now={data.now.filter(mine)}
              codeOnly={codeOnly}
            />
          );
        }),
      )}
      <section className="sheet-page">
        <Letterhead title="Currently Studying · និស្សិតកំពុងសិក្សា" subtitle={subtitle(places.at(-1)!.label)} />
        <DegreeTable data={data} codeOnly={codeOnly} allYears blocks={[{ title: "Active now, every batch", kind: "active", rows: data.now }]} />
        <p className="mt-2 text-[10px] text-[#555]">
          F = female. Active in a year = active in that year&apos;s first semester; dropped in a year = moved out, deferred or dropped out in either semester. Active now = the current semester.
          Unpaid students are counted as active. Drop % = dropped ÷ everyone who started that year (active or dropped).
        </p>
      </section>
      <TotalsPage data={data} places={places} codeOnly={codeOnly} subtitle={subtitle(places.at(-1)!.label)} />
    </>
  );
}
