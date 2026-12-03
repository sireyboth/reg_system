"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { Printer } from "@/components/icons";
import { Button, ErrorState, LoadingSpinner } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { examsApi, type RosterDay, type ScheduleRow } from "./api";
import { khmerDigits } from "./roster-sheet";
import { PRINT_TYPES, type PrintType } from "./print-types";
import { RosterSheet } from "./roster-sheet";

/**
 * Clean, paper-only page for printing or "Save as PDF": schedule lists, student slips, room door
 * lists, attendance sheets and the graders roster. Always black on white.
 */
export function PrintView({ id }: { id: number }) {
  const params = useSearchParams();
  const type = (params.get("type") ?? "all") as PrintType | "roster";

  return (
    <div className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`@media print { @page { size: A4 ${type === "roster" || type === "attendance" ? "landscape" : "portrait"}; margin: 10mm; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .print-page { break-after: page; box-shadow: none !important; margin: 0 !important; } .print-page:last-child { break-after: auto; } }`}</style>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-[#111] px-4 py-2 text-white print:hidden">
        <span className="text-sm">Use the print dialog&apos;s &ldquo;Save as PDF&rdquo; to get a PDF.</span>
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()}>
          Print / PDF
        </Button>
      </div>
      {type === "roster" ? <RosterPages id={id} dayId={params.get("day_id")} /> : <SchedulePages id={id} type={type} value={params.get("value")} />}
    </div>
  );
}

function RosterPages({ id, dayId }: { id: number; dayId: string | null }) {
  const { data, error, refetch } = useRequest((s) => examsApi.roster(id, dayId ? Number(dayId) : null, s), [id, dayId]);
  usePrintTitle(data ? "Roster of Examination Graders" : null);
  if (!data) return <Status error={error} onRetry={refetch} />;
  return (
    <div className="flex flex-col items-center gap-6 py-6 print:block print:p-0">
      {data.days.map((day) => (
        <div key={day.day_id} className="print-page shadow-lg">
          <RosterSheet roster={data} day={day} />
        </div>
      ))}
      {data.days.length === 0 && <p className="py-20 text-center">No exams scheduled.</p>}
    </div>
  );
}

function SchedulePages({ id, type, value }: { id: number; type: PrintType; value: string | null }) {
  const def = PRINT_TYPES.find((t) => t.id === type) ?? PRINT_TYPES[PRINT_TYPES.length - 1];
  const filter = def.filter && value ? { [def.filter]: value } : {};
  const period = useRequest((s) => examsApi.period(id, s), id);
  const { data, error, refetch } = useRequest((s) => examsApi.rows(id, filter, s), [id, filter]);
  // Khmer lunar / solar date text of each exam day (used by the room door list header).
  const roster = useRequest((s) => examsApi.roster(id, null, s), id);
  const days = new Map((roster.data?.days ?? []).map((d) => [d.day_id, d]));
  usePrintTitle(data ? def.label : null);
  if (!data || !period.data || (type === "room" && !roster.data && !roster.error)) return <Status error={error ?? period.error} onRetry={refetch} />;

  // Split into pages; groups keep the server's Subject A-Z / Lecturer A-Z order.
  const groups: { key: string; heading: string; rows: ScheduleRow[] }[] = [];
  for (const r of data) {
    const g = def.group ? def.group(r) : { key: "all", heading: "Full schedule" };
    let page = groups.find((x) => x.key === g.key);
    if (!page) groups.push((page = { ...g, rows: [] }));
    page.rows.push(r);
  }
  // Student slips: one per student in ID order, each student's exams in date and time order.
  if (type === "student") {
    groups.sort((a, b) => a.heading.localeCompare(b.heading));
    for (const g of groups) g.rows.sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`));
  }

  const landscape = type === "attendance";
  return (
    <div className="flex flex-col items-center gap-6 py-6 print:block print:p-0">
      {groups.map((g) =>
        type === "room" ? (
          <RoomSheet key={g.key} title={period.data!.title} termTitle={period.data!.term_title} rows={g.rows} day={days.get(g.rows[0].day_id)} />
        ) : (
          <section key={g.key} className={`print-page box-border bg-white px-8 py-7 shadow-lg ${landscape ? "w-[1123px]" : "w-[794px]"}`}>
            <SheetHeader title={period.data!.title} termTitle={period.data!.term_title} />
            <p className="mb-3 text-center text-[14px] font-semibold">
              {type === "student" ? "Exam slip" : type === "attendance" ? "Attendance sheet" : def.label}: {g.heading}
            </p>
            {type === "attendance" ? <AttendanceTable rows={g.rows} /> : <ScheduleTable rows={g.rows} type={type} />}
            {type === "student" && <p className="mt-6 text-[11px]">Bring your student card. Arrive 15 minutes before the exam starts.</p>}
          </section>
        ),
      )}
      {groups.length === 0 && <p className="py-20 text-center">Nothing to print.</p>}
    </div>
  );
}

const cell = "border border-[#333] px-1.5 py-1 align-top";
const head = "border border-[#333] bg-[#c0efc9] px-1.5 py-1.5 text-left font-bold";
const moul = "font-[family-name:var(--font-moul)] font-normal leading-[1.9]";

/** Logo, kingdom heading and the title block shared by every printed list. */
function SheetHeader({ title, termTitle, children }: { title: string; termTitle: string | null; children?: React.ReactNode }) {
  return (
    <header className="mb-3">
      <div className={`${moul} ml-auto w-fit text-center text-[13px]`}>
        <p>ព្រះរាជាណាចក្រកម្ពុជា</p>
        <p>ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo_wu.webp" alt="" className="-mt-1 mb-1 h-[78px] w-auto" />
      <div className={`${moul} text-center text-[17px]`}>
        <p>បញ្ជីរាយនាមនិស្សិត{title}</p>
        {termTitle && <p>{termTitle}</p>}
        {children}
      </div>
    </header>
  );
}

/** One-line cell text: the font shrinks (not below `min` px) to fit the column; only if it still cannot fit does it wrap. */
function FitText({ children, size = 12, min = 8 }: { children: React.ReactNode; size?: number; min?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = text.current;
    if (!outer || !inner) return;
    const fit = () => {
      inner.style.whiteSpace = "nowrap"; inner.style.maxWidth = "none";
      inner.style.fontSize = `${size}px`;
      const need = inner.getBoundingClientRect().width;
      const have = outer.clientWidth;
      if (need <= have || have === 0) return;
      const px = Math.max(min, Math.floor(size * (have / need) * 4) / 4 - 0.25);
      inner.style.fontSize = `${px}px`;
      if (inner.getBoundingClientRect().width > have) { inner.style.whiteSpace = "normal"; inner.style.maxWidth = "100%"; } // too long even at the minimum: wrap
    };
    fit();
    void document.fonts?.ready.then(fit);
  }, [children, size, min]);
  return (
    <div ref={box} className="w-full overflow-hidden break-words">
      <span ref={text} className="inline-block align-top">
        {children}
      </span>
    </div>
  );
}

/** Room door list: one page per room, time and subject set, ordered by seat number. */
function RoomSheet({ title, termTitle, rows, day }: { title: string; termTitle: string | null; rows: ScheduleRow[]; day?: RosterDay }) {
  const sorted = [...rows].sort((a, b) => a.seat - b.seat);
  const first = sorted[0];
  const [from, to] = first.time.split(/\s*[-–]\s*/);
  const solar = day?.solar_text ?? "";
  return (
    <section className="print-page box-border w-[794px] bg-white px-8 py-7 shadow-lg">
      <SheetHeader title={title} termTitle={termTitle}>
        {day && <p>{day.lunar_text}</p>}
        {day && <p>{solar}</p>}
      </SheetHeader>
      <div className="mb-2 flex items-baseline justify-between text-[13px]">
        <span>
          <span className="font-semibold">បន្ទប់៖</span> {first.room}
        </span>
        <span>
          <span className="font-semibold">ម៉ោងប្រឡង៖</span> {to ? `${from} ដល់ ${to}` : first.time}
        </span>
      </div>
      {/* Fixed column widths: long names / subjects wrap onto the next line inside their cell. */}
      <table className="w-full table-fixed border-collapse text-[12px] [&_td]:break-words">
        <colgroup>
          <col className="w-[64px]" />
          <col className="w-[88px]" />
          <col className="w-[150px]" />
          <col className="w-[54px]" />
          <col />
          <col className="w-[130px]" />
          <col className="w-[80px]" />
        </colgroup>
        <thead>
          <tr>
            <th className={`${head} text-center`}>លេខតុ</th>
            <th className={`${head} text-center`}>អត្តលេខ</th>
            <th className={`${head} text-center`}>ឈ្មោះ</th>
            <th className={`${head} text-center`}>ជំនាន់</th>
            <th className={`${head} text-center`}>មុខវិជ្ជាប្រឡង</th>
            <th className={`${head} text-center`}>សាស្ត្រាចារ្យ</th>
            <th className={`${head} text-center`}>ហត្ថលេខា</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.assignment_id} className="h-8">
              <td className={`${cell} text-center font-semibold`}>{r.seat}</td>
              <td className={`${cell} text-center`}>{r.student_code}</td>
              <td className={`${cell} align-middle`}><FitText>{r.full_name}</FitText></td>
              <td className={`${cell} text-center`}>{r.batch ?? ""}</td>
              <td className={`${cell} align-middle`}><FitText>{r.subject}</FitText></td>
              <td className={`${cell} align-middle`}><FitText>{r.lecturer ?? ""}</FitText></td>
              <td className={cell} />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[12px]">ចំនួនសរុប៖ {khmerDigits(sorted.length)} នាក់ ក្នុងនោះស្រី {khmerDigits(sorted.filter((r) => r.gender === "F").length)} នាក់</p>
      <footer className="mt-4 flex justify-between break-inside-avoid text-[12px]">
        <p className={`${moul} text-[12px]`}>ហត្ថលេខាអនុរក្ស</p>
        <div className="w-fit text-center">
          {day && <p>{day.lunar_text}</p>}
          {solar && <p>រាជធានីភ្នំពេញ, {solar.replace("ត្រូវនឹង", "")}</p>}
          <p className={`${moul} mt-1 text-[12px]`}>កិច្ចការប្រឡង</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/stamp-exam.png" alt="" className="mx-auto mt-1 h-[84px] w-auto" />
        </div>
      </footer>
    </section>
  );
}

function ScheduleTable({ rows, type }: { rows: ScheduleRow[]; type: PrintType }) {
  const showStudent = type !== "student";
  return (
    <table className="w-full border-collapse text-[11px]">
      <thead>
        <tr>
          <th className={head}>No</th>
          {showStudent && <th className={head}>Student ID</th>}
          {showStudent && <th className={head}>Full name</th>}
          {showStudent && type !== "batch" && <th className={head}>Batch</th>}
          <th className={head}>Subject</th>
          <th className={head}>Lecturer</th>
          {type !== "day" && <th className={head}>Date</th>}
          <th className={head}>Time</th>
          {type !== "room" && <th className={head}>Room</th>}
          <th className={head}>Seat</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.assignment_id}>
            <td className={cell}>{i + 1}</td>
            {showStudent && <td className={`${cell} whitespace-nowrap`}>{r.student_code}</td>}
            {showStudent && (
              <td className={cell}>
                {r.full_name}
                {r.added_after_lock && <span className="ml-1 text-[9px]">(added after lock)</span>}
              </td>
            )}
            {showStudent && type !== "batch" && <td className={cell}>{r.batch ?? ""}</td>}
            <td className={cell}>{r.subject}</td>
            <td className={cell}>{r.lecturer ?? ""}</td>
            {type !== "day" && <td className={`${cell} whitespace-nowrap`}>{shortDate(r.date)}</td>}
            <td className={`${cell} whitespace-nowrap`}>{r.time}</td>
            {type !== "room" && <td className={cell}>{r.room}</td>}
            <td className={`${cell} text-center font-semibold`}>{r.seat}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AttendanceTable({ rows }: { rows: ScheduleRow[] }) {
  const sorted = [...rows].sort((a, b) => a.seat - b.seat);
  return (
    <>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr>
            <th className={`${head} w-12`}>Seat</th>
            <th className={`${head} w-28`}>Student ID</th>
            <th className={head}>Full name</th>
            <th className={`${head} w-20`}>Batch</th>
            <th className={`${head} w-40`}>Signature</th>
            <th className={`${head} w-32`}>Note (Reject / Delay)</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.assignment_id} className="h-7">
              <td className={`${cell} text-center font-semibold`}>{r.seat}</td>
              <td className={cell}>{r.student_code}</td>
              <td className={cell}>{r.full_name}</td>
              <td className={cell}>{r.batch ?? ""}</td>
              <td className={cell} />
              <td className={cell} />
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-8 flex justify-between text-[11px]">
        <span>Students: {rows.length} · Present: ______ · Reject: ______ · Delay: ______</span>
        <span>Invigilator signature: ______________________</span>
      </div>
    </>
  );
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00`));
}

function Status({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <div className="p-10">{error ? <ErrorState error={error} onRetry={onRetry} /> : <LoadingSpinner label="Preparing pages…" />}</div>;
}

function usePrintTitle(title: string | null) {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
