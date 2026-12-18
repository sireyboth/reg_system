"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleCheck, ExternalLink, RefreshCw, Search, TriangleExclamationPoint, X } from "@/components/icons";
import { Button, ButtonLink, Checkbox, Input, Modal } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { certificatesApi, FIELD_INPUT_ID, FIRST_MISSING_ORDER, REQUIRED_KEYS, type CertificateDetail, type CertificateRecord } from "@/features/certificates/api";
import type { Lookups } from "@/features/students/api";
import { ChoiceSelect, formatDate, Textarea, toOptions } from "@/features/students/shared";
import { lettersApi, type Letter } from "./api";
import { COPY_TYPE, isCertificateLetter, letterTypeOptions } from "./shared";

type PickedRecord = Pick<CertificateRecord, "id" | "student_code" | "en_surname" | "en_given_name" | "kh_surname" | "kh_given_name" | "major">;

/** What stops a letter: a one-time document that already exists, or a Copy without its original (see LetterRules). */
type Block = { message: string; existing: { reference: string; issue_date: string | null; letter_type: string } | null; offerCopy: boolean };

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
  const [picked, setPicked] = useState<PickedRecord | null>(
    record ??
      (letter?.certificate_record_id
        ? { id: letter.certificate_record_id, student_code: letter.person.student_code, en_surname: letter.person.en_surname, en_given_name: letter.person.en_given_name, kh_surname: letter.person.kh_surname, kh_given_name: letter.person.kh_given_name, major: letter.person.major }
        : null),
  );
  const onlyCampus = lookups?.campuses.length === 1 ? String(lookups.campuses[0].id) : "";
  const [form, setForm] = useState({
    letter_type: letter?.letter_type ?? "",
    copy_of_type: letter?.copy_of_type ?? "",
    recipient: letter?.recipient ?? "",
    subject: letter?.subject ?? "",
    language: letter?.language ?? "",
    signer_position: letter?.signer_position ?? "",
    signer_name: letter?.signer_name ?? "",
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

  // Choosing a position fills in the name last used for it, unless staff typed their own name here.
  const [nameTyped, setNameTyped] = useState(!!letter?.signer_name);
  const chooseSigner = (code: string) =>
    setForm((f) => ({ ...f, signer_position: code, signer_name: nameTyped ? f.signer_name : (signers.find((s) => s.code === code)?.last_name ?? "") }));

  // Certificate details: read from the certificate record, never typed here.
  const recordDetail = useRequest((signal) => certificatesApi.get(picked?.id as number, signal), ["letter-record", picked?.id], { enabled: isCertificate && !!picked });
  const missing = recordDetail.data?.missing ?? [];
  const detailsLoading = isCertificate && !!picked && recordDetail.loading && !recordDetail.data;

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

  // Show a one-time / copy block up front instead of an error after submit.
  const checkable = isNew && !!picked && !!form.letter_type && (!isCopy || !!form.copy_of_type);
  const check = useRequest(
    (signal) => lettersApi.oneTimeCheck({ certificate_record_id: picked?.id as number, letter_type: form.letter_type, ...(isCopy ? { copy_of_type: form.copy_of_type } : {}) }, signal),
    ["one-time", picked?.id, form.letter_type, form.copy_of_type],
    { enabled: checkable },
  );
  const previewBlock: Block | null =
    checkable && !check.loading && check.data?.blocked ? { message: check.data.message ?? "", existing: check.data.existing ?? null, offerCopy: !!check.data.offer_copy } : null;
  const [submitBlock, setSubmitBlock] = useState<Block | null>(null);
  const block = previewBlock ?? submitBlock;

  const [showMissing, setShowMissing] = useState(false);

  const { run, pending, error } = useAsyncAction(
    () => {
      const payload: Record<string, unknown> = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() === "" ? null : v.trim()]));
      payload.urgent = urgent;
      payload.certificate_record_id = picked?.id ?? null;
      if (picked) payload.recipient = null;
      if (!isCopy) payload.copy_of_type = null;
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
        if (body?.code === "one_time_exists") setSubmitBlock({ message: getErrorMessage(err), existing: body.existing ?? null, offerCopy: !!body.offer_copy });
      },
    },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
  const generalError = error && !submitBlock ? (error instanceof ApiError && error.isValidation ? (error.fieldError("fields") ?? null) : getErrorMessage(error)) : null;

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
      description={letter ? undefined : "Choose the letter type and the student (found by ID or name in Certificates). The number is given when you click the button."}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="letter-form" loading={pending} loadingText="Saving…" disabled={detailsLoading}>
            {letter ? "Save" : next ? `Take number ${next}` : "Take number"}
          </Button>
        </>
      }
    >
      <form id="letter-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg sm:col-span-2">
            {generalError}
          </p>
        )}

        {block && <BlockNotice block={block} canCopy={!isCopy} onCopy={copyInstead} />}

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
            <ChoiceSelect
              label="Letter type"
              required
              value={form.letter_type}
              onChange={(v) => {
                set("letter_type")(v);
                setShowMissing(false);
              }}
              options={types.filter((t) => t.value !== COPY_TYPE || isCopy)}
              disabled={isCopy}
              hint={isCopy ? "Untick Copy to choose another type." : undefined}
              error={fieldError("letter_type")}
            />
            <RecordPicker
              value={picked}
              required={isCertificate}
              onChange={(r) => {
                setPicked(r);
                setShowMissing(false);
              }}
              error={fieldError("certificate_record_id")}
            />

            <div className="grid items-end gap-x-4 gap-y-3 sm:col-span-2 sm:grid-cols-3">
              <ChoiceSelect
                label="Campus"
                required
                value={form.campus_id}
                onChange={set("campus_id")}
                options={toOptions(lookups?.campuses).map((o, i) => ({ ...o, label: lookups?.campuses[i]?.code ? `${lookups.campuses[i].code} · ${o.label}` : o.label }))}
                error={fieldError("campus_id")}
              />
              <div className="pb-2">
                <Checkbox label="Urgent · ប្រញាប់" checked={urgent} onCheckedChange={setUrgent} />
              </div>
              <div className="pb-2">
                <Checkbox label="Copy" checked={isCopy} onCheckedChange={toggleCopy} />
              </div>
            </div>
            {isCopy && (
              <ChoiceSelect
                label="Copy of"
                required
                emptyLabel="— Choose —"
                containerClassName="sm:col-span-2"
                value={form.copy_of_type}
                onChange={(v) => {
                  set("copy_of_type")(v);
                  setShowMissing(false);
                }}
                options={types.filter((t) => t.value !== COPY_TYPE)}
                error={fieldError("copy_of_type")}
              />
            )}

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
          hint={form.signer_position && !nameTyped && form.signer_name ? "Filled from the last letter. Change it if someone new signs." : undefined}
          value={form.signer_name}
          onChange={(e) => {
            setNameTyped(e.target.value.trim() !== "");
            set("signer_name")(e.target.value);
          }}
          error={fieldError("signer_name")}
        />
        <Input label="Issue date" type="date" hint="Blank = today." value={form.issue_date} onChange={(e) => set("issue_date")(e.target.value)} error={fieldError("issue_date")} />
        <Input label="Print list date" type="date" value={form.printed_at} onChange={(e) => set("printed_at")(e.target.value)} error={fieldError("printed_at")} />
        <div className="sm:col-span-2">
          <Textarea id="letter-note" label="Note" value={form.note} onChange={(e) => set("note")(e.target.value)} error={fieldError("note")} />
        </div>
      </form>
    </Modal>
  );
}

/** A rule that stops this letter: the existing document's number and date, and a Copy as the way forward. */
function BlockNotice({ block, canCopy, onCopy }: { block: Block; canCopy: boolean; onCopy: () => void }) {
  return (
    <div role="alert" className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg sm:col-span-2">
      <p>{block.message}</p>
      {block.existing && (
        <p className="mt-1 font-medium">
          Existing: <span className="font-mono">{block.existing.reference}</span>
          {block.existing.issue_date ? ` · ${formatDate(block.existing.issue_date)}` : ""}
        </p>
      )}
      {block.offerCopy && canCopy && (
        <Button size="sm" variant="outline" className="mt-2" onClick={onCopy}>
          Create a copy instead
        </Button>
      )}
    </div>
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
    row("major", "Major", record.major),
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

/** Search certificate records by Student ID or name (English or Khmer) and pick one. */
function RecordPicker({ value, onChange, error, required }: { value: PickedRecord | null; onChange: (r: PickedRecord | null) => void; error?: string; required?: boolean }) {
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
