"use client";

import type { ReactNode } from "react";
import { usePublicLang } from "@/components/public";
import { STUDENT_CARD } from "@/components/student";
import { cn } from "@/lib/cn";
import { DAY_KINDS } from "./api";
import { absencesOf, absentText, countedOf, heldOf, nextRuleText, ruleText, timesText, toneOf, type AbsenceRule, type ReportSubject } from "./student-report-text";
import { changedDaysText, scoreText } from "./ui";

/** One subject in full: absences and what they lead to, every kind of mark, then the scores. */
export function SubjectView({ subject: s, rules }: { subject: ReportSubject; rules: AbsenceRule[] }) {
  const { t } = usePublicLang();
  const absences = countedOf(s);
  const held = heldOf(s);
  const tone = toneOf(s.alert);
  const limit = rules.at(-1)?.from ?? 0;

  const marks: [string, string, string, number][] = [
    ["P", "bg-(--st-present) text-(--app-on)", t("Came on time", "វត្តមាន (មកទាន់ម៉ោង)"), s.totals.present],
    ["L", "bg-(--st-late) text-(--app-on)", t("Came late", "មកយឺត"), s.totals.late],
    ["E", "bg-(--st-excused) text-(--st-on-excused)", t("Absent with permission", "អវត្តមានមានច្បាប់"), s.totals.excused],
    ["U", "bg-(--st-absent) text-(--st-on-mark)", t("Absent without permission", "អវត្តមានឥតច្បាប់"), s.totals.unexcused],
  ];

  return (
    <div className="lg:grid lg:grid-cols-2 lg:gap-x-14">
      <div>
        <h2 className="text-[23px] leading-[1.4] font-bold">{s.subject}</h2>
        {s.lecturer && <p className="text-[15px] leading-[1.7] text-fg-muted">{t(`Lecturer: ${s.lecturer}`, `សាស្ត្រាចារ្យ៖ ${s.lecturer}`)}</p>}

        <section
          className={cn(
            "mt-3.5 rounded-[24px] px-4 pt-3.5 pb-4",
            tone === "fine" && "bg-(--app-mint) text-(--app-on)",
            tone === "warn" && "bg-(--st-warn) text-(--st-warn-fg)",
            tone === "stop" && "bg-(--st-stop) text-(--st-stop-fg)",
          )}
        >
          <p className="text-[23px] leading-[1.6] font-bold">{held || absences ? absentText(absences, t) : t("No attendance yet", "មិនទាន់មានវត្តមាន")}</p>
          {s.absences_before > 0 ? (
            // Two numbers: "10 times in 4 sessions" would make no sense to a parent.
            <p className="text-[15px] leading-[1.7]">
              {t(
                `${timesText(s.absences_before, (en) => en)} at the old campus, and ${timesText(absencesOf(s), (en) => en)} in this class (${held} ${held === 1 ? "session" : "sessions"} recorded so far)`,
                `នៅសាខាចាស់ ${s.absences_before} ដង និងក្នុងថ្នាក់នេះ ${absencesOf(s)} ដង (ស្រង់វត្តមានបាន ${held} វគ្គ)`,
              )}
            </p>
          ) : (
            held > 0 && <p className="text-[15px] leading-[1.7]">{t(`In ${held} ${held === 1 ? "session" : "sessions"} recorded so far`, `ក្នុងចំណោម ${held} វគ្គដែលបានស្រង់វត្តមាន`)}</p>
          )}
          <div aria-hidden="true" className="mt-3 grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${limit}, minmax(0, 1fr))` }}>
            {Array.from({ length: limit }, (_, i) => (
              <i key={i} className={cn("h-3 rounded-[3px]", i < absences ? "bg-(--st-absent)" : { fine: "bg-white/60", warn: "bg-(--st-warn-none)", stop: "bg-(--st-stop-none)" }[tone])} />
            ))}
          </div>
          <p className="mt-2.5 text-base leading-[1.75] font-semibold">{nextRuleText(absences, rules, t)}</p>
        </section>

        <Title>{t("If the student is absent", "បើនិស្សិតអវត្តមាន")}</Title>
        <ol className={STUDENT_CARD}>
          {rules.map((r) => {
            const here = r.key === s.alert?.key;
            return (
              <Row key={r.key} current={here}>
                <b className="w-[86px] shrink-0">{timesText(r.from, t)}</b>
                <span className={cn("flex-1 first-letter:uppercase", here && "font-bold")}>{ruleText(r.key, t)}</span>
                {here && <span className="rounded-full bg-primary px-3 py-px text-sm font-bold whitespace-nowrap text-primary-fg">{t("Now", "ឥឡូវនេះ")}</span>}
              </Row>
            );
          })}
        </ol>
        <p className="mt-2 text-[15px] leading-[1.75] text-fg-muted">
          {t("Absences with and without permission both count. Coming late does not count.", "អវត្តមានមានច្បាប់ និងឥតច្បាប់ រាប់បញ្ចូលគ្នា។ ការមកយឺតមិនរាប់ទេ។")}
        </p>

      </div>

      <div className="lg:[&>h3:first-child]:mt-0">
        <Title>{t("Attendance", "វត្តមាន")}</Title>
        <ul className={STUDENT_CARD}>
          {marks.map(([letter, colour, label, n]) => (
            <Row key={letter}>
              <span aria-hidden="true" className={cn("grid size-[30px] shrink-0 place-items-center rounded-[9px] text-[15px] font-bold", colour)}>
                {letter}
              </span>
              <span className="flex-1">{label}</span>
              <b className="text-lg whitespace-nowrap">{timesText(n, t)}</b>
            </Row>
          ))}
        </ul>
        {s.changed_days.length > 0 && (
          <p className="mt-2 text-[15px] leading-[1.75] text-fg-muted">
            {t("Days outside the timetable: ", "ថ្ងៃរៀនក្រៅកាលវិភាគ៖ ")}
            {changedDaysText(s.changed_days, (k) => t(DAY_KINDS[k].en, DAY_KINDS[k].kh))}
          </p>
        )}

        <Scores subject={s} />
      </div>
    </div>
  );
}

function Scores({ subject: s }: { subject: ReportSubject }) {
  const { t } = usePublicLang();
  // Before the semester exam is entered, a low total does not mean the student failed.
  const finished = s.final !== null;
  // A part the lecturer does not use gives 0 points and is left out.
  const parts = (
    [
      [t("Attendance", "វត្តមាន"), s.attendance, s.max.attendance],
      [t("Homework, tests", "កិច្ចការ និងតេស្ត"), s.homework, s.max.homework],
      [t("Assignment", "កិច្ចការស្រាវជ្រាវ"), s.assignment, s.max.assignment],
      [t("Mid-term exam", "ប្រឡងពាក់កណ្តាលឆមាស"), s.midterm, s.max.midterm],
      [t("Semester exam", "ប្រឡងឆមាស"), s.final, s.max.final],
    ] as [string, number | null, number][]
  ).filter(([, , max]) => max > 0);
  const full = Object.values(s.max).reduce((sum, max) => sum + max, 0);

  return (
    <>
      <Title>{t("Scores", "ពិន្ទុ")}</Title>
      <ul className={STUDENT_CARD}>
        {parts.map(([label, value, max]) => (
          <Row key={label}>
            <span className="flex-1">{label}</span>
            {value === null ? (
              <span className="text-right text-fg-muted">{t(`No score yet (out of ${max})`, `មិនទាន់មានពិន្ទុ (លើ ${max})`)}</span>
            ) : (
              <span className="whitespace-nowrap">
                <b className="text-lg">{scoreText(value)}</b> <span className="text-fg-muted">/ {max}</span>
              </span>
            )}
          </Row>
        ))}
      </ul>
      <div className="mt-2.5 rounded-[24px] bg-(--app-butter) px-4 py-3 text-(--app-on)">
        <div className="flex items-center justify-between gap-3">
          <span className="text-base leading-[1.7] font-semibold">{finished ? t("Total score", "ពិន្ទុសរុប") : t("Total before the semester exam", "ពិន្ទុសរុប មុនប្រឡងឆមាស")}</span>
          <span className="whitespace-nowrap">
            <b className="text-[26px] leading-[1.3]">{scoreText(s.total)}</b> <span className="text-(--app-on-muted)">/ {finished ? full : full - s.max.final}</span>
          </span>
        </div>
        {finished && (
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-(--app-line) pt-2">
            <span className="text-base leading-[1.7] font-semibold">{t(`Grade ${s.letter}`, `និទ្ទេស ${s.letter}`)}</span>
            <span className={cn("rounded-full px-4 py-0.5 text-base leading-[1.7] font-bold text-white", s.passed ? "bg-(--st-done)" : "bg-[#b3141f]")}>{s.passed ? t("Pass", "ជាប់") : t("Fail", "ធ្លាក់")}</span>
          </div>
        )}
      </div>
    </>
  );
}

function Title({ children }: { children: ReactNode }) {
  return <h3 className="mt-6 mb-1 text-xl leading-[1.7] font-bold">{children}</h3>;
}

function Row({ children, current = false }: { children: ReactNode; current?: boolean }) {
  return (
    <li aria-current={current || undefined} className="flex min-h-[46px] items-center gap-3 border-t border-border py-1.5 text-base first:border-t-0 leading-[1.6]">
      {children}
    </li>
  );
}
