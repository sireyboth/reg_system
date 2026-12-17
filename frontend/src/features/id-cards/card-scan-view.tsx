"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CircleX, Clock, RefreshCw, SearchX, ShieldCheck } from "@/components/icons";
import { PublicBottomBar, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Skeleton } from "@/components/ui";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { publicCardApi, type CardScanResult } from "./api";
import { CardPreview } from "./card-preview";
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
 * studies this semester) shows a green "Valid" banner and the full card as printed, so a guard or
 * teacher can compare it with the card in front of them. Otherwise a red "Not valid" banner and no
 * details. The server decides validity (CardValidity); this page only shows the answer.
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
      <div className="space-y-4" aria-busy="true" aria-label={t("Checking the card…", "កំពុងពិនិត្យកាត…")}>
        <Skeleton className="h-24 w-full rounded-3xl" />
        <Skeleton className="aspect-[85.6/54] w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-3xl" />
        {bottomBar}
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <>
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
        {bottomBar}
      </>
    );
  }

  const { result, checkedAt } = state;

  if (result.status === "expired") {
    return (
      <div className="space-y-4">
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
              "The student is not studying this semester (dropped out, deferred, moved or graduated). Please do not accept this card. The student can contact the registration office.",
              "និស្សិតមិនកំពុងសិក្សាក្នុងឆមាសនេះទេ (បោះបង់ ពន្យារ ផ្ទេរ ឬបញ្ចប់ការសិក្សា)។ សូមកុំទទួលយកកាតនេះ។ និស្សិតអាចទាក់ទងការិយាល័យចុះឈ្មោះ។",
            )}
          </p>
        </div>
        {bottomBar}
      </div>
    );
  }

  const card = result.card;
  return (
    <div className="space-y-4">
      <StatusBanner
        valid
        title={t("Valid student", "និស្សិតមានសុពលភាព")}
        subtitle={t("Studying this semester", "កំពុងសិក្សាក្នុងឆមាសនេះ")}
        checkedAt={checkedLabel(checkedAt)}
      />

      {/* The card as printed, as wide as the screen: compare the photo with the person. */}
      <div className="exam-rise rounded-3xl bg-surface-muted/70 p-2.5 sm:p-4">
        <CardPreview card={card} />
      </div>

      <section className="public-card exam-rise overflow-hidden p-0" aria-label={t("Card details", "ព័ត៌មានកាត")}>
        <div className="border-b border-border px-5 py-4">
          <p className="text-lg font-bold leading-tight">{card.name_en}</p>
          {card.name_kh && <p className="mt-0.5 text-sm text-fg-muted">{card.name_kh}</p>}
        </div>
        <dl className="divide-y divide-border">
          <Row label={t("Student ID", "អត្តលេខ")}>
            <span className="font-mono tabular-nums">{formatCardId(card.student_code)}</span>
          </Row>
          <Row label={t("Major", "ជំនាញ")}>{card.major?.name_en}</Row>
          <Row label={t("Faculty", "មហាវិទ្យាល័យ")}>{card.faculty?.name_en}</Row>
          <Row label={t("Campus", "សាខា")}>{card.campus?.name_en}</Row>
          <Row label={t("Shift", "វេនសិក្សា")}>{card.shift?.name_en}</Row>
          <Row label={t("Batch", "ជំនាន់")}>{card.batch?.code ?? card.batch?.name_en}</Row>
        </dl>
      </section>

      {bottomBar}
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
