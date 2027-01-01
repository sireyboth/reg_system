"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Award, BookOpen, CalendarDays, ChartColumn, ChevronRight, Icon, LogOut, PenLine, RefreshCw, Send, User, type IconComponent } from "@/components/icons";
import { studentPass, useOfficeTelegram, usePublicLang, useStudentPass } from "@/components/public";
import { STUDENT_BUTTON_OUTLINE, STUDENT_NAV_SPACE, STUDENT_WIDTH, SignOutDialog, StudentHeaderTools } from "@/components/student";
import { Button, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MyCalendar } from "@/features/calendar/api";
import { todayIso } from "@/features/calendar/events";
import { useStudentCalendar } from "@/features/calendar/student-calendar-store";
import { WEEKDAYS } from "@/features/calendar/student-month-view";
import { comingName, dayMonth, daysBetween, daysLeftText, intakesOf, nowAndNext, ofIntake, stepName, steps, type Step } from "@/features/calendar/student-steps";
import { KHMER_MONTHS } from "@/features/exams/roster-sheet";
import { portalSession, publicPhotoApi } from "@/features/id-cards/api";
import { PortalSignIn } from "@/features/id-cards/portal-sign-in";
import { useRequest } from "@/hooks/use-request";
import { studentHomeApi } from "./api";
import { CalendarArt, ReportArt } from "./home-art";
import { AbsenceRules, HelpQuestions, Notices, OfficeVisit } from "./home-info";
import { Section } from "./home-section";

const DAY = 86_400_000;
/** The page that opens slides in from the right, as from the bottom bar (StudentPage). */
const FORWARD = ["nav-forward"];
const PRESS = "transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none";

/** Icon and card colour of each kind of date. Full class names on purpose: Tailwind only builds what it can read. */
const LOOK: Partial<Record<Step["kind"], { icon: IconComponent; tint: string }>> = {
  term: { icon: BookOpen, tint: "bg-(--app-mint)" },
  makeup: { icon: RefreshCw, tint: "bg-(--app-butter)" },
  admission: { icon: PenLine, tint: "bg-(--app-pink)" },
  result: { icon: Award, tint: "bg-(--app-peach)" },
};
const lookOf = (step: Step) => LOOK[step.kind] ?? { icon: CalendarDays, tint: "bg-(--app-butter)" };

/**
 * /home opens after the ID card sign-in (registrar, 2026-12-31), once per phone (student-pass.ts). It is a front door, not
 * protection: nothing on this page is private. It opens the ID card page too; the calendar and report ask for their own sign-in.
 */
export function StudentHomeView() {
  const { t } = usePublicLang();
  const pass = useStudentPass();
  if (pass) return <StudentHome />;
  if (pass === undefined) {
    return (
      <main role="status" aria-label={t("Loading", "កំពុងផ្ទុក")} className={cn(STUDENT_WIDTH, "grid gap-6 px-4 pt-20 lg:grid-cols-2 lg:px-8")}>
        <Skeleton className="h-[204px] rounded-[28px]" />
        <Skeleton className="h-[270px] rounded-3xl" />
      </main>
    );
  }
  return (
    <PortalSignIn
      title={{ en: "Registrar Office", km: "ការិយាល័យសិក្សា" }}
      description={t("Sign in with your student ID to open the student page.", "ចូលដោយប្រើអត្តលេខនិស្សិត ដើម្បីបើកទំព័រនិស្សិត។")}
      contact={false} // the registrar wants no phone number here (2026-12-31)
      onSignIn={async (student_code, password) => {
        // Not the card's sign-in: that one may be used only 3 times in 12 hours, and must never close /home.
        const { campus } = await publicPhotoApi.check({ student_code, password });
        // The ID card page opens without asking again; opening it is what counts. A card session of this student goes on.
        const saved = portalSession.load();
        portalSession.save({ student_code, password, session: saved?.student_code === student_code ? saved.session : undefined });
        window.scrollTo({ top: 0 });
        studentPass.save(campus);
      }}
    />
  );
}

/**
 * The first page for students and parents, in the style of a school app. Exam schedule and Digital Docs are left out on
 * purpose (registrar, 2026-12-29); their own links still work. To show one, add a ServiceCard.
 */
function StudentHome() {
  const { t } = usePublicLang();
  const telegram = useOfficeTelegram();
  const { saved, state, signOut } = useStudentCalendar();
  const [leaving, setLeaving] = useState(false);
  const loading = state.status === "loading";
  // Without an answer (no internet) the page still works: only the parts the office fills in are missing.
  const { data: info } = useRequest((signal) => studentHomeApi.show(signal), "student-home");
  // The page is built ahead of time, so the date is read only on the phone, once its saved sign-in is known.
  const today = loading ? null : todayIso();

  // The dates differ for each batch, so they show only on a phone where a student opened their calendar.
  let list: Step[] = [];
  if (state.status === "ready") {
    const { events } = state.data;
    const intakes = intakesOf(events);
    const intake = intakes.length > 1 ? saved?.intake : (intakes[0] ?? 0);
    if (intake !== undefined) list = steps(ofIntake(events, intake), state.data);
  }
  const { now, coming } = today ? nowAndNext(list, today) : { now: undefined, coming: [] };
  // The first coming date is the big card already.
  const later = coming.slice(1, 5);

  return (
    <>
      <header className={cn(STUDENT_WIDTH, "flex items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2 max-[359px]:gap-2 lg:px-8 lg:pt-8")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
        <img src="/logo-registrar-loader.webp" alt="" className="size-[52px] shrink-0 rounded-full bg-white object-contain p-0.5 max-[359px]:size-10 lg:size-16" />
        <div className="min-w-0">
          <h1 className="truncate text-[17px] leading-[1.6] font-bold lg:text-2xl">{t("Registrar Office", "ការិយាល័យសិក្សា")}</h1>
          <p className="truncate text-[13px] leading-[1.6] text-fg-muted lg:text-[15px]">{t("Western University", "សាកលវិទ្យាល័យវេស្ទើន")}</p>
        </div>
        <StudentHeaderTools onSignOut={() => setLeaving(true)} />
      </header>

      <main className={cn(STUDENT_WIDTH, "grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6 px-4 pt-3 lg:grid-cols-2 lg:gap-x-10 lg:gap-y-10 lg:px-8 lg:pt-8 lg:pb-14", STUDENT_NAV_SPACE)}>
        <Section title={t("My calendar", "ប្រតិទិនសិក្សា")}>
          <CalendarCard loading={loading} today={today} now={now} next={coming[0]} calendar={state.status === "ready" ? state.data : undefined} />
        </Section>

        {!!info?.notices.length && <Notices notices={info.notices} />}

        <Section title={t("Student services", "សេវាកម្មនិស្សិត")}>
          <div className="grid flex-1 grid-cols-2 grid-rows-2 gap-3">
            <ServiceCard
              href="/attendance-report"
              icon={ChartColumn}
              title={t("Attendance report", "របាយការណ៍វត្តមាន")}
              text={t("Attendance and scores by subject", "វត្តមាន និងពិន្ទុតាមមុខវិជ្ជា")}
              className="row-span-2 bg-(--app-pink)"
            >
              <ReportArt className="mx-auto mt-auto w-full max-w-[150px] pt-3 lg:max-w-[190px]" />
            </ServiceCard>
            <ServiceCard href="/id-photo" icon={User} title={t("My profile", "ប្រវត្តិរូប")} text={t("Photo, ID card, study details", "រូបថត កាត និងព័ត៌មានសិក្សា")} className="bg-(--app-butter)" />
            <ServiceCard href={telegram.url} icon={Send} title={t("Contact us", "ទំនាក់ទំនង")} text={`Telegram ${telegram.display}`} className="bg-(--app-peach)" />
          </div>
        </Section>

        <Section title={t("This week", "សប្តាហ៍នេះ")} aside={<MonthLink today={today} />}>
          <WeekStrip today={today} list={list} />
        </Section>

        {today && later.length > 0 && (
          <Section title={t("Coming dates", "កាលបរិច្ឆេទបន្ទាប់")}>
            <ol>
              {later.map((step) => (
                <TimelineRow key={step.key} step={step} today={today} />
              ))}
            </ol>
          </Section>
        )}

        {!!info?.absence_rules.length && <AbsenceRules rules={info.absence_rules} />}
        <HelpQuestions />
        {info?.office && <OfficeVisit office={info.office} className={later.length > 0 ? "lg:col-span-2" : undefined} />}

        {/* For a shared phone. The phone's link to its class check-in stays: only the office or a lecturer changes that. */}
        <Button type="button" variant="outline" className={cn(STUDENT_BUTTON_OUTLINE, "text-base lg:col-span-2 lg:mx-auto lg:max-w-[400px]")} onClick={() => setLeaving(true)}>
          <LogOut size={19} aria-hidden="true" />
          {t("Sign out", "ចាកចេញ")}
        </Button>
      </main>

      <SignOutDialog
        open={leaving}
        onClose={() => setLeaving(false)}
        onSignOut={() => {
          signOut();
          portalSession.clear();
          studentPass.clear();
          window.scrollTo({ top: 0 });
        }}
      />
    </>
  );
}

/** The big card: the student's next date and how far the classes are, or the way to their calendar. */
function CalendarCard({ loading, today, now, next, calendar }: { loading: boolean; today: string | null; now?: Step; next?: Step; calendar?: MyCalendar }) {
  const { t, lang } = usePublicLang();
  const step = next ?? now;
  const [day, ...month] = step ? dayMonth(next ? step.from : step.to, lang).split(" ") : [];

  const words = () => {
    if (loading) {
      return (
        <span role="status" aria-label={t("Loading", "កំពុងផ្ទុក")} className="block space-y-3 pt-1">
          <Skeleton className="h-7 w-28 rounded-full opacity-50" />
          <Skeleton className="h-7 w-full max-w-44 opacity-50" />
          <Skeleton className="h-5 w-24 opacity-50" />
        </span>
      );
    }
    if (!step || !today) {
      return (
        <>
          <b className="block text-[22px] leading-[1.5] text-balance lg:text-[30px]">{t("See my study dates", "មើលកាលបរិច្ឆេទសិក្សា")}</b>
          <span className="mt-1 block text-[14.5px] leading-[1.7] text-(--app-on-muted) lg:text-base">{t("Class and result dates", "ថ្ងៃចូលរៀន និងថ្ងៃប្រកាសលទ្ធផល")}</span>
        </>
      );
    }
    return (
      <>
        <span className="inline-flex items-center gap-2 rounded-full bg-white/65 px-3 py-0.5 text-[13.5px] leading-[1.8] font-semibold">
          <span aria-hidden="true" className="size-2 rounded-full bg-(--app-go)" />
          {next ? daysLeftText(daysBetween(today, next.from), t) : t("Now", "ឥឡូវនេះ")}
        </span>
        <b className="mt-1.5 block text-[21px] leading-[1.5] text-balance lg:text-[30px]">{next ? comingName(next, t) : stepName(step, t)}</b>
        <span className="block text-[14.5px] leading-[1.7] font-semibold lg:text-base">
          {next ? dayMonth(next.from, lang, "long") : t(`Until ${dayMonth(step.to, "en", "long")}`, `ដល់ថ្ងៃទី ${dayMonth(step.to, lang)}`)}
        </span>
        {/* Whose dates these are, so a wrong year or batch in the record is noticed. */}
        {calendar && (
          <span className="block text-[13px] leading-[1.7] text-(--app-on-muted) lg:text-sm">
            {[t(`Batch ${calendar.batch}`, `ជំនាន់ ${calendar.batch}`), calendar.year_level && calendar.semester && t(`Year ${calendar.year_level} · Semester ${calendar.semester}`, `ឆ្នាំទី${calendar.year_level} · ឆមាសទី${calendar.semester}`)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </>
    );
  };

  return (
    <Link href="/my-calendar" transitionTypes={FORWARD} className={cn("app-hero relative flex min-h-[204px] flex-1 flex-col justify-between gap-4 overflow-hidden rounded-[28px] p-4 pl-5 text-(--app-on) lg:min-h-[290px] lg:p-7", PRESS)}>
      <span className="flex flex-1 items-start justify-between gap-2">
        <span className="min-w-0 flex-1 pt-1">{words()}</span>
        <CalendarArt day={day} month={month.join(" ")} className="-mt-1 -mr-1 w-[38%] max-w-[150px] shrink-0 lg:max-w-[210px]" />
      </span>
      <span className="flex items-end gap-4">
        {now && today && now.to > now.from ? <Progress step={now} today={today} /> : <span className="flex-1 pb-2 text-[14.5px] leading-[1.7] font-semibold">{t("Open my calendar", "បើកប្រតិទិន")}</span>}
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-2xl bg-(--app-on) text-white">
          <ArrowRight size={22} />
        </span>
      </span>
    </Link>
  );
}

/** How many weeks of the classes (or make-up classes) are done. */
function Progress({ step, today }: { step: Step; today: string }) {
  const { t } = usePublicLang();
  const length = daysBetween(step.from, step.to) + 1;
  const done = daysBetween(step.from, today) + 1;
  const week = Math.ceil(done / 7);
  const weeks = Math.ceil(length / 7);
  return (
    <span className="min-w-0 flex-1 pb-1">
      <span className="mb-1.5 block text-[13px] leading-[1.7] font-semibold">{t(`${stepName(step, t)}: week ${week} of ${weeks}`, `${stepName(step, t)}៖ សប្តាហ៍ទី${week} នៃ ${weeks}`)}</span>
      <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-white/70">
        <span className="block h-full rounded-full bg-(--app-on)" style={{ width: `${(done / length) * 100}%` }} />
      </span>
    </span>
  );
}

function ServiceCard({ href, icon, title, text, className, children }: { href: string; icon: IconComponent; title: string; text: string; className: string; children?: ReactNode }) {
  const outside = href.startsWith("http");
  const inside = (
    <>
      <span className="mb-2.5 flex items-start justify-between">
        <span className="grid size-11 place-items-center rounded-full bg-white/75">
          <Icon icon={icon} size={21} />
        </span>
        <ArrowUpRight size={19} aria-hidden="true" className="mt-0.5 opacity-60" />
      </span>
      <span className="block text-[15.5px] leading-[1.65] font-bold lg:text-lg">{title}</span>
      <span className="block text-[13px] leading-[1.65] text-(--app-on-muted) lg:text-sm">{text}</span>
      {children}
    </>
  );
  const card = cn("flex min-w-0 flex-col rounded-3xl p-3.5 text-(--app-on) lg:p-5", PRESS, className);
  return outside ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={card}>
      {inside}
    </a>
  ) : (
    <Link href={href} transitionTypes={FORWARD} className={card}>
      {inside}
    </Link>
  );
}

/** "January 2027", the way to the whole month. */
function MonthLink({ today }: { today: string | null }) {
  const { lang } = usePublicLang();
  if (!today) return null;
  const month = lang === "km" ? `${KHMER_MONTHS[Number(today.slice(5, 7)) - 1]} ${today.slice(0, 4)}` : new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.parse(today));
  return (
    <Link href="/my-calendar" transitionTypes={FORWARD} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-border bg-surface pr-2.5 pl-4 text-sm leading-[1.7] font-semibold">
      {month}
      <ChevronRight size={16} aria-hidden="true" className="text-fg-muted" />
    </Link>
  );
}

/** Monday to Sunday with today in black; a dot marks a day when something starts, ends or happens. */
function WeekStrip({ today, list }: { today: string | null; list: Step[] }) {
  const { t, lang } = usePublicLang();
  if (!today) return <Skeleton className="h-[86px] rounded-3xl" />;
  const time = Date.parse(today);
  const column = (new Date(time).getUTCDay() + 6) % 7; // weeks start on Monday
  return (
    <ol className="grid grid-cols-7 gap-1.5 lg:gap-2.5">
      {WEEKDAYS.map(([, km], i) => {
        const date = new Date(time + (i - column) * DAY);
        const iso = date.toISOString().slice(0, 10);
        const marks = list.filter((s) => s.from === iso || s.to === iso);
        const isToday = i === column;
        return (
          <li
            key={iso}
            aria-current={isToday ? "date" : undefined}
            className={cn("flex h-[86px] flex-col items-center justify-center rounded-full border lg:h-[100px]", isToday ? "border-primary bg-primary text-primary-fg" : "border-border bg-surface")}
          >
            <span className={cn("text-xs leading-[1.8]", !isToday && "text-fg-muted")}>{lang === "km" ? km : new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(date)}</span>
            <b className="text-[17px] leading-[1.4] tabular-nums">{date.getUTCDate()}</b>
            <span className="mt-1 flex h-1.5 gap-0.5">
              {marks.map((s) => (
                <span key={s.key} className="size-1.5 rounded-full bg-(--app-mark)">
                  <span className="sr-only">{s.from === iso ? comingName(s, t) : t(`${stepName(s, t)} end`, `បញ្ចប់${stepName(s, t)}`)}</span>
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function TimelineRow({ step, today }: { step: Step; today: string }) {
  const { t, lang } = usePublicLang();
  const [day, ...month] = dayMonth(step.from, lang).split(" ");
  const { icon, tint } = lookOf(step);
  return (
    <li className="flex gap-3">
      <p className="w-14 shrink-0 text-center">
        <b className="block text-[22px] leading-[1.3] tabular-nums">{day}</b>
        <span className="block text-[13px] leading-[1.6] text-fg-muted">{month.join(" ")}</span>
      </p>
      <div className="min-w-0 flex-1 border-t border-dashed border-border-strong/50 pt-2.5 pb-3.5">
        <div className="flex items-center gap-3 rounded-[22px] border border-border bg-surface p-2 pr-4">
          <span className={cn("grid size-11 shrink-0 place-items-center rounded-full text-(--app-on)", tint)}>
            <Icon icon={icon} size={20} />
          </span>
          <div className="min-w-0">
            <p className="text-[15px] leading-[1.6] font-semibold">{comingName(step, t)}</p>
            <p className="text-[13px] leading-[1.6] text-fg-muted">{daysLeftText(daysBetween(today, step.from), t)}</p>
          </div>
        </div>
      </div>
    </li>
  );
}
