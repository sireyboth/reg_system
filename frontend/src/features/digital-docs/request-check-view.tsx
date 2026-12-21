"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { RefreshCw, SearchX, TriangleExclamationPoint } from "@/components/icons";
import { PublicBottomBar, PublicStatus, usePublicLang } from "@/components/public";
import { Button, Skeleton } from "@/components/ui";
import { useExamDates } from "@/features/exams/student-exam-schedule";
import { ApiError } from "@/lib/api/errors";
import { requestCheckApi, type RequestCheck } from "./api";
import { REQUEST_STATUSES, REQUEST_TYPES, StatusPill } from "./request-meta";

type State = { kind: "loading" } | { kind: "error"; notFound: boolean } | { kind: "done"; check: RequestCheck };

/**
 * What a request's QR code opens: the request is genuine, and its current status. Shows only the
 * request's facts (no reason, phone or attachment), so a lost screenshot gives nothing private away.
 */
export function RequestCheckView({ token }: { token: string }) {
  const { t, km } = usePublicLang();
  const dates = useExamDates();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    requestCheckApi
      .get(token)
      .then((check) => !cancelled && setState({ kind: "done", check }))
      .catch((err) => !cancelled && setState({ kind: "error", notFound: err instanceof ApiError && err.status === 404 }));
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  const again = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  const bar = (
    <PublicBottomBar>
      <Button type="button" size="lg" fullWidth leftIcon={RefreshCw} className="h-12 rounded-2xl text-base font-semibold" loading={state.kind === "loading"} loadingText={t("Checking…", "កំពុងពិនិត្យ…")} onClick={again}>
        {t("Check again", "ពិនិត្យម្តងទៀត")}
      </Button>
    </PublicBottomBar>
  );

  if (state.kind === "loading")
    return (
      <div className="mx-auto w-full max-w-lg space-y-4" aria-busy="true">
        <Skeleton className="h-40 rounded-[28px]" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    );

  if (state.kind === "error")
    return (
      <div className="mx-auto w-full max-w-lg">
        {state.notFound ? (
          <PublicStatus icon={SearchX} tone="danger" title={t("Request not found", "រកមិនឃើញពាក្យស្នើសុំ")} description={t("This QR code does not match any request. It may be copied or changed.", "QR កូដនេះមិនត្រូវនឹងពាក្យស្នើសុំណាមួយទេ។ វាអាចត្រូវបានចម្លង ឬកែប្រែ។")} />
        ) : (
          <PublicStatus icon={TriangleExclamationPoint} tone="warning" title={t("Could not check the request", "មិនអាចពិនិត្យពាក្យស្នើសុំបានទេ")} description={t("Check your internet connection and try again.", "សូមពិនិត្យអ៊ីនធឺណិត រួចព្យាយាមម្តងទៀត។")} />
        )}
        {bar}
      </div>
    );

  const { check } = state;
  const type = REQUEST_TYPES[check.type];
  const TypeIcon = type.icon;
  const status = REQUEST_STATUSES[check.status];
  const name = km ? check.student.name_kh || check.student.name_en : check.student.name_en;

  return (
    <div className="mx-auto w-full max-w-lg space-y-4 pb-4">
      <section className="public-pass exam-active exam-rise relative isolate overflow-hidden rounded-[28px] p-5">
        <span aria-hidden="true" className="public-gold-line absolute inset-x-8 top-0 opacity-80" />
        <p className="public-gold flex items-center gap-2 text-sm font-medium">
          <TypeIcon size={16} aria-hidden="true" />
          {t(type.title.en, type.title.km)}
        </p>
        <p className="mt-1 font-mono text-2xl font-bold tracking-wide tabular-nums">{check.reference}</p>
        <StatusPill status={check.status} label={t(status.label.en, status.label.km)} className="mt-3" />
      </section>

      <dl className="public-card exam-rise divide-y divide-border overflow-hidden p-0 text-sm">
        <Row label={t("Student", "និស្សិត")} value={name} />
        <Row label={t("Student ID", "អត្តលេខនិស្សិត")} value={<span className="font-mono tabular-nums">{check.student.student_code}</span>} />
        {check.student.major && <Row label={t("Major", "ជំនាញ")} value={km ? check.student.major.name_kh || check.student.major.name_en : check.student.major.name_en} />}
        {check.student.batch && <Row label={t("Batch", "ជំនាន់")} value={check.student.batch} />}
        <Row label={t("Request date", "កាលបរិច្ឆេទស្នើសុំ")} value={dates.full(check.request_date)} />
        {check.return_date && <Row label={t("Return date", "កាលបរិច្ឆេទត្រឡប់មកវិញ")} value={dates.full(check.return_date)} />}
        <Row label={t("Sent on", "ផ្ញើនៅ")} value={dates.full(check.submitted_at.slice(0, 10))} />
        {check.status !== "pending" && (
          <Row
            label={check.status === "approved" ? t("Approved by", "អនុម័តដោយ") : t("Rejected by", "បដិសេធដោយ")}
            value={
              <>
                {check.decided_by_name}
                {check.decided_at && <span className="block text-xs font-normal text-fg-muted">{dates.full(check.decided_at.slice(0, 10))}</span>}
              </>
            }
          />
        )}
      </dl>
      {bar}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{value}</dd>
    </div>
  );
}
