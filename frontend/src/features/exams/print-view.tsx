"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { Printer } from "@/components/icons";
import { Button, ErrorState, LoadingSpinner } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { examsApi, type RosterDay, type RosterSigner, type ScheduleRow } from "./api";
import { KHMER_MONTHS, khmerDigits } from "./roster-sheet";
import { PRINT_TYPES, printColumns, type PrintColumn, type PrintType } from "./print-types";
import { RosterSheet } from "./roster-sheet";

/**
 * Clean, paper-only page for printing or "Save as PDF": schedule lists, student slips, room door
 * lists, attendance sheets and the graders roster. Always black on white.
 */
export function PrintView({ id }: { id: number }) {
  const params = useSearchParams();
  const type = (params.get("type") ?? "all") as PrintType | "roster";

  return (
    // Paper page: pin the light theme so its buttons don't pick up dark-mode colours and turn
    // white-on-grey.
    <div data-theme="light" className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`@media print { @page { size: A4 ${type === "roster" || type === "attendance" ? "landscape" : "portrait"}; margin: 0.25in; background: #fff; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .print-page { break-after: page; box-shadow: none !important; margin: 0 !important; } .print-page:last-child { break-after: auto; } }`}</style>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-[#111] px-4 py-2 text-white print:hidden">
        <span className="text-sm">Use the print dialog&apos;s &ldquo;Save as PDF&rdquo; to get a PDF.</span>
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()}>
          Print / PDF
        </Button>
      </div>
      {type === "roster" ? (
        <RosterPages id={id} dayId={params.get("day_id")} />
      ) : (
        <SchedulePages id={id} type={type} value={params.get("value")} hide={params.get("hide")} />
      )}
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

/** Is this column printed? Columns named in ?hide=batch,lecturer are left off. */
type Show = (column: PrintColumn) => boolean;

/** One column of a printed table. `width` "" = takes the width left over. */
type SheetColumn = { key: PrintColumn; head: string; width: string; className?: string; render: (r: ScheduleRow) => React.ReactNode };

function SchedulePages({ id, type, value, hide }: { id: number; type: PrintType; value: string | null; hide: string | null }) {
  const def = PRINT_TYPES.find((t) => t.id === type) ?? PRINT_TYPES[PRINT_TYPES.length - 1];
  const hidden = new Set((hide ?? "").split(",").filter(Boolean));
  const show: Show = (column) => !hidden.has(column);
  const filter = def.filter && value ? { [def.filter]: value } : {};
  const period = useRequest((s) => examsApi.period(id, s), id);
  const { data, error, refetch } = useRequest((s) => examsApi.rows(id, filter, s), [id, filter]);
  // Khmer lunar / solar date text of each exam day (used by the room door list header).
  const roster = useRequest((s) => examsApi.roster(id, null, s), id);
  const days = new Map((roster.data?.days ?? []).map((d) => [d.day_id, d]));
  usePrintTitle(data ? def.label : null);
  if (!data || !period.data || ((type === "room" || type === "label" || type === "score") && !roster.data && !roster.error)) return <Status error={error ?? period.error} onRetry={refetch} />;

  if (type === "copies") {
    return (
      <div className="flex flex-col items-center gap-6 py-6 print:block print:p-0">
        {data.length === 0 ? <p className="py-20 text-center">Nothing to print.</p> : <CopiesSheet title={period.data.title} termTitle={period.data.term_title} rows={data} />}
      </div>
    );
  }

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
    for (const g of groups) {
      g.rows.sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`));
      if (!show("batch")) g.heading = `${g.rows[0].student_code} · ${g.rows[0].full_name}`;
    }
  }

  // Packet labels and score lists are sorted Room → Time → Subject → Lecturer, so each room's
  // packets come out together in time order. Room uses natural order (104 before 1001); "time" is
  // the exam day then the start time, since the same hour repeats on other days. Subject and
  // lecturer only break ties between sections sharing a room and time slot.
  // The Excel score list (ExamReports::writeScoreXlsx) uses the same order.
  if (type === "label" || type === "score") {
    const text = (p: string | null | undefined, q: string | null | undefined) => (p ?? "").localeCompare(q ?? "", undefined, { numeric: true, sensitivity: "base" });
    groups.sort((a, b) => {
      const x = a.rows[0];
      const y = b.rows[0];
      return text(x.room, y.room) || x.date.localeCompare(y.date) || x.start_time.localeCompare(y.start_time) || text(x.subject, y.subject) || text(x.lecturer, y.lecturer);
    });
  }

  const landscape = type === "attendance";
  return (
    <div className="flex flex-col items-center gap-6 py-6 print:block print:p-0">
      {groups.map((g) =>
        type === "room" ? (
          <RoomSheet key={g.key} title={period.data!.title} termTitle={period.data!.term_title} rows={g.rows} day={days.get(g.rows[0].day_id)} show={show} />
        ) : type === "score" ? (
          <ScoreSheet key={g.key} title={period.data!.title} termTitle={period.data!.term_title} due={period.data!.score_due_text} signers={period.data!.score_signers} rows={g.rows} day={days.get(g.rows[0].day_id)} />
        ) : type === "label" ? (
          <LabelSheet
            key={g.key}
            title={period.data!.title}
            termTitle={period.data!.term_title}
            due={period.data!.score_due_text}
            // Khmer campus name when set, else the English one.
            campus={period.data!.campus ? period.data!.campus.name_kh || period.data!.campus.name_en : null}
            rows={g.rows}
            day={days.get(g.rows[0].day_id)}
          />
        ) : (
          <section key={g.key} className={`print-page box-border bg-white px-8 py-7 shadow-lg print:w-auto print:p-0 ${landscape ? "w-[1123px]" : "w-[794px]"}`}>
            <SheetHeader title={period.data!.title} termTitle={period.data!.term_title} />
            <p className="mb-3 text-center text-[14px] font-semibold">
              {type === "student" ? "Exam slip" : type === "attendance" ? "Attendance sheet" : def.label}: {g.heading}
            </p>
            {type === "attendance" ? <AttendanceTable rows={g.rows} show={show} /> : <ScheduleTable rows={g.rows} type={type} show={show} />}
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
const headCenter = "border border-[#333] bg-[#c0efc9] px-1.5 py-1.5 text-center align-middle font-bold";
const moul = "font-[family-name:var(--font-moul)] font-normal leading-[1.9]";

/**
 * Exam paper count: one row per subject + lecturer + sitting (date and time), with its rooms and
 * head count, so the office knows how many papers to copy. Rows flow on one sheet, no page per group.
 */
function CopiesSheet({ title, termTitle, rows }: { title: string; termTitle: string | null; rows: ScheduleRow[] }) {
  type Sitting = { key: string; subject: string; lecturer: string; date: string; startTime: string; time: string; rooms: Map<string, number>; count: number };
  const sittings = new Map<string, Sitting>();
  for (const r of rows) {
    const key = `${r.subject_id}|${r.lecturer_id ?? ""}|${r.date}|${r.start_time}`;
    let s = sittings.get(key);
    if (!s) sittings.set(key, (s = { key, subject: r.subject, lecturer: r.lecturer ?? "", date: r.date, startTime: r.start_time, time: r.time, rooms: new Map(), count: 0 }));
    s.rooms.set(r.room, (s.rooms.get(r.room) ?? 0) + 1);
    s.count++;
  }
  // Subject A-Z so the office can find a paper by name; then lecturer, then the sitting's day and time.
  const list = [...sittings.values()].sort(
    (a, b) =>
      a.subject.localeCompare(b.subject, undefined, { sensitivity: "base", numeric: true }) ||
      a.lecturer.localeCompare(b.lecturer, undefined, { sensitivity: "base" }) ||
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
  );
  return (
    <section className="print-page box-border w-[794px] bg-white px-8 py-7 shadow-lg print:w-auto print:p-0">
      <SheetHeader title={title} termTitle={termTitle} heading="តារាងចំនួនវិញ្ញាសា" />
      <p className="mb-3 text-center text-[14px] font-semibold">Exam paper count: subject and lecturer</p>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr>
            <th className={`${head} w-8`}>No</th>
            <th className={head}>Subject</th>
            <th className={head}>Lecturer</th>
            <th className={`${head} w-[78px]`}>Date</th>
            <th className={`${head} w-[78px]`}>Time</th>
            <th className={head}>Rooms (students)</th>
            <th className={`${headCenter} w-[58px]`}>Students</th>
            <th className={`${headCenter} w-[44px]`}>Done</th>
          </tr>
        </thead>
        <tbody>
          {list.map((s, i) => (
            <tr key={s.key} className="break-inside-avoid">
              <td className={cell}>{i + 1}</td>
              <td className={cell}>{s.subject}</td>
              <td className={cell}>{s.lecturer}</td>
              <td className={`${cell} whitespace-nowrap`}>{shortDate(s.date)}</td>
              <td className={`${cell} whitespace-nowrap`}>{s.time}</td>
              <td className={cell}>{[...s.rooms].map(([room, n]) => `${room} (${n})`).join(", ")}</td>
              <td className={`${cell} text-center text-[12px] font-bold`}>{s.count}</td>
              <td className={cell} />
            </tr>
          ))}
          <tr>
            <td className={`${cell} text-right font-bold`} colSpan={6}>
              Total: {list.length} papers to prepare
            </td>
            <td className={`${cell} text-center text-[12px] font-bold`}>{rows.length}</td>
            <td className={cell} />
          </tr>
        </tbody>
      </table>
    </section>
  );
}

/** Logo, kingdom heading and the title block shared by every printed list. */
function SheetHeader({ title, termTitle, heading = "បញ្ជីរាយនាមនិស្សិត", children }: { title: string; termTitle: string | null; heading?: string; children?: React.ReactNode }) {
  return (
    <header className="mb-3">
      <div className={`${moul} ml-auto w-fit text-center text-[13px]`}>
        <p>ព្រះរាជាណាចក្រកម្ពុជា</p>
        <p>ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo_wu.webp" alt="" className="-mt-1 mb-1 h-[78px] w-auto" />
      <div className={`${moul} text-center text-[17px]`}>
        <p>
          {heading}
          {title}
        </p>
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
function RoomSheet({ title, termTitle, rows, day, show }: { title: string; termTitle: string | null; rows: ScheduleRow[]; day?: RosterDay; show: Show }) {
  const sorted = [...rows].sort((a, b) => a.seat - b.seat);
  const fit = "align-middle";
  // Seat always prints; the rest follow the Print step's column ticks. Width "" takes what is left.
  const all: SheetColumn[] = [
    { key: "seat", head: "លេខតុ", width: "w-[48px]", className: "text-center font-semibold", render: (r) => r.seat },
    { key: "student_code", head: "អត្តលេខ", width: "w-[80px]", className: "text-center", render: (r) => r.student_code },
    { key: "full_name", head: "នាម-គោត្តនាម", width: "w-[150px]", className: fit, render: (r) => <FitText>{r.full_name}</FitText> },
    { key: "batch", head: "ជំនាន់", width: "w-[50px]", className: "text-center", render: (r) => r.batch ?? "" },
    { key: "subject", head: "មុខវិជ្ជាប្រឡង", width: "", className: fit, render: (r) => <FitText>{r.subject}</FitText> },
    { key: "lecturer", head: "សាស្ត្រាចារ្យ", width: "w-[120px]", className: fit, render: (r) => <FitText>{r.lecturer ?? ""}</FitText> },
    { key: "signature", head: "ហត្ថលេខា", width: "w-[70px]", render: () => null },
    { key: "note", head: "ផ្សេងៗ", width: "w-[60px]", render: () => null },
  ];
  const columns = all.filter((c) => c.key === "seat" || show(c.key));
  // If the flexible Subject column is hidden, let Full name take the spare width instead.
  const flexible = columns.some((c) => c.width === "") ? null : columns.find((c) => c.key === "full_name");
  const first = sorted[0];
  const [from, to] = first.time.split(/\s*[-–]\s*/);
  const solar = day?.solar_text ?? "";
  return (
    <section className="print-page box-border w-[794px] bg-white px-8 py-7 shadow-lg print:w-auto print:p-0">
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
          {columns.map((c) => (
            <col key={c.key} className={c === flexible ? undefined : c.width || undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={headCenter}>{c.head}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.assignment_id} className="h-8">
              {columns.map((c) => (
                <td key={c.key} className={`${cell} ${c.className ?? ""}`}>{c.render(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[12px]">ចំនួនសរុប៖ {khmerDigits(sorted.length)} នាក់ ក្នុងនោះស្រី {khmerDigits(sorted.filter((r) => r.gender === "F").length)} នាក់</p>
      <footer className="mt-4 flex justify-between break-inside-avoid text-[12px]">
        {/* Same lines as the right block, hidden, so ហត្ថលេខាអនុរក្ស sits level with កិច្ចការប្រឡង. */}
        <div className="w-fit text-center">
          {day && <p className="invisible max-w-0 overflow-hidden whitespace-nowrap">{day.lunar_text}</p>}
          {solar && <p className="invisible max-w-0 overflow-hidden whitespace-nowrap">រាជធានីភ្នំពេញ, {solar.replace("ត្រូវនឹង", "")}</p>}
          <p className={`${moul} mt-1 text-[12px]`}>ហត្ថលេខាអនុរក្ស</p>
        </div>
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

/** Notes 1-3 and 5-6 under the score list as [Khmer, English]; note 4 is the deadline saved on the Print step. */
const SCORE_LIST_NOTES: [string, string][] = [
  ["ពិន្ទុសម្រាប់កិច្ចការនីមួយៗគឺ ១០០/១០០", "Score must be 100/100"],
  ["សូមគោរពអញ្ជើញសាស្ត្រាចារ្យមេត្តាពិនិត្យ និងចុះហត្ថលេខាពេលរួចរាល់", "Please Signature Score List After Done"],
  ["ចំពោះករណីដែលមិនមានឯកសារកិច្ចការរបស់និស្សិត សូមសាស្ត្រាចារ្យមេត្តាទុកចន្លោះ", "If don't see any student paper exam, Please Leave it Blank"],
  ["សូមគោរពសាស្ត្រាចារ្យមេត្តារៀបចំវិញ្ញាសាតាមលំដាប់នៃបញ្ជីឈ្មោះ (ភ្ជាប់ជូន)", "Please Sort List A-Z"],
  ["សូមគោរពសាស្ត្រាចារ្យមេត្តាចុះហត្ថលេខាលើក្រដាសកំណែពិន្ទុជាមួយនិងឈ្មោះ", "Please sign with Name on score list"],
];

/** Red warning on the score list (note 5) and the packet label notice: late score lists earn no grading fee. Same text on the server. */
const LATE_SCORE_WARNING = "សូមគោរពជម្រាបជូនសាស្រ្តាចារ្យថា ការប្រគល់បញ្ជីពិន្ទុហួសកាលកំណត់របស់ការិយាល័យប្រឡង នឹងមិនទទួលបានប្រាក់កម្រៃកំណែកិច្ចការឡើយ។";
const LATE_SCORE_WARNING_SCORE = "សូមជម្រាបថា ការប្រគល់បញ្ជីពិន្ទុហួសកាលកំណត់របស់ការិយាល័យប្រឡង នឹងមិនទទួលបានប្រាក់កម្រៃកំណែកិច្ចការឡើយ។";

/** Index of the score list block the exam stamp goes under (the right one), as on the server. */
const SCORE_STAMP_SIGNER = 3;

/**
 * Score list for the lecturer: one A4 page per subject + lecturer + room + time, names A-Z, with a
 * "/100" score column to fill in, the hand-in notes (notes 4-5 in red: saved deadline, late-fee warning) and up to four
 * signature blocks saved on the Print step. Laid out like the registrar's Excel sample.
 */
function ScoreSheet({ title, termTitle, due, signers, rows, day }: { title: string; termTitle: string | null; due: string | null; signers: RosterSigner[]; rows: ScheduleRow[]; day?: RosterDay }) {
  const blocks = signers
    .map((signer, i) => ({ signer, stamp: i === SCORE_STAMP_SIGNER }))
    .filter(({ signer }) => (signer.heading + signer.position + signer.name).trim() !== "");
  const sorted = [...rows].sort((a, b) => a.full_name.localeCompare(b.full_name));
  const first = sorted[0];
  const [from, to] = first.time.split(/\s*[-–]\s*/);
  const solar = (day?.solar_text ?? "").replace("ត្រូវនឹង", "");
  const women = sorted.filter((r) => r.gender === "F").length;
  const notes: { text: string; en: string; red?: boolean }[] = SCORE_LIST_NOTES.map(([text, en]) => ({ text, en }));
  notes.splice(
    3,
    0,
    {
      text: `សូមគោរពសាស្ត្រាចារ្យមេត្តាសម្របសម្រួលប្រគល់ត្រឡប់មកវិញនៅ ${due || "...................................."}`,
      en: "Deadline Return",
      red: true,
    },
    { text: LATE_SCORE_WARNING_SCORE, en: "Late Return, No Grading Fee", red: true },
  );
  const info = (label: string, value: string) => (
    <p>
      <span>{label}៖</span> <span className="text-[#1f3864]">{value}</span>
    </p>
  );
  return (
    <section className="print-page  box-border w-[794px] bg-white px-8 py-7 text-[#111] shadow-lg print:w-auto print:p-0">
      <SheetHeader title={title} termTitle={termTitle}>
        {day && <p>{day.lunar_text}</p>}
        {day && <p>{day.solar_text}</p>}
      </SheetHeader>
      <div className="mb-2 flex items-start justify-between text-[13px]">
        <div>
          {info("សាស្ត្រាចារ្យ", first.lecturer ?? "")}
          {info("មុខវិជ្ជា", first.subject)}
        </div>
        <div className="text-right">
          {info("ម៉ោងប្រឡង", to ? `${clock12(from)} ដល់ ${clock12(to)}` : first.time)}
          {info("បន្ទប់ប្រឡង", first.room)}
        </div>
      </div>

      <table className="w-full table-fixed border-collapse text-[12px] [&_td]:break-words">
        <colgroup>
          <col className="w-[36px]" />
          {/* Name and Subject are kept narrow so the score column gets room to write in; ផ្សេងៗ takes what is left. */}
          <col className="w-40" />
          {/* Wide enough for a 7-digit padded ID (e.g. 0022904) on one line. */}
          <col className="w-18" />
          <col className="w-42.5" />
          <col className="w-[96px]" />
          <col className="w-27.5" />
          <col />
        </colgroup>
        <thead>
          <tr>
            {["ល.រ", "គោត្តនាម-នាម", "អត្តលេខ", "មុខវិជ្ជាប្រឡង", "សាស្ត្រាចារ្យ", "ពិន្ទុ", "ផ្សេងៗ"].map((h) => (
              <th key={h} className={`${headCenter} ${moul} text-[11px] leading-normal`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.assignment_id} className="h-8">
              <td className={`${cell} text-center align-middle`}>{i + 1}</td>
              <td className={`${cell} align-middle`}><FitText>{r.full_name}</FitText></td>
              <td className={`${cell} whitespace-nowrap text-center align-middle`}>{r.student_code}</td>
              <td className={`${cell} align-middle`}><FitText min={10}>{r.subject}</FitText></td>
              <td className={`${cell} align-middle`}><FitText>{r.lecturer ?? ""}</FitText></td>
              <td className={`${cell} text-right align-middle text-[14px] text-[#c00000]`}>/100</td>
              <td className={cell} />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[12px]">
        និស្សិតសរុបចំនួន៖ {khmerDigits(sorted.length)} នាក់ ក្នុងនោះស្រី {khmerDigits(women)} នាក់
      </p>

      {/* Kept compact so a normal room's list, notes and signatures fit on one A4 page. */}
      <div className="mt-2 break-inside-avoid text-[11.5px] leading-[1.65]">
        <p className="font-semibold">ចំណាំ៖</p>
        <ol>
          {notes.map((n, i) => (
            <li key={n.en} className={n.red ? "font-semibold text-[#c00000]" : undefined}>
              {khmerDigits(i + 1)}. {n.text} <span className="text-[10.5px]">({n.en})</span>
            </li>
          ))}
        </ol>
      </div>

      <footer className="mt-2 break-inside-avoid text-[12px]">
        <div className="text-right">
          {day && <p>{day.lunar_text}</p>}
          {solar && <p>រាជធានីភ្នំពេញ, {solar}</p>}
        </div>
        {/* The signature blocks saved on the Print step; blank ones are left out, the stamp goes under the right one. */}
        <div className="mt-1 grid gap-4 text-center" style={{ gridTemplateColumns: `repeat(${blocks.length || 1}, minmax(0, 1fr))` }}>
          {blocks.map(({ signer, stamp }, i) => (
            <div key={i} className="flex flex-col items-center">
              {/* Non-breaking space keeps an empty line's height, so every block's name lines up. */}
              <p className={`${moul} text-[12px]`}>{signer.heading || " "}</p>
              <p className={`${moul} text-[12px]`}>{signer.position || " "}</p>
              <div className="mt-1 h-18">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {stamp && <img src="/stamp-exam.png" alt="" className="mx-auto h-18 w-auto" />}
              </div>
              <p className={`${moul} text-[12px]`}>{signer.name || " "}</p>
            </div>
          ))}
        </div>
      </footer>
    </section>
  );
}

/** "2026-08-22" -> "២២ សីហា ២០២៦" */
function khmerShortDate(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return khmerDigits(`${d} ${KHMER_MONTHS[m - 1]} ${y}`);
}

/** "13:00" -> "1:00" (12-hour, as written on the labels). */
function clock12(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
}

function minutesBetween(from: string, to: string) {
  const mins = (t: string) => t.split(":").map(Number).reduce((h, m) => h * 60 + m);
  return mins(to) - mins(from);
}

/** Certificate-style corner: a square block over the outer rule with a diamond inside. */
function CornerBlock({ className }: { className: string }) {
  return (
    <span className={`absolute flex size-[22px] items-center justify-center border-2 border-[#1f3864] bg-white ${className}`} aria-hidden="true">
      <span className="size-[9px] rotate-45 bg-[#1f3864]" />
    </span>
  );
}

/** Inner L-bracket at a corner of the inner rule. */
function Bracket({ className }: { className: string }) {
  return <span className={`absolute size-4 border-[#1f3864] ${className}`} aria-hidden="true" />;
}

/**
 * Formal frame: a 3 px outer rule, a white gap, a double inner rule, corner blocks over the outer
 * rule and L-brackets inside the inner one.
 */
function Frame({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative break-inside-avoid border-[3px] border-[#1f3864] p-[6px] ${className}`}>
      <CornerBlock className="-left-[12px] -top-[12px]" />
      <CornerBlock className="-right-[12px] -top-[12px]" />
      <CornerBlock className="-bottom-[12px] -left-[12px]" />
      <CornerBlock className="-bottom-[12px] -right-[12px]" />
      <div className="relative border-[3px] border-double border-[#1f3864] px-8 py-4">
        <Bracket className="left-1.5 top-1.5 border-l-2 border-t-2" />
        <Bracket className="right-1.5 top-1.5 border-r-2 border-t-2" />
        <Bracket className="bottom-1.5 left-1.5 border-b-2 border-l-2" />
        <Bracket className="bottom-1.5 right-1.5 border-b-2 border-r-2" />
        {children}
      </div>
    </div>
  );
}

/** Thin rule with a diamond in the middle, under headings. */
function Ornament() {
  return (
    <div className="my-2 flex items-center justify-center gap-2" aria-hidden="true">
      <span className="h-px w-28 bg-[#1f3864]" />
      <span className="size-2 rotate-45 bg-[#1f3864]" />
      <span className="h-px w-28 bg-[#1f3864]" />
    </div>
  );
}

/** One large tile in the key-facts strip (room, time, duration). */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center justify-center border border-[#1f3864] px-2 py-2 text-center">
      <span className="text-[12px] font-semibold text-[#1f3864]">{label}</span>
      <span className="text-[24px] font-bold leading-tight text-[#111]">{value}</span>
    </div>
  );
}

/** Label / value row with a dotted write-in line under the value. */
function Field({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_1fr] items-end gap-2 py-px text-[15px]">
      <span className="font-bold text-[#1f3864]">{label}</span>
      <span className="min-h-[26px] border-b border-dotted border-[#555] pb-0.5">{children}</span>
    </div>
  );
}

/** Short write-in field: label right next to a blank dotted line, the unit at the far end. */
function WriteIn({ label, unit }: { label: string; unit: string }) {
  return (
    <div className="flex items-end gap-2 py-px text-[15px]">
      <span className="shrink-0 font-bold text-[#1f3864]">{label}៖</span>
      <span className="min-h-[26px] flex-1 border-b border-dotted border-[#555]" />
      <span className="shrink-0 text-[#555]">{unit}</span>
    </div>
  );
}

/**
 * Packet handover block, dated on the exam day (the packet changes hands that day).
 * `stamp`: the exam office hands the packet over, so its block carries the office stamp instead of a hand signature.
 */
function Signature({ role, date, stamp = false }: { role: string; date: string; stamp?: boolean }) {
  const [y, m, d] = date.split("-").map(Number);
  return (
    <div className="flex flex-col items-center text-[13px]">
      <span>{khmerDigits(`ថ្ងៃទី${d} ខែ${KHMER_MONTHS[m - 1]} ឆ្នាំ${y}`)}</span>
      <span className={`${moul} text-[13px] text-[#1f3864]`}>{role}</span>
      {stamp ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/stamp-exam.png" alt="" className="mt-1 h-[50px] w-auto" />
      ) : (
        <span className="mt-10 w-48 border-b border-dotted border-[#555]" />
      )}
    </div>
  );
}

/**
 * Items 3-5 of the notice as [topic, detail]; item 1 is the deadline saved on the Print step and item 2 the
 * office in charge, at the exam period's campus.
 */
const SCORE_NOTICE: [string, string][] = [
  ["ការស្រង់ពិន្ទុ", "ពិន្ទុ/១០០ ដាក់ក្នុងតារាងពិន្ទុ (ភ្ជាប់ជាមួយបញ្ជីពិន្ទុ)"],
  ["ការរៀបចំ", "វិញ្ញាសាតាមលំដាប់បញ្ជីឈ្មោះ (ភ្ជាប់ជូន)"],
  ["បញ្ជាក់", "សូមចុះហត្ថលេខា និងឈ្មោះសាស្ដ្រាចារ្យកំណែវិញ្ញាសា (បញ្ជីពិន្ទុភ្ជាប់ជូន)"],
];

/**
 * Exam packet label: one A4 page per room + time + subject.
 * Top: the packet card (who, where, when, head count, handover signatures).
 * Bottom: the score hand-in notice addressed to the lecturer, with the deadline in a red callout.
 */
function LabelSheet({ title, termTitle, due, campus, rows, day }: { title: string; termTitle: string | null; due: string | null; campus: string | null; rows: ScheduleRow[]; day?: RosterDay }) {
  const first = rows[0];
  const notice: [string, string][] = [["ការិយាល័យទទួលបន្ទុក", campus ? `ការិយាល័យសិក្សា (ទីតាំង${campus})` : "ការិយាល័យសិក្សា"], ...SCORE_NOTICE];
  const [from, to] = first.time.split(/\s*[-–]\s*/);
  const minutes = to ? minutesBetween(from, to) : null;
  const solar = (day?.solar_text ?? "").replace("ត្រូវនឹង", "");
  const women = rows.filter((r) => r.gender === "F").length;
  const title1 = `${moul} text-center text-[19px] text-[#1f3864]`;
  return (
    // Both frames must fit on one A4 page: each frame refuses to split, so any overflow pushes the
    // whole notice onto its own page (doubling the page count). Keep spacing tight when adding lines.
    <section className="print-page box-border flex w-[794px] flex-col gap-8 bg-white px-10 py-9 text-[#111] shadow-lg print:w-auto print:p-3">
      {/* ---- Packet card ---- */}
      <Frame>
        <header className="grid grid-cols-[80px_1fr_80px] items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo_wu.webp" alt="" className="h-[64px] w-auto" />
          <div>
            <h2 className={title1}>ការ{title}</h2>
            {termTitle && <p className={`${title1} text-[16px]`}>{termTitle}</p>}
          </div>
          <span />
        </header>
        <Ornament />
        {solar && <p className="-mt-1 mb-3 text-center text-[15px] font-semibold">សម័យប្រឡង៖ {solar}</p>}

        <div className="grid grid-cols-[1fr_1.4fr_1fr] gap-2">
          <Fact label="បន្ទប់លេខ" value={first.room} />
          <Fact label="ម៉ោងប្រឡង" value={to ? `${clock12(from)} – ${clock12(to)}` : first.time} />
          <Fact label="រយៈពេល" value={minutes ? `${khmerDigits(minutes)} នាទី` : "—"} />
        </div>

        <div className="mt-3">
          <Field label="វិញ្ញាសា">{first.subject}</Field>
          <Field label="ឈ្មោះសាស្ត្រាចារ្យ">{first.lecturer ?? ""}</Field>
          <Field label="ចំនួននិស្សិត">
            {khmerDigits(rows.length)} នាក់ <span className="text-[#555]">(ស្រី {khmerDigits(women)} នាក់)</span>
          </Field>
          <div className="grid grid-cols-2 gap-10">
            <WriteIn label="វត្តមាន" unit="នាក់" />
            <WriteIn label="អវត្តមាន" unit="នាក់" />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2">
          <Signature role="អ្នកប្រគល់វិញ្ញាសា" date={first.date} stamp />
          <Signature role="អ្នកទទួលវិញ្ញាសា" date={first.date} />
        </div>
      </Frame>

      {/* ---- Score hand-in notice ---- */}
      <Frame>
        <h2 className={`${title1} text-[21px]`}>សេចក្ដីជូនដំណឹង</h2>
        <p className={`${title1} text-[16px]`}>ស្ដីពីការប្រគល់ពិន្ទុ{title}</p>
        <Ornament />
        <p className="text-center text-[14px]">
          សម័យប្រឡង៖ <span className="font-semibold">{khmerShortDate(first.date)}</span>
          {first.lecturer && (
            <>
              {"  ·  "}ជូនចំពោះ៖ <span className="font-semibold">សាស្ត្រាចារ្យ {first.lecturer}</span>
            </>
          )}
        </p>

        <div className="mt-3 flex items-center gap-4 border-2 border-[#c00000] border-l-[8px] bg-[#fff1f1] px-4 py-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#c00000] text-[15px] font-bold text-white">១</span>
          <div className="flex flex-col">
            <span className="text-[13px] font-bold text-[#c00000]">កាលបរិច្ឆេទប្រគល់ពិន្ទុ</span>
            <span className="text-[19px] font-bold leading-snug text-[#c00000]">{due || "............................................................"}</span>
          </div>
        </div>

        <ol className="mt-2 flex flex-col gap-1">
          {notice.map(([topic, detail], i) => (
            <li key={topic} className="flex items-start gap-4 px-4 text-[15px] leading-[1.75]">
              <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-[#1f3864] text-[13px] font-bold text-[#1f3864]">
                {khmerDigits(i + 2)}
              </span>
              <span>
                <span className="font-bold text-[#1f3864]">{topic}៖</span> {detail}
              </span>
            </li>
          ))}
          {/* Late-submission warning: in red so lecturers don't miss that late scores lose the grading fee. */}
          <li className="flex items-start gap-4 px-4 text-[15px] leading-[1.75] text-[#c00000]">
            <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-[#c00000] text-[13px] font-bold">
              {khmerDigits(notice.length + 2)}
            </span>
            <span className="font-semibold">{LATE_SCORE_WARNING}</span>
          </li>
        </ol>

        <p className="mt-2 border-t border-[#1f3864]/40 pt-1.5 text-center text-[12px] italic text-[#555]">
          សូមអរគុណចំពោះការសហការ · កិច្ចការប្រឡង
        </p>
      </Frame>
    </section>
  );
}

function ScheduleTable({ rows, type, show }: { rows: ScheduleRow[]; type: PrintType; show: Show }) {
  // Only the columns this print type has (see printColumns), minus the ones unticked on the Print step.
  const has = (c: PrintColumn) => printColumns(type).includes(c) && show(c) && !(type === "student" && c === "batch");
  const all: SheetColumn[] = [
    { key: "student_code", head: "Student ID", width: "", className: "whitespace-nowrap", render: (r) => r.student_code },
    {
      key: "full_name",
      head: "Full name",
      width: "",
      render: (r) => (
        <>
          {r.full_name}
          {r.added_after_lock && <span className="ml-1 text-[9px]">(added after lock)</span>}
        </>
      ),
    },
    { key: "batch", head: "Batch", width: "", render: (r) => r.batch ?? "" },
    { key: "subject", head: "Subject", width: "", render: (r) => r.subject },
    { key: "lecturer", head: "Lecturer", width: "", render: (r) => r.lecturer ?? "" },
    { key: "date", head: "Date", width: "", className: "whitespace-nowrap", render: (r) => shortDate(r.date) },
    { key: "time", head: "Time", width: "", className: "whitespace-nowrap", render: (r) => r.time },
    { key: "room", head: "Room", width: "", render: (r) => r.room },
    { key: "seat", head: "Seat", width: "", className: "text-center font-semibold", render: (r) => r.seat },
  ];
  const columns = all.filter((c) => has(c.key));
  return (
    <table className="w-full border-collapse text-[11px]">
      <thead>
        <tr>
          <th className={head}>No</th>
          {columns.map((c) => (
            <th key={c.key} className={head}>{c.head}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.assignment_id}>
            <td className={cell}>{i + 1}</td>
            {columns.map((c) => (
              <td key={c.key} className={`${cell} ${c.className ?? ""}`}>{c.render(r)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AttendanceTable({ rows, show }: { rows: ScheduleRow[]; show: Show }) {
  const sorted = [...rows].sort((a, b) => a.seat - b.seat);
  const all: SheetColumn[] = [
    { key: "student_code", head: "Student ID", width: "w-28", render: (r) => r.student_code },
    { key: "full_name", head: "Full name", width: "", render: (r) => r.full_name },
    { key: "batch", head: "Batch", width: "w-20", render: (r) => r.batch ?? "" },
    { key: "signature", head: "Signature", width: "w-40", render: () => null },
    { key: "note", head: "Note (Reject / Delay)", width: "w-32", render: () => null },
  ];
  const columns = all.filter((c) => show(c.key));
  return (
    <>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr>
            <th className={`${head} w-12`}>Seat</th>
            {columns.map((c) => (
              <th key={c.key} className={`${head} ${c.width}`}>{c.head}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.assignment_id} className="h-7">
              <td className={`${cell} text-center font-semibold`}>{r.seat}</td>
              {columns.map((c) => (
                <td key={c.key} className={cell}>{c.render(r)}</td>
              ))}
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
