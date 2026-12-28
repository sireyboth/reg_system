"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, FileStack, FileText, History, Lock, LogOut, Paperclip, Phone, RefreshCw, Send, User, X } from "@/components/icons";
import { firstErrorMessage, GLASS_CARD, GLASS_INPUT, KbachBackdrop, PublicBottomBar, usePublicLang, LOGIN_BUTTON, SignedOutCard } from "@/components/public";
import { Button, Checkbox, Drawer, Input, PasswordInput, Select, Skeleton } from "@/components/ui";
import { useExamDates } from "@/features/exams/student-exam-schedule";
import { Textarea } from "@/features/students/shared";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { docsPortalApi, docsSession, fileSize, type PortalProfile, type PortalRegistration, type RequestType, type StudentRequest } from "./api";
import { RequestReceipt } from "./request-receipt";
import { addDaysIso, LONG_LEAVE_MIN_DAYS, REQUEST_STATUSES, REQUEST_TYPES, StatusPill, todayIso } from "./request-meta";

type Session = { token: string; profile: PortalProfile };

/** Largest attachment the server accepts (StudentRequest::ATTACHMENT_RULES). */
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ATTACHMENT_TYPES = ["application/pdf", "image/jpeg", "image/png"];

const SYSTEM_NAME = { en: "Digital Docs", km: "ឯកសារឌីជីថល" };

/**
 * Digital Docs portal (/docs), laid out like a phone app. The student signs in with their student ID
 * and the password the office gives every student (WU@123456 by default), sends a Drop Out or
 * Long Leave request, gets a receipt with a QR code, and follows every request in their history.
 */
export function DocsPortalView() {
  const [session, setSession] = useState<Session | null>(null);
  const [resuming, setResuming] = useState(true);
  const [endedMessage, setEndedMessage] = useState<string | null>(null);
  const [left, setLeft] = useState(false);

  // Signed in before a refresh: carry on with the same token.
  useEffect(() => {
    const token = docsSession.load();
    (token ? docsPortalApi.me(token).then((profile) => setSession({ token, profile })) : Promise.resolve()).catch(() => docsSession.clear()).finally(() => setResuming(false));
  }, []);

  const signOut = useCallback((message: string | null = null) => {
    setSession((current) => {
      if (current) void docsPortalApi.logout(current.token).catch(() => undefined);
      return null;
    });
    docsSession.clear();
    setEndedMessage(message);
    setLeft(!message); // no message: the student chose to leave
    window.scrollTo({ top: 0 });
  }, []);

  if (resuming) return <PortalSkeleton />;
  if (left) return <SignedOutCard onSignIn={() => setLeft(false)} />;
  if (!session)
    return (
      <SignIn
        notice={endedMessage}
        onSignedIn={(next) => {
          docsSession.save(next.token);
          setEndedMessage(null);
          setSession(next);
        }}
      />
    );
  return <Portal session={session} onSignOut={signOut} />;
}

/* ───────────────────────────── Sign in ───────────────────────────── */

function SignIn({ notice, onSignedIn }: { notice: string | null; onSignedIn: (session: Session) => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await docsPortalApi.login(code.trim(), password);
      onSignedIn({ token: res.token, profile: res.data }); // this screen closes, so busy is not reset
    } catch (err) {
      setError(firstErrorMessage(err, t));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-12rem)] w-full max-w-md flex-col justify-center py-2">
      <KbachBackdrop />
      <div data-accent="wu" className={cn(GLASS_CARD, "sm:p-8")}>
        <div className="mb-6 text-center">
          <span className="public-icon mx-auto mb-4 size-16 rounded-2xl">
            <FileStack size={28} aria-hidden="true" />
          </span>
          <h1 className="text-2xl leading-snug font-bold tracking-tight text-fg">{t(SYSTEM_NAME.en, SYSTEM_NAME.km)}</h1>
          <p className="mt-0.5 text-sm font-semibold text-(--wu-gold)">{t(SYSTEM_NAME.km, SYSTEM_NAME.en)}</p>
          <p className="mx-auto mt-3 max-w-xs text-sm text-fg-muted">
            {t("Sign in to send a Drop Out or Long Leave request and follow your requests.", "ចូលដើម្បីផ្ញើពាក្យសុំឈប់សិក្សា ឬសុំច្បាប់ឈប់សម្រាករយៈពេលវែង និងតាមដានពាក្យស្នើសុំរបស់អ្នក។")}
          </p>
        </div>

        <form onSubmit={signIn} className="space-y-4">
          {notice && <Notice tone="warning">{notice}</Notice>}
          <Input
            label={t("Student ID", "អត្តលេខនិស្សិត")}
            placeholder="0022909"
            leftIcon={User}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            autoFocus
            autoComplete="username"
            autoCapitalize="characters"
            spellCheck={false}
            className={GLASS_INPUT}
          />
          <PasswordInput
            label={t("Password", "ពាក្យសម្ងាត់")}
            placeholder={t("Password", "ពាក្យសម្ងាត់")}
            leftIcon={Lock}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className={GLASS_INPUT}
          />
          {error && <Notice tone="danger">{error}</Notice>}
          <Button
            type="submit"
            size="lg"
            fullWidth
            className={LOGIN_BUTTON}
            loading={busy}
            loadingText={t("Signing in…", "កំពុងចូល…")}
            disabled={!code.trim() || !password}
          >
            {t("Sign in", "ចូល")}
          </Button>
        </form>
        <p className="mt-5 text-center text-xs text-fg-muted">{t("Your first password is 123.", "ពាក្យសម្ងាត់ដំបូងគឺ 123។")}{" "}<a href="/my-calendar" className="font-semibold underline underline-offset-2">{t("Change it", "ប្តូរពាក្យសម្ងាត់")}</a></p>
      </div>
    </div>
  );
}

/* ───────────────────────────── Signed in ───────────────────────────── */

type Screen = { kind: "home" } | { kind: "form"; type: RequestType };

function Portal({ session, onSignOut }: { session: Session; onSignOut: (message?: string | null) => void }) {
  const { t } = usePublicLang();
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const [history, setHistory] = useState<StudentRequest[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [opened, setOpened] = useState<{
    request: StudentRequest;
    justSent: boolean;
  } | null>(null);

  /** A 401 means the sign-in ended (after a few hours): back to the sign-in screen. */
  const handleAuthError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut(err.message);
        return true;
      }
      return false;
    },
    [onSignOut],
  );

  const fetchHistory = useCallback(
    () =>
      docsPortalApi
        .requests(session.token)
        .then((list) => {
          setHistory(list);
          setHistoryError(null);
        })
        .catch((err) => !handleAuthError(err) && setHistoryError(firstErrorMessage(err, t))),
    [session.token, handleAuthError, t],
  );

  // Loaded once when signed in; the Refresh button loads it again.
  const token = session.token;
  useEffect(() => {
    void fetchHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sign-in, not again on a language switch
  }, [token]);

  const loadHistory = () => {
    setHistoryError(null);
    void fetchHistory();
  };

  const go = (next: Screen) => {
    setScreen(next);
    window.scrollTo({ top: 0 });
  };

  if (screen.kind === "form")
    return (
      <RequestFormScreen
        key={screen.type}
        type={screen.type}
        token={session.token}
        registrations={session.profile.registrations}
        onBack={() => go({ kind: "home" })}
        onAuthError={handleAuthError}
        onSent={(request) => {
          setHistory((list) => [request, ...(list ?? [])]);
          go({ kind: "home" });
          setOpened({ request, justSent: true });
        }}
      />
    );

  const pending = history?.filter((r) => r.status === "pending").length ?? 0;

  return (
    // Phone: one column. Computer (lg, `.public-wide` widens the page): the student card and sign out
    // on the left, kept in view while scrolling; new requests and the history on the right.
    <div className="public-wide mx-auto w-full max-w-lg pb-4 lg:grid lg:max-w-none lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:items-start lg:gap-10">
      <aside className="space-y-4 lg:sticky lg:top-24">
        <StudentHeader profile={session.profile} pending={pending} total={history?.length} />
        <div className="hidden lg:block">
          <Button type="button" variant="outline" size="lg" fullWidth leftIcon={LogOut} className="h-12 rounded-2xl" onClick={() => onSignOut()}>
            {t("Sign out", "ចាកចេញ")}
          </Button>
          <p className="mt-3 text-center text-xs text-fg-muted">{t("Sign out when you finish, especially on a shared computer.", "សូមចាកចេញនៅពេលរួចរាល់ ជាពិសេសនៅលើកុំព្យូទ័ររួម។")}</p>
        </div>
      </aside>

      <div className="mt-5 space-y-6 lg:mt-0">
        <section aria-labelledby="new-request" className="exam-rise">
          <h2 id="new-request" className="mb-3 text-base font-semibold">
            {t("New request", "ពាក្យស្នើសុំថ្មី")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(REQUEST_TYPES) as RequestType[]).map((type) => {
              const meta = REQUEST_TYPES[type];
              const TypeIcon = meta.icon;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => go({ kind: "form", type })}
                  className="public-card group flex items-center gap-4 p-4 text-left transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.99]"
                >
                  <span className="public-icon size-12 shrink-0 rounded-2xl">
                    <TypeIcon size={22} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-snug">{t(meta.title.en, meta.title.km)}</span>
                    <span className="mt-0.5 block text-sm text-fg-muted">{t(meta.description.en, meta.description.km)}</span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="my-requests" className="exam-rise">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="my-requests" className="flex items-center gap-2 text-base font-semibold">
              <History size={18} aria-hidden="true" />
              {t("My requests", "ពាក្យស្នើសុំរបស់ខ្ញុំ")}
            </h2>
            <Button type="button" variant="ghost" size="sm" leftIcon={RefreshCw} onClick={loadHistory} aria-label={t("Refresh", "ផ្ទុកឡើងវិញ")}>
              {t("Refresh", "ផ្ទុកឡើងវិញ")}
            </Button>
          </div>
          <HistoryList history={history} error={historyError} onRetry={loadHistory} onOpen={(request) => setOpened({ request, justSent: false })} />
        </section>
      </div>

      <PublicBottomBar phoneOnly>
        <Button type="button" variant="outline" size="lg" fullWidth leftIcon={LogOut} className="h-12 rounded-2xl" onClick={() => onSignOut()}>
          {t("Sign out", "ចាកចេញ")}
        </Button>
      </PublicBottomBar>

      {opened && <ReceiptDrawer request={opened.request} justSent={opened.justSent} token={session.token} onClose={() => setOpened(null)} />}
    </div>
  );
}

/** Coloured "who" card at the top, like the exam schedule's pass. */
function StudentHeader({ profile, pending, total }: { profile: PortalProfile; pending: number; total: number | undefined }) {
  const { t, km } = usePublicLang();
  const main = profile.registrations[0];
  const name = main ? (km ? main.name_kh || main.name_en : main.name_en) : profile.student_code;
  const other = main ? (km ? main.name_en : main.name_kh) : null;

  return (
    <section aria-label={t("Student", "និស្សិត")} className="public-pass exam-active exam-rise relative isolate overflow-hidden rounded-[28px] p-5">
      <span aria-hidden="true" className="public-gold-line absolute inset-x-8 top-0 opacity-80" />
      <p className="public-gold text-sm font-medium">{t(SYSTEM_NAME.en, SYSTEM_NAME.km)}</p>
      <p className="mt-0.5 truncate text-xl leading-tight font-bold">{name}</p>
      {other && other !== name && <p className="truncate text-sm opacity-85">{other}</p>}
      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-white/10 px-3 py-1 font-mono tabular-nums ring-1 ring-white/15">{profile.student_code}</span>
        {main?.major && <span className="rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/15">{km ? main.major.name_kh || main.major.name_en : main.major.name_en}</span>}
        {main?.batch && (
          <span className="rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/15">
            {t("Batch", "ជំនាន់")} {main.batch.code || main.batch.name_en}
          </span>
        )}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-white/8 px-3 py-2 ring-1 ring-white/10">
          <dt className="text-xs opacity-80">{t("Waiting for review", "កំពុងរង់ចាំពិនិត្យ")}</dt>
          <dd className="text-2xl font-bold tabular-nums">{total === undefined ? "–" : pending}</dd>
        </div>
        <div className="rounded-2xl bg-white/8 px-3 py-2 ring-1 ring-white/10">
          <dt className="text-xs opacity-80">{t("All requests", "ពាក្យស្នើសុំទាំងអស់")}</dt>
          <dd className="text-2xl font-bold tabular-nums">{total ?? "–"}</dd>
        </div>
      </dl>
    </section>
  );
}

function HistoryList({ history, error, onRetry, onOpen }: { history: StudentRequest[] | null; error: string | null; onRetry: () => void; onOpen: (r: StudentRequest) => void }) {
  const { t } = usePublicLang();
  const dates = useExamDates();

  if (error && !history)
    return (
      <div className="public-card flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm text-danger">{error}</p>
        <Button type="button" variant="outline" size="sm" leftIcon={RefreshCw} onClick={onRetry}>
          {t("Try again", "ព្យាយាមម្តងទៀត")}
        </Button>
      </div>
    );
  if (!history)
    return (
      <div className="space-y-2" aria-busy="true">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-[76px] rounded-2xl" />
        ))}
      </div>
    );
  if (history.length === 0)
    return (
      <div className="public-card flex flex-col items-center px-6 py-8 text-center">
        <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary-soft-fg">
          <FileText size={22} aria-hidden="true" />
        </span>
        <p className="font-semibold">{t("No requests yet", "មិនទាន់មានពាក្យស្នើសុំនៅឡើយ")}</p>
        <p className="mt-1 text-sm text-fg-muted">{t("Requests you send will appear here with their status.", "ពាក្យស្នើសុំដែលអ្នកផ្ញើនឹងបង្ហាញនៅទីនេះ ជាមួយស្ថានភាពរបស់វា។")}</p>
      </div>
    );

  return (
    <ul className="public-card divide-y divide-border overflow-hidden p-0">
      {history.map((request) => {
        const meta = REQUEST_TYPES[request.type];
        const TypeIcon = meta.icon;
        const status = REQUEST_STATUSES[request.status];
        return (
          <li key={request.id}>
            <button
              type="button"
              onClick={() => onOpen(request)}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-muted text-fg-muted ring-1 ring-border">
                <TypeIcon size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{t(meta.title.en, meta.title.km)}</span>
                <span className="block truncate text-sm text-fg-muted">
                  <span className="font-mono tabular-nums">{request.reference}</span> · {dates.full(request.submitted_at.slice(0, 10))}
                </span>
              </span>
              <StatusPill size="sm" status={request.status} label={t(status.label.en, status.label.km)} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ReceiptDrawer({ request, justSent, token, onClose }: { request: StudentRequest; justSent: boolean; token: string; onClose: () => void }) {
  const { t } = usePublicLang();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openAttachment = async () => {
    if (opening) return;
    setOpening(true);
    setError(null);
    try {
      await docsPortalApi.openAttachment(token, request.id);
    } catch (err) {
      setError(firstErrorMessage(err, t));
    } finally {
      setOpening(false);
    }
  };

  return (
    <Drawer
      open
      size="lg"
      onClose={onClose}
      title={justSent ? t("Request sent", "បានផ្ញើពាក្យស្នើសុំ") : t("Request details", "ព័ត៌មានពាក្យស្នើសុំ")}
      description={justSent ? t("Keep this number or take a screenshot. The office will review your request.", "សូមរក្សាលេខនេះ ឬថតអេក្រង់ទុក។ ការិយាល័យនឹងពិនិត្យពាក្យស្នើសុំរបស់អ្នក។") : undefined}
      footer={
        <>
          <Button variant="outline" leftIcon={Paperclip} loading={opening} onClick={() => void openAttachment()}>
            {t("View attachment", "មើលឯកសារភ្ជាប់")}
          </Button>
          <Button onClick={onClose}>{t("Done", "រួចរាល់")}</Button>
        </>
      }
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <RequestReceipt request={request} />
    </Drawer>
  );
}

/* ───────────────────────────── Request form ───────────────────────────── */

function RequestFormScreen({
  type,
  token,
  registrations,
  onBack,
  onSent,
  onAuthError,
}: {
  type: RequestType;
  token: string;
  registrations: PortalRegistration[];
  onBack: () => void;
  onSent: (request: StudentRequest) => void;
  onAuthError: (err: unknown) => boolean;
}) {
  const { t, km } = usePublicLang();
  const meta = REQUEST_TYPES[type];
  const TypeIcon = meta.icon;
  const [studentId, setStudentId] = useState(registrations[0]?.id ?? 0);
  const registration = registrations.find((r) => r.id === studentId) ?? registrations[0];
  const [phone, setPhone] = useState(registration?.phone ?? "");
  const [date, setDate] = useState(todayIso());
  // Long Leave only: when the student comes back, at least LONG_LEAVE_MIN_DAYS after the request date.
  const isLongLeave = type === "long_leave";
  const [returnDate, setReturnDate] = useState("");
  const earliestReturn = date ? addDaysIso(date, LONG_LEAVE_MIN_DAYS) : "";
  const dates = useExamDates();
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const returnDateRule = earliestReturn
    ? t(
        `At least ${LONG_LEAVE_MIN_DAYS} days after the request date: ${dates.full(earliestReturn)} or later.`,
        `យ៉ាងហោចណាស់ ${LONG_LEAVE_MIN_DAYS} ថ្ងៃក្រោយកាលបរិច្ឆេទស្នើសុំ៖ ចាប់ពី ${dates.full(earliestReturn)}។`,
      )
    : "";

  const pickFile = (picked: File | undefined) => {
    if (!picked) return;
    if (!ATTACHMENT_TYPES.includes(picked.type)) {
      setErrors((e) => ({
        ...e,
        attachment: t("Attach a PDF, JPG or PNG file.", "សូមភ្ជាប់ឯកសារ PDF, JPG ឬ PNG។"),
      }));
      return;
    }
    if (picked.size > MAX_ATTACHMENT_BYTES) {
      setErrors((e) => ({
        ...e,
        attachment: t("The file is larger than 5 MB. Choose a smaller one.", "ឯកសារធំជាង 5 MB។ សូមជ្រើសរើសឯកសារតូចជាងនេះ។"),
      }));
      return;
    }
    setFile(picked);
    setErrors((e) => ({ ...e, attachment: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    // Same checks as the server, so the student sees every missing field at once.
    const next: Record<string, string | undefined> = {};
    if (!phone.trim()) next.phone = t("Enter your phone number.", "សូមបញ្ចូលលេខទូរស័ព្ទរបស់អ្នក។");
    if (!date) next.request_date = t("Choose the request date.", "សូមជ្រើសរើសកាលបរិច្ឆេទស្នើសុំ។");
    if (isLongLeave && !returnDate) next.return_date = t("Choose the date you will come back.", "សូមជ្រើសរើសកាលបរិច្ឆេទដែលអ្នកនឹងត្រឡប់មកវិញ។");
    else if (isLongLeave && earliestReturn && returnDate < earliestReturn) next.return_date = returnDateRule;
    if (!reason.trim()) next.reason = t("Write the reason for your request.", "សូមសរសេរមូលហេតុនៃការស្នើសុំរបស់អ្នក។");
    if (!file) next.attachment = t("Attach your signed document.", "សូមភ្ជាប់ឯកសារដែលបានចុះហត្ថលេខា។");
    if (!acknowledged) next.acknowledged = t("Please tick the box to confirm.", "សូមធីកប្រអប់ដើម្បីបញ្ជាក់។");
    setErrors(next);
    if (Object.values(next).some(Boolean) || !file || !registration) return;

    setBusy(true);
    try {
      const sent = await docsPortalApi.submit(token, {
        type,
        student_id: registration.id,
        phone: phone.trim(),
        request_date: date,
        return_date: isLongLeave ? returnDate : undefined,
        reason: reason.trim(),
        attachment: file,
      });
      onSent(sent); // this screen closes
    } catch (err) {
      if (onAuthError(err)) return;
      if (err instanceof ApiError && err.isValidation) {
        const fields = ["phone", "request_date", "return_date", "reason", "attachment", "acknowledged", "student_id", "type"] as const;
        const found = Object.fromEntries(fields.map((f) => [f, err.fieldError(f)]));
        setErrors(found.type || found.student_id ? { ...found, form: found.type ?? found.student_id } : found);
      } else {
        setErrors({ form: firstErrorMessage(err, t) });
      }
      setBusy(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const registrationLabel = (r: PortalRegistration) =>
    [r.major ? (km ? r.major.name_kh || r.major.name_en : r.major.name_en) : null, r.batch ? `${t("Batch", "ជំនាន់")} ${r.batch.code || r.batch.name_en}` : null]
      .filter(Boolean)
      .join(" · ");

  return (
    // Phone: one column. Computer (lg): who the request is from on the left, kept in view; the fields,
    // the tick box and the buttons on the right (the bottom bar is for phones only).
    <form
      onSubmit={submit}
      noValidate
      className="public-wide mx-auto w-full max-w-lg pb-4 lg:grid lg:max-w-none lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:items-start lg:gap-10"
    >
      <aside className="space-y-4 lg:sticky lg:top-24">
        <div className="exam-rise flex items-center gap-3">
          <span className="public-icon size-12 shrink-0 rounded-2xl">
            <TypeIcon size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl leading-tight font-bold">{t(meta.title.en, meta.title.km)}</h1>
            <p className="text-sm text-fg-muted">{t(meta.title.km, meta.title.en)}</p>
          </div>
        </div>

        {/* Who: found from the student ID they signed in with. Not editable here. */}
        <section className="public-card exam-rise space-y-3 p-4">
          <h2 className="text-sm font-semibold text-fg-muted">{t("Your information", "ព័ត៌មានរបស់អ្នក")}</h2>
          {registrations.length > 1 && (
            <Select
              label={t("Which registration is this for?", "សម្រាប់ការចុះឈ្មោះមួយណា?")}
              value={String(studentId)}
              onValueChange={(value) => {
                const next = registrations.find((r) => String(r.id) === value);
                if (!next) return;
                setStudentId(next.id);
                if (!phone.trim() || phone === registration?.phone) setPhone(next.phone ?? "");
              }}
              options={registrations.map((r) => ({
                value: String(r.id),
                label: registrationLabel(r) || r.student_code,
              }))}
              error={errors.student_id}
            />
          )}
          {registration && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Info label={t("Student ID", "អត្តលេខនិស្សិត")} value={<span className="font-mono tabular-nums">{registration.student_code}</span>} />
              <Info label={t("Name", "ឈ្មោះ")} value={km ? registration.name_kh || registration.name_en : registration.name_en} />
              <Info label={t("Major", "ជំនាញ")} value={registration.major ? (km ? registration.major.name_kh || registration.major.name_en : registration.major.name_en) : "—"} />
              <Info label={t("Batch", "ជំនាន់")} value={registration.batch ? registration.batch.code || registration.batch.name_en : "—"} />
              {registration.year_level && (
                <Info
                  label={t("Year / Semester", "ឆ្នាំ / ឆមាស")}
                  value={`${t("Year", "ឆ្នាំទី")} ${registration.year_level}${registration.semester ? ` · ${t("Semester", "ឆមាស")} ${registration.semester}` : ""}`}
                />
              )}
              {registration.shift && <Info label={t("Shift", "វេន")} value={km ? registration.shift.name_kh || registration.shift.name_en : registration.shift.name_en} />}
            </dl>
          )}
        </section>
      </aside>

      <div className="mt-4 space-y-4 lg:mt-0">
        {errors.form && <Notice tone="danger">{errors.form}</Notice>}

        <section className="public-card exam-rise space-y-4 p-4 lg:p-6">
          <Input
            label={t("Phone number", "លេខទូរស័ព្ទ")}
            hint={t("Check it and correct it if it has changed. The office will call this number.", "សូមពិនិត្យ និងកែប្រែប្រសិនបើបានផ្លាស់ប្តូរ។ ការិយាល័យនឹងទាក់ទងតាមលេខនេះ។")}
            leftIcon={Phone}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            error={errors.phone}
            maxLength={30}
            required
          />
          {/* The two dates side by side when there is room. */}
          <div className="grid gap-4 sm:grid-cols-2 sm:items-start">
            <Input label={t("Request date", "កាលបរិច្ឆេទស្នើសុំ")} type="date" value={date} onChange={(e) => setDate(e.target.value)} error={errors.request_date} required />
            {isLongLeave && (
              <Input
                label={t("Return date", "កាលបរិច្ឆេទត្រឡប់មកវិញ")}
                hint={returnDateRule || undefined}
                type="date"
                min={earliestReturn || undefined}
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                error={errors.return_date}
                required
              />
            )}
          </div>
          <Textarea
            id="request-reason"
            // Textarea does not mark required fields itself; same red star as the other fields.
            label={
              <>
                {t("Reason", "មូលហេតុ")} <span className="text-danger">*</span>
              </>
            }
            required
            rows={5}
            maxLength={2000}
            placeholder={t("Explain why you are making this request.", "សូមពន្យល់ពីមូលហេតុដែលអ្នកស្នើសុំ។")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={errors.reason}
          />

          <div>
            <p className="mb-1.5 text-sm font-medium">
              {t("Attachment", "ឯកសារភ្ជាប់")} <span className="text-danger">*</span>
            </p>
            <input ref={fileInput} type="file" accept="application/pdf,image/jpeg,image/png" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} tabIndex={-1} />
            {file ? (
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface-muted/60 px-3 py-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
                  <Paperclip size={16} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{file.name}</span>
                  <span className="block text-xs text-fg-muted">{fileSize(file.size)}</span>
                </span>
                <Button type="button" variant="ghost" size="sm" leftIcon={X} onClick={() => setFile(null)} aria-label={t("Remove file", "ដកឯកសារចេញ")}>
                  {t("Remove", "ដកចេញ")}
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className={cn(
                  "flex w-full flex-col items-center gap-1 rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  errors.attachment ? "border-danger/60" : "border-border",
                )}
              >
                <Paperclip size={22} className="text-fg-muted" aria-hidden="true" />
                <span className="text-sm font-semibold">{t("Choose a file or take a photo", "ជ្រើសរើសឯកសារ ឬថតរូប")}</span>
                <span className="text-xs text-fg-muted">
                  {t("Signed letter or supporting paper · PDF, JPG or PNG · up to 5 MB", "លិខិតដែលបានចុះហត្ថលេខា ឬឯកសារបញ្ជាក់ · PDF, JPG ឬ PNG · មិនលើស 5 MB")}
                </span>
              </button>
            )}
            {errors.attachment && (
              <p role="alert" className="mt-1.5 text-sm text-danger">
                {errors.attachment}
              </p>
            )}
          </div>
        </section>

        <section className={cn("public-card exam-rise p-4 lg:p-6", errors.acknowledged && "ring-2 ring-danger/40")}>
          <Checkbox
            checked={acknowledged}
            onCheckedChange={setAcknowledged}
            required
            error={errors.acknowledged}
            label={<span className="font-medium leading-relaxed">{meta.acknowledgement.en}</span>}
            description={<span className="leading-relaxed">{meta.acknowledgement.km}</span>}
          />
        </section>

        {/* Computer: the same two buttons under the form. */}
        <div className="hidden items-center justify-end gap-3 lg:flex">
          <Button type="button" variant="outline" size="lg" leftIcon={ChevronLeft} className="h-12 rounded-2xl" onClick={onBack} disabled={busy}>
            {t("Back", "ត្រឡប់")}
          </Button>
          <Button
            type="submit"
            size="lg"
            leftIcon={Send}
            className="exam-active h-12 min-w-56 rounded-2xl border-0 text-base font-semibold"
            loading={busy}
            loadingText={t("Sending…", "កំពុងផ្ញើ…")}
          >
            {t("Send request", "ផ្ញើពាក្យស្នើសុំ")}
          </Button>
        </div>
      </div>

      <PublicBottomBar phoneOnly>
        <Button type="button" variant="outline" size="lg" leftIcon={ChevronLeft} className="h-12 shrink-0 rounded-2xl" onClick={onBack} disabled={busy}>
          {t("Back", "ត្រឡប់")}
        </Button>
        <Button
          type="submit"
          size="lg"
          fullWidth
          leftIcon={Send}
          className="exam-active h-12 rounded-2xl border-0 text-base font-semibold"
          loading={busy}
          loadingText={t("Sending…", "កំពុងផ្ញើ…")}
        >
          {t("Send request", "ផ្ញើពាក្យស្នើសុំ")}
        </Button>
      </PublicBottomBar>
    </form>
  );
}

/* ───────────────────────────── Small pieces ───────────────────────────── */

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="truncate font-medium">{value}</dd>
    </div>
  );
}

function PortalSkeleton() {
  return (
    <div className="mx-auto w-full max-w-lg space-y-4" aria-busy="true">
      <Skeleton className="h-44 rounded-[28px]" />
      <Skeleton className="h-20 rounded-2xl" />
      <Skeleton className="h-20 rounded-2xl" />
    </div>
  );
}

function Notice({ tone, children }: { tone: "danger" | "warning"; children: React.ReactNode }) {
  return (
    <p role="alert" className={cn("rounded-2xl px-4 py-3 text-sm", tone === "danger" ? "bg-danger-soft text-danger-soft-fg" : "bg-warning-soft text-warning-soft-fg")}>
      {children}
    </p>
  );
}
