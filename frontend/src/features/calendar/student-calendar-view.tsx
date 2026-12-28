"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarDays, Check, Lock, User, X } from "@/components/icons";
import { firstErrorMessage, GLASS_CARD, GLASS_INPUT, KbachBackdrop, LOGIN_BUTTON, PublicBottomBar, PublicPageHeader, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Input, Modal, PasswordInput } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { cn } from "@/lib/cn";
import { calendarApi, type AcademicEvent, type MyCalendar } from "./api";
import { dateText, daysBetween, KINDS, todayIso } from "./events";

/** One step of the journey: a single date, or a start and its end. */
type Step = { key: string; kind: AcademicEvent["kind"]; sitting: number; from: string; to: string };

function steps(events: AcademicEvent[]): Step[] {
  const found = new Map<string, Step>();
  for (const e of events) {
    // A start and its end share a key; single dates each get their own.
    const key = e.phase ? `${e.kind}-${e.sitting}` : `${e.kind}-${e.sitting}-${e.date}`;
    const step = found.get(key);
    if (!step) found.set(key, { key, kind: e.kind, sitting: e.sitting, from: e.date, to: e.date });
    else {
      if (e.date < step.from) step.from = e.date;
      if (e.date > step.to) step.to = e.date;
    }
  }
  return [...found.values()].sort((a, b) => a.from.localeCompare(b.from));
}

const KHMER_WEEKDAYS = ["អាទិត្យ", "ច័ន្ទ", "អង្គារ", "ពុធ", "ព្រហស្បតិ៍", "សុក្រ", "សៅរ៍"];

/** S1 and S2 of the registrar's sheet are the supplementary exams. */
function stepName({ kind, sitting }: Step, t: (en: string, km: string) => string) {
  if (kind === "admission") return t(`Admission, supplementary exam ${sitting}`, `ចុះឈ្មោះប្រឡងសង លើកទី${sitting}`);
  if (kind === "result") return sitting ? t(`Result, supplementary exam ${sitting}`, `លទ្ធផលប្រឡងសង លើកទី${sitting}`) : t("Result announcement", "ប្រកាសលទ្ធផល");
  return t(KINDS[kind].en, KINDS[kind].km);
}

const semesterOf = (e: AcademicEvent) => `${e.year_level}-${e.semester}`;

/** Public page: a student signs in with ID and password and sees their batch's semester, done, now and next. */
export function StudentCalendarView() {
  const { t } = usePublicLang();
  const id = useSearchParams().get("id") ?? "";
  const [mine, setMine] = useState<{ code: string; data: MyCalendar } | null>(null);
  const [changing, setChanging] = useState(false);
  const result = mine?.data;
  const header = (
    <PublicPageHeader
      icon={CalendarDays}
      title={t("Academic calendar", "ប្រតិទិនសិក្សា")}
      eyebrow={result ? `${result.batch} · ${result.study === "weekend" ? t("Weekend", "ចុងសប្តាហ៍") : t("Weekday", "ថ្ងៃធ្វើការ")}` : undefined}
      description={result ? undefined : t("Sign in to see your class, admission and result dates.", "ចូលប្រើ ដើម្បីមើលថ្ងៃសិក្សា ថ្ងៃចុះឈ្មោះ និងថ្ងៃប្រកាសលទ្ធផល។")}
    />
  );

  if (!mine || !result) {
    return (
      <>
        <KbachBackdrop />
        {header}
        {changing ? (
          <ChangePassword code={id} onClose={() => setChanging(false)} />
        ) : (
          <SignIn code={id} onSignedIn={(code, data) => setMine({ code, data })} onChangePassword={() => setChanging(true)} />
        )}
      </>
    );
  }

  return (
    <>
      <KbachBackdrop />
      {header}
      {result.default_password && !changing && (
        <button type="button" onClick={() => setChanging(true)} className="mb-4 w-full rounded-2xl bg-warning-soft px-4 py-3 text-left text-sm font-semibold text-warning-soft-fg">
          {t("You still use the default password. Tap here to change it.", "អ្នកកំពុងប្រើពាក្យសម្ងាត់ដើម។ ចុចទីនេះដើម្បីប្តូរ។")}
        </button>
      )}
      {changing ? (
        <ChangePassword code={mine.code} onClose={() => setChanging(false)} onChanged={() => setMine({ code: mine.code, data: { ...result, default_password: false } })} />
      ) : result.events.length === 0 ? (
        <PublicStatus icon={CalendarDays} title={t("No dates yet", "មិនទាន់មានកាលបរិច្ឆេទ")} description={t("The Registrar's Office has not added your batch's calendar.", "ការិយាល័យសិក្សាមិនទាន់បានបញ្ចូលប្រតិទិនជំនាន់របស់អ្នកទេ។")} />
      ) : (
        <Journey events={result.events} />
      )}
      <PublicBottomBar>
        <Button variant="outline" size="lg" leftIcon={Lock} className="h-12 flex-1 rounded-2xl text-base font-semibold" onClick={() => setChanging(true)}>
          {t("Password", "ពាក្យសម្ងាត់")}
        </Button>
        <Button variant="outline" size="lg" leftIcon={X} className="h-12 flex-1 rounded-2xl text-base font-semibold" onClick={() => { setMine(null); setChanging(false); }}>
          {t("Sign out", "ចាកចេញ")}
        </Button>
      </PublicBottomBar>
    </>
  );
}

function SignIn({ code: initial, onSignedIn, onChangePassword }: { code: string; onSignedIn: (code: string, data: MyCalendar) => void; onChangePassword: () => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState(initial);
  const [password, setPassword] = useState("");
  const signIn = useAsyncAction(() => calendarApi.mine(code.trim(), password), { onSuccess: (data) => onSignedIn(code.trim(), data) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void signIn.run();
  };

  return (
    <form onSubmit={submit} className={cn(GLASS_CARD, "space-y-4")} noValidate>
      <Input id="cal-code" label={t("Student ID", "អត្តលេខនិស្សិត")} leftIcon={User} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="username" className={GLASS_INPUT} />
      <PasswordInput id="cal-password" label={t("Password", "ពាក្យសម្ងាត់")} leftIcon={Lock} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={GLASS_INPUT} />
      {!!signIn.error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">{firstErrorMessage(signIn.error, t)}</p>}
      <Button type="submit" size="lg" fullWidth loading={signIn.pending} loadingText={t("Signing in…", "កំពុងចូល…")} disabled={!code.trim() || !password} className={LOGIN_BUTTON}>
        {t("Sign in", "ចូល")}
      </Button>
      <button type="button" onClick={onChangePassword} className="min-h-11 w-full text-center text-sm font-semibold underline underline-offset-4">
        {t("Change my password", "ប្តូរពាក្យសម្ងាត់")}
      </button>
    </form>
  );
}

function ChangePassword({ code: initial, onClose, onChanged }: { code: string; onClose: () => void; onChanged?: () => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState(initial);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  const change = useAsyncAction(() => calendarApi.changePassword(code.trim(), current, next), {
    onSuccess: () => {
      setDone(true);
      onChanged?.();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void change.run();
  };

  if (done) {
    return (
      <PublicStatus
        icon={Check}
        title={t("Password changed", "បានប្តូរពាក្យសម្ងាត់")}
        description={t("Use the new one for the calendar, attendance and Digital Docs.", "សូមប្រើពាក្យសម្ងាត់ថ្មីសម្រាប់ប្រតិទិន វត្តមាន និង Digital Docs។")}
        action={<Button variant="outline" onClick={onClose}>{t("Continue", "បន្ត")}</Button>}
      />
    );
  }

  return (
    <form onSubmit={submit} className={cn(GLASS_CARD, "space-y-4")} noValidate>
      <Input id="pw-code" label={t("Student ID", "អត្តលេខនិស្សិត")} leftIcon={User} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="username" className={GLASS_INPUT} />
      <PasswordInput id="pw-current" label={t("Current password", "ពាក្យសម្ងាត់បច្ចុប្បន្ន")} leftIcon={Lock} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" className={GLASS_INPUT} />
      <PasswordInput id="pw-new" label={t("New password (6 characters or more)", "ពាក្យសម្ងាត់ថ្មី (យ៉ាងតិច ៦ តួ)")} leftIcon={Lock} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" className={GLASS_INPUT} />
      {!!change.error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">{firstErrorMessage(change.error, t)}</p>}
      <Button type="submit" size="lg" fullWidth loading={change.pending} disabled={!code.trim() || !current || !next} className={LOGIN_BUTTON}>
        {t("Change password", "ប្តូរពាក្យសម្ងាត់")}
      </Button>
      <button type="button" onClick={onClose} className="min-h-11 w-full text-center text-sm font-semibold underline underline-offset-4">
        {t("Back", "ត្រឡប់ក្រោយ")}
      </button>
    </form>
  );
}

function Journey({ events }: { events: AcademicEvent[] }) {
  const { t, lang } = usePublicLang();
  const today = todayIso();
  const semesters = [...new Set([...events].sort((a, b) => a.year_level - b.year_level || a.semester - b.semester).map(semesterOf))];
  // Opens on the latest semester that has started; before the first one, on the first.
  const started = semesters.filter((s) => events.some((e) => semesterOf(e) === s && e.date <= today));
  const [chosen, setChosen] = useState(started.at(-1) ?? semesters[0]);
  const inSemester = events.filter((e) => semesterOf(e) === chosen);
  const intakes = [...new Set(inSemester.map((e) => e.intake).filter(Boolean))].sort();
  const [intake, setIntake] = useState(intakes[0] ?? 0);
  const shownIntake = intakes.includes(intake) ? intake : (intakes[0] ?? 0);
  const [opened, setOpened] = useState<Step | null>(null); // the step shown large
  const list = steps(inSemester.filter((e) => !e.intake || e.intake === shownIntake));
  // The first class day of the semester after the chosen one.
  const following = events.find((e) => e.kind === "term" && e.phase === "start" && (!e.intake || e.intake === shownIntake) && semesters.indexOf(semesterOf(e)) > semesters.indexOf(chosen));
  const next = list.find((s) => s.from > today);
  const shortDate = (iso: string) => dateText(iso, lang, { day: "numeric", month: "short" });
  const pill = (on: boolean) => cn("min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold", on ? "border-primary bg-primary text-primary-fg" : "border-border bg-surface");

  return (
    <div className="space-y-4 pb-24">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {semesters.map((s) => {
          const [year, semester] = s.split("-");
          return (
            <button key={s} type="button" aria-pressed={s === chosen} className={pill(s === chosen)} onClick={() => setChosen(s)}>
              {t(`Year ${year} · Semester ${semester}`, `ឆ្នាំទី${year} · ឆមាសទី${semester}`)}
            </button>
          );
        })}
      </div>
      {intakes.length > 1 && (
        <div className="flex gap-2">
          {intakes.map((n) => (
            <button key={n} type="button" aria-pressed={n === shownIntake} className={pill(n === shownIntake)} onClick={() => setIntake(n)}>
              {t(`Intake ${n}`, `វគ្គទី${n}`)}
            </button>
          ))}
        </div>
      )}
      <div className={GLASS_CARD}>
        <ol>
          {list.map((step, i) => {
            const done = step.to < today;
            const now = step.from <= today && today <= step.to;
            const kind = KINDS[step.kind];
            const name = stepName(step, t);
            return (
              <li key={step.key} className="flex gap-3" aria-current={now ? "step" : undefined}>
                <div className="flex flex-col items-center">
                  <span className={cn("mt-1 inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2", done ? "border-success bg-success text-white" : now ? "border-primary bg-primary-soft" : "border-border-strong")}>
                    {done ? <Check className="size-3.5" /> : now ? <span className="size-2 rounded-full bg-primary" /> : null}
                  </span>
                  {i < list.length - 1 && <span className={cn("w-0.5 flex-1", done ? "bg-success" : "bg-border")} />}
                </div>
                <button type="button" onClick={() => setOpened(step)} className={cn("mb-3 block min-w-0 flex-1 rounded-2xl px-3 py-2 text-left", now ? kind.className : done && "text-fg-muted")}>
                  <p className="font-bold leading-snug">{name}</p>
                  <p className="text-sm tabular-nums">{step.from === step.to ? shortDate(step.from) : `${shortDate(step.from)} – ${shortDate(step.to)}`} {step.to.slice(0, 4)}</p>
                  {now && <p className="text-sm font-semibold">{t("Now", "ឥឡូវនេះ")}</p>}
                  {step === next && <p className="text-sm font-semibold text-primary">{t(`In ${daysBetween(today, step.from)} days`, `នៅសល់ ${daysBetween(today, step.from)} ថ្ងៃ`)}</p>}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      {following && (
        <div className={cn(GLASS_CARD, "text-center")}>
          <p className="text-sm font-semibold text-fg-muted">{t("Next semester starts", "ឆមាសបន្ទាប់ចាប់ផ្ដើម")}</p>
          <p className="text-2xl font-bold tabular-nums">{dateText(following.date, lang)}</p>
          {following.date > today && <p className="text-sm">{t(`In ${daysBetween(today, following.date)} days`, `នៅសល់ ${daysBetween(today, following.date)} ថ្ងៃ`)}</p>}
        </div>
      )}
      {opened && <StepDetails step={opened} today={today} onClose={() => setOpened(null)} />}
    </div>
  );
}

/** A tapped date, large: the full days of the week, how long it lasts and how far away it is. */
function StepDetails({ step, today, onClose }: { step: Step; today: string; onClose: () => void }) {
  const { t, lang } = usePublicLang();
  const kind = KINDS[step.kind];
  // dateText prints no weekday in Khmer, so it is added here.
  const long = (iso: string) =>
    `${lang === "km" ? `ថ្ងៃ${KHMER_WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ` : ""}${dateText(iso, lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`;
  const length = daysBetween(step.from, step.to) + 1;
  const until = daysBetween(today, step.from);
  const state =
    step.to < today ? t("Finished", "បានបញ្ចប់") : until <= 0 ? t("Now", "ឥឡូវនេះ") : t(`In ${until} days`, `នៅសល់ ${until} ថ្ងៃ`);
  const row = (label: string, value: string) => (
    <div className="rounded-xl border border-border px-3 py-2">
      <p className="text-xs font-semibold text-fg-muted">{label}</p>
      <p className="text-lg font-bold">{value}</p>
    </div>
  );

  return (
    <Modal
      open
      title={stepName(step, t)}
      onClose={onClose}
      footer={<Button variant="outline" onClick={onClose}>{t("Close", "បិទ")}</Button>}
    >
      <div className="space-y-3">
        <p className={cn("flex items-center gap-2 rounded-xl px-3 py-2 font-semibold", kind.className)}>
          <span className={cn("size-3 rounded-full", kind.dot)} />
          {state}
        </p>
        {step.from === step.to ? (
          row(t("Date", "កាលបរិច្ឆេទ"), long(step.from))
        ) : (
          <>
            {row(t("From", "ចាប់ពី"), long(step.from))}
            {row(t("To", "ដល់"), long(step.to))}
            {row(t("Length", "រយៈពេល"), t(`${length} days`, `${length} ថ្ងៃ`))}
          </>
        )}
      </div>
    </Modal>
  );
}
