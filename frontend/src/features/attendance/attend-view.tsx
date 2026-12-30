"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CircleX, Clock, QrCode, RefreshCw, Smartphone, type IconComponent } from "@/components/icons";
import { firstErrorMessage, PublicCard, PublicStatus, usePublicLang } from "@/components/public";
import { Button } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { phoneToken, publicAttendanceApi, statusInfo, type ScanResult } from "./api";
import { PhoneSignIn } from "./phone-sign-in";
import { MarkCounts, StudentApp, type Phone } from "./student-app";
import { AlertNotice } from "./student-report-view";
import { MarkLetter } from "./ui";

/** Why a scan was refused (backend AttendanceRefused::reason). */
type Problem = { reason: string; message: string };

type State =
  | { kind: "starting" }
  | { kind: "sign-in" }
  | { kind: "sending" }
  | { kind: "done"; result: ScanResult }
  | { kind: "guest"; result: ScanResult }
  | { kind: "problem"; problem: Problem };

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

/**
 * What the lecturer's QR code opens on the student's phone: /attend/{session}?t={token}.
 *
 * Signed in already on this phone → the page sends the scan straight away.
 * First time → student ID only; that links this phone to the ID (one phone per ID).
 * The server checks everything (code still current, on the class list, the right phone); this page
 * only shows the answer, in Khmer or English.
 */
export function AttendView({ session, token }: { session: string; token: string }) {
  const { t } = usePublicLang();
  const [phone, setPhone] = useState<Phone | null>(null);
  const [state, setState] = useState<State>({ kind: "starting" });
  const busy = useRef(false);

  const scan = useCallback(
    async (signedIn: Phone) => {
      if (busy.current) return;
      busy.current = true;
      try {
        setState({ kind: "sending" });
        const result = await publicAttendanceApi.scan(signedIn.token, { session, token });
        setState({ kind: "done", result });
      } catch (err) {
        const problem = toProblem(err);
        if (problem.reason === "signed_out") {
          // The registrar removed this phone's link (or it never had one): sign in again.
          phoneToken.clear();
          setPhone(null);
          setState({ kind: "sign-in" });
        } else {
          setState({ kind: "problem", problem });
        }
      } finally {
        busy.current = false;
      }
    },
    [session, token],
  );

  // Runs once when the page opens, through a ref: if `scan` ever changes between renders, the effect must
  // not run again and send the scan over and over until the rate limit refuses it.
  const scanRef = useRef(scan);
  useLayoutEffect(() => {
    scanRef.current = scan;
  });
  useEffect(() => {
    const saved = phoneToken.load();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the phone's saved sign-in once, after mount (localStorage is not available on the server)
    setPhone(saved);
    if (saved) void scanRef.current(saved);
    else setState({ kind: "sign-in" });
  }, [session, token]);

  if (state.kind === "sign-in") {
    return (
      <PhoneSignIn
        title={t("Class attendance", "ស្រង់វត្តមានថ្នាក់")}
        scan={{ session, token }}
        submitLabel={t("Sign in and check in", "ចូល និងស្រង់វត្តមាន")}
        onSignedIn={(p) => {
          phoneToken.save(p);
          setPhone(p);
          void scan(p);
        }}
        onCheckedIn={(result) => setState({ kind: "guest", result })}
      />
    );
  }
  // Checked in from another student's phone: nothing of this student is kept on it.
  if (state.kind === "guest") return <Result result={state.result} />;
  if (!phone) return <Checking />;

  return (
    <StudentApp phone={phone} reportLink>
      {(state.kind === "starting" || state.kind === "sending") && <Checking />}
      {state.kind === "done" && <Result result={state.result} />}
      {state.kind === "problem" && (
        <ProblemCard
          problem={state.problem}
          // An old code stays old: only a new scan helps.
          onRetry={["other_phone", "expired", "unpaid"].includes(state.problem.reason) ? undefined : () => void scan(phone)}
        />
      )}
    </StudentApp>
  );
}

function Checking() {
  const { t } = usePublicLang();
  return (
    <PublicCard className="public-no-footer flex flex-col items-center gap-4 py-14 text-center" aria-busy="true">
      <span className="public-icon size-16 animate-pulse rounded-3xl">
        <QrCode size={28} />
      </span>
      <p className="text-base font-semibold">{t("One moment…", "សូមរង់ចាំបន្តិច…")}</p>
    </PublicCard>
  );
}

function toProblem(err: unknown): Problem {
  const reason = err instanceof ApiError && err.data && typeof err.data === "object" && "reason" in err.data ? String((err.data as { reason: unknown }).reason) : "error";
  return { reason, message: firstErrorMessage(err) };
}

function Result({ result }: { result: ScanResult }) {
  const { t } = usePublicLang();
  const info = statusInfo(result.status)!;
  const word = t(info.en, info.kh);
  const tone = { present: "bg-success", late: "bg-warning", excused: "bg-danger", unexcused: "bg-danger" }[result.status];
  const lecturer = result.class.lecturer && t(result.class.lecturer, result.class.lecturer_kh || result.class.lecturer);
  const room = result.class.room && t(`Room ${result.class.room}`, `បន្ទប់ ${result.class.room}`);
  // A second scan in the same session counts for nothing, so it must not look like a new check-in.
  const said = result.already
    ? t(`Your attendance is already recorded as ${info.en}`, `វត្តមានរបស់អ្នកបានកត់ត្រារួចហើយថា ${info.kh}`)
    : t(`Your attendance has been recorded as ${info.en}`, `វត្តមានរបស់អ្នកបានកត់ត្រាថា ${info.kh}`);

  // One card that fills the phone's screen (StudentApp): the status takes whatever height the class details
  // leave. On the smallest phones (tiny) the status is one row, so nothing needs scrolling there either.
  return (
    <>
      <section className="public-card exam-rise flex flex-col overflow-hidden">
        <div className={cn("flex flex-1 flex-col items-center justify-center gap-4 px-5 py-4 text-center text-white short:gap-2 short:py-2.5 tiny:flex-row tiny:gap-4 tiny:text-left", result.already ? "bg-[#14264f]" : tone)}>
          <span aria-hidden="true" className="grid size-40 shrink-0 place-items-center rounded-full bg-white/20 text-8xl font-black leading-none short:size-24 short:text-6xl tiny:size-16 tiny:text-4xl">
            {info.letter}
          </span>
          <div className="min-w-0 tiny:flex-1">
            <p className="text-4xl font-bold leading-snug short:text-2xl tiny:text-xl">{word}</p>
            <p className="text-base short:text-sm">{[said, time(result.scanned_at)].filter(Boolean).join(" · ")}</p>
          </div>
          {result.periods > 1 && (
            <p className="shrink-0 rounded-full bg-black/15 px-4 py-1 text-sm font-semibold tiny:px-3 tiny:text-xs">{t(`Session ${result.period}`, `វគ្គទី${result.period}`)}</p>
          )}
        </div>
        <div className="p-4">
          <h2 className="text-base font-bold leading-snug">{result.class.subject}</h2>
          <p className="mb-3 text-sm text-fg-muted">{[lecturer, room].filter(Boolean).join(" · ")}</p>
          {result.periods > 1 && (
            <ul aria-label={t("Today", "ថ្ងៃនេះ")} className="mb-2 grid grid-cols-2 gap-2">
              {result.today.map((day) => (
                <li key={day.period} className="flex items-center justify-between gap-2 rounded-2xl border border-border px-3 py-2">
                  <span className="text-sm font-semibold">{t(`Session ${day.period}`, `វគ្គទី${day.period}`)}</span>
                  {day.status ? <MarkLetter status={day.status} /> : <span className="text-sm text-fg-muted">—</span>}
                </li>
              ))}
            </ul>
          )}
          <MarkCounts totals={result.totals} />
          {result.period < result.periods && (
            <p className="mt-3 flex items-center gap-2 text-sm font-medium text-info">
              <Clock size={18} className="shrink-0" />
              {t(`Scan again only when your lecturer shows session ${result.period + 1}.`, `សូមស្កេនម្តងទៀត តែនៅពេលសាស្ត្រាចារ្យបង្ហាញវគ្គទី${result.period + 1}ប៉ុណ្ណោះ។`)}
            </p>
          )}
        </div>
      </section>
      <AlertNotice alert={result.alert} absences={result.absences} />
    </>
  );
}

function ProblemCard({ problem, onRetry }: { problem: Problem; onRetry?: () => void }) {
  const { t } = usePublicLang();
  const titles: Record<string, [string, string, IconComponent]> = {
    expired: ["Code expired", "កូដផុតកំណត់", QrCode],
    other_phone: ["Linked to another phone", "បានភ្ជាប់ជាមួយទូរស័ព្ទផ្សេង", Smartphone],
    not_in_class: ["Not on this class list", "មិនមានឈ្មោះក្នុងបញ្ជីថ្នាក់", CircleX],
    unpaid: ["Please see the Registrar's Office", "សូមទាក់ទងការិយាល័យសិក្សា", CircleX],
    closed: ["Attendance closed", "បិទការស្រង់វត្តមាន", Clock],
  };
  const [en, km, icon] = titles[problem.reason] ?? ["Could not check in", "មិនអាចស្រង់វត្តមានបានទេ", CircleX];
  return (
    <PublicStatus icon={icon} tone={problem.reason === "expired" ? "warning" : "danger"} title={t(en, km)} description={problem.message}
      action={
        onRetry && (
          <Button type="button" size="lg" leftIcon={RefreshCw} className="h-12 rounded-2xl px-6 text-base font-semibold" onClick={onRetry}>
            {t("Try again", "ព្យាយាមម្តងទៀត")}
          </Button>
        )
      }
    />
  );
}
