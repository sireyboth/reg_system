"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CircleCheck, CircleX, Clock, LogOut, QrCode, RefreshCw, Smartphone, type IconComponent } from "@/components/icons";
import { firstErrorMessage, PublicBottomBar, PublicCard, PublicPageHeader, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { phoneToken, publicAttendanceApi, STATUSES, type ScanResult } from "./api";
import { PhoneSignIn } from "./phone-sign-in";
import { AlertNotice, ReportLink } from "./student-report-view";

type Phone = NonNullable<ReturnType<typeof phoneToken.load>>;

/** Why a scan was refused (backend AttendanceRefused::reason). */
type Problem = { reason: string; message: string };

type State =
  | { kind: "starting" }
  | { kind: "sign-in" }
  | { kind: "sending" }
  | { kind: "done"; result: ScanResult }
  | { kind: "problem"; problem: Problem };

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

/**
 * What the lecturer's QR code opens on the student's phone: /attend/{session}?t={token}.
 *
 * Signed in already on this phone → the page sends the scan straight away.
 * First time → student ID + portal password; that links this phone to the ID (one phone per ID).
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
  }, []);

  function signOut() {
    phoneToken.clear();
    setPhone(null);
    setState({ kind: "sign-in" });
  }

  if (!session || !token) {
    return <PublicStatus icon={QrCode} tone="warning" title={t("Scan the QR code in class", "សូមស្កេនកូដ QR នៅក្នុងថ្នាក់")} description={t("Open this page by scanning the code your lecturer shows, with your phone's camera.", "សូមបើកទំព័រនេះដោយស្កេនកូដដែលសាស្ត្រាចារ្យបង្ហាញ ដោយប្រើកាមេរ៉ាទូរស័ព្ទរបស់អ្នក។")} />;
  }

  return (
    <div className="public-no-footer">
      <PublicPageHeader icon={QrCode} title={t("Class attendance", "ស្រង់វត្តមានថ្នាក់")} description={phone ? `${phone.name_kh || phone.name_en || ""} · ${phone.student_code}` : t("Sign in once on your own phone", "ចូលប្រើម្តងលើទូរស័ព្ទផ្ទាល់ខ្លួនរបស់អ្នក")} />

      {state.kind === "sign-in" && (
        <PhoneSignIn
          submitLabel={t("Sign in and check in", "ចូល និងស្រង់វត្តមាន")}
          onSignedIn={(p) => {
            phoneToken.save(p);
            setPhone(p);
            void scan(p);
          }}
        />
      )}

      {(state.kind === "starting" || state.kind === "sending") && (
        <PublicCard className="flex flex-col items-center gap-4 py-10 text-center" aria-busy="true">
          <span className="public-icon size-14 animate-pulse rounded-2xl">
            <QrCode size={24} />
          </span>
          <p className="text-base font-semibold">
            {t("Recording your attendance…", "កំពុងកត់ត្រាវត្តមានរបស់អ្នក…")}
          </p>
          <Skeleton className="h-3 w-40" />
        </PublicCard>
      )}

      {state.kind === "done" && <Result result={state.result} />}

      {state.kind === "problem" && <ProblemCard problem={state.problem} />}

      {phone && state.kind !== "sign-in" && (
        <PublicBottomBar>
          {state.kind === "problem" && state.problem.reason !== "other_phone" && (
            <Button type="button" size="lg" leftIcon={RefreshCw} className="h-12 min-w-0 flex-1 rounded-2xl text-base font-semibold" onClick={() => void scan(phone)}>
              {t("Try again", "ព្យាយាមម្តងទៀត")}
            </Button>
          )}
          <Button type="button" size="lg" variant="outline" leftIcon={LogOut} className={cn("h-12 rounded-2xl", state.kind !== "problem" && "w-full")} onClick={signOut}>
            {t("Sign out", "ចាកចេញ")}
          </Button>
        </PublicBottomBar>
      )}
    </div>
  );
}

function toProblem(err: unknown): Problem {
  const reason = err instanceof ApiError && err.data && typeof err.data === "object" && "reason" in err.data ? String((err.data as { reason: unknown }).reason) : "error";
  return { reason, message: firstErrorMessage(err) };
}

function Result({ result }: { result: ScanResult }) {
  const { t } = usePublicLang();
  const late = result.status === "late";
  const look: { icon: IconComponent; title: string; tone: string } =
    result.status === "present"
      ? { icon: CircleCheck, title: t("Present", "វត្តមាន"), tone: "bg-success text-white" }
      : late
        ? { icon: Clock, title: t("Late", "យឺត"), tone: "bg-warning text-white" }
        : { icon: CircleX, title: result.status === "excused" ? t("Excused", "អវត្តមានមានច្បាប់") : t("Unexcused", "អវត្តមានឥតច្បាប់"), tone: "bg-danger text-white" };

  return (
    <div className="flex flex-col gap-4">
      <div className={cn("exam-rise flex flex-col items-center rounded-3xl px-6 py-8 text-center shadow-lg", look.tone)}>
        <look.icon size={48} />
        <p className="mt-3 text-3xl font-bold">{look.title}</p>
        <p className="mt-1 text-sm opacity-90">
          {result.already ? t("You had already checked in", "អ្នកបានស្រង់វត្តមានរួចហើយ") : t("Your attendance is recorded", "វត្តមានរបស់អ្នកត្រូវបានកត់ត្រា")}
          {result.scanned_at && ` · ${time(result.scanned_at)}`}
        </p>
        {result.periods > 1 && <p className="mt-3 rounded-full bg-black/15 px-3 py-1 text-sm font-semibold">{t(`Session ${result.period} of ${result.periods}`, `វគ្គទី${result.period} ក្នុងចំណោម ${result.periods}`)}</p>}
      </div>

      <AlertNotice alert={result.alert} absences={result.absences} />

      {result.class.next_at && (
        <PublicCard className="flex items-start gap-3">
          <Clock size={20} className="mt-0.5 shrink-0" />
          <p className="text-sm">{t(`Scan again for session ${result.period + 1}, from ${time(result.class.next_at)}.`, `សូមស្កេនម្តងទៀតសម្រាប់វគ្គទី${result.period + 1} ចាប់ពីម៉ោង ${time(result.class.next_at)}។`)}</p>
        </PublicCard>
      )}

      <PublicCard>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
          <dt className="text-fg-muted">{t("Subject", "មុខវិជ្ជា")}</dt>
          <dd className="font-semibold">{result.class.subject}</dd>
          {result.class.lecturer && (
            <>
              <dt className="text-fg-muted">{t("Lecturer", "សាស្ត្រាចារ្យ")}</dt>
              <dd>{t(result.class.lecturer, result.class.lecturer_kh || result.class.lecturer)}</dd>
            </>
          )}
          {result.class.room && (
            <>
              <dt className="text-fg-muted">{t("Room", "បន្ទប់")}</dt>
              <dd>{result.class.room}</dd>
            </>
          )}
          <dt className="text-fg-muted">{t("My attendance", "វត្តមានរបស់ខ្ញុំ")}</dt>
          <dd className="font-semibold tabular-nums">{STATUSES.map((x) => `${x.letter} ${result.totals[x.id]}`).join(" · ")}</dd>
        </dl>
      </PublicCard>
      <ReportLink />
    </div>
  );
}

function ProblemCard({ problem }: { problem: Problem }) {
  const { t } = usePublicLang();
  const titles: Record<string, [string, string, IconComponent]> = {
    expired: ["Code expired", "កូដផុតកំណត់", QrCode],
    other_phone: ["Linked to another phone", "បានភ្ជាប់ជាមួយទូរស័ព្ទផ្សេង", Smartphone],
    not_in_class: ["Not on this class list", "មិនមានឈ្មោះក្នុងបញ្ជីថ្នាក់", CircleX],
    closed: ["Attendance closed", "បិទការស្រង់វត្តមាន", Clock],
  };
  const [en, km, icon] = titles[problem.reason] ?? ["Could not check in", "មិនអាចស្រង់វត្តមានបានទេ", CircleX];
  return <PublicStatus icon={icon} tone={problem.reason === "expired" ? "warning" : "danger"} title={t(en, km)} description={problem.message} />;
}
