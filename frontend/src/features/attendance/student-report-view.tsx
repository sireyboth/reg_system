"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, CircleX, Download, QrCode, Send, TriangleExclamationPoint } from "@/components/icons";
import { firstErrorMessage, GLASS_BUTTON, OfficeContact, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { DAY_KINDS, phoneToken, publicAttendanceApi, type ReportCardData } from "./api";
import { PhoneSignIn } from "./phone-sign-in";
import { preparePdf, reportCardFile } from "./report-card-pdf";
import { SaveReportSheet } from "./save-report-sheet";
import { MarkCounts, StudentApp, type Phone } from "./student-app";
import { ALERT_COLOURS, changedDaysText, scoreText } from "./ui";

type State = { kind: "loading" } | { kind: "sign-in" } | { kind: "ready"; card: ReportCardData; left: number } | { kind: "problem"; reason: string; message: string };

const reasonOf = (err: unknown) => (err instanceof ApiError && err.data && typeof err.data === "object" && "reason" in err.data ? String((err.data as { reason: unknown }).reason) : "error");

/**
 * The student's report card (/attendance-report): scores and attendance of every subject this semester. Opens
 * only on the phone the student checks in with, because the sign-in password is the same for everybody.
 */
export function StudentReportView() {
  const { t } = usePublicLang();
  const [phone, setPhone] = useState<Phone | null>(null);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const preparing = useRef(false);

  const load = useCallback(async (p: Phone) => {
    setState({ kind: "loading" });
    try {
      const { data, downloads_left } = await publicAttendanceApi.report(p.token);
      setState({ kind: "ready", card: data, left: downloads_left });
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
      const { data, downloads_left } = await publicAttendanceApi.downloadReport(phone.token);
      setState({ kind: "ready", card: data, left: downloads_left });
      setFile(await reportCardFile([data], `report-card-${data.student.student_code}-Y${data.year_level}S${data.semester}.pdf`));
    } catch (err) {
      setFileError(firstErrorMessage(err));
    } finally {
      preparing.current = false;
    }
  }

  function openSheet() {
    setSaving(true);
    if (!file) void prepare();
  }

  if (state.kind === "sign-in") {
    return (
      <PhoneSignIn
        title={t("My report card", "របាយការណ៍សិក្សារបស់ខ្ញុំ")}
        submitLabel={t("Sign in", "ចូល")}
        onSignedIn={(p) => {
          phoneToken.save(p);
          setPhone(p);
          void load(p);
        }}
      />
    );
  }

  const loading = (
    <div className="public-no-footer flex flex-col gap-4" role="status" aria-label={t("Loading", "កំពុងផ្ទុក")}>
      <Skeleton className="h-48 rounded-[28px]" />
      <Skeleton className="h-24 rounded-3xl" />
      <Skeleton className="h-24 rounded-3xl" />
    </div>
  );
  if (!phone) return loading;

  return (
    <StudentApp phone={phone}>
      {state.kind === "loading" && loading}

      {state.kind === "problem" && (
        <PublicStatus
          icon={state.reason === "scan_first" ? QrCode : CircleX}
          tone={state.reason === "error" ? "danger" : "warning"}
          title={state.reason === "scan_first" ? t("Check in to a class first", "សូមស្រង់វត្តមានក្នុងថ្នាក់ជាមុនសិន") : t("No report yet", "មិនទាន់មានរបាយការណ៍")}
          description={state.message}
          action={
            state.reason === "error" ? (
              <Button variant="outline" onClick={() => void load(phone)}>
                {t("Try again", "ព្យាយាមម្តងទៀត")}
              </Button>
            ) : undefined
          }
        />
      )}

      {state.kind === "ready" && (
        <>
          <section className="exam-rise rounded-[28px] bg-(image:--exam-grad) p-6 text-white shadow-lg">
            <p className="public-gold text-sm font-semibold">{t("My report card", "របាយការណ៍សិក្សារបស់ខ្ញុំ")}</p>
            <h1 className="mt-1 text-2xl font-bold leading-snug text-white">{t(`Year ${state.card.year_level}, Semester ${state.card.semester}`, `ឆ្នាំទី${state.card.year_level} ឆមាសទី${state.card.semester}`)}</h1>
            <p className="mt-1 text-sm text-white/75">
              {[state.card.student.major, t(`${state.card.subjects.length} subject${state.card.subjects.length === 1 ? "" : "s"}`, `${state.card.subjects.length} មុខវិជ្ជា`)].filter(Boolean).join(" · ")}
            </p>
            <Button type="button" size="lg" fullWidth leftIcon={file ? Send : Download} disabled={!file && state.left === 0} className={cn(GLASS_BUTTON, "mt-5 rounded-2xl")} onClick={openSheet}>
              {file ? t("Share my report", "ចែករំលែករបាយការណ៍") : t("Save my report", "រក្សាទុករបាយការណ៍")}
            </Button>
            <p className="mt-3 text-center text-xs text-white/75">
              {state.left > 0
                ? t(`${state.left} download${state.left === 1 ? "" : "s"} left this semester`, `នៅសល់ ${state.left} ដងទៀតក្នុងឆមាសនេះ`)
                : t("No downloads left this semester. Ask the Registrar's Office for another copy.", "អ្នកបានទាញយកអស់ហើយក្នុងឆមាសនេះ។ សូមទាក់ទងការិយាល័យសិក្សា ប្រសិនបើត្រូវការបន្ថែម។")}
            </p>
          </section>
          {state.card.subjects.map((s) => (
            <SubjectCard key={s.class_id} subject={s} startOpen={state.card.subjects.length === 1} />
          ))}
        </>
      )}

      {state.kind !== "loading" && <OfficeContact className="mt-2" />}

      {saving && <SaveReportSheet file={file} error={fileError} onRetry={() => void prepare()} onClose={() => setSaving(false)} />}
    </StudentApp>
  );
}

/** One subject: the total at a glance, tap for the details. */
function SubjectCard({ subject: s, startOpen }: { subject: ReportCardData["subjects"][number]; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const { t } = usePublicLang();
  const parts: [string, number | null, number][] = [
    [t("Attendance", "វត្តមាន"), s.attendance, s.max.attendance],
    [t("Homework, tests", "កិច្ចការ និងតេស្ត"), s.homework, s.max.homework],
    [t("Assignment", "កិច្ចការស្រាវជ្រាវ"), s.assignment, s.max.assignment],
    [t("Mid-term", "ពាក់កណ្តាលឆមាស"), s.midterm, s.max.midterm],
    [t("Semester exam", "ប្រឡងឆមាស"), s.final, s.max.final],
  ];
  // Before the semester exam is entered, a low total does not mean the student failed.
  const finished = s.final !== null;
  return (
    <div className="public-card overflow-hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 p-5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold leading-snug">{s.subject}</span>
          {s.lecturer && <span className="block truncate text-sm text-fg-muted">{s.lecturer}</span>}
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-2xl font-bold leading-none tabular-nums">{scoreText(s.total)}</span>
          <span className={cn("mt-1 block text-xs font-semibold", finished ? (s.passed ? "text-success" : "text-danger") : "text-fg-muted")}>
            {finished ? `${s.letter} · ${s.passed ? t("Pass", "ជាប់") : t("Fail", "ធ្លាក់")}` : t("so far", "មកទល់ពេលនេះ")}
          </span>
        </span>
        <ChevronDown size={20} className={cn("shrink-0 text-fg-muted transition-transform", open && "rotate-180")} />
      </button>

      <AlertNotice alert={s.alert} className="mx-5 mb-5" />

      {open && (
        <div className="border-t border-border p-5">
          <MarkCounts totals={s.totals} />
          {s.changed_days.length > 0 && <p className="mt-3 text-sm font-medium text-fg-muted">{changedDaysText(s.changed_days, (k) => t(DAY_KINDS[k].en, DAY_KINDS[k].kh))}</p>}
          <dl className="mt-5 flex flex-col gap-4 text-sm">
            {/* A part the lecturer does not use gives 0 marks. */}
            {parts
              .filter(([, , max]) => max > 0)
              .map(([label, value, max]) => (
                <div key={label}>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-fg-muted">{label}</dt>
                    <dd className="font-semibold tabular-nums">
                      {scoreText(value)} <span className="font-normal text-fg-muted">/ {max}</span>
                    </dd>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-active" aria-hidden="true">
                    <div className="h-full rounded-full bg-(--wu-gold)" style={{ width: `${Math.min(100, ((value ?? 0) / max) * 100)}%` }} />
                  </div>
                </div>
              ))}
          </dl>
        </div>
      )}
    </div>
  );
}

/** What the number of absences means for the student, in the registrar's colours. Also shown after a scan. */
export function AlertNotice({ alert, absences, className }: { alert: ReportCardData["subjects"][number]["alert"]; absences?: number; className?: string }) {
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
