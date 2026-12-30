"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight, CircleX, QrCode } from "@/components/icons";
import { firstErrorMessage, usePublicLang } from "@/components/public";
import { STUDENT_BUTTON, STUDENT_CARD, StudentBody, StudentHeader, StudentNote } from "@/components/student";
import { Button, ButtonLink, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { StudentSignIn } from "@/features/student-sign-in/sign-in-form";
import { phoneToken, publicAttendanceApi, type ReportCardData, type StudentReport } from "./api";
import { preparePdf, reportCardFile } from "./report-card-pdf";
import { SaveReportSheet } from "./save-report-sheet";
import type { Phone } from "./student-app";
import { absencesOf, absentText, alertText, countedOf, heldOf, toneOf, type ReportSubject } from "./student-report-text";
import { SubjectView } from "./student-subject-view";

type State = { kind: "loading" } | { kind: "sign-in" } | { kind: "ready"; report: StudentReport } | { kind: "problem"; reason: string; message: string };

const reasonOf = (err: unknown) => (err instanceof ApiError && err.data && typeof err.data === "object" && "reason" in err.data ? String((err.data as { reason: unknown }).reason) : "error");

/**
 * /attendance-report: attendance and scores of every subject this semester, for the student and their
 * parents. Opens only on the phone the student checks in with, because the password is the same for everybody.
 * One subject is ?subject=<class id>, so the phone's back button returns to the list.
 */
export function StudentReportView() {
  const { t } = usePublicLang();
  const subjectId = Number(useSearchParams().get("subject"));
  const [phone, setPhone] = useState<Phone | null>(null);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const preparing = useRef(false);
  const openedHere = useRef(false);

  const load = useCallback(async (p: Phone) => {
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", report: await publicAttendanceApi.report(p.token) });
    } catch (err) {
      const reason = reasonOf(err);
      if (reason === "signed_out") {
        phoneToken.clear();
        setPhone(null);
        setState({ kind: "sign-in" });
      } else setState({ kind: "problem", reason, message: firstErrorMessage(err) });
    }
  }, []);

  useEffect(() => {
    const saved = phoneToken.load();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the phone's saved sign-in once, after mount (localStorage is not available on the server)
    setPhone(saved);
    if (saved) void load(saved);
    else setState({ kind: "sign-in" });
  }, [load]);

  /** Makes the PDF (one of the student's downloads). The file is kept, so sharing it again costs nothing. */
  async function prepare() {
    if (preparing.current || !phone) return;
    preparing.current = true;
    setFileError(null);
    try {
      await preparePdf();
      const report = await publicAttendanceApi.downloadReport(phone.token);
      setState({ kind: "ready", report });
      const { data } = report;
      setFile(await reportCardFile([data], `report-card-${data.student.student_code}-Y${data.year_level}S${data.semester}.pdf`));
    } catch (err) {
      setFileError(firstErrorMessage(err));
    } finally {
      preparing.current = false;
    }
  }

  const openSubject = (s: ReportSubject) => {
    openedHere.current = true;
    window.history.pushState(null, "", `?subject=${s.class_id}`);
    window.scrollTo(0, 0);
  };
  const closeSubject = () => {
    if (openedHere.current) window.history.back();
    else window.history.replaceState(null, "", window.location.pathname); // the page was opened on this subject
  };

  if (state.kind === "ready") {
    const { report } = state;
    const subject = report.data.subjects.find((s) => s.class_id === subjectId);
    if (subject) {
      return (
        <>
          <StudentHeader title={t("Subject", "មុខវិជ្ជា")} onBack={closeSubject} />
          <StudentBody>
            <SubjectView subject={subject} rules={report.absence_rules} />
          </StudentBody>
        </>
      );
    }
    return (
      <>
        <StudentHeader title={t("Attendance report", "របាយការណ៍វត្តមាន")} />
        <StudentBody nav>
          <SubjectList report={report} onOpen={openSubject}>
            {(report.downloads_left > 0 || file) && (
              <Button type="button" className={cn(STUDENT_BUTTON, "mt-5")} onClick={() => setSaving(true)}>
                {file ? t("Share the report again", "ចែករំលែករបាយការណ៍ម្តងទៀត") : t("Save report (PDF)", "រក្សាទុករបាយការណ៍ (PDF)")}
              </Button>
            )}
            <p className="mt-2.5 text-center text-sm leading-[1.7] text-fg-muted">
              {report.downloads_left > 0
                ? t(`It can be saved ${report.downloads_left} more ${report.downloads_left === 1 ? "time" : "times"} this semester.`, `អាចរក្សាទុកបាន ${report.downloads_left} ដងទៀតក្នុងឆមាសនេះ។`)
                : t("This report cannot be saved again this semester. For another copy, please contact the Registrar Office.", "របាយការណ៍នេះបានរក្សាទុកគ្រប់ចំនួនដងហើយក្នុងឆមាសនេះ។ បើត្រូវការបន្ថែម សូមទាក់ទងការិយាល័យសិក្សា។")}
            </p>
          </SubjectList>
        </StudentBody>
        {saving && <SaveReportSheet file={file} error={fileError} left={report.downloads_left} onPrepare={() => void prepare()} onClose={() => setSaving(false)} />}
      </>
    );
  }

  if (state.kind === "sign-in") {
    return (
      <StudentSignIn
        title={{ en: "Sign in to see the report", km: "ចូលប្រើ ដើម្បីមើលរបាយការណ៍" }}
        description={t("Use the phone the student checks in to class with.", "សូមប្រើទូរស័ព្ទដែលនិស្សិតប្រើសម្រាប់ស្រង់វត្តមានក្នុងថ្នាក់។")}
        onSignIn={async (code, password) => {
          const answer = await publicAttendanceApi.signIn(code, password);
          if ("checked_in" in answer) return; // only for a sign-in with a QR code
          phoneToken.save(answer);
          setPhone(answer);
          void load(answer);
        }}
      />
    );
  }

  return (
    <>
      <StudentHeader title={t("Attendance report", "របាយការណ៍វត្តមាន")} />
      <StudentBody nav>
        {state.kind === "loading" && (
          <div className="space-y-4" role="status" aria-label={t("Loading", "កំពុងផ្ទុក")}>
            <Skeleton className="h-44 rounded-[28px]" />
            <Skeleton className="h-24 rounded-[24px]" />
            <Skeleton className="h-24 rounded-[24px]" />
          </div>
        )}
        {state.kind === "problem" && (
          <StudentNote
            icon={state.reason === "scan_first" ? QrCode : CircleX}
            title={
              state.reason === "scan_first"
                ? t("Check in to a class first", "សូមស្រង់វត្តមានក្នុងថ្នាក់ជាមុនសិន")
                : state.reason === "error"
                  ? t("The report did not open", "មិនអាចបើករបាយការណ៍បាន")
                  : t("No report yet", "មិនទាន់មានរបាយការណ៍")
            }
            action={
              state.reason === "error" && phone ? (
                <Button className={STUDENT_BUTTON} onClick={() => void load(phone)}>
                  {t("Try again", "ព្យាយាមម្តងទៀត")}
                </Button>
              ) : (
                <ButtonLink href="/home" className={STUDENT_BUTTON}>
                  {t("Back to home", "ត្រឡប់ទៅទំព័រដើម")}
                </ButtonLink>
              )
            }
          >
            {state.message}
          </StudentNote>
        )}
      </StudentBody>
    </>
  );
}

/**
 * Who the report is for, the subjects that need care, then every subject with one box per session. `children`
 * (saving the report) comes last on a phone and under the pink card on a computer.
 */
function SubjectList({ report, onOpen, children }: { report: StudentReport; onOpen: (s: ReportSubject) => void; children: ReactNode }) {
  const { t } = usePublicLang();
  const { student, year_level, semester } = report.data;
  // The subject with the most absences first: that is what a parent needs to see.
  const subjects = [...report.data.subjects].sort((a, b) => countedOf(b) - countedOf(a));
  const warned = subjects.filter((s) => s.alert);
  const name = t(student.name_en || student.name_kh || "", student.name_kh || student.name_en || "");

  return (
    <div className="lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14">
      <section className="self-start rounded-[28px] bg-(--app-pink) p-5 text-(--app-on)">
        <p className="text-sm leading-[1.7] text-(--app-on-muted)">{t(`Year ${year_level} · Semester ${semester}`, `ឆ្នាំទី${year_level} · ឆមាសទី${semester}`)}</p>
        <p className="text-[21px] leading-[1.6] font-bold">{name || student.student_code}</p>
        <p className="text-[15px] leading-[1.7]">{t(`Student ID: ${student.student_code}`, `អត្តលេខនិស្សិត៖ ${student.student_code}`)}</p>
        {student.major && <p className="text-[15px] leading-[1.7]">{t(`Major: ${student.major}`, `ជំនាញ៖ ${student.major}`)}</p>}
        {warned.map((s) => (
          <button key={s.class_id} type="button" onClick={() => onOpen(s)} className="mt-3 flex w-full items-center gap-2.5 rounded-[18px] bg-white/60 px-3.5 py-2.5 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-sm leading-[1.7] font-bold text-(--app-alert)">{alertText(s.alert, t)}</span>
              <span className="block text-base leading-[1.7] font-semibold">{t(`${absentText(countedOf(s), (en) => en)} in ${s.subject}`, `អវត្តមាន ${countedOf(s)} ដង ក្នុងមុខវិជ្ជា ${s.subject}`)}</span>
            </span>
            <ChevronRight size={20} aria-hidden="true" className="shrink-0" />
          </button>
        ))}
      </section>

      <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h2 className="mt-5 text-xl leading-[1.7] font-bold lg:mt-0">{t("Subjects this semester", "មុខវិជ្ជាក្នុងឆមាសនេះ")}</h2>
        <p className="mb-2.5 text-[15px] leading-[1.75] text-fg-muted">
          {t(
            `Each subject has ${report.sessions_total} sessions. One box is one session. Tap a subject to see more.`,
            `មុខវិជ្ជានីមួយៗមាន ${report.sessions_total} វគ្គ។ ប្រអប់មួយ គឺវគ្គមួយ។ សូមចុចលើមុខវិជ្ជា ដើម្បីមើលបន្ថែម។`,
          )}
        </p>
        <ul className="space-y-2.5">
          {subjects.map((s) => (
            <li key={s.class_id}>
              <button type="button" onClick={() => onOpen(s)} className={cn(STUDENT_CARD, "block w-full pt-3 pb-4 text-left transition-transform active:scale-[0.99] lg:px-5 lg:pt-4 lg:pb-5")}>
                <span className="flex items-center gap-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16.5px] leading-[1.6] font-semibold">{s.subject}</span>
                    <span className={cn("block text-sm leading-[1.7] text-fg-muted", toneOf(s.alert) === "warn" && "font-bold text-(--st-warn-text)", toneOf(s.alert) === "stop" && "font-bold text-danger")}>{alertText(s.alert, t)}</span>
                  </span>
                  <b className="text-base whitespace-nowrap">{absentText(countedOf(s), t)}</b>
                  <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-fg-muted" />
                </span>
                <SessionBoxes subject={s} total={report.sessions_total} />
              </button>
            </li>
          ))}
        </ul>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 pt-3 text-sm leading-[1.7] text-fg-muted">
          {[
            ["bg-(--st-present)", t("Present", "វត្តមាន")],
            ["bg-(--st-late)", t("Late", "យឺត")],
            ["bg-(--st-absent)", t("Absent", "អវត្តមាន")],
            // Not "not held yet": a student who joined late has no mark for the first sessions either.
            ["bg-(--st-none)", t("No record yet", "មិនទាន់មានកំណត់ត្រា")],
          ].map(([colour, label]) => (
            <li key={label} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-3.5 shrink-0 rounded", colour)} />
              {label}
            </li>
          ))}
        </ul>
        {report.data.before_transfer.length > 0 && <BeforeTransfer classes={report.data.before_transfer} />}
      </div>
      <div className="lg:col-start-1 lg:row-start-2">{children}</div>
    </div>
  );
}

/** Attendance at the old campus of a student who moved this semester, kept apart from the subjects above. */
function BeforeTransfer({ classes }: { classes: ReportCardData["before_transfer"] }) {
  const { t } = usePublicLang();
  return (
    <section className="mt-6">
      <h2 className="text-xl leading-[1.7] font-bold">{t("Before moving campus", "មុនពេលប្តូរសាខា")}</h2>
      <p className="mb-2.5 text-[15px] leading-[1.75] text-fg-muted">
        {t("This is the attendance at the old campus. Absences in the same subject are already counted above.", "នេះជាវត្តមាននៅសាខាចាស់។ អវត្តមានក្នុងមុខវិជ្ជាដដែល ត្រូវបានរាប់បញ្ចូលខាងលើរួចហើយ។")}
      </p>
      <ul className={STUDENT_CARD}>
        {classes.map((c) => (
          <li key={c.class_id} className="flex items-center gap-2.5 border-t border-border py-3 first:border-t-0">
            <span className="min-w-0 flex-1">
              <span className="block text-[16.5px] leading-[1.6] font-semibold">{c.subject}</span>
              <span className="block text-sm leading-[1.7] text-fg-muted">
                {t(c.campus?.name_en ?? "", c.campus?.name_kh || c.campus?.name_en || "")} · {t(`Present ${c.totals.present}, late ${c.totals.late}`, `វត្តមាន ${c.totals.present} យឺត ${c.totals.late}`)}
              </span>
            </span>
            <b className="text-base whitespace-nowrap">{absentText(c.absences, t)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One box for each session of the semester, grouped by mark (not in date order). */
function SessionBoxes({ subject: s, total }: { subject: ReportSubject; total: number }) {
  const count = Math.max(total, heldOf(s));
  const colours = [
    ...Array<string>(s.totals.present).fill("bg-(--st-present)"),
    ...Array<string>(s.totals.late).fill("bg-(--st-late)"),
    ...Array<string>(absencesOf(s)).fill("bg-(--st-absent)"),
    ...Array<string>(count - heldOf(s)).fill("bg-(--st-none)"),
  ];
  return (
    <span aria-hidden="true" className="mt-2 grid gap-0.5" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {colours.map((colour, i) => (
        <i key={i} className={cn("h-3.5 rounded-[3px]", colour)} />
      ))}
    </span>
  );
}
