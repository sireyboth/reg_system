"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CircleX, Clock, ImageOff, RefreshCw, SearchX, ShieldCheck } from "@/components/icons";
import { KbachBackdrop, PublicBottomBar, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Skeleton } from "@/components/ui";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { publicCardApi, type CardScanResult, type ScannedCard } from "./api";
import { formatCardId } from "./id-card";

type State = { kind: "loading" } | { kind: "error"; notFound: boolean; message: string } | { kind: "done"; result: CardScanResult; checkedAt: Date };

/** "17 Dec 2026, 14:05": when the card was checked, so a screenshot cannot pass as a fresh check. */
function checkedLabel(date: Date): string {
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getMonth()];
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getDate()} ${month} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * The page a scanned ID card QR code opens, laid out like a phone app. A valid card (the student
 * studies this semester) shows the university logo, the student's current photo, a green VALID
 * seal and the student's details, so a guard or teacher can compare them with the person. Otherwise a red
 * "Not valid" banner and no details. Same slowly turning kbach background as /login. No site footer (`public-no-footer`): the page is a check, not
 * a place to browse. The server decides validity (CardValidity); this page only shows the answer.
 */
export function CardScanView({ token }: { token: string }) {
  const { t } = usePublicLang();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    publicCardApi
      .get(token)
      .then((result) => !cancelled && setState({ kind: "done", result, checkedAt: new Date() }))
      .catch((err) => {
        if (cancelled) return;
        const notFound = err instanceof ApiError && err.status === 404;
        setState({ kind: "error", notFound, message: getErrorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  const checkAgain = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  const bottomBar = (
    <PublicBottomBar>
      <Button type="button" size="lg" fullWidth leftIcon={RefreshCw} className="h-12 rounded-2xl text-base font-semibold" loading={state.kind === "loading"} loadingText={t("Checking…", "កំពុងពិនិត្យ…")} onClick={checkAgain}>
        {t("Check again", "ពិនិត្យម្តងទៀត")}
      </Button>
    </PublicBottomBar>
  );

  if (state.kind === "loading") {
    return (
      <div className="public-no-footer space-y-4" aria-busy="true" aria-label={t("Checking the card…", "កំពុងពិនិត្យកាត…")}>
        <Skeleton className="h-24 w-full rounded-3xl" />
        <Skeleton className="aspect-[85.6/54] w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-3xl" />
        <KbachBackdrop />
        {bottomBar}
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="public-no-footer">
        <PublicStatus
          icon={state.notFound ? SearchX : CircleX}
          tone="danger"
          title={state.notFound ? t("Card not found", "រកមិនឃើញកាតនេះទេ") : t("Could not check the card", "មិនអាចពិនិត្យកាតបានទេ")}
          description={
            state.notFound
              ? t("This QR code does not belong to a university ID card. The card may be fake.", "កូដ QR នេះមិនមែនជារបស់កាតនិស្សិតរបស់សាកលវិទ្យាល័យទេ។ កាតនេះអាចជាកាតក្លែងក្លាយ។")
              : state.message
          }
        />
        <KbachBackdrop />
        {bottomBar}
      </div>
    );
  }

  const { result, checkedAt } = state;

  if (result.status === "expired") {
    return (
      <div className="public-no-footer space-y-4">
        <StatusBanner
          valid={false}
          title={t("Not valid", "មិនមានសុពលភាព")}
          subtitle={`${t("Student ID", "អត្តលេខ")} ${formatCardId(result.student_code)}`}
          checkedAt={checkedLabel(checkedAt)}
        />
        <div className="public-card exam-rise p-5 text-sm leading-relaxed">
          <p className="font-semibold">{t("This card is no longer valid.", "កាតនេះលែងមានសុពលភាពហើយ។")}</p>
          <p className="mt-1.5 text-fg-muted">
            {t(
              "The student is not studying this semester (dropped out, deferred, moved or graduated). Please do not accept this card. The student can contact the Registrar's Office.",
              "និស្សិតមិនកំពុងសិក្សាក្នុងឆមាសនេះទេ (បោះបង់ ពន្យារ ផ្ទេរ ឬបញ្ចប់ការសិក្សា)។ សូមកុំទទួលយកកាតនេះ។ និស្សិតអាចទាក់ទងការិយាល័យសិក្សា។",
            )}
          </p>
        </div>
        <KbachBackdrop />
        {bottomBar}
      </div>
    );
  }

  return (
    <div className="public-no-footer space-y-4">
      <VerifiedCard card={result.card} checkedAt={checkedLabel(checkedAt)} />
      <KbachBackdrop />
        {bottomBar}
    </div>
  );
}

/**
 * The answer for a valid card: the university logo and name, the student's current photo (the
 * latest one they uploaded, so it can differ from an older printed card), the VALID seal, then the
 * student's details as printed.
 */
function VerifiedCard({ card, checkedAt }: { card: ScannedCard; checkedAt: string }) {
  const { t } = usePublicLang();
  return (
    <section className="public-card exam-rise overflow-hidden p-0" aria-label={t("Verified student card", "កាតនិស្សិតដែលបានផ្ទៀងផ្ទាត់")}>
      <div className="flex flex-col items-center border-b border-border bg-surface-muted/50 px-5 pb-5 pt-6 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
        <img src="/logo_wu.webp" alt="Western University logo" className="h-20 w-auto" />
        {/* The university's official name, Khmer above English, the same in both page languages. */}
        <p className="mt-3 font-[family-name:var(--font-moul)] text-lg font-normal leading-[1.9]">សាកលវិទ្យាល័យវេស្ទើន</p>
        <p className="text-sm font-extrabold uppercase tracking-[0.18em]">Western University</p>

        <StudentPhoto url={card.photo_url} name={card.name_en} />

        <div role="status" className="mt-4 inline-flex items-center gap-2 rounded-full border-2 border-success bg-success/10 px-5 py-2 text-success">
          <ShieldCheck size={22} aria-hidden="true" />
          <span className="text-xl font-extrabold uppercase leading-none tracking-widest">{t("Valid", "មានសុពលភាព")}</span>
        </div>
        <p className="mt-2 text-sm font-medium text-fg-muted">{t("Studying this semester", "កំពុងសិក្សាក្នុងឆមាសនេះ")}</p>
        <p className="mt-1 flex items-center gap-1 text-xs text-fg-muted">
          <Clock size={12} aria-hidden="true" />
          {t("Checked", "បានពិនិត្យ")} {checkedAt}
        </p>
      </div>

      <div className="border-b border-border px-5 py-4 text-center">
        {/* Centred and large so the person checking can read it at a glance; Khmer name first. */}
        {card.name_kh && <p className="text-2xl font-bold leading-snug">{card.name_kh}</p>}
        <p className="mt-0.5 text-xl font-extrabold leading-tight tracking-wide">{card.name_en}</p>
        {/* The ID number alone, no label: it reads like the number printed on the card. */}
        <p className="mt-2 font-mono text-lg font-bold tabular-nums tracking-wider" aria-label={t(`Student ID ${formatCardId(card.student_code)}`, `អត្តលេខ ${formatCardId(card.student_code)}`)}>
          {formatCardId(card.student_code)}
        </p>
      </div>
      <dl className="divide-y divide-border">
        <Row label={t("Major", "ជំនាញ")}>{card.major?.name_en}</Row>
        <Row label={t("Faculty", "មហាវិទ្យាល័យ")}>{card.faculty?.name_en}</Row>
        <Row label={t("Campus", "សាខា")}>{card.campus?.name_en}</Row>
        <Row label={t("Shift", "វេនសិក្សា")}>{card.shift?.name_en}</Row>
        <Row label={t("Batch", "ជំនាន់")}>{card.batch?.code ?? card.batch?.name_en}</Row>
      </dl>
    </section>
  );
}

/** Passport-shaped (3:4) like the printed card; a placeholder when the student has not uploaded one. */
function StudentPhoto({ url, name }: { url: string | null; name: string }) {
  const { t } = usePublicLang();
  const [failed, setFailed] = useState(false);
  const frame = "mt-4 aspect-[3/4] w-32 overflow-hidden rounded-2xl border-4 border-surface bg-surface-muted shadow-md ring-1 ring-border";
  if (!url || failed) {
    return (
      <div className={cn(frame, "grid place-items-center px-2 text-center text-xs text-fg-muted")}>
        <span className="flex flex-col items-center gap-1.5">
          <ImageOff size={24} aria-hidden="true" />
          {t("No photo", "គ្មានរូបថត")}
        </span>
      </div>
    );
  }
  return (
    <div className={frame}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed bucket link that expires; no optimizer */}
      <img src={url} alt={t(`Photo of ${name}`, `រូបថតរបស់ ${name}`)} className="h-full w-full object-cover" onError={() => setFailed(true)} />
    </div>
  );
}

/** Big green / red banner at the top: the answer a guard needs at a glance. */
function StatusBanner({ valid, title, subtitle, checkedAt }: { valid: boolean; title: string; subtitle: string; checkedAt: string }) {
  const { t } = usePublicLang();
  return (
    <div
      role="status"
      className={cn(
        "exam-rise flex items-center gap-4 rounded-3xl px-5 py-4 text-white shadow-lg",
        valid ? "bg-success shadow-success/25" : "bg-danger shadow-danger/25",
      )}
    >
      <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/20">
        {valid ? <ShieldCheck size={30} aria-hidden="true" /> : <CircleX size={30} aria-hidden="true" />}
      </span>
      <div className="min-w-0">
        <p className="text-2xl font-extrabold leading-tight tracking-tight">{title}</p>
        <p className="truncate text-sm font-medium text-white/90">{subtitle}</p>
        <p className="mt-1 flex items-center gap-1 text-xs text-white/80">
          <Clock size={12} aria-hidden="true" />
          {t("Checked", "បានពិនិត្យ")} {checkedAt}
        </p>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right font-medium">{children || "—"}</dd>
    </div>
  );
}
