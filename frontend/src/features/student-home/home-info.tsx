"use client";

import { Bell, ChevronDown, Clock, Icon, MapPin, Send, type IconComponent } from "@/components/icons";
import { useOfficeTelegram, usePublicLang } from "@/components/public";
import { ruleText } from "@/features/attendance/student-report-text";
import { dayMonth } from "@/features/calendar/student-steps";
import type { StudentHome } from "./api";
import { Section } from "./home-section";

/** The parts of /home with words from the office: notices, absence rules, common questions, the office itself. */

export function Notices({ notices }: { notices: StudentHome["notices"] }) {
  const { t, lang } = usePublicLang();
  return (
    <Section title={t("Office notice", "សេចក្តីជូនដំណឹង")} className="lg:order-first lg:col-span-2">
      <ul className="grid gap-3">
        {notices.map((n) => (
          <li key={n.id} className="flex gap-3 rounded-3xl border border-border bg-surface p-3.5 lg:p-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-(--app-peach) text-(--app-on)">
              <Icon icon={Bell} size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[15.5px] leading-[1.65] font-bold break-words">{t(n.title_en, n.title_km)}</h3>
              <p className="mt-0.5 text-[14.5px] leading-[1.75] break-words whitespace-pre-line text-fg-muted">{t(n.body_en, n.body_km)}</p>
              <p className="mt-1.5 text-[13px] leading-[1.6] text-fg-muted">{dayMonth(n.date, lang, "long")}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Parents read this too: "the student", never "you" (student-report-text.ts). */
export function AbsenceRules({ rules }: { rules: StudentHome["absence_rules"] }) {
  const { t } = usePublicLang();
  return (
    <Section title={t("If the student is absent", "បើនិស្សិតអវត្តមាន")}>
      <div className="flex-1 rounded-3xl bg-(--app-butter) p-4 text-(--app-on) lg:p-6">
        <p className="mb-3 text-sm leading-[1.75]">
          {t("Absences are counted for each subject in the semester.", "អវត្តមានរាប់តាមមុខវិជ្ជានីមួយៗ ក្នុងមួយឆមាស។")}{" "}
          {t("Absences with and without permission both count. Coming late does not count.", "អវត្តមានមានច្បាប់ និងឥតច្បាប់ រាប់បញ្ចូលគ្នា។ ការមកយឺតមិនរាប់ទេ។")}
        </p>
        <ol className="grid gap-1.5">
          {rules.map((rule) => (
            <li key={rule.key} className="flex items-center gap-3 rounded-2xl bg-white/70 px-3 py-2">
              <span className="w-11 shrink-0 text-center">
                <b className="block text-[22px] leading-[1.2] tabular-nums">{rule.from}</b>
                <span className="block text-xs leading-[1.6]">{t("times", "ដង")}</span>
              </span>
              <span className="text-[14.5px] leading-[1.65] font-semibold">{t(`The student ${ruleText(rule.key, t)}`, `និស្សិត${ruleText(rule.key, t)}`)}</span>
            </li>
          ))}
        </ol>
      </div>
    </Section>
  );
}

/** Each answer follows a rule of the system: change it here when the rule changes (CLAUDE.md, sections "Lecturer Management" and "ID card photos"). */
const QUESTIONS: { q: [en: string, km: string]; a: [en: string, km: string] }[] = [
  {
    q: ["I have a new phone and cannot scan", "ប្តូរទូរស័ព្ទថ្មី ហើយស្កេនមិនបាន"],
    a: [
      "Tell the lecturer in class. The lecturer can tap “Enable scan” next to your name. The office can help too.",
      "សូមប្រាប់សាស្ត្រាចារ្យនៅក្នុងថ្នាក់។ សាស្ត្រាចារ្យអាចចុច “Enable scan” នៅជាប់ឈ្មោះរបស់អ្នក។ ការិយាល័យសិក្សាក៏អាចជួយបានដែរ។",
    ],
  },
  {
    q: ["The attendance report does not open", "បើករបាយការណ៍វត្តមានមិនបាន"],
    a: [
      "Scan in class with this phone first. The report opens only on a phone that has checked in to a class.",
      "សូមស្កេនវត្តមានក្នុងថ្នាក់ ដោយប្រើទូរស័ព្ទនេះជាមុនសិន។ របាយការណ៍បើកបានតែលើទូរស័ព្ទដែលធ្លាប់ស្កេនវត្តមានក្នុងថ្នាក់។",
    ],
  },
  {
    q: ["The ID card photo is refused", "រូបថតកាតនិស្សិតមិនត្រូវបានទទួល"],
    a: [
      "Use a clear photo with only your face, looking straight at the camera. It must be at least 600 × 800 pixels.",
      "សូមប្រើរូបថតច្បាស់ មានមុខតែម្នាក់ មើលត្រង់ទៅកាមេរ៉ា។ រូបថតត្រូវមានទំហំយ៉ាងតិច 600 × 800 ភីកសែល។",
    ],
  },
  {
    q: ["The calendar dates look wrong", "កាលបរិច្ឆេទក្នុងប្រតិទិនមិនត្រឹមត្រូវ"],
    a: [
      "Check the batch, year and semester on the green card. If one is wrong, send the office a message.",
      "សូមពិនិត្យជំនាន់ ឆ្នាំ និងឆមាស នៅលើកាតពណ៌បៃតង។ បើមានអ្វីខុស សូមផ្ញើសារមកការិយាល័យសិក្សា។",
    ],
  },
];

export function HelpQuestions() {
  const { t } = usePublicLang();
  return (
    <Section title={t("Need help?", "ត្រូវការជំនួយ?")}>
      <div className="divide-y divide-border rounded-3xl border border-border bg-surface px-4 lg:px-6">
        {QUESTIONS.map(({ q, a }) => (
          // The same name: opening one closes the other, so the page stays short.
          <details key={q[0]} name="help" className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-2 text-[15px] leading-[1.65] font-semibold [&::-webkit-details-marker]:hidden">
              {t(...q)}
              <ChevronDown size={19} aria-hidden="true" className="shrink-0 text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <p className="pb-4 text-[14.5px] leading-[1.8] text-fg-muted">{t(...a)}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

/** Opening hours, place and Telegram. Hidden until the office fills it in on the Student Home Page screen. */
export function OfficeVisit({ office, className }: { office: NonNullable<StudentHome["office"]>; className?: string }) {
  const { t } = usePublicLang();
  const telegram = useOfficeTelegram();
  const weekend = office.weekend_closed ? t("Closed", "បិទ") : office.weekend_hours;
  return (
    <Section title={t("Visit the office", "មកការិយាល័យសិក្សា")} className={className}>
      <div className="flex-1 rounded-[28px] border border-transparent bg-(--app-on) p-5 text-white in-data-[theme=dark]:border-border lg:p-7">
        <ul className="mb-5 grid gap-3.5">
          {office.weekday_hours && <OfficeRow icon={Clock} label={t("Monday to Friday", "ថ្ងៃច័ន្ទ ដល់ថ្ងៃសុក្រ")} text={office.weekday_hours} />}
          {weekend && <OfficeRow icon={Clock} label={t("Saturday and Sunday", "ថ្ងៃសៅរ៍ និងថ្ងៃអាទិត្យ")} text={weekend} />}
          {office.places.map((p) => (
            <OfficeRow key={p.campus_en} icon={MapPin} label={t(p.campus_en, p.campus_km)} text={t(p.place_en, p.place_km)} />
          ))}
        </ul>
        <a href={telegram.url} target="_blank" rel="noopener noreferrer" className="flex min-h-[50px] items-center justify-center gap-2.5 rounded-2xl bg-(--app-peach) px-4 text-[15.5px] font-bold text-(--app-on) transition-transform active:scale-[0.98] motion-reduce:transition-none">
          <Send size={19} aria-hidden="true" />
          Telegram {telegram.display.replaceAll(" ", "\u00a0")}
        </a>
      </div>
    </Section>
  );
}

function OfficeRow({ icon, label, text }: { icon: IconComponent; label: string; text: string }) {
  return (
    <li className="flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/12">
        <Icon icon={icon} size={19} />
      </span>
      <span className="min-w-0 break-words">
        <span className="block text-[13px] leading-[1.65] text-white/75">{label}</span>
        <b className="block text-[15px] leading-[1.65] font-semibold">{text}</b>
      </span>
    </li>
  );
}
