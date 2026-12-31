"use client";

import Link from "next/link";
import { CalendarDays, ChartColumn, ChevronRight, Icon, IdCard, Send, type IconComponent } from "@/components/icons";
import { OFFICE_TELEGRAM, usePublicLang } from "@/components/public";
import { STUDENT_NAV_SPACE, STUDENT_WIDTH, StudentHeaderTools } from "@/components/student";
import { cn } from "@/lib/cn";
import { todayIso } from "@/features/calendar/events";
import { useStudentCalendar } from "@/features/calendar/student-calendar-store";
import { comingName, dayMonth, daysBetween, daysLeftText, intakesOf, nowAndNext, ofIntake, steps, type Step } from "@/features/calendar/student-steps";

/** The page slides in from the right, as with the bottom bar. */
const FORWARD = ["nav-forward"];

/**
 * /home: the first page for students and parents, in the blue the registrar asked to have back (2026-12-31). Exam schedule and Digital Docs are left out on purpose
 * (registrar, 2026-12-29); their own links still work. To show one, add it to `services`.
 */
export function StudentHomeView() {
  const { t } = usePublicLang();
  const { saved, state } = useStudentCalendar();
  const today = todayIso();

  // The dates differ for each batch, so they show only on a phone where a student opened their calendar.
  let coming: Step[] = [];
  if (state.status === "ready") {
    const { events } = state.data;
    const intakes = intakesOf(events);
    const intake = intakes.length > 1 ? saved?.intake : (intakes[0] ?? 0);
    if (intake !== undefined) coming = nowAndNext(steps(ofIntake(events, intake), state.data), today).coming;
  }

  const services: { href: string; icon: IconComponent; title: string; text: string }[] = [
    { href: "/my-calendar", icon: CalendarDays, title: t("My calendar", "ប្រតិទិនសិក្សា"), text: t("Important dates of this semester", "កាលបរិច្ឆេទសំខាន់ៗក្នុងឆមាសនេះ") },
    { href: "/attendance-report", icon: ChartColumn, title: t("Attendance report", "របាយការណ៍វត្តមាន"), text: t("Attendance and scores by subject", "វត្តមាន និងពិន្ទុតាមមុខវិជ្ជា") },
    { href: "/id-photo", icon: IdCard, title: t("ID card photo", "រូបថតកាតនិស្សិត"), text: t("Upload a photo, get the card", "ដាក់រូបថត និងយកកាត") },
    { href: OFFICE_TELEGRAM.url, icon: Send, title: t("Contact us", "ទំនាក់ទំនង"), text: `Telegram ${OFFICE_TELEGRAM.display}` },
  ];

  return (
    <div data-accent="home" className="flex flex-1 flex-col bg-bg text-fg">
      <header className={cn(STUDENT_WIDTH, "flex items-center gap-3 p-4 max-[359px]:gap-2 lg:px-8 lg:py-6")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
        <img src="/logo-registrar-loader.webp" alt="" className="size-[58px] shrink-0 object-contain max-[359px]:size-10" />
        <div className="min-w-0">
          <h1 className="truncate text-lg leading-[1.6] font-bold text-(--st-title) lg:text-2xl">{t("Registrar Office", "ការិយាល័យសិក្សា")}</h1>
          <p className="truncate text-[13.5px] leading-[1.6] text-fg-muted">{t("Western University", "សាកលវិទ្យាល័យវេស្ទើន")}</p>
        </div>
        <StudentHeaderTools />
      </header>

      <main className="flex flex-1 flex-col">
        <div className={cn(STUDENT_WIDTH, "px-4 pb-6 lg:grid lg:grid-cols-[1.15fr_1fr] lg:items-stretch lg:gap-12 lg:px-8 lg:pt-4 lg:pb-14")}>
          <CalendarBlock next={coming[0]} today={today} />
          <div className="lg:flex lg:flex-col">
            <h2 className="mt-6 mb-1.5 text-xl leading-[1.7] font-bold lg:mt-0 lg:mb-3 lg:text-2xl">{t("Student services", "សេវាកម្មនិស្សិត")}</h2>
            <ul className="lg:flex lg:flex-1 lg:flex-col">
              {services.map((s) => (
                <li key={s.href} className="border-t border-border first:border-t-0 lg:flex-1">
                  <ServiceLink {...s} />
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* The band goes on under the bottom bar, to the end of the screen. */}
        <section className={cn("mt-auto border-t border-(--st-deep-line) bg-(--st-deep) text-white lg:pb-0", STUDENT_NAV_SPACE)}>
          <div className={cn(STUDENT_WIDTH, "px-4 lg:px-8")}>
            {coming.length > 0 && (
              <div className="pt-5 pb-6 lg:pt-8 lg:pb-9">
                <h2 className="mb-3 text-xl leading-[1.7] font-bold text-white">{t("Important dates", "កាលបរិច្ឆេទសំខាន់ៗ")}</h2>
                <ol className="grid grid-cols-3 gap-2.5">
                  {coming.slice(0, 3).map((s, i) => (
                    <DateColumn key={s.key} step={s} first={i === 0} />
                  ))}
                </ol>
              </div>
            )}
            <p className="border-t border-(--st-deep-line) pt-3.5 pb-4 text-center text-sm leading-[1.8] text-[#b9c4ea] first:border-t-0">
              {t("Registrar Office, Western University", "ការិយាល័យសិក្សា សាកលវិទ្យាល័យវេស្ទើន")}
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

/** The big blue block: the student's next date and the days left, or the way to their calendar. */
function CalendarBlock({ next, today }: { next?: Step; today: string }) {
  const { t, lang } = usePublicLang();
  const days = next ? daysBetween(today, next.from) : null;
  return (
    <Link href="/my-calendar" transitionTypes={FORWARD} className="relative flex min-h-[190px] flex-col justify-between overflow-hidden rounded-3xl bg-[#2347c5] p-5 text-white lg:min-h-[clamp(310px,46dvh,540px)] lg:p-8">
      {days !== null && (
        <span aria-hidden="true" className="absolute -top-3.5 right-3.5 text-[clamp(110px,40vw,176px)] leading-[1.2] font-bold lg:right-8 lg:text-[clamp(180px,25dvh,300px)] text-[#4a6be0]">
          {days}
        </span>
      )}
      <span className="relative self-start rounded-[14px] bg-[#f3c52b] px-3 py-0.5 text-[15px] leading-[1.7] font-bold text-[#1a2c66]">{t("My calendar", "ប្រតិទិនសិក្សា")}</span>
      <span className="relative">
        <b className="block text-[25px] leading-[1.55] lg:text-[34px]">{next ? comingName(next, t) : t("See my study dates", "មើលកាលបរិច្ឆេទសិក្សា")}</b>
        <span className="flex items-center gap-2 text-base leading-[1.7] lg:text-lg">
          {next && days !== null ? `${dayMonth(next.from, lang, "long")} · ${daysLeftText(days, t)}` : t("Class and result dates", "ថ្ងៃចូលរៀន និងថ្ងៃប្រកាសលទ្ធផល")}
          <ChevronRight size={18} aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}

function ServiceLink({ href, icon, title, text }: { href: string; icon: IconComponent; title: string; text: string }) {
  const inside = (
    <>
      <span className="grid size-[46px] shrink-0 place-items-center rounded-full border-[1.5px] border-(--st-ring) text-(--st-icon)">
        <Icon icon={icon} size={23} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16.5px] leading-[1.7] font-semibold">{title}</span>
        <span className="block text-sm leading-[1.6] text-fg-muted">{text}</span>
      </span>
      <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-fg-muted" />
    </>
  );
  const row = "flex min-h-[70px] items-center gap-4 py-2 lg:h-full lg:min-h-[88px] lg:rounded-2xl lg:px-3 lg:hover:bg-surface-muted";
  return href.startsWith("http") ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={row}>
      {inside}
    </a>
  ) : (
    <Link href={href} transitionTypes={FORWARD} className={row}>
      {inside}
    </Link>
  );
}

function DateColumn({ step, first }: { step: Step; first: boolean }) {
  const { t, lang } = usePublicLang();
  const [day, ...month] = dayMonth(step.from, lang).split(" ");
  return (
    <li className={first ? undefined : "border-l border-[#3a4a85] pl-3 lg:pl-8"}>
      <p className={`text-4xl leading-[1.2] font-bold lg:text-5xl ${first ? "text-[#f3c52b]" : ""}`}>{day}</p>
      <p className="text-sm leading-[1.7] text-[#b9c4ea]">{month.join(" ")}</p>
      <p className="mt-1 text-sm leading-[1.75] font-semibold hyphens-auto lg:text-base">{comingName(step, t)}</p>
    </li>
  );
}
