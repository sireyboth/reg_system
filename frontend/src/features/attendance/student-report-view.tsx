"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CircleX, Download, GraduationCap, LogOut, QrCode, TriangleExclamationPoint } from "@/components/icons";
import { firstErrorMessage, PublicBottomBar, PublicCard, PublicPageHeader, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Skeleton, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { phoneToken, publicAttendanceApi, statusInfo, STATUSES, type ReportCardData } from "./api";
import { PhoneSignIn } from "./phone-sign-in";
import { preparePdf, saveReportCards } from "./report-card-pdf";
import { ALERT_COLOURS, scoreText } from "./ui";

type Phone = NonNullable<ReturnType<typeof phoneToken.load>>;
type State = { kind: "loading" } | { kind: "sign-in" } | { kind: "ready"; card: ReportCardData; left: number } | { kind: "problem"; reason: string; message: string };

const reasonOf = (err: unknown) => (err instanceof ApiError && err.data && typeof err.data === "object" && "reason" in err.data ? String((err.data as { reason: unknown }).reason) : "error");

/**
 * The student's report card (/attendance-report): scores and attendance of every subject this semester. Opens
 * only on the phone the student checks in with, because the sign-in password is the same for everybody.
 */
export function StudentReportView() {
  const { t } = usePublicLang();
  const toast = useToast();
  const [phone, setPhone] = useState<Phone | null>(null);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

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

  async function download() {
    if (busy || !phone || state.kind !== "ready") return;
    setBusy(true);
    try {
      await preparePdf();
      const { data, downloads_left } = await publicAttendanceApi.downloadReport(phone.token);
      setState({ kind: "ready", card: data, left: downloads_left });
      await saveReportCards([data], `report-card-${data.student.student_code}-Y${data.year_level}S${data.semester}.pdf`);
    } catch (err) {
      toast.error(firstErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    phoneToken.clear();
    setPhone(null);
    setState({ kind: "sign-in" });
  }

  return (
    <div className="public-no-footer">
      <PublicPageHeader
        icon={GraduationCap}
        title={t("My report card", "របាយការណ៍សិក្សារបស់ខ្ញុំ")}
        description={
          state.kind === "ready"
            ? `${t(state.card.student.name_en || "", state.card.student.name_kh || state.card.student.name_en || "")} · ${state.card.student.student_code}`
            : t("Scores and attendance this semester", "ពិន្ទុ និងវត្តមានក្នុងឆមាសនេះ")
        }
      />

      {state.kind === "loading" && (
        <div className="flex flex-col gap-4" role="status" aria-label={t("Loading", "កំពុងផ្ទុក")}>
          <Skeleton className="h-24 rounded-3xl" />
          <Skeleton className="h-56 rounded-3xl" />
          <Skeleton className="h-56 rounded-3xl" />
        </div>
      )}

      {state.kind === "sign-in" && (
        <PhoneSignIn
          submitLabel={t("Sign in", "ចូល")}
          onSignedIn={(p) => {
            phoneToken.save(p);
            setPhone(p);
            void load(p);
          }}
        />
      )}

      {state.kind === "problem" && (
        <PublicStatus
          icon={state.reason === "scan_first" ? QrCode : CircleX}
          tone={state.reason === "error" ? "danger" : "warning"}
          title={state.reason === "scan_first" ? t("Check in to a class first", "សូមស្រង់វត្តមានក្នុងថ្នាក់ជាមុនសិន") : t("No report yet", "មិនទាន់មានរបាយការណ៍")}
          description={state.message}
          action={
            state.reason === "error" && phone ? (
              <Button variant="outline" onClick={() => void load(phone)}>
                {t("Try again", "ព្យាយាមម្តងទៀត")}
              </Button>
            ) : undefined
          }
        />
      )}

      {state.kind === "ready" && (
        <div className="flex flex-col gap-4">
          <PublicCard className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm text-fg-muted">{t("Semester", "ឆមាស")}</p>
              <p className="text-lg font-bold">{t(`Year ${state.card.year_level}, Semester ${state.card.semester}`, `ឆ្នាំទី${state.card.year_level} ឆមាសទី${state.card.semester}`)}</p>
            </div>
            <div className="text-right">
              <p className="text-sm text-fg-muted">{t("Subjects", "មុខវិជ្ជា")}</p>
              <p className="text-lg font-bold tabular-nums">{state.card.subjects.length}</p>
            </div>
          </PublicCard>
          {state.card.subjects.map((s) => (
            <SubjectCard key={s.class_id} subject={s} />
          ))}
          <p className="px-2 text-center text-sm text-fg-muted">
            {state.left > 0
              ? t(`You can download this report ${state.left} more time${state.left === 1 ? "" : "s"} this semester.`, `អ្នកអាចទាញយករបាយការណ៍នេះបាន ${state.left} ដងទៀតក្នុងឆមាសនេះ។`)
              : t("You have used your 3 downloads this semester. Ask the Registrar's Office for another copy.", "អ្នកបានទាញយកអស់ 3 ដងហើយក្នុងឆមាសនេះ។ សូមទាក់ទងការិយាល័យសិក្សា ប្រសិនបើត្រូវការបន្ថែម។")}
          </p>
        </div>
      )}

      {phone && state.kind !== "sign-in" && (
        <PublicBottomBar>
          {state.kind === "ready" && (
            <Button type="button" size="lg" leftIcon={Download} loading={busy} loadingText={t("Preparing…", "កំពុងរៀបចំ…")} disabled={state.left === 0} className="h-12 min-w-0 flex-1 rounded-2xl text-base font-semibold" onClick={() => void download()}>
              {t("Download PDF", "ទាញយក PDF")}
            </Button>
          )}
          <Button type="button" size="lg" variant="outline" leftIcon={LogOut} className={cn("h-12 rounded-2xl", state.kind !== "ready" && "w-full")} onClick={signOut}>
            {t("Sign out", "ចាកចេញ")}
          </Button>
        </PublicBottomBar>
      )}
    </div>
  );
}

function SubjectCard({ subject: s }: { subject: ReportCardData["subjects"][number] }) {
  const { t } = usePublicLang();
  const parts: [string, number | null, number][] = [
    [t("Attendance", "វត្តមាន"), s.attendance, 10],
    [t("Homework, tests", "កិច្ចការ និងតេស្ត"), s.homework, 10],
    [t("Assignment", "កិច្ចការស្រាវជ្រាវ"), s.assignment, 15],
    [t("Mid-term", "ពាក់កណ្តាលឆមាស"), s.midterm, 15],
    [t("Semester exam", "ប្រឡងឆមាស"), s.final, 50],
  ];
  // Before the semester exam is entered, a low total does not mean the student failed.
  const finished = s.final !== null;
  return (
    <PublicCard>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold leading-snug">{s.subject}</h2>
          {s.lecturer && <p className="text-sm text-fg-muted">{s.lecturer}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-bold leading-none tabular-nums">{scoreText(s.total)}</p>
          <p className={cn("mt-1 text-sm font-semibold", finished && (s.passed ? "text-success" : "text-danger"))}>
            {finished ? `${s.letter} · ${s.passed ? t("Pass", "ជាប់") : t("Fail", "ធ្លាក់")}` : t("so far", "មកទល់ពេលនេះ")}
          </p>
        </div>
      </div>

      <AlertNotice alert={s.alert} className="mt-4" />

      <ul className="mt-4 grid grid-cols-4 gap-2 text-center">
        {STATUSES.map((st) => (
          <li key={st.id} className={cn("rounded-xl px-1 py-2", st.className)}>
            <p className="text-lg font-bold leading-tight tabular-nums">{s.totals[st.id]}</p>
            <p className="text-xs leading-snug">{t(statusInfo(st.id)!.en, { present: "វត្តមាន", late: "យឺត", excused: "មានច្បាប់", unexcused: "ឥតច្បាប់" }[st.id])}</p>
          </li>
        ))}
      </ul>

      <dl className="mt-4 divide-y divide-border text-sm">
        {parts.map(([label, value, max]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">
              {scoreText(value)} <span className="font-normal text-fg-muted">/ {max}</span>
            </dd>
          </div>
        ))}
      </dl>
    </PublicCard>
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

/** Link from the check-in page. */
export function ReportLink() {
  const { t } = usePublicLang();
  return (
    <Link href="/attendance-report" className="public-card flex min-h-14 items-center gap-3 px-5 text-base font-semibold">
      <GraduationCap size={20} />
      {t("My report card", "របាយការណ៍សិក្សារបស់ខ្ញុំ")}
    </Link>
  );
}
