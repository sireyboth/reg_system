"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  Building,
  CalendarDays,
  CircleExclamationPoint,
  Clock,
  FileText,
  GraduationCap,
  IdCard,
  Icon,
  MapPin,
  Sun,
  Timer,
  User,
  type IconComponent,
} from "@/components/icons";
import { usePublicLang, type PublicLang } from "@/components/public";
import { getInitials } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { StudentExam, StudentExamPeriod, StudentExamSchedule as Schedule } from "./api";

/*
 * One student's exam timetable, styled like a phone app, in Khmer or English (usePublicLang). Display
 * only (no data fetching), so the public page, a staff screen or a print can all reuse it:
 *   <StudentPass schedule={s} />                         who + summary (coloured header card)
 *   <StudentExamSchedule schedule={s} />                  day tabs + exam cards (room, building, seat)
 *   <ExamDayTips />                                       what to bring / when to arrive
 *
 * Type scale (students read this on a phone, often in a hurry). Keep to these four steps:
 *   label   text-sm  font-medium  text-fg-muted   sentence case, never tiny uppercase
 *   body    text-base
 *   key     text-lg / text-xl font-bold           subject, date, time
 *   number  text-2xl / text-3xl font-extrabold    room and seat, readable at arm's length
 */

const parse = (date: string) => new Date(`${date}T00:00:00`);
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/*
 * Khmer day and month names are written out here: many phones' browsers have no Khmer date data and
 * would fall back to English ("ថ្ងៃSaturday"). Numbers stay 0–9, as on the printed papers.
 */
const KM_DAYS = ["អាទិត្យ", "ច័ន្ទ", "អង្គារ", "ពុធ", "ព្រហស្បតិ៍", "សុក្រ", "សៅរ៍"];
const KM_MONTHS = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];

const EN = {
  weekdayShort: new Intl.DateTimeFormat("en-GB", { weekday: "short" }),
  weekdayLong: new Intl.DateTimeFormat("en-GB", { weekday: "long" }),
  full: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }),
  short: new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" }),
  dayMonth: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }),
  dayMonthYear: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }),
};

/** Date and time wording for one language. Khmer uses Khmer month / day names and ព្រឹក / រសៀល / ល្ងាច. */
function examDates(lang: PublicLang) {
  const km = lang === "km";
  const kmDay = (d: Date) => KM_DAYS[d.getDay()];
  const kmDayMonth = (d: Date) => `${d.getDate()} ${KM_MONTHS[d.getMonth()]}`;
  const kmFull = (d: Date) => `${kmDayMonth(d)} ${d.getFullYear()}`;

  const weekday = (d: Date) => (km ? kmDay(d) : EN.weekdayShort.format(d));
  const dayName = (d: Date) => (km ? `ថ្ងៃ${kmDay(d)}` : EN.weekdayLong.format(d));
  const full = (d: Date) => (km ? kmFull(d) : EN.full.format(d));
  const dayMonth = (d: Date) => (km ? kmDayMonth(d) : EN.dayMonth.format(d));
  const dayMonthYear = (d: Date) => (km ? kmFull(d) : EN.dayMonthYear.format(d));

  return {
    /** "Sat" / "សៅរ៍" */
    weekday: (date: string) => weekday(parse(date)),
    /** "Saturday" / "ថ្ងៃសៅរ៍" */
    dayName: (date: string) => dayName(parse(date)),
    /** "19 December 2026" / "19 ធ្នូ 2026" */
    full: (date: string) => full(parse(date)),
    /** "Saturday, 19 December 2026" / "ថ្ងៃសៅរ៍ 19 ធ្នូ 2026" */
    long: (date: string) => `${dayName(parse(date))}${km ? " " : ", "}${full(parse(date))}`,
    /** "Sat 19 Dec" / "សៅរ៍ 19 ធ្នូ" */
    short: (date: string) => (km ? `${kmDay(parse(date))} ${kmDayMonth(parse(date))}` : EN.short.format(parse(date))),
    /** "15 Dec – 19 Dec 2026" / "15 ធ្នូ – 19 ធ្នូ 2026" */
    range: (start: string, end: string) =>
      start === end ? dayMonthYear(parse(start)) : `${dayMonth(parse(start))} – ${dayMonthYear(parse(end))}`,
    /** "1:30 PM" / "1:30 រសៀល" (12-hour clock is what most students read without thinking). */
    clock: (time: string) => {
      const h = Number(time.slice(0, 2));
      const hm = `${h % 12 || 12}:${time.slice(3, 5)}`;
      if (!km) return `${hm} ${h < 12 ? "AM" : "PM"}`;
      return `${hm} ${h < 12 ? "ព្រឹក" : h < 17 ? "រសៀល" : "ល្ងាច"}`;
    },
    /** "Morning" / "ព្រឹក" … */
    dayPart: (time: string) => {
      const h = Number(time.slice(0, 2));
      if (h < 12) return km ? "ពេលព្រឹក" : "Morning";
      if (h < 17) return km ? "ពេលរសៀល" : "Afternoon";
      return km ? "ពេលល្ងាច" : "Evening";
    },
    /** "90 min" / "90 នាទី" */
    duration: (start: string, end: string) => `${minutes(end) - minutes(start)} ${km ? "នាទី" : "min"}`,
  };
}

/** Date / time wording in the student's chosen language. */
export function useExamDates() {
  const { lang } = usePublicLang();
  return useMemo(() => examDates(lang), [lang]);
}

/** Subject name in the chosen language first, the other language underneath (when both exist). */
function subjectNames(subject: StudentExam["subject"], km: boolean): [string, string | null] {
  const main = (km ? subject.name_kh : subject.name_en) ?? subject.name_en ?? subject.name_kh ?? "—";
  const other = km ? subject.name_en : subject.name_kh;
  return [main, other && other !== main ? other : null];
}

/* ---------------------------------------------------------------------------------------------- */
/* Pass: coloured header card, like the account card at the top of a banking app.                  */
/* ---------------------------------------------------------------------------------------------- */

export function StudentPass({ schedule }: { schedule: Schedule }) {
  const { t } = usePublicLang();
  const dates = useExamDates();
  const exams = schedule.periods.flatMap((p) => p.exams);
  const days = new Set(exams.map((e) => e.date)).size;
  const first = exams[0];

  return (
    <section aria-label={t("Student", "និស្សិត")} className="public-pass exam-active exam-rise relative isolate overflow-hidden rounded-[28px] p-5">
      <KbachMark className="-top-20 -right-16 size-64 rotate-12 opacity-25" />
      {/* gold hairline across the top edge */}
      <span aria-hidden="true" className="public-gold-line absolute inset-x-8 top-0 opacity-80 print:hidden" />

      <div className="relative flex items-center gap-4">
        <span className="public-gold grid size-14 shrink-0 place-items-center rounded-full bg-white/6 text-lg font-semibold tracking-wide ring-1 ring-(--wu-gold-bright)/50">
          {getInitials(schedule.full_name)}
        </span>
        <div className="min-w-0">
          <p className="public-gold text-sm font-medium">{t("My exam schedule", "កាលវិភាគប្រឡងរបស់ខ្ញុំ")}</p>
          <p className="truncate text-xl leading-tight font-bold">{schedule.full_name}</p>
        </div>
      </div>

      <div className="relative mt-4 flex flex-wrap gap-2">
        <PassTag icon={IdCard}>
          {t("ID", "អត្តលេខ")} {schedule.student_code}
        </PassTag>
        {schedule.major && <PassTag icon={BookOpen}>{schedule.major}</PassTag>}
        {schedule.batch && (
          <PassTag icon={GraduationCap}>
            {t("Batch", "ជំនាន់")} {schedule.batch}
          </PassTag>
        )}
      </div>

      <dl className="relative mt-5 grid grid-cols-3 gap-2">
        <PassStat label={t(exams.length === 1 ? "Exam" : "Exams", "មុខវិជ្ជាប្រឡង")} value={exams.length} />
        <PassStat label={t(days === 1 ? "Exam day" : "Exam days", "ថ្ងៃប្រឡង")} value={days} />
        <PassStat
          label={t("First exam", "ប្រឡងដំបូង")}
          small
          value={
            first ? (
              <>
                {dates.short(first.date)}
                <span className="block text-sm font-medium opacity-85">{dates.clock(first.start_time)}</span>
              </>
            ) : (
              "—"
            )
          }
        />
      </dl>
    </section>
  );
}

const KBACH_MASK = {
  maskImage: "url(/roumdolkbach.png)",
  WebkitMaskImage: "url(/roumdolkbach.png)",
  maskSize: "contain",
  WebkitMaskSize: "contain",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskPosition: "center",
  WebkitMaskPosition: "center",
} as const;

/**
 * Khmer kbach flower (public/roumdolkbach.png) as a faint gold engraving. The PNG is a transparent
 * line drawing, used as a mask so it takes the gold instead of its own gray. Give it position, size,
 * rotation and opacity; the card needs `relative isolate overflow-hidden` (the mark sits at -z-10,
 * behind the card's text but above its background). Each card puts it somewhere different.
 */
function KbachMark({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={cn("pointer-events-none absolute -z-10 bg-(--wu-gold-bright) print:hidden", className)} style={KBACH_MASK} />
  );
}

function PassTag({ icon, children }: { icon: IconComponent; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-3 py-1 text-sm font-medium tabular-nums text-white/90 ring-1 ring-white/12">
      <Icon icon={icon} size={14} /> {children}
    </span>
  );
}

function PassStat({ label, value, small }: { label: string; value: React.ReactNode; small?: boolean }) {
  return (
    <div className="flex flex-col-reverse justify-end rounded-2xl bg-white/5 px-2 py-3 text-center ring-1 ring-white/10">
      <dt className="mt-1 text-sm text-white/65">{label}</dt>
      <dd className={small ? "text-base leading-snug font-bold tabular-nums" : "text-3xl leading-tight font-bold tabular-nums"}>{value}</dd>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- */
/* Schedule: per period, day tabs (when there is more than one day) and the exam cards.            */
/* ---------------------------------------------------------------------------------------------- */

/**
 * Exam cards for every period. `showPeriodHeading` adds the period name above each one
 * (turn it off when the page header already names the period).
 */
export function StudentExamSchedule({ schedule, showPeriodHeading = true }: { schedule: Schedule; showPeriodHeading?: boolean }) {
  return (
    <div className="space-y-8">
      {schedule.periods.map((period) => (
        <PeriodSchedule key={period.id} period={period} showHeading={showPeriodHeading} />
      ))}
    </div>
  );
}

function PeriodSchedule({ period, showHeading }: { period: StudentExamPeriod; showHeading: boolean }) {
  const { t } = usePublicLang();
  const dates = useExamDates();
  const byDay = groupByDate(period.exams);
  // null = all days. A filter, not a scroll: on a phone, one day at a time is easier to read.
  const [day, setDay] = useState<string | null>(null);

  return (
    <section aria-label={period.title} className="space-y-4">
      {showHeading && (
        <div className="exam-rise px-1">
          <h2 className="text-lg font-bold">{period.title}</h2>
          <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-fg-muted">
            {period.term_title && <span>{period.term_title}</span>}
            <span>{dates.range(period.start_date, period.end_date)}</span>
            {period.campus && <span>{period.campus}</span>}
          </p>
        </div>
      )}

      {byDay.length === 0 && period.unscheduled.length === 0 && (
        <p className="public-card px-5 py-6 text-center text-base text-fg-muted">
          {t("You have no exam in this period.", "អ្នកមិនមានការប្រឡងក្នុងវគ្គនេះទេ។")}
        </p>
      )}

      {byDay.length > 1 && <DayTabs days={byDay} value={day} onChange={setDay} />}

      <div className="space-y-6">
        {byDay.map(([date, exams], dayIndex) => (
          <section
            key={date}
            aria-label={dates.long(date)}
            // Hidden days still print: the printout is always the whole timetable.
            className={cn("exam-rise space-y-3", day && day !== date && "hidden print:block")}
            style={{ animationDelay: `${dayIndex * 60}ms` }}
          >
            <DayHeading date={date} index={dayIndex} total={byDay.length} count={exams.length} />
            {/* Two cards across on a wide screen when the day has several exams; one exam keeps the full
                width (the ticket then lays out side by side, see ExamTicket). */}
            <ul className={cn("space-y-3", exams.length > 1 && "xl:grid xl:grid-cols-2 xl:gap-3 xl:space-y-0")}>
              {exams.map((exam, i) => (
                <ExamTicket key={`${exam.start_time}-${i}`} exam={exam} />
              ))}
            </ul>
          </section>
        ))}
      </div>

      {period.unscheduled.length > 0 && <Unscheduled items={period.unscheduled} />}
    </section>
  );
}

/** "2 exams" / "2 មុខវិជ្ជា" */
function useExamCount() {
  const { t } = usePublicLang();
  return (n: number) => `${n} ${t(n === 1 ? "exam" : "exams", "មុខវិជ្ជា")}`;
}

/** Horizontal date tabs, like a calendar app's week strip. */
function DayTabs({ days, value, onChange }: { days: [string, StudentExam[]][]; value: string | null; onChange: (v: string | null) => void }) {
  const { t } = usePublicLang();
  const dates = useExamDates();
  const examCount = useExamCount();
  return (
    <div role="tablist" aria-label={t("Exam days", "ថ្ងៃប្រឡង")} className="public-tabs -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 print:hidden">
      <DayTab active={value === null} onClick={() => onChange(null)}>
        <span className="text-sm font-medium opacity-85">{t("All", "ទាំងអស់")}</span>
        <span className="text-xl leading-tight font-bold">{days.length}</span>
        <span className="text-sm opacity-85">{t("days", "ថ្ងៃ")}</span>
      </DayTab>
      {days.map(([date, exams]) => (
        <DayTab key={date} active={value === date} onClick={() => onChange(date)} label={dates.long(date)}>
          <span className="text-sm font-medium opacity-85">{dates.weekday(date)}</span>
          <span className="text-xl leading-tight font-bold tabular-nums">{parse(date).getDate()}</span>
          <span className="text-sm opacity-85">{examCount(exams.length)}</span>
        </DayTab>
      ))}
    </div>
  );
}

function DayTab({ active, onClick, label, children }: { active: boolean; onClick: () => void; label?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex min-w-18 shrink-0 flex-col items-center rounded-2xl px-3 py-2 transition-colors",
        active ? "exam-active" : "bg-surface text-fg ring-1 ring-border active:bg-surface-muted",
      )}
    >
      {children}
    </button>
  );
}

function DayHeading({ date, index, total, count }: { date: string; index: number; total: number; count: number }) {
  const { t } = usePublicLang();
  const dates = useExamDates();
  const examCount = useExamCount();
  return (
    <div className="flex items-center gap-3 px-1">
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-fg">
        <Icon icon={CalendarDays} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-lg leading-snug font-bold">{dates.dayName(date)}</p>
        <p className="text-sm text-fg-muted">{dates.full(date)}</p>
      </div>
      <span className="shrink-0 rounded-full bg-surface px-3 py-1 text-sm font-medium text-fg-muted ring-1 ring-border">
        {total > 1 ? `${t("Day", "ថ្ងៃទី")} ${index + 1}/${total} · ` : ""}
        {examCount(count)}
      </span>
    </div>
  );
}

/** One exam card: time and subject on top, then room / building / seat as three tiles. */
export function ExamTicket({ exam }: { exam: StudentExam }) {
  const { t, km } = usePublicLang();
  const dates = useExamDates();
  const [name, otherName] = subjectNames(exam.subject, km);
  const morning = Number(exam.start_time.slice(0, 2)) < 12;

  return (
    // @container: a wide ticket (one exam on a computer) puts time and subject on the left and the
    // room / building / seat tiles on the right; a narrow one (phone, two across) stacks them.
    <li className="public-ticket @container isolate overflow-hidden rounded-3xl p-4 @xl:p-6">
      {/* The flower sits behind the time and subject: on the right edge when stacked, in the middle
          (between text and tiles) when side by side. */}
      <KbachMark className="top-1/2 -right-24 size-52 -translate-y-1/2 -rotate-12 opacity-20 @xl:right-[42%] @xl:size-64" />
      <div className="@xl:flex @xl:items-center @xl:gap-8">
        <div className="min-w-0 @xl:flex-1">
          <p className="flex items-center gap-2 text-xl font-bold tabular-nums @xl:text-2xl">
            <Icon icon={Clock} size={20} className="text-primary" />
            {dates.clock(exam.start_time)} – {dates.clock(exam.end_time)}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-fg-muted">
            <Icon icon={morning ? Sun : Timer} size={15} />
            {dates.dayPart(exam.start_time)} · {dates.duration(exam.start_time, exam.end_time)}
          </p>

          <p className="mt-3 text-lg leading-snug font-bold @xl:text-xl">{name}</p>
          {otherName && <p className="mt-0.5 text-base text-fg-muted">{otherName}</p>}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 @xl:mt-0 @xl:w-80 @xl:shrink-0">
        <Tile icon={MapPin} label={t("Room", "បន្ទប់")} value={exam.room} />
        <Tile icon={Building} label={t("Building", "អគារ")} value={exam.building ?? "—"} />
        <div className="public-seat flex flex-col items-center justify-center rounded-2xl px-2 py-3 text-center">
          <span className="text-sm font-medium text-white/70">{t("Seat no.", "លេខតុ")}</span>
          <span className="public-gold text-3xl leading-tight font-extrabold tabular-nums">{exam.seat_no}</span>
        </div>
        </div>
      </div>
    </li>
  );
}

function Tile({ icon, label, value }: { icon: IconComponent; label: string; value: string }) {
  return (
    <div className="public-tile flex min-w-0 flex-col items-center justify-center px-2 py-3 text-center">
      <span className="inline-flex items-center gap-1 text-sm font-medium text-fg-muted">
        <Icon icon={icon} size={14} /> {label}
      </span>
      <span className={cn("w-full leading-tight font-extrabold tabular-nums wrap-break-word", value.length > 6 ? "mt-1 text-base" : "text-3xl")}>
        {value}
      </span>
    </div>
  );
}

function Unscheduled({ items }: { items: StudentExamPeriod["unscheduled"] }) {
  const { t, km } = usePublicLang();
  const n = items.length;
  return (
    <section
      aria-label={t("Subjects without a seat", "មុខវិជ្ជាមិនទាន់មានលេខតុ")}
      className="exam-rise overflow-hidden rounded-3xl border border-warning/40 bg-warning-soft"
    >
      <div className="flex items-start gap-3 px-5 pt-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-warning text-white">
          <Icon icon={CircleExclamationPoint} size={20} />
        </span>
        <div>
          <p className="text-base font-bold text-warning-soft-fg">
            {t(`${n} ${n === 1 ? "subject is" : "subjects are"} not scheduled yet`, `មុខវិជ្ជា ${n} មិនទាន់មានកាលវិភាគនៅឡើយ`)}
          </p>
          <p className="text-sm text-warning-soft-fg/80">
            {t(`Please contact the registration office about ${n === 1 ? "it" : "them"}.`, "សូមទាក់ទងការិយាល័យចុះឈ្មោះ។")}
          </p>
        </div>
      </div>
      <ul className="m-4 mt-3 divide-y divide-border overflow-hidden rounded-2xl bg-surface">
        {items.map((u, i) => (
          <li key={i} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-base">
            <span className="min-w-0 font-medium">{subjectNames(u.subject, km)[0]}</span>
            {u.reason === "unpaid" ? (
              <span className="shrink-0 rounded-full bg-danger-soft px-3 py-0.5 text-sm font-semibold text-danger-soft-fg">
                {t("Not paid yet", "មិនទាន់បង់ប្រាក់")}
              </span>
            ) : (
              <span className="shrink-0 rounded-full bg-warning-soft px-3 py-0.5 text-sm font-semibold text-warning-soft-fg">
                {t("Seat not given yet", "មិនទាន់មានលេខតុ")}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Before your exam": a grouped list, like a phone's settings screen. */
export function ExamDayTips() {
  const { t } = usePublicLang();
  const tips: { icon: IconComponent; title: string; text: string }[] = [
    {
      icon: Clock,
      title: t("Arrive 15 minutes early", "មកដល់មុនម៉ោង 15 នាទី"),
      text: t("Doors close when the exam starts.", "ទ្វារបិទនៅពេលការប្រឡងចាប់ផ្តើម។"),
    },
    {
      icon: FileText,
      title: t("Bring your resit exam fee receipt", "យកវិក័យប័ត្របង់លុយប្រឡងសងមកជាមួយ"),
      text: t("You will be asked to show it at the door before entering the exam.", "និស្សិតត្រូវបានស្នើឱ្យបង្ហាញវិក័យបត្រនៅមាត់ទ្វារមុនចូលការប្រឡង។"),
    },
    {
      icon: MapPin,
      title: t("Take Your Assigned Seat", "សូមអង្គុយតាមលេខតុដែលបានកំណត់ជូន"),
      text: t(
        "Please locate your assigned examination room and sit at your designated desk number.",
        "សូមស្វែងរកបន្ទប់ប្រឡងរបស់និស្សិត រួចអង្គុយតាមលេខតុដែលប្រព័ន្ធបានផ្ដល់ជូនឱ្យបានត្រឹមត្រូវ។",
      ),
    },
    {
      icon: User,
      title: t("Observe the University Dress Code", "សូមពាក់ឯកសណ្ឋាននិស្សិតឱ្យបានត្រឹមត្រូវ"),
      text: t(
        "Students are required to wear the official university uniform (White or Blue).",
        "និស្សិតតម្រូវឱ្យស្លៀកពាក់ឯកសណ្ឋានផ្លូវការរបស់សាកលវិទ្យាល័យ (ពណ៌ស ឬពណ៌ខៀវ)។",
      ),
    },
  ];
  return (
    <section aria-label={t("Before your exam", "មុនពេលប្រឡង")} className="exam-rise print:hidden">
      <h2 className="mb-2 px-1 text-lg font-bold">{t("Before your exam", "មុនពេលប្រឡង")}</h2>
      <div className="public-card relative isolate overflow-hidden">
        {/* A quarter of the flower peeking from the bottom-right corner. */}
        <KbachMark className="-right-20 -bottom-20 size-60 rotate-45 opacity-20" />
        <ul className="divide-y divide-border">
          {tips.map((tip) => (
            <li key={tip.title} className="flex min-h-16 items-center gap-3 px-4 py-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
                <Icon icon={tip.icon} size={18} />
              </span>
              <div className="min-w-0">
                <p className="text-base font-semibold">{tip.title}</p>
                <p className="text-sm text-fg-muted">{tip.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** [date, exams][] in date order; exams arrive already sorted by date and time. */
function groupByDate(exams: StudentExam[]): [string, StudentExam[]][] {
  const map = new Map<string, StudentExam[]>();
  for (const e of exams) map.set(e.date, [...(map.get(e.date) ?? []), e]);
  return [...map.entries()];
}
