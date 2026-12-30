import type { AbsenceAlert, ReportCardData, StudentReport } from "./api";

/*
 * Words of the attendance report. Parents read it too (registrar, 2026-12-29): full plain sentences about
 * "the student", never "you", and no code or number without its meaning.
 */
type Say = (en: string, km: string) => string;
export type ReportSubject = ReportCardData["subjects"][number];
export type AbsenceRule = StudentReport["absence_rules"][number];

/** Absences in this class. `countedOf` also has those of the same subject at the old campus: the number the warnings go by. */
export const absencesOf = (s: ReportSubject) => s.totals.excused + s.totals.unexcused;
export const countedOf = (s: ReportSubject) => s.absences;
export const heldOf = (s: ReportSubject) => s.totals.present + s.totals.late + absencesOf(s);

export const timesText = (n: number, t: Say) => t(`${n} ${n === 1 ? "time" : "times"}`, `${n} ដង`);

export const absentText = (n: number, t: Say) => (n ? t(`Absent ${timesText(n, (en) => en)}`, `អវត្តមាន ${n} ដង`) : t("Never absent", "មិនដែលអវត្តមាន"));

/** What a rule means, to follow "the student …". */
export function ruleText(key: NonNullable<AbsenceAlert>["key"], t: Say) {
  return {
    warning: t("gets a warning", "ត្រូវបានព្រមាន"),
    second_warning: t("gets a 2nd warning", "ត្រូវបានព្រមានលើកទី២"),
    supplementary_exam: t("must take the 2nd supplementary exam", "ត្រូវប្រឡងសងលើកទី២"),
    retake_course: t("must study this subject again", "ត្រូវរៀនមុខវិជ្ជានេះឡើងវិញ"),
  }[key];
}

/** The short line under a subject's name in the list. */
export function alertText(alert: AbsenceAlert, t: Say) {
  if (!alert) return t("No warning", "គ្មានការព្រមាន");
  return {
    warning: t("Has a warning", "ព្រមាន៖ អវត្តមានច្រើនដង"),
    second_warning: t("Has a 2nd warning", "ព្រមានលើកទី២"),
    supplementary_exam: t("2nd supplementary exam", "ត្រូវប្រឡងសងលើកទី២"),
    retake_course: t("Must study again", "ត្រូវរៀនឡើងវិញ"),
  }[alert.key];
}

/** The next thing that happens if the student stays absent, or what has already happened at the last rule. */
export function nextRuleText(absences: number, rules: AbsenceRule[], t: Say) {
  const next = rules.find((r) => absences < r.from);
  if (!next) {
    const last = rules.at(-1);
    return last ? t(`Absent too many times: the student ${ruleText(last.key, t)}.`, `អវត្តមានច្រើនពេក៖ និស្សិត${ruleText(last.key, t)}។`) : "";
  }
  const more = next.from - absences;
  return t(`If absent ${more} more ${more === 1 ? "time" : "times"}, the student ${ruleText(next.key, t)}.`, `បើអវត្តមាន ${more} ដងទៀត និស្សិត${ruleText(next.key, t)}។`);
}

/** Yellow while it is a warning, red once it costs the student an exam or the course. */
export const toneOf = (alert: AbsenceAlert): "fine" | "warn" | "stop" => (!alert ? "fine" : alert.key === "warning" || alert.key === "second_warning" ? "warn" : "stop");
