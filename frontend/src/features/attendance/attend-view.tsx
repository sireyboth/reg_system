"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CircleCheck, CircleX, Clock, Lock, LogOut, MapPin, QrCode, RefreshCw, Smartphone, type IconComponent } from "@/components/icons";
import { firstErrorMessage, PublicBottomBar, PublicCard, PublicPageHeader, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Input, PasswordInput, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { phoneToken, publicAttendanceApi, type ScanResult } from "./api";

type Phone = NonNullable<ReturnType<typeof phoneToken.load>>;

/** Why a scan was refused (backend AttendanceRefused::reason), plus the page's own location problems. */
type Problem = { reason: string; message: string };

type State =
  | { kind: "starting" }
  | { kind: "sign-in" }
  | { kind: "locating" }
  | { kind: "sending" }
  | { kind: "done"; result: ScanResult }
  | { kind: "problem"; problem: Problem };

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

/**
 * What the lecturer's QR code opens on the student's phone: /attend/{session}?t={token}.
 *
 * Signed in already on this phone → the page asks for the location and sends the scan straight away.
 * First time → student ID + portal password; that links this phone to the ID (one phone per ID).
 * The server checks everything (code still current, on the class list, inside the campus); this page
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
        setState({ kind: "locating" });
        const position = await locate();
        setState({ kind: "sending" });
        const result = await publicAttendanceApi.scan(signedIn.token, {
          session,
          token,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
        setState({ kind: "done", result });
      } catch (err) {
        const problem = toProblem(err, t);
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
    [session, token, t],
  );

  // Runs once when the page opens. `scan` changes on every render (the language helper `t` is a new
  // function each time), so the effect reads it through a ref: depending on it directly re-ran this effect
  // after every render and sent the scan over and over until the rate limit refused it.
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
        <SignIn
          onSignedIn={(p) => {
            phoneToken.save(p);
            setPhone(p);
            void scan(p);
          }}
        />
      )}

      {(state.kind === "starting" || state.kind === "locating" || state.kind === "sending") && (
        <PublicCard className="flex flex-col items-center gap-4 py-10 text-center" aria-busy="true">
          <span className="public-icon size-14 animate-pulse rounded-2xl">
            <MapPin size={24} />
          </span>
          <p className="text-base font-semibold">
            {state.kind === "sending" ? t("Recording your attendance…", "កំពុងកត់ត្រាវត្តមានរបស់អ្នក…") : t("Finding your location…", "កំពុងស្វែងរកទីតាំងរបស់អ្នក…")}
          </p>
          <p className="max-w-xs text-sm text-fg-muted">{t("Allow location if your phone asks. It is only used to check you are on campus.", "សូមអនុញ្ញាតទីតាំង ប្រសិនបើទូរស័ព្ទសួរ។ វាប្រើតែដើម្បីពិនិត្យថាអ្នកនៅក្នុងសាខាប៉ុណ្ណោះ។")}</p>
          <Skeleton className="h-3 w-40" />
        </PublicCard>
      )}

      {state.kind === "done" && <Result result={state.result} />}

      {state.kind === "problem" && <ProblemCard problem={state.problem} />}

      {phone && state.kind !== "sign-in" && (
        <PublicBottomBar>
          {state.kind === "problem" && state.problem.reason !== "other_phone" && (
            <Button type="button" size="lg" fullWidth leftIcon={RefreshCw} className="h-12 rounded-2xl text-base font-semibold" onClick={() => void scan(phone)}>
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

/** The phone's location, as exact as it can give (GPS). */
function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new LocationProblem("no_gps"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, (e) => reject(new LocationProblem(e.code === e.PERMISSION_DENIED ? "location_denied" : "location_failed")), {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    });
  });
}

class LocationProblem extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

function toProblem(err: unknown, t: (en: string, km: string) => string): Problem {
  if (err instanceof LocationProblem) {
    const messages: Record<string, [string, string]> = {
      location_denied: ["Location is blocked. Allow location for this site in your browser settings, then try again.", "ទីតាំងត្រូវបានបិទ។ សូមអនុញ្ញាតទីតាំងសម្រាប់គេហទំព័រនេះក្នុងការកំណត់កម្មវិធីរុករក រួចព្យាយាមម្តងទៀត។"],
      location_failed: ["Your location could not be found. Turn on GPS, move near a window and try again.", "រកទីតាំងរបស់អ្នកមិនឃើញទេ។ សូមបើក GPS ទៅជិតបង្អួច ហើយព្យាយាមម្តងទៀត។"],
      no_gps: ["This browser cannot share your location. Open the link in Chrome or Safari.", "កម្មវិធីរុករកនេះមិនអាចចែករំលែកទីតាំងបានទេ។ សូមបើកតំណក្នុង Chrome ឬ Safari។"],
    };
    const [en, km] = messages[err.reason];
    return { reason: err.reason, message: t(en, km) };
  }
  const reason = err instanceof ApiError && err.data && typeof err.data === "object" && "reason" in err.data ? String((err.data as { reason: unknown }).reason) : "error";
  return { reason, message: firstErrorMessage(err) };
}

/** First time on this phone: student ID + portal password. */
function SignIn({ onSignedIn }: { onSignedIn: (phone: Phone) => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await publicAttendanceApi.signIn(code.trim(), password));
    } catch (err) {
      setError(firstErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <PublicCard>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Input id="att-code" label={t("Student ID", "អត្តលេខនិស្សិត")} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="username" inputMode="text" required className="text-base" />
        <PasswordInput id="att-password" label={t("Password", "ពាក្យសម្ងាត់")} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className="text-base" />
        {error && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" fullWidth leftIcon={Lock} loading={busy} loadingText={t("Signing in…", "កំពុងចូល…")} className="h-12 rounded-2xl text-base font-semibold" disabled={!code.trim() || !password}>
          {t("Sign in and check in", "ចូល និងស្រង់វត្តមាន")}
        </Button>
        <p className="flex items-start gap-2 text-xs text-fg-muted">
          <Smartphone size={16} className="mt-0.5 shrink-0" />
          {t(
            "Use your own phone: your student ID will be linked to this phone, and only this phone can check in for you. Scan with the camera app, not Telegram.",
            "សូមប្រើទូរស័ព្ទផ្ទាល់ខ្លួន៖ អត្តលេខរបស់អ្នកនឹងត្រូវភ្ជាប់ជាមួយទូរស័ព្ទនេះ ហើយមានតែទូរស័ព្ទនេះទេដែលអាចស្រង់វត្តមានឲ្យអ្នកបាន។ សូមស្កេនដោយកម្មវិធីកាមេរ៉ា មិនមែន Telegram ទេ។",
          )}
        </p>
      </form>
    </PublicCard>
  );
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
      </div>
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
          <dt className="text-fg-muted">{t("Class starts", "ម៉ោងចូលរៀន")}</dt>
          <dd>{time(result.class.starts_at)}</dd>
          <dt className="text-fg-muted">{t("Late after", "យឺតក្រោយម៉ោង")}</dt>
          <dd>{time(result.class.late_at)}</dd>
        </dl>
      </PublicCard>
    </div>
  );
}

function ProblemCard({ problem }: { problem: Problem }) {
  const { t } = usePublicLang();
  const titles: Record<string, [string, string, IconComponent]> = {
    expired: ["Code expired", "កូដផុតកំណត់", QrCode],
    outside: ["Not on campus", "មិននៅក្នុងសាខា", MapPin],
    gps_rough: ["Location not exact", "ទីតាំងមិនច្បាស់", MapPin],
    location_denied: ["Location blocked", "ទីតាំងត្រូវបានបិទ", MapPin],
    location_failed: ["No location", "រកទីតាំងមិនឃើញ", MapPin],
    no_gps: ["No location", "រកទីតាំងមិនឃើញ", MapPin],
    other_phone: ["Linked to another phone", "បានភ្ជាប់ជាមួយទូរស័ព្ទផ្សេង", Smartphone],
    not_in_class: ["Not on this class list", "មិនមានឈ្មោះក្នុងបញ្ជីថ្នាក់", CircleX],
    closed: ["Attendance closed", "បិទការស្រង់វត្តមាន", Clock],
  };
  const [en, km, icon] = titles[problem.reason] ?? ["Could not check in", "មិនអាចស្រង់វត្តមានបានទេ", CircleX];
  return <PublicStatus icon={icon} tone={problem.reason === "expired" || problem.reason === "gps_rough" ? "warning" : "danger"} title={t(en, km)} description={problem.message} />;
}
