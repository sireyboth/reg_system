"use client";

import { useEffect, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { publicUrl, usePublicLang } from "@/components/public";
import { LoadingSpinner } from "@/components/ui";
import { useExamDates } from "@/features/exams/student-exam-schedule";
import { fileSize, type StudentRequest } from "./api";
import { REQUEST_STATUSES, REQUEST_TYPES, StatusPill } from "./request-meta";

/**
 * A sent request, like a receipt: its number and QR code (opens the public check page, so the office
 * can confirm it is genuine and see its status), then what the student entered and the decision.
 * Display only: used in the portal's "Request sent" pop-up and when a history item is opened.
 */
export function RequestReceipt({ request }: { request: StudentRequest }) {
  const { t, km } = usePublicLang();
  const dates = useExamDates();
  const type = REQUEST_TYPES[request.type];
  const TypeIcon = type.icon;
  const student = request.student;
  const name = student ? (km ? student.name_kh || student.name_en : student.name_en) : null;

  return (
    // Wide screens: the QR card on the left, the details beside it.
    <div className="flex flex-col gap-4 sm:grid sm:grid-cols-[220px_minmax(0,1fr)] sm:items-start">
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-border bg-surface-muted/60 p-4 text-center sm:sticky sm:top-0 sm:row-span-2">
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-fg-muted">
          <TypeIcon size={16} aria-hidden="true" />
          {t(type.title.en, type.title.km)}
        </span>
        <RequestQr path={request.check_path} label={request.reference} />
        <div>
          <p className="text-xs text-fg-muted">{t("Request number", "លេខពាក្យស្នើសុំ")}</p>
          <p className="font-mono text-xl font-bold tracking-wide tabular-nums">{request.reference}</p>
        </div>
        <StatusPill status={request.status} label={t(REQUEST_STATUSES[request.status].label.en, REQUEST_STATUSES[request.status].label.km)} />
      </div>

      <dl className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface text-sm">
        {student && <Row label={t("Student", "និស្សិត")} value={<>{name} <span className="font-mono text-fg-muted tabular-nums">· {student.student_code}</span></>} />}
        {student?.major && <Row label={t("Major", "ជំនាញ")} value={km ? student.major.name_kh || student.major.name_en : student.major.name_en} />}
        {student?.batch && <Row label={t("Batch", "ជំនាន់")} value={student.batch.code || student.batch.name_en} />}
        <Row label={t("Phone number", "លេខទូរស័ព្ទ")} value={<span className="tabular-nums">{request.phone}</span>} />
        <Row label={t("Request date", "កាលបរិច្ឆេទស្នើសុំ")} value={dates.full(request.request_date)} />
        {request.return_date && <Row label={t("Return date", "កាលបរិច្ឆេទត្រឡប់មកវិញ")} value={dates.full(request.return_date)} />}
        <Row label={t("Sent on", "ផ្ញើនៅ")} value={dates.full(request.submitted_at.slice(0, 10))} />
        <Row label={t("Attachment", "ឯកសារភ្ជាប់")} value={<span className="break-all">{request.attachment.name} <span className="text-fg-muted">({fileSize(request.attachment.size)})</span></span>} />
        <div className="px-4 py-3">
          <dt className="text-fg-muted">{t("Reason", "មូលហេតុ")}</dt>
          <dd className="mt-1 whitespace-pre-line break-words text-fg">{request.reason}</dd>
        </div>
      </dl>

      {request.status !== "pending" && (
        <div className={request.status === "approved" ? "rounded-2xl bg-success-soft px-4 py-3 text-sm text-success-soft-fg" : "rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-soft-fg"}>
          <p className="font-semibold">
            {request.status === "approved" ? t("Approved by", "អនុម័តដោយ") : t("Rejected by", "បដិសេធដោយ")} {request.decided_by_name}
            {request.decided_at && <span className="font-normal"> · {dates.full(request.decided_at.slice(0, 10))}</span>}
          </p>
          {request.decision_note && <p className="mt-1 whitespace-pre-line">{request.decision_note}</p>}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-fg">{value}</dd>
    </div>
  );
}

/** The QR code of the request's public check page. */
function RequestQr({ path, label }: { path: string; label: string }) {
  const { t } = usePublicLang();
  const [image, setImage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(publicUrl(path), { errorCorrectionLevel: "M", margin: 1, width: 480 })
      .then((data) => !cancelled && setImage(data))
      .catch(() => !cancelled && setImage(null));
    return () => {
      cancelled = true;
    };
  }, [path]);

  return (
    <div className="grid size-44 place-items-center rounded-2xl bg-white p-2 shadow-sm ring-1 ring-border">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, nothing for next/image to optimise.
        <img src={image} alt={t(`QR code of request ${label}`, `QR កូដនៃពាក្យស្នើសុំ ${label}`)} className="size-full" />
      ) : (
        <LoadingSpinner />
      )}
    </div>
  );
}
