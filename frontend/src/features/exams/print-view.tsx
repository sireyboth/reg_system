"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Printer } from "@/components/icons";
import { Button, ErrorState, LoadingSpinner } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { examsApi, type ScheduleRow } from "./api";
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
      <style>{`@media print { @page { size: A4 ${type === "roster" || type === "attendance" ? "landscape" : "portrait"}; margin: 10mm; } .print-page { break-after: page; box-shadow: none !important; margin: 0 !important; } .print-page:last-child { break-after: auto; } }`}</style>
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
  usePrintTitle(data ? def.label : null);
  if (!data || !period.data) return <Status error={error ?? period.error} onRetry={refetch} />;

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
      {groups.map((g) => (
        <section key={g.key} className={`print-page box-border bg-white px-8 py-7 shadow-lg ${landscape ? "w-[1123px]" : "w-[794px]"}`}>
          <header className="mb-4 text-center">
            <p className="text-[15px] font-bold">{period.data!.title}</p>
            {period.data!.term_title && <p className="text-[14px] font-bold">{period.data!.term_title}</p>}
            <p className="mt-2 text-[14px] font-semibold">
              {type === "student" ? "Exam slip" : type === "attendance" ? "Attendance sheet" : def.label}: {g.heading}
            </p>
          </header>
          {type === "attendance" ? <AttendanceTable rows={g.rows} /> : <ScheduleTable rows={g.rows} type={type} />}
          {type === "student" && <p className="mt-6 text-[11px]">Bring your student card. Arrive 15 minutes before the exam starts.</p>}
        </section>
      ))}
      {groups.length === 0 && <p className="py-20 text-center">Nothing to print.</p>}
    </div>
  );
}

const cell = "border border-[#333] px-1.5 py-1 align-top";
const head = "border border-[#333] bg-[#e8e8e8] px-1.5 py-1.5 text-left font-bold";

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
