"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleCheck, ExternalLink, Lock, RefreshCw, Search, TriangleExclamationPoint, X } from "@/components/icons";
import { Button, ButtonLink, Checkbox, Input, Modal } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useAuth } from "@/providers/auth-provider";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { certificatesApi, FIELD_INPUT_ID, FIRST_MISSING_ORDER, REQUIRED_KEYS, type CertificateDetail, type CertificateRecord } from "@/features/certificates/api";
import type { Lookups } from "@/features/students/api";
import { ChoiceSelect, formatDate, Textarea } from "@/features/students/shared";
import { lettersApi, type Letter, type LetterStatus, type ReissueReason } from "./api";
import { CERTIFICATE_TYPES, COPY_TYPE, isCertificateLetter, letterCampusOptions, letterTypeOptions, REISSUE_REASONS, STATUS_LABEL } from "./shared";

type PickedRecord = Pick<CertificateRecord, "id" | "student_code" | "en_surname" | "en_given_name" | "kh_surname" | "kh_given_name" | "major">;

/** What stops a letter: a one-time document that already exists, or a Copy without its original (see LetterRules). */
type Block = {
  code: string | undefined;
  message: string;
  existing: { reference: string; issue_date: string | null; letter_type: string; status?: LetterStatus } | null;
  offerCopy: boolean;
};

/** A reissue from this form: the reason is kept with the new letter (LetterReissueRequest, approved by the person reissuing). */
type Reissue = { reason: ReissueReason; note: string };

/**
 * Take a number (new letter) or edit one (only the details that do not change what the letter is).
 *
 * For certificate types the person's details are only SHOWN here, read from the certificate record: that record is
 * the one place they are typed. The server copies them into the letter's snapshot when the number is taken inside
 * its locked transaction, so a later edit of the record never changes an old letter.
 */
export function LetterFormModal({
  letter,
  lookups,
  record,
  onClose,
  onSaved,
}: {
  letter: Letter | null;
  lookups: Lookups | undefined;
  /** Pre-selected certificate record. */
  record?: PickedRecord | null;
  onClose: () => void;
  onSaved: (letter: Letter) => void;
}) {
  const isNew = !letter;
  const { can } = useAuth();
  const [picked, setPicked] = useState<PickedRecord | null>(
    record ??
      (letter?.certificate_record_id
        ? { id: letter.certificate_record_id, student_code: letter.person.student_code, en_surname: letter.person.en_surname, en_given_name: letter.person.en_given_name, kh_surname: letter.person.kh_surname, kh_given_name: letter.person.kh_given_name, major: letter.person.major }
        : null),
  );
  const campusChoices = letterCampusOptions(lookups);
  const onlyCampus = campusChoices.length === 1 ? campusChoices[0].value : "";
  const [form, setForm] = useState({
    letter_type: letter?.letter_type ?? "",
    copy_of_type: letter?.copy_of_type ?? "",
    recipient: letter?.recipient ?? "",
    subject: letter?.subject ?? "",
    language: letter?.language ?? "",
    signer_position: letter?.signer_position ?? "",
    signer_name: letter?.signer_name ?? "",
    signer_name_kh: letter?.signer_name_kh ?? "",
    status_year: letter?.status_year ? String(letter.status_year) : "",
    campus_id: String(letter?.campus_id ?? onlyCampus),
    issue_date: letter?.issue_date ?? "",
    printed_at: letter?.printed_at ?? "",
    note: letter?.note ?? "",
  });
  const [urgent, setUrgent] = useState(letter?.urgent ?? false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const isCopy = form.letter_type === COPY_TYPE;
  const isCertificate = isNew && isCertificateLetter(form.letter_type, form.copy_of_type);
  const types = letterTypeOptions(lookups);

  // Ticking "Copy" turns the chosen type into "Copy of <that type>"; unticking puts it back.
  const toggleCopy = (on: boolean) =>
    setForm((f) => (on ? { ...f, letter_type: COPY_TYPE, copy_of_type: f.letter_type } : { ...f, letter_type: f.copy_of_type, copy_of_type: "" }));

  // The next number is a preview only: the real one is given inside the locked transaction on submit.
  // Also read when editing: it carries the signing positions and the name last typed for each.
  const numbering = useRequest((signal) => lettersApi.numbering(signal), "letter-numbering");
  const next = numbering.data?.next;
  const signers = numbering.data?.signers ?? [];

  // A position fixes the person (only three people sign): the names come from the position and are locked. The English
  // name of a position without one (Vice President for now) is typed. The server sets the names again when saving.
  const signer = signers.find((x) => x.code === form.signer_position);
  const chooseSigner = (code: string) => setForm((f) => ({ ...f, signer_position: code }));
  const wantedEn = signer ? (signer.person_en ?? null) : null;
  const wantedKh = signer?.person_kh ?? null;
  // Set while rendering, not in an effect, so an old name is never on screen next to a new position.
  if ((wantedEn !== null && form.signer_name !== wantedEn) || (wantedKh !== null && form.signer_name_kh !== wantedKh)) {
    setForm((f) => ({ ...f, signer_name: wantedEn ?? f.signer_name, signer_name_kh: wantedKh ?? f.signer_name_kh }));
  }

  // Certificate details: read from the certificate record, never typed here.
  // Read as soon as a student is chosen: the server's answer on which documents they may get also locks the type tabs.
  const recordDetail = useRequest((signal) => certificatesApi.get(picked?.id as number, signal), ["letter-record", picked?.id], { enabled: isNew && !!picked });
  const missing = recordDetail.data?.missing ?? [];
  const detailsLoading = isCertificate && !!picked && recordDetail.loading && !recordDetail.data;

  // Why a type tab is locked (null = open). The rules are the server's (CertificateEligibility: degree, payment from
  // accounting, គល់បញ្ជី, scores); the browser only shows them. The server checks again when the number is taken.
  const checking = !!picked && recordDetail.loading && !recordDetail.data;
  const lockOf = (code: string): string[] | null => {
    if (!CERTIFICATE_TYPES.includes(code)) return null;
    if (!picked) return ["Choose the student first"];
    if (checking) return ["Checking the student…"];
    const doc = recordDetail.data?.calc.documents.find((d) => d.key === code);
    return doc && !doc.allowed ? doc.reasons : null;
  };

  // After "Edit certificate details" in another tab, pick up the saved values when staff come back (keeps type and options).
  const refetchRecord = useRef(recordDetail.refetch);
  useEffect(() => {
    refetchRecord.current = recordDetail.refetch;
  });
  const watching = isCertificate && !!picked;
  useEffect(() => {
    if (!watching) return;
    const reload = () => document.visibilityState === "visible" && refetchRecord.current();
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", reload);
    return () => {
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [watching]);

  // Status Certification: the Year choice (1..program length). It starts at the student's current year, the year of the
  // last paid semester; the server checks the year again. Staff only choose it when taking the number.
  const isStatus = isNew && form.letter_type === "status_certification";
  const programYears = recordDetail.data?.degree_label === "Associate" ? 2 : recordDetail.data?.degree_label === "Bachelor" ? 4 : 0;
  const currentYear = Math.max(1, Math.min(programYears, Math.ceil((recordDetail.data?.calc.paid_through ?? 0) / 2)));
  const yearChoices = Array.from({ length: programYears }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }));
  const chosenYear = form.status_year || (programYears ? String(currentYear) : "");

  // Show a one-time / copy block up front instead of an error after submit.
  const checkable = isNew && !!picked && !!form.letter_type && (!isCopy || !!form.copy_of_type);
  const check = useRequest(
    (signal) => lettersApi.oneTimeCheck({ certificate_record_id: picked?.id as number, letter_type: form.letter_type, ...(isCopy ? { copy_of_type: form.copy_of_type } : {}) }, signal),
    ["one-time", picked?.id, form.letter_type, form.copy_of_type],
    { enabled: checkable },
  );
  const previewBlock: Block | null =
    checkable && !check.loading && check.data?.blocked
      ? { code: check.data.code, message: check.data.message ?? "", existing: check.data.existing ?? null, offerCopy: !!check.data.offer_copy }
      : null;
  const [submitBlock, setSubmitBlock] = useState<Block | null>(null);
  const block = previewBlock ?? submitBlock;

  const [showMissing, setShowMissing] = useState(false);
  // Only a document that was handed out (Done, or Replaced with a cancelled replacement) can be reissued; one still
  // In progress is cancelled instead. The server checks the permission and the status again.
  const canReissue =
    isNew && can("letters.reissue_one_time") && block?.code === "one_time_exists" && (block.existing?.status === "done" || block.existing?.status === "replaced");
  const [reissuing, setReissuing] = useState(false);

  const { run, pending, error } = useAsyncAction(
    (reissue?: Reissue) => {
      const payload: Record<string, unknown> = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() === "" ? null : v.trim()]));
      payload.urgent = urgent;
      payload.status_year = isStatus && chosenYear ? Number(chosenYear) : null;
      payload.certificate_record_id = picked?.id ?? null;
      if (picked) payload.recipient = null;
      if (!isCopy) payload.copy_of_type = null;
      if (reissue) {
        payload.reissue_reason = reissue.reason;
        payload.reissue_note = reissue.note.trim() || null;
      }
      if (letter) {
        // An existing letter keeps its type, student and campus: only these may change.
        for (const key of ["letter_type", "copy_of_type", "certificate_record_id", "campus_id"]) delete payload[key];
        if (letter.certificate_record_id || letter.student_id) delete payload.recipient;
      }
      setSubmitBlock(null);
      return letter ? lettersApi.update(letter.id, payload) : lettersApi.create(payload);
    },
    {
      onSuccess: onSaved,
      onError: (err) => {
        const body = err instanceof ApiError ? (err.data as { code?: string; existing?: Block["existing"]; offer_copy?: boolean } | null) : null;
        if (body?.code === "one_time_exists") setSubmitBlock({ code: body.code, message: getErrorMessage(err), existing: body.existing ?? null, offerCopy: !!body.offer_copy });
      },
    },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
  const generalError =
    error && !submitBlock ? (error instanceof ApiError && error.isValidation ? (error.fieldError("fields") ?? error.fieldError("reissue_reason") ?? null) : getErrorMessage(error)) : null;
  const typeName = (code: string) => lookups?.options.letter_type.find((o) => o.code === code)?.name_en ?? code;

  const copyInstead = () => {
    if (!block?.existing) return;
    setForm((f) => ({ ...f, letter_type: COPY_TYPE, copy_of_type: block.existing!.letter_type }));
    setSubmitBlock(null);
  };

  // Opens the record at the first missing field, in the order the fields appear on the page.
  const firstMissing = FIRST_MISSING_ORDER.find((k) => missing.includes(k));
  const editHref = picked ? `/certificates/${picked.id}/edit${firstMissing ? `?focus=${FIELD_INPUT_ID[firstMissing]}` : ""}` : "#";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isCertificate && picked && missing.length > 0) {
      setShowMissing(true);
      return;
    }
    void run();
  };

  return (
    <Modal
      open
      size="lg"
      title={letter ? `Edit letter ${letter.reference}` : "Take a number"}
      description={letter ? undefined : "Choose the student first (found by ID or name in Certificates), then the letter type. Types the student is not eligible for are locked. The number is given when you click the button."}
      onClose={onClose}
      dismissible={!pending}
      footer={
        // The block sits right above the button it disables, so it is seen however far the form is scrolled.
        <div className="flex w-full flex-col gap-3">
          {block && <BlockNotice block={block} typeName={typeName} canCopy={!isCopy} onCopy={copyInstead} canReissue={canReissue} onReissue={() => setReissuing(true)} />}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" form="letter-form" loading={pending && !reissuing} loadingText="Saving…" disabled={detailsLoading || (isNew && !!block) || pending}>
              {letter ? "Save" : next ? `Take number ${next}` : "Take number"}
            </Button>
          </div>
        </div>
      }
    >
      {reissuing && block?.existing && (
        <ReissueDialog
          existing={block.existing}
          typeName={typeName(block.existing.letter_type)}
          pending={pending}
          error={error ? (generalError ?? getErrorMessage(error)) : null}
          onClose={() => setReissuing(false)}
          onConfirm={(reissue) => void run(reissue)}
        />
      )}
      <form id="letter-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg sm:col-span-2">
            {generalError}
          </p>
        )}

        {isNew && (
          <p className="text-sm text-fg-muted sm:col-span-2 sm:text-right" title="Preview only. The real number is given when the letter is saved.">
            Next: <span className="font-mono font-semibold text-fg">{next ?? "…"}</span>
          </p>
        )}

        {!isNew ? (
          letter.certificate_record_id || letter.student_id ? (
            <p className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm sm:col-span-2">
              <span className="font-medium">{letter.person.name}</span> · {letter.person.student_code}
            </p>
          ) : (
            <>
              <Input label="Recipient" required containerClassName="sm:col-span-2" value={form.recipient} onChange={(e) => set("recipient")(e.target.value)} error={fieldError("recipient")} />
              <Input label="Subject" containerClassName="sm:col-span-2" value={form.subject} onChange={(e) => set("subject")(e.target.value)} error={fieldError("subject")} />
            </>
          )
        ) : (
          <>
            <RecordPicker
              value={picked}
              required={isCertificate}
              onChange={(r) => {
                setPicked(r);
                setShowMissing(false);
                // The new student may not be allowed the document chosen before: choose again.
                setForm((f) => ({ ...f, letter_type: isCopy ? COPY_TYPE : "", copy_of_type: "" }));
              }}
              error={fieldError("certificate_record_id")}
            />

            {/* With Copy ticked the letter's own type is "Copy"; the tab then picks what is copied. */}
            <TypeTabs
              options={types.filter((t) => t.value !== COPY_TYPE)}
              value={isCopy ? form.copy_of_type : form.letter_type}
              copy={isCopy}
              lockOf={lockOf}
              error={fieldError(isCopy ? "copy_of_type" : "letter_type")}
              onChange={(v) => {
                set(isCopy ? "copy_of_type" : "letter_type")(v);
                setShowMissing(false);
              }}
            />
            <div className="grid items-end gap-x-4 gap-y-3 sm:col-span-2 sm:grid-cols-3">
              <ChoiceSelect
                label="Campus"
                required
                value={form.campus_id}
                onChange={set("campus_id")}
                options={letterCampusOptions(lookups)}
                error={fieldError("campus_id")}
              />
              <div className="pb-2">
                <Checkbox label="Urgent · ប្រញាប់" checked={urgent} onCheckedChange={setUrgent} />
              </div>
              <div className="pb-2">
                <Checkbox label="Copy" checked={isCopy} onCheckedChange={toggleCopy} />
              </div>
            </div>
            {isCertificate && picked && (
              <CertificateReview
                loading={detailsLoading}
                record={recordDetail.data}
                missingCount={missing.length}
                refreshing={recordDetail.loading}
                onRefresh={recordDetail.refetch}
                editHref={editHref}
                showMissing={showMissing && missing.length > 0}
              />
            )}
            {isCertificate && !picked && <p className="rounded-lg border border-dashed border-border px-3 py-3 text-sm text-fg-muted sm:col-span-2">Type a student ID or name: the record&apos;s details appear here.</p>}

            {!isCertificate && (
              <>
                {!picked && <Input label="Recipient" required containerClassName="sm:col-span-2" value={form.recipient} onChange={(e) => set("recipient")(e.target.value)} error={fieldError("recipient")} />}
                <Input label="Subject" containerClassName="sm:col-span-2" value={form.subject} onChange={(e) => set("subject")(e.target.value)} error={fieldError("subject")} />
              </>
            )}
          </>
        )}

        {!isNew && (
          <>
            <div className="pb-2 sm:pt-6">
              <Checkbox label="Urgent · ប្រញាប់" checked={urgent} onCheckedChange={setUrgent} />
            </div>
          </>
        )}
        <ChoiceSelect
          label="Signed by"
          required={isNew}
          emptyLabel="— Not set —"
          placeholder="— Choose —"
          value={form.signer_position}
          onChange={chooseSigner}
          options={signers.map((s) => ({ value: s.code, label: `${s.name_en} · ${s.name_kh}` }))}
          error={fieldError("signer_position")}
        />
        <Input
          label="Signer's name"
          required={isNew || !!form.signer_position}
          disabled={!!wantedEn}
          hint={!form.signer_position ? "Choose who signs first." : wantedEn ? "Fixed by the position." : "Type the English name: it is not set for this position yet."}
          value={form.signer_name}
          onChange={(e) => set("signer_name")(e.target.value)}
          error={fieldError("signer_name")}
        />
        <Input
          label="Signer's name (Khmer)"
          disabled={!!wantedKh}
          hint={wantedKh ? "Fixed by the position. Printed on the Status Certification." : "Printed on the Status Certification."}
          value={form.signer_name_kh}
          onChange={(e) => set("signer_name_kh")(e.target.value)}
          error={fieldError("signer_name_kh")}
        />
        {isStatus && picked && programYears > 0 && (
          <ChoiceSelect label="Year" required value={chosenYear} onChange={set("status_year")} options={yearChoices} error={fieldError("status_year")} />
        )}
        <Input label="Issue date" type="date" hint="Blank = today." value={form.issue_date} onChange={(e) => set("issue_date")(e.target.value)} error={fieldError("issue_date")} />
        <Input label="Print list date" type="date" value={form.printed_at} onChange={(e) => set("printed_at")(e.target.value)} error={fieldError("printed_at")} />
        <div className="sm:col-span-2">
          <Textarea id="letter-note" label="Note" value={form.note} onChange={(e) => set("note")(e.target.value)} error={fieldError("note")} />
        </div>
      </form>
    </Modal>
  );
}

/** "Foundation Nº 0345/26, 12 Mar 2026 (Done)" */
function existingLabel(existing: NonNullable<Block["existing"]>, typeName: string) {
  const date = existing.issue_date ? `, ${formatDate(existing.issue_date)}` : "";
  const status = existing.status ? ` (${STATUS_LABEL[existing.status]})` : "";
  return `${typeName} Nº ${existing.reference}${date}${status}`;
}

/**
 * A rule that stops this letter. For a one-time document already issued: its number, date and status, and (only for
 * staff with the reissue permission) "Reissue…". The server refuses a second one anyway; this is the hint.
 */
function BlockNotice({
  block,
  typeName,
  canCopy,
  onCopy,
  canReissue,
  onReissue,
}: {
  block: Block;
  typeName: (code: string) => string;
  canCopy: boolean;
  onCopy: () => void;
  canReissue: boolean;
  onReissue: () => void;
}) {
  const issued = block.code === "one_time_exists" && block.existing;
  return (
    <div role="alert" className="flex gap-2.5 rounded-md border border-warning/40 bg-warning-soft px-3 py-2.5 text-left text-sm text-warning-soft-fg">
      <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {issued ? (
          <>
            <p className="font-semibold">Already issued — {existingLabel(block.existing!, typeName(block.existing!.letter_type))}</p>
            <p className="mt-0.5">
              A student can have only one.{" "}
              {canReissue ? "If it was lost or is wrong, reissue it: it gets a new number and the old one becomes Replaced." : block.existing!.status === "in_progress" ? "It is still In progress: if it is wrong, cancel it in the list." : "A lost or wrong one is reissued with approval."}
            </p>
          </>
        ) : (
          <>
            <p>{block.message}</p>
            {block.existing && (
              <p className="mt-1 font-medium">
                Existing: <span className="font-mono">{block.existing.reference}</span>
                {block.existing.issue_date ? ` · ${formatDate(block.existing.issue_date)}` : ""}
              </p>
            )}
          </>
        )}
        {((block.offerCopy && canCopy) || canReissue) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {canReissue && (
              <Button size="sm" variant="outline" leftIcon={RefreshCw} onClick={onReissue}>
                Reissue…
              </Button>
            )}
            {block.offerCopy && canCopy && (
              <Button size="sm" variant="outline" onClick={onCopy}>
                Create a copy instead
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Asks why a one-time document is reissued. The new number is taken only on confirm, in the server's locked transaction. */
function ReissueDialog({
  existing,
  typeName,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  existing: NonNullable<Block["existing"]>;
  typeName: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (reissue: Reissue) => void;
}) {
  const [reason, setReason] = useState<ReissueReason | "">("");
  const [note, setNote] = useState("");
  return (
    <Modal
      open
      title={`Reissue ${typeName} ${existing.reference}?`}
      description={`A new number is taken for this student. ${existing.reference} becomes Replaced and keeps its number; the two are linked.`}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Back
          </Button>
          <Button onClick={() => reason && onConfirm({ reason, note })} loading={pending} loadingText="Reissuing…" disabled={!reason || pending}>
            Reissue with a new number
          </Button>
        </>
      }
    >
      {error && (
        <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
          {error}
        </p>
      )}
      <div className="grid gap-4">
        <ChoiceSelect label="Reason" required emptyLabel="— Choose —" value={reason} onChange={(v) => setReason(v as ReissueReason | "")} options={REISSUE_REASONS} />
        <Textarea id="reissue-from-form-note" label="Note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </div>
    </Modal>
  );
}

/** The record's certificate fields, read-only: label | English | Khmer. Missing required ones point to the record's page. */
function CertificateReview({
  loading,
  record,
  missingCount,
  refreshing,
  onRefresh,
  editHref,
  showMissing,
}: {
  loading: boolean;
  record: CertificateDetail | undefined;
  missingCount: number;
  refreshing: boolean;
  onRefresh: () => void;
  editHref: string;
  showMissing: boolean;
}) {
  if (loading || !record) {
    return <p className="rounded-lg border border-border bg-surface-muted px-3 py-3 text-sm text-fg-muted sm:col-span-2">Loading the certificate details…</p>;
  }
  const required = new Set<string>(REQUIRED_KEYS);
  const gone = new Set(record.missing);
  const row = (key: string, label: string, en: string | null, km?: string | null) => ({ label, en: en ?? "", km: km === undefined ? undefined : (km ?? ""), missing: required.has(key) && gone.has(key) });
  const sex = record.gender === "M" ? "Male · ប្រុស" : record.gender === "F" ? "Female · ស្រី" : "";
  const rows = [
    row("en_surname", "Surname", record.en_surname, record.kh_surname),
    row("en_given_name", "Given name", record.en_given_name, record.kh_given_name),
    row("date_of_birth", "Date of birth", record.date_of_birth ? formatDate(record.date_of_birth) : ""),
    row("gender", "Sex", sex),
    row("nationality", "Nationality", record.nationality),
    row("place_of_birth", "Place of birth", record.place_of_birth_en, record.place_of_birth_kh),
    row("current_address", "Current address", record.current_address_en, record.current_address_kh),
    row("student_code", "Student ID", record.student_code),
    row("batch", "Batch", record.batch),
    row("major", "Major", record.major, record.status_hints.major_kh ?? "Not in Academic Setup"),
    row("degree", "Degree", record.degree_label),
    row("academic_year", "Academic year", record.academic_year),
  ];
  return (
    <section aria-labelledby="cert-review" className="overflow-hidden rounded-lg border border-border sm:col-span-2">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-muted px-3 py-2">
        <h3 id="cert-review" className="flex items-center gap-1.5 text-sm font-semibold">
          Certificate fields
          {missingCount > 0 ? (
            <span className="font-medium text-warning">· {missingCount} missing</span>
          ) : (
            <span className="inline-flex items-center gap-1 font-medium text-success">
              <CircleCheck className="size-3.5" aria-hidden="true" /> complete
            </span>
          )}
        </h3>
        <div className="flex items-center gap-1.5">
          <Button type="button" size="sm" variant="ghost" leftIcon={RefreshCw} onClick={onRefresh} loading={refreshing} loadingText="Refreshing…">
            Refresh
          </Button>
          <ButtonLink href={editHref} target="_blank" rel="noopener" size="sm" variant="outline" leftIcon={ExternalLink}>
            Edit certificate details
          </ButtonLink>
        </div>
      </header>
      <dl className="divide-y divide-border text-sm">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 px-3 py-1.5 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)]">
            <dt className="text-xs leading-6 text-fg-muted">{r.label}</dt>
            <dd className={r.km === undefined ? "min-w-0 break-words sm:col-span-2" : "min-w-0 break-words"}>
              <Cell text={r.en} missing={r.missing} />
            </dd>
            {r.km !== undefined && (
              <dd className="col-start-2 min-w-0 break-words sm:col-start-auto">
                <Cell text={r.km} missing={false} />
              </dd>
            )}
          </div>
        ))}
      </dl>
      {showMissing && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">
          <span className="flex items-center gap-1.5 font-medium">
            <TriangleExclamationPoint className="size-4" aria-hidden="true" />
            Fill the missing details first
          </span>
          <ButtonLink href={editHref} target="_blank" rel="noopener" size="sm" variant="outline" leftIcon={ExternalLink}>
            Edit certificate details
          </ButtonLink>
        </div>
      )}
    </section>
  );
}

function Cell({ text, missing }: { text: string; missing: boolean }) {
  if (text) return <>{text}</>;
  return <span className={missing ? "font-medium text-warning" : "text-fg-subtle"}>{missing ? "Missing" : "—"}</span>;
}

const nameOf = (r: Pick<PickedRecord, "en_surname" | "en_given_name" | "kh_surname" | "kh_given_name">) => ({
  en: [r.en_surname, r.en_given_name].filter(Boolean).join(" "),
  kh: [r.kh_surname, r.kh_given_name].filter(Boolean).join(" "),
});

/** Search certificate records by Student ID or name (English or Khmer) and pick one. Also used by "Link to record". */
export function RecordPicker({ value, onChange, error, required }: { value: PickedRecord | null; onChange: (r: PickedRecord | null) => void; error?: string; required?: boolean }) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      certificatesApi
        .list({ search: q })
        .then((r) => !cancelled && setResults(r.data.slice(0, 6)))
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setLoading(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term]);

  if (value) {
    const name = nameOf(value);
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">Student{required && <span className="ml-0.5 text-danger" aria-hidden="true">*</span>}</span>
        <div className="flex min-h-9 items-center justify-between gap-3 rounded-lg border border-border bg-surface-muted px-3 py-1">
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium">{name.en || name.kh}{name.en && name.kh ? ` · ${name.kh}` : ""}</p>
            <p className="truncate text-xs text-fg-muted">{value.student_code}{value.major ? ` · ${value.major}` : ""}</p>
          </div>
          <Button type="button" size="sm" variant="ghost" leftIcon={X} onClick={() => onChange(null)} aria-label="Choose another student">
            Change
          </Button>
        </div>
      </div>
    );
  }

  const shown = term.trim().length >= 2 ? results : [];
  return (
    <div className="flex flex-col gap-1.5">
      <Input label="Student" required={required} placeholder="Student ID or name, English or Khmer…" value={term} onChange={(e) => setTerm(e.target.value)} error={error} leftIcon={Search} />
      {term.trim().length >= 2 && (
        <ul className="max-h-56 overflow-auto rounded-lg border border-border text-sm">
          {loading && <li className="px-3 py-2 text-fg-muted">Searching…</li>}
          {!loading && shown.length === 0 && <li className="px-3 py-2 text-fg-muted">No certificate record found. Add one in Certificates first.</li>}
          {shown.map((r) => {
            const name = nameOf(r);
            return (
              <li key={r.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-surface-hover" onClick={() => onChange(r)}>
                  <span className="min-w-0 truncate font-medium">{name.en} <span className="font-normal text-fg-muted">{name.kh}</span></span>
                  <span className="shrink-0 text-xs text-fg-muted">{r.student_code} · {r.major ?? ""}{r.missing.length ? ` · ${r.missing.length} missing` : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * The letter types as tabs across the top of the form. A tab is locked (key icon) while the student does not meet that
 * document's requirements; hovering a locked tab shows why.
 */
function TypeTabs({
  options,
  value,
  copy,
  error,
  lockOf,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string;
  copy: boolean;
  error?: string;
  lockOf: (code: string) => string[] | null;
  onChange: (v: string) => void;
}) {
  const tabs = options.map((o) => ({ ...o, name: o.label.split(" · ")[0], lock: lockOf(o.value) }));

  return (
    <div className="sm:col-span-2">
      <p className="mb-1.5 text-sm font-medium text-fg">
        {copy ? "Letter type (copy of)" : "Letter type"} <span className="text-danger">*</span>
      </p>
      <div role="tablist" aria-label="Letter type" className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface-muted p-1.5">
        {tabs.map((t) => {
          const active = t.value === value && !t.lock;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active}
              aria-disabled={!!t.lock}
              title={t.lock ? `Locked: ${t.lock.join("; ")}` : t.label}
              onClick={() => !t.lock && onChange(t.value)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                t.lock ? "cursor-not-allowed text-fg-muted/60" : active ? "bg-primary text-primary-fg shadow-sm" : "text-fg-muted hover:bg-surface hover:text-fg"
              }`}
            >
              {t.lock && <Lock className="size-3.5" aria-hidden="true" />}
              {t.name}
            </button>
          );
        })}
      </div>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}
