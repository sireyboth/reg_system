"use client";

import { useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarDays, CircleX } from "@/components/icons";
import { usePublicLang } from "@/components/public";
import { Segments, STUDENT_BUTTON, STUDENT_BUTTON_OUTLINE, STUDENT_CARD, StudentBody, StudentHeader, StudentNote, StudentSheet } from "@/components/student";
import { Button, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MyCalendar } from "./api";
import { todayIso } from "./events";
import { StudentSignIn } from "@/features/student-sign-in/sign-in-form";
import { StudentChangePassword } from "./student-change-password";
import { useStudentCalendar } from "./student-calendar-store";
import { MonthView } from "./student-month-view";
import { PlanView } from "./student-plan-view";
import { comingName, dayMonth, daysBetween, daysLeftText, intakesOf, isNow, longDate, nowAndNext, ofIntake, stepName, steps, type Step } from "./student-steps";

/** /my-calendar: a student signs in once on their phone, then sees the dates of their own batch. */
export function StudentCalendarView() {
  const { t } = usePublicLang();
  const params = useSearchParams();
  const linkCode = params.get("id") ?? "";
  // Changing the password is ?password=1, not a state: the report's sign-in links to it, the phone's back button
  // closes it, and the Calendar button never opens on it (Next.js keeps the state of a page that was left).
  const changing = params.has("password");
  const openedHere = useRef(false);
  const openPassword = () => {
    openedHere.current = true;
    window.history.pushState(null, "", `?${new URLSearchParams({ ...Object.fromEntries(params), password: "1" })}`);
    window.scrollTo(0, 0);
  };
  const closePassword = () => {
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
      return;
    }
    const rest = new URLSearchParams(params);
    rest.delete("password");
    window.history.replaceState(null, "", rest.toString() ? `?${rest}` : window.location.pathname);
  };
  const { saved, state, signIn, signOut, renew, chooseIntake, retry } = useStudentCalendar();
  // The link of the check-in page names a student: on a shared phone, never show them another one's dates.
  const otherStudent = !!linkCode && !!saved && saved.code !== linkCode;

  // These two fill the whole screen, without the title bar.
  if (changing) return <StudentChangePassword code={saved?.code ?? linkCode} onChanged={renew} onClose={closePassword} />;
  if (state.status === "signed-out" || (state.status === "ready" && otherStudent)) {
    return (
      <StudentSignIn
        title={{ en: "Sign in to see your dates", km: "ចូលប្រើ ដើម្បីមើលកាលបរិច្ឆេទ" }}
        description={t("Class dates, supplementary exam registration and results.", "ថ្ងៃសិក្សា ថ្ងៃចុះឈ្មោះប្រឡងសង និងថ្ងៃប្រកាសលទ្ធផល។")}
        code={linkCode}
        onSignIn={signIn}
        onChangePassword={openPassword}
      />
    );
  }

  const body = () => {
    if (state.status === "loading") {
      return (
        <div className="space-y-4" role="status" aria-label={t("Loading", "កំពុងផ្ទុក")}>
          <Skeleton className="h-40 rounded-[28px]" />
          <Skeleton className="h-80 rounded-[24px]" />
        </div>
      );
    }
    if (state.status === "error") {
      return (
        <StudentNote icon={CircleX} title={t("The calendar did not open", "មិនអាចបើកប្រតិទិនបាន")} action={<Button className={STUDENT_BUTTON} onClick={retry}>{t("Try again", "ព្យាយាមម្តងទៀត")}</Button>}>
          {t("Please check your internet and try again.", "សូមពិនិត្យអ៊ីនធឺណិត រួចព្យាយាមម្តងទៀត។")}
        </StudentNote>
      );
    }
    const { data } = state;
    return (
      <>
        {data.default_password && (
          <button type="button" onClick={openPassword} className="mb-4 w-full rounded-[22px] bg-(--st-warn) px-4 py-3 text-left text-[15px] leading-[1.7] font-semibold text-(--st-warn-fg)">
            {t("You still use the first password. Tap here to change it.", "អ្នកកំពុងប្រើពាក្យសម្ងាត់ដើម។ ចុចទីនេះដើម្បីប្តូរ។")}
          </button>
        )}
        {data.events.length === 0 ? (
          <StudentNote icon={CalendarDays} title={t("No dates yet", "មិនទាន់មានកាលបរិច្ឆេទ")}>
            {t("The Registrar Office has not added the dates of your semester yet.", "ការិយាល័យសិក្សាមិនទាន់បានបញ្ចូលកាលបរិច្ឆេទសម្រាប់ឆមាសរបស់អ្នកទេ។")}
          </StudentNote>
        ) : (
          <Dates calendar={data} intake={saved?.intake} onIntake={chooseIntake} />
        )}
        <div className="mt-8 grid grid-cols-2 gap-3 lg:max-w-[400px]">
          <Button variant="outline" className={cn(STUDENT_BUTTON_OUTLINE, "text-base")} onClick={openPassword}>
            {t("Password", "ពាក្យសម្ងាត់")}
          </Button>
          <Button variant="outline" className={cn(STUDENT_BUTTON_OUTLINE, "text-base")} onClick={signOut}>
            {t("Sign out", "ចាកចេញ")}
          </Button>
        </div>
      </>
    );
  };

  return (
    <>
      <StudentHeader title={t("My calendar", "ប្រតិទិនសិក្សា")} />
      <StudentBody nav>{body()}</StudentBody>
    </>
  );
}

function Dates({ calendar, intake, onIntake }: { calendar: MyCalendar; intake?: number; onIntake: (intake: number) => void }) {
  const { t } = usePublicLang();
  const { events, batch, study, year_level, semester } = calendar;
  const [view, setView] = useState<"month" | "plan">("month");
  const [opened, setOpened] = useState<Step | null>(null);
  const today = todayIso();
  const intakes = intakesOf(events);
  const chosen = intakes.length > 1 ? (intakes.includes(intake ?? 0) ? intake : undefined) : (intakes[0] ?? 0);

  const picker = intakes.length > 1 && (
    <div className="mb-4">
      {chosen === undefined && <p className="mb-2 text-base leading-[1.8] font-semibold">{t("Which intake are you in? The dates are different.", "តើអ្នកចូលរៀនវគ្គទីប៉ុន្មាន? កាលបរិច្ឆេទមិនដូចគ្នាទេ។")}</p>}
      <Segments label={t("Intake", "វគ្គ")} value={chosen ?? 0} onChange={onIntake} options={intakes.map((n) => ({ value: n, label: t(`Intake ${n}`, `វគ្គទី${n}`) }))} />
    </div>
  );
  if (chosen === undefined) return picker;

  const mine = ofIntake(events, chosen);
  const list = steps(mine, calendar);
  return (
    <>
      {/* Whose dates these are, so a wrong year or batch in the record is noticed. */}
      <p className="mb-3 text-[15px] leading-[1.7] font-semibold text-fg-muted">
        {[
          t(`Batch ${batch}`, `ជំនាន់ ${batch}`),
          year_level && semester && t(`Year ${year_level} · Semester ${semester}`, `ឆ្នាំទី${year_level} · ឆមាសទី${semester}`),
          study === "weekend" ? t("Weekend", "ចុងសប្តាហ៍") : t("Weekday", "ថ្ងៃធ្វើការ"),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {picker}
      {/* A computer has room for both views, so the switch between them is for phones and tablets only. */}
      <div className="lg:grid lg:grid-cols-[400px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14">
        <NowCard list={list} today={today} onOpen={setOpened} />
        <div className="my-4 lg:hidden">
          <Segments
            label={t("View", "របៀបមើល")}
            value={view}
            onChange={setView}
            options={[
              { value: "month", label: t("Month", "ប្រចាំខែ") },
              { value: "plan", label: t("Semester plan", "ផែនការឆមាស") },
            ]}
          />
        </div>
        <div className={cn("lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block lg:self-start lg:p-6", STUDENT_CARD, "py-4", view !== "month" && "hidden")}>
          <MonthView list={list} today={today} />
        </div>
        <div className={cn("lg:col-start-1 lg:row-start-2 lg:mt-6 lg:block", STUDENT_CARD, view !== "plan" && "hidden")}>
          <PlanView events={mine} placement={calendar} today={today} onOpen={setOpened} />
        </div>
      </div>
      {opened && <StepSheet step={opened} today={today} onClose={() => setOpened(null)} />}
    </>
  );
}

/** The green card on top: what is going on now, and the next date with the days left. */
function NowCard({ list, today, onOpen }: { list: Step[]; today: string; onOpen: (step: Step) => void }) {
  const { t, lang } = usePublicLang();
  const { now, coming } = nowAndNext(list, today);
  const next = coming[0];
  return (
    <section className="self-start app-hero rounded-[28px] p-5 text-(--app-on)">
      {now && (
        <div className={cn(next && "mb-3 border-b border-(--app-line) pb-3")}>
          <p className="text-sm leading-[1.7] text-(--app-on-muted)">{t("Now", "ឥឡូវនេះ")}</p>
          <p className="text-[21px] leading-[1.6] font-bold">{stepName(now, t)}</p>
          {now.to > now.from && <p className="text-[15px] leading-[1.7]">{t(`Until ${dayMonth(now.to, "en", "long")}`, `ដល់ថ្ងៃទី ${dayMonth(now.to, lang)}`)}</p>}
        </div>
      )}
      {next && (
        <button type="button" onClick={() => onOpen(next)} className="flex w-full items-center gap-3 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-sm leading-[1.7] text-(--app-on-muted)">{t("Next", "បន្ទាប់")}</span>
            <span className={cn("block leading-[1.7] font-semibold", now ? "text-base" : "text-xl")}>{comingName(next, t)}</span>
            <span className="block text-[15px] leading-[1.7]">{dayMonth(next.from, lang, "long")}</span>
          </span>
          <span className="rounded-full bg-white/65 px-3 py-1 text-sm leading-[1.7] font-bold whitespace-nowrap">{daysLeftText(daysBetween(today, next.from), t)}</span>
        </button>
      )}
      {!now && !next && <p className="text-lg leading-[1.7] font-semibold">{t("No more dates for now", "មិនទាន់មានកាលបរិច្ឆេទបន្ទាប់ទេ")}</p>}
    </section>
  );
}

/** A tapped date: its full days of the week, how long it lasts and how far away it is. */
function StepSheet({ step, today, onClose }: { step: Step; today: string; onClose: () => void }) {
  const { t, lang } = usePublicLang();
  const length = daysBetween(step.from, step.to) + 1;
  const status = step.to < today ? t("Finished", "បានបញ្ចប់") : isNow(step, today) ? t("Now", "ឥឡូវនេះ") : daysLeftText(daysBetween(today, step.from), t);
  const rows =
    length === 1
      ? [[t("Date", "កាលបរិច្ឆេទ"), longDate(step.from, lang)]]
      : [
        [t("From", "ចាប់ពី"), longDate(step.from, lang)],
        [t("To", "ដល់"), longDate(step.to, lang)],
        [t("Length", "រយៈពេល"), t(`${length} days`, `${length} ថ្ងៃ`)],
      ];
  return (
    <StudentSheet title={stepName(step, t)} onClose={onClose}>
      <p className="mb-3 text-[15px] font-bold text-(--st-gold)">{status}</p>
      <dl className="mb-5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-h-[50px] items-center justify-between gap-3 border-t border-border py-1.5 text-base leading-[1.6]">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <Button className={STUDENT_BUTTON} onClick={onClose}>
        {t("Close", "បិទ")}
      </Button>
    </StudentSheet>
  );
}
