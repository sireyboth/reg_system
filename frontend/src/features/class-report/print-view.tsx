"use client";

import { Fragment, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer } from "@/components/icons";
import { Button, ButtonLink, ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { SegmentedTabs } from "@/features/exams/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { cn } from "@/lib/cn";
import { classReportApi, type ClassReport, type ClassReportFilters } from "./api";
import { blockRows, groupClasses, serverRoomOf } from "./block";

/*
 * The printed "Students by Class" sheet, laid out like the registrar's own: ACTIVE | UNPAID | TO | CL per
 * shift, a total per batch and the "Room Used" summary. On this sheet, as on theirs, ACTIVE + UNPAID = TO:
 * ACTIVE leaves the Unpaid students out, while TO is every active student (the screen's "Active").
 */

const nf = new Intl.NumberFormat("en-US");
const SHIFT_INK = ["#1c4587", "#a25105", "#274e13", "#8b0000", "#134f5c", "#741b47"];
const BATCH_INK = ["#8b0000", "#20124d", "#0c343d", "#783f04", "#274e13", "#1c4587"];
const PAPER = { a4: { width: 281, height: 194 }, a3: { width: 404, height: 281 } };

type Paper = keyof typeof PAPER;
type Layout = "one" | "pages";
type Block = { campusId: number | null; batchId: number | null };
type Totals = { rooms: number; students: number; unpaid: number };

const tint = (color: string, strength: number) => ({ background: `color-mix(in srgb, ${color} ${strength}%, #fff)` });
const solid = (color: string) => ({ background: color, color: "#fff" });
const td = "border border-[#999] px-1 py-[3px]";
const th = "border border-[#999] px-1 py-1 font-semibold";

/** Rooms in use, active students and unpaid students of one block, per shift. */
function blockTotals(data: ClassReport, { campusId, batchId }: Block): Totals[] {
  const { rows, cellOf } = blockRows(data, campusId, batchId);
  const { classes } = groupClasses(data.shifts, rows, serverRoomOf(data, campusId, batchId), cellOf);
  return data.shifts.map((s) => ({
    rooms: (classes.get(s.id) ?? []).filter((c) => c.room).length,
    students: rows.reduce((sum, r) => sum + cellOf(r, s.id).active, 0),
    unpaid: rows.reduce((sum, r) => sum + cellOf(r, s.id).unpaid, 0),
  }));
}

const addTotals = (list: Totals[][], shifts: number): Totals[] =>
  Array.from({ length: shifts }, (_, i) => ({
    rooms: list.reduce((sum, t) => sum + t[i].rooms, 0),
    students: list.reduce((sum, t) => sum + t[i].students, 0),
    unpaid: list.reduce((sum, t) => sum + t[i].unpaid, 0),
  }));

const allStudents = (t: Totals[]) => t.reduce((sum, s) => sum + s.students, 0);

export function ClassPrintView() {
  const params = useSearchParams();
  const pick = (key: keyof ClassReportFilters) => params.get(key) ?? undefined;
  const [campus, setCampus] = useState(pick("campus_id") ?? "");
  const [year] = useState(pick("year_level"));
  const [semester] = useState(pick("semester"));
  // null = the usual batches (from "detail_from_batch" on), with the earlier ones kept in the totals.
  const [picked, setPicked] = useState<number[] | null>(() => (pick("batch_id") ? [Number(pick("batch_id"))] : null));
  const [layout, setLayout] = useState<Layout>("one");
  const [paper, setPaper] = useState<Paper>("a3");
  const query = { campus_id: campus || undefined, year_level: year, semester };
  const { data, error, loading, refetch } = useRequest((signal) => classReportApi.get(query, signal), query);

  // Shrink (or grow) each page to fill exactly one sheet of the chosen paper.
  useEffect(() => {
    const pages = () => document.querySelectorAll<HTMLElement>(".sheet-page");
    const px = (mm: number) => (mm / 25.4) * 96;
    const reset = () => pages().forEach((el) => (el.style.zoom = ""));
    const fit = () => {
      reset();
      pages().forEach((el) => (el.style.zoom = String(Math.min(px(PAPER[paper].width) / el.scrollWidth, (px(PAPER[paper].height) - 8) / el.scrollHeight))));
    };
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
    };
  }, [paper]);

  const label = (batchId: number | null) => (batchId === null ? "No batch" : (data?.batches[String(batchId)] ?? "—"));
  const number = (text: string) => Number(/^B(\d+)$/i.exec(text)?.[1] ?? 0);

  // Only blocks with students, as on screen. Batches keep the report's order (B before G, newest first).
  const blocks: Block[] = (data?.blocks ?? [])
    .map((b) => ({ campusId: b.campus_id, batchId: b.batch_id }))
    .filter((b) => data!.cells.some((c) => c.campus_id === b.campusId && c.batch_id === b.batchId && c.active > 0));
  const batchIds = [...new Set(blocks.map((b) => b.batchId).filter((id): id is number => id !== null))];
  const isEarlier = (id: number | null) => number(label(id)) > 0 && number(label(id)) < number(data?.detail_from_batch ?? "");
  const chosen = picked ?? batchIds.filter((id) => !isEarlier(id));
  const shown = blocks.filter((b) => (picked === null ? !isEarlier(b.batchId) : b.batchId !== null && chosen.includes(b.batchId)));
  const earlier = picked === null ? blocks.filter((b) => isEarlier(b.batchId)) : [];
  const toggle = (id: number) => setPicked(chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]);

  const date = data ? new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Phnom_Penh" }).format(new Date(data.generated_at)) : "";
  const stamp = data
    ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Phnom_Penh" }).format(new Date(data.generated_at))
    : "";

  const heading = data && (
    <header className="text-center">
      <h1 className="text-3xl font-extrabold tracking-wide">WESTERN UNIVERSITY</h1>
      <p className="text-base font-bold">
        Student Statistic for {year ? `Year ${year}` : "Year I–V"}
        {semester && `, Semester ${semester}`} as of {date}
      </p>
      {data.academic_year && <p className="text-xs font-bold text-[#8b0000]">Academic Year: {data.academic_year}</p>}
      <p className="mt-1 mb-2 border border-[#999] bg-[#f3f4f6] py-0.5 text-sm font-bold">STUDENTS BY CLASS</p>
    </header>
  );

  const footer = data && (
    <div className="keep mt-4 flex flex-wrap items-start justify-between gap-6">
      <RoomUsed data={data} shown={shown} earlier={earlier} label={label} />
      <div className="min-w-64 text-center text-xs">
        <p>Phnom Penh, Date: {date}</p>
        <p className="mt-1 font-bold">Registrar&apos;s Office</p>
        <div className="h-20" />
        <p className="border-t border-[#555] pt-1 text-[#555]">Signature and stamp</p>
        <p className="mt-2 text-[10px] text-[#555]">Exported {stamp} (Phnom Penh). TO = Active + Unpaid. CL = classroom.</p>
      </div>
    </div>
  );

  const table = (b: Block, i: number) => data && <BatchTable key={`${b.campusId}-${b.batchId}`} data={data} block={b} batch={label(b.batchId)} ink={BATCH_INK[i % BATCH_INK.length]} />;

  // One sheet puts the batches in two columns; otherwise each batch has its own page.
  const columns = layout === "one" && shown.length > 1 ? 2 : 1;

  return (
    <div className="min-h-dvh overflow-x-auto bg-[#e5e5e5] text-[#111] print:overflow-visible print:bg-white">
      <style>{`.sheet-page { margin: 0 auto 16px; background: #fff; padding: 24px; } .sheet-page tr, .keep { break-inside: avoid; } @media print { @page { size: ${paper.toUpperCase()} landscape; margin: 8mm; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .sheet-page { margin: 0 auto; padding: 0; } .sheet-page + .sheet-page { break-before: page; } }`}</style>
      <div className="sticky left-0 top-0 z-10 flex flex-wrap items-end gap-3 bg-[#1e4fa3] px-4 py-2.5 text-white print:hidden [&_label]:text-white">
        <ButtonLink href="/monthly-report/classes" variant="outline" leftIcon={ArrowLeft}>
          Back
        </ButtonLink>
        <div className="w-44">
          <ChoiceSelect id="cp-campus" label="Campus" emptyLabel="All campuses" value={campus} onChange={setCampus} options={(data?.filters.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))} />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Batches</legend>
          <div className="flex flex-wrap gap-1">
            {batchIds.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={chosen.includes(id)}
                onClick={() => toggle(id)}
                className={cn("h-9 rounded-lg border border-white/50 px-3 text-sm font-semibold", chosen.includes(id) ? "bg-white text-[#1e4fa3]" : "text-white")}
              >
                {label(id)}
              </button>
            ))}
          </div>
        </fieldset>
        <SegmentedTabs<Layout>
          items={[
            { id: "one", label: "One sheet" },
            { id: "pages", label: "Page per batch" },
          ]}
          value={layout}
          onChange={setLayout}
        />
        <SegmentedTabs<Paper>
          items={[
            { id: "a3", label: "A3" },
            { id: "a4", label: "A4" },
          ]}
          value={paper}
          onChange={setPaper}
        />
        <Button variant="outline" leftIcon={Printer} disabled={loading || shown.length === 0} onClick={() => window.print()}>
          Print / Save PDF
        </Button>
      </div>

      <div className="py-4 print:py-0">
        {error && !data ? (
          <div className="sheet-page w-[700px]">
            <ErrorState error={error} onRetry={refetch} />
          </div>
        ) : !data ? (
          <Skeleton className="mx-auto h-[600px] w-[1060px]" />
        ) : shown.length === 0 ? (
          <p className="sheet-page w-[700px] text-center">No students for this choice. Pick a batch above.</p>
        ) : layout === "one" ? (
          <section className={cn("sheet-page", columns === 2 ? "w-max" : "w-[1060px]")}>
            {heading}
            <div className={cn("grid items-start gap-3", columns === 2 && "grid-cols-[max-content_max-content]")}>{shown.map(table)}</div>
            {footer}
          </section>
        ) : (
          shown.map((b, i) => (
            <section key={`${b.campusId}-${b.batchId}`} className="sheet-page w-[1060px]">
              {heading}
              {table(b, i)}
              {i === shown.length - 1 && footer}
            </section>
          ))
        )}
      </div>
    </div>
  );
}

/** One campus and batch: the sheet's table. */
function BatchTable({ data, block, batch, ink }: { data: ClassReport; block: Block; batch: string; ink: string }) {
  const { campusId, batchId } = block;
  const { rows, cellOf } = blockRows(data, campusId, batchId);
  const roomOf = serverRoomOf(data, campusId, batchId);
  const { classOfRow } = groupClasses(data.shifts, rows, roomOf, cellOf);
  const totals = blockTotals(data, block);
  const faculties = new Map(data.faculties.map((f) => [f.id, f]));
  const majors = new Map(data.majors.map((m) => [m.id, m]));
  const campus = campusId === null ? "No campus" : (data.campuses[String(campusId)] ?? "—");

  return (
    <table className="keep w-full border-collapse text-center text-[12px] tabular-nums">
      <thead>
        <tr>
          <th colSpan={3} className={cn(th, "text-left text-sm")} style={solid(ink)}>
            {campus} · {batch}
          </th>
          {data.shifts.map((s, i) => (
            <th key={s.id} colSpan={4} className={cn(th, "uppercase")} style={solid(SHIFT_INK[i % SHIFT_INK.length])}>
              {s.label}
            </th>
          ))}
        </tr>
        <tr className="text-[10px]">
          <th className={th} style={solid(ink)}>
            Faculty
          </th>
          <th className={th} style={solid(ink)}>
            Major
          </th>
          <th className={th} style={solid(ink)}>
            Group
          </th>
          {data.shifts.map((s, i) =>
            ["ACTIVE", "UNPAID", "TO", "CL"].map((h) => (
              <th key={`${s.id}-${h}`} className={th} style={solid(SHIFT_INK[i % SHIFT_INK.length])}>
                {h}
              </th>
            )),
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => {
          const faculty = row.facultyId === null ? undefined : faculties.get(row.facultyId);
          let span = 0;
          if (i === 0 || rows[i - 1].facultyId !== row.facultyId) while (rows[i + span]?.facultyId === row.facultyId) span++;
          return (
            <tr key={`${row.majorId}-${row.groupId}`}>
              {span > 0 && (
                <td rowSpan={span} className={cn(td, "font-bold")} style={tint(ink, 12)}>
                  {faculty?.code ?? "—"}
                </td>
              )}
              <td className={cn(td, "whitespace-nowrap text-left")}>{majors.get(row.majorId)?.label ?? "—"}</td>
              <td className={cn(td, "font-semibold")}>{row.groupId === null ? "" : (data.class_groups[String(row.groupId)] ?? "")}</td>
              {data.shifts.map((s, si) => {
                const cell = cellOf(row, s.id);
                const info = classOfRow.get(`${i}|${s.id}`)!;
                const style = tint(info.tint ?? SHIFT_INK[si % SHIFT_INK.length], info.tint ? 18 : 5);
                // A combined class whose rows sit together is merged, like the sheet.
                const merged = info.contiguous && info.rows.length > 1;
                return (
                  <Fragment key={s.id}>
                    <td className={td} style={style}>
                      {nf.format(cell.active - cell.unpaid)}
                    </td>
                    <td className={cn(td, cell.unpaid > 0 && "font-bold text-[#b00000]")} style={style}>
                      {nf.format(cell.unpaid)}
                    </td>
                    {(!merged || info.rows[0] === i) && (
                      <>
                        <td rowSpan={merged ? info.rows.length : undefined} className={cn(td, "font-semibold")} style={style}>
                          {/* A class whose rows are apart shows its total once, so the column still adds up. */}
                          {info.rows[0] === i ? nf.format(info.total) : ""}
                        </td>
                        <td rowSpan={merged ? info.rows.length : undefined} className={cn(td, "min-w-8 font-bold")} style={style}>
                          {info.room ?? ""}
                        </td>
                      </>
                    )}
                  </Fragment>
                );
              })}
            </tr>
          );
        })}
        <tr className="font-bold">
          <td className={td} style={solid(ink)}>
            {batch}
          </td>
          <td colSpan={2} className={td} style={solid(ink)}>
            Total {nf.format(allStudents(totals))}
          </td>
          {totals.map((t, i) =>
            [t.students - t.unpaid, t.unpaid, t.students, t.rooms].map((n, j) => (
              <td key={`${i}-${j}`} className={td} style={solid(SHIFT_INK[i % SHIFT_INK.length])}>
                {nf.format(n)}
              </td>
            )),
          )}
        </tr>
      </tbody>
    </table>
  );
}

/** The registrar's "Room Used" summary: rooms and students per batch and shift, then the grand total. */
function RoomUsed({ data, shown, earlier, label }: { data: ClassReport; shown: Block[]; earlier: Block[]; label: (batchId: number | null) => string }) {
  const sum = (blocks: Block[]) => addTotals(blocks.map((b) => blockTotals(data, b)), data.shifts.length);
  const lines = [...new Set(shown.map((b) => b.batchId))].map((id) => ({
    key: String(id),
    name: label(id),
    year: id === null ? undefined : data.batch_years[String(id)],
    totals: sum(shown.filter((b) => b.batchId === id)),
  }));
  if (earlier.length > 0) lines.push({ key: "earlier", name: "Earlier batches", year: undefined, totals: sum(earlier) });
  const grand = sum([...shown, ...earlier]);
  const rooms = (t: Totals[]) => t.reduce((s, x) => s + x.rooms, 0);

  return (
    <table className="border-collapse text-center text-[12px] tabular-nums">
      <thead>
        <tr>
          <th colSpan={2} className={cn(th, "px-6")}>
            Room Used
          </th>
          {data.shifts.map((s) => (
            <th key={s.id} className={cn(th, "min-w-16 uppercase")}>
              {s.label}
            </th>
          ))}
          <th className={cn(th, "min-w-16")}>TOTAL</th>
        </tr>
      </thead>
      {lines.map((line, i) => (
        <tbody key={line.key} className="keep" style={tint(BATCH_INK[i % BATCH_INK.length], 10)}>
          <tr>
            <td rowSpan={2} className={cn(td, "px-4 text-sm font-semibold")}>
              {line.name}
            </td>
            <td className={td}>{line.year ? `Y${line.year}` : "ROOM"}</td>
            {line.totals.map((t, j) => (
              <td key={j} className={td}>
                {nf.format(t.rooms)}
              </td>
            ))}
            <td className={cn(td, "font-semibold")}>{nf.format(rooms(line.totals))}</td>
          </tr>
          <tr>
            <td className={td}>#STU</td>
            {line.totals.map((t, j) => (
              <td key={j} className={td}>
                {nf.format(t.students)}
              </td>
            ))}
            <td className={cn(td, "font-semibold")}>{nf.format(allStudents(line.totals))}</td>
          </tr>
        </tbody>
      ))}
      <tfoot className="font-bold">
        <tr>
          <td rowSpan={2} className={cn(td, "text-base")}>
            Total
          </td>
          <td className={td} style={solid("#8b0000")}>
            ROOM
          </td>
          {[...grand.map((t) => t.rooms), rooms(grand)].map((n, j) => (
            <td key={j} className={td} style={solid("#8b0000")}>
              {nf.format(n)}
            </td>
          ))}
        </tr>
        <tr>
          <td className={td} style={solid("#274e13")}>
            STU
          </td>
          {[...grand.map((t) => t.students), allStudents(grand)].map((n, j) => (
            <td key={j} className={td} style={solid("#274e13")}>
              {nf.format(n)}
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}
