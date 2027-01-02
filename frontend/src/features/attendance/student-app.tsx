"use client";

import { useState, type ReactNode } from "react";
import { CalendarDays, CircleCheck, CircleX, GraduationCap, TriangleExclamationPoint, X } from "@/components/icons";
import { PublicBottomBar, PublicStatus, usePublicLang } from "@/components/public";
import { Button, ButtonLink } from "@/components/ui";
import { cn } from "@/lib/cn";
import { STATUSES, type AbsenceAlert, type phoneToken, type Totals } from "./api";
import { ALERT_COLOURS } from "./ui";

export type Phone = NonNullable<ReturnType<typeof phoneToken.load>>;

/**
 * Frame of the check-in page once signed in: who you are on top. There is no way back to checking in from
 * here on purpose: that always starts with a scan of the code on the lecturer's screen. No sign-out either: the
 * phone stays with its one student ID until the office removes the link.
 */
export function StudentApp({ phone, children }: { phone: Phone; children: ReactNode }) {
  const { t } = usePublicLang();
  const name = t(phone.name_en || phone.name_kh || "", phone.name_kh || phone.name_en || "") || phone.student_code;
  const [left, setLeft] = useState(false);

  // A browser lets a page close only a tab that a page opened, not one opened by the camera. When the tab stays,
  // this takes the student's name and marks off the screen and says that they are done.
  const leave = () => {
    setLeft(true);
    window.close();
  };
  if (left) {
    return (
      <PublicStatus
        icon={CircleCheck}
        title={t("You are done", "រួចរាល់ហើយ")}
        description={t("You can close this page now. Next time, scan the QR code on your lecturer's screen.", "អ្នកអាចបិទទំព័រនេះបាន។ លើកក្រោយ សូមស្កេនកូដ QR នៅលើអេក្រង់របស់សាស្ត្រាចារ្យ។")}
      />
    );
  }

  return (
    <div
      // The scan answer fills the screen exactly: 7.75rem = the shell's app bar and column padding,
      // the bottom padding = the rest of the fixed bottom bar.
      className="public-no-footer flex flex-col gap-4 min-h-[calc(100dvh-7.75rem)] pb-[calc(3rem+env(safe-area-inset-bottom))] [&>.public-card]:flex-1 [&>.public-card]:justify-center"
    >
      <header className="flex items-center gap-3">
        <span className="public-icon size-11 shrink-0 rounded-full text-base font-bold" aria-hidden="true">
          {(phone.name_en || phone.student_code).charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold leading-snug">{name}</p>
          <p className="text-sm tabular-nums text-fg-muted">{phone.student_code}</p>
        </div>
        <Button type="button" variant="outline" leftIcon={X} className="h-11 shrink-0 rounded-full px-4" onClick={leave}>
          {t("Close", "បិទ")}
        </Button>
      </header>

      {children}

      <PublicBottomBar>
        <ButtonLink href={`/my-calendar?id=${encodeURIComponent(phone.student_code)}`} variant="outline" size="lg" leftIcon={CalendarDays} className="h-12 flex-1 rounded-2xl text-base font-semibold">
          {t("Calendar", "ប្រតិទិន")}
        </ButtonLink>
        <ButtonLink href="/attendance-report" variant="outline" size="lg" leftIcon={GraduationCap} className="h-12 flex-1 rounded-2xl text-base font-semibold">
          {t("Report card", "របាយការណ៍")}
        </ButtonLink>
      </PublicBottomBar>
    </div>
  );
}

/** P / L / E / U of one subject. */
export function MarkCounts({ totals }: { totals: Totals }) {
  const { t } = usePublicLang();
  const kh = { present: "វត្តមាន", late: "យឺត", excused: "មានច្បាប់", unexcused: "ឥតច្បាប់" };
  return (
    <ul className="grid grid-cols-4 gap-2 text-center">
      {STATUSES.map((s) => (
        <li key={s.id} className={cn("rounded-2xl px-1 py-2.5", s.className)}>
          <p className="text-xl font-bold leading-tight tabular-nums">{totals[s.id]}</p>
          <p className="text-xs leading-snug">{t(s.en, kh[s.id])}</p>
        </li>
      ))}
    </ul>
  );
}

/** What the number of absences means for the student, in the registrar's colours. Shown after a scan. */
export function AlertNotice({ alert, absences, className }: { alert: AbsenceAlert; absences?: number; className?: string }) {
  const { t } = usePublicLang();
  if (!alert) return null;
  const text = {
    warning: t("Warning: you have been absent many times in this subject.", "ព្រមាន៖ អ្នកអវត្តមានច្រើនដងក្នុងមុខវិជ្ជានេះ។"),
    second_warning: t("Second warning: a few more absences and you must take the supplementary exam.", "ព្រមានលើកទី២៖ បើអវត្តមានបន្តិចទៀត អ្នកត្រូវប្រឡងសង។"),
    supplementary_exam: t("You must take the 2nd supplementary exam for this subject.", "អ្នកត្រូវប្រឡងសងលើកទី២ សម្រាប់មុខវិជ្ជានេះ។"),
    retake_course: t("Too many absences: you must retake this course.", "អវត្តមានច្រើនពេក៖ អ្នកត្រូវរៀនមុខវិជ្ជានេះឡើងវិញ។"),
  }[alert.key];
  const Glyph = alert.key === "retake_course" ? CircleX : TriangleExclamationPoint;
  return (
    <div role="alert" className={cn("flex items-start gap-3 rounded-2xl p-4 text-sm font-semibold", ALERT_COLOURS[alert.key], className)}>
      <Glyph className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <p>
        {text}
        {absences !== undefined && <span className="block font-normal">{t(`Absences so far: ${absences}`, `ចំនួនអវត្តមាន៖ ${absences}`)}</span>}
      </p>
    </div>
  );
}
