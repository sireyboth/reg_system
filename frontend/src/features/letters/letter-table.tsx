"use client";

import { useState } from "react";
import { Check, CircleX, FileText, Link2, Pencil, Printer, RefreshCw, RotateCcw } from "@/components/icons";
import { Badge, Button, DataTable, EmptyState, Modal, RowActions, useToast, type DataTableColumn } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import type { Lookups } from "@/features/students/api";
import { formatDate, Textarea } from "@/features/students/shared";
import { useAuth } from "@/providers/auth-provider";
import { lettersApi, type Letter, type ReissueReason } from "./api";
import { LetterFormModal, RecordPicker } from "./letter-form-modal";
import { ChoiceSelect } from "@/features/students/shared";
import { letterTypeLabel, LetterStatusBadge, REISSUE_REASONS } from "./shared";

/** The letters table with its row actions (edit, mark done, cancel). Shared by the register and the certificate record page. */
export function LetterTable({
  letters,
  lookups,
  loading,
  error,
  onRetry,
  onChanged,
  emptyTitle,
  showPerson = true,
}: {
  letters: Letter[] | undefined;
  lookups: Lookups | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  onChanged: () => void;
  emptyTitle: string;
  /** The student's own tab hides the name columns. */
  showPerson?: boolean;
}) {
  const { can, user } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<Letter | null>(null);
  const [cancelling, setCancelling] = useState<Letter | null>(null);
  const [reissuing, setReissuing] = useState<Letter | null>(null);
  const [deciding, setDeciding] = useState<{ letter: Letter; mode: "approve" | "reject" } | null>(null);
  const [linking, setLinking] = useState<Letter | null>(null);
  const canEdit = can("letters.update");
  const canApprove = can("letters.approve_reissue");

  const setStatus = useAsyncAction(({ letter, status }: { letter: Letter; status: "in_progress" | "done" }) => lettersApi.setStatus(letter.id, status), {
    onSuccess: (l) => {
      toast.success(l.status === "done" ? "Marked done" : "Back in progress", { description: l.reference });
      onChanged();
    },
    onError: (err) => toast.error("Could not change status", { description: getErrorMessage(err) }),
  });

  const columns: DataTableColumn<Letter>[] = [
    {
      key: "number",
      header: "Number",
      className: "w-32",
      cell: (l) => (
        <div className="flex flex-col items-start gap-1">
          <span className="font-mono text-[13px] font-semibold">{l.reference}</span>
          {l.urgent && <Badge tone="danger">ប្រញាប់ Urgent</Badge>}
        </div>
      ),
    },
    ...(showPerson
      ? [
          {
            key: "name",
            header: "Name", cardTitle: true,
            cell: (l: Letter) => (
              <div>
                <p className="font-medium">{l.person.name ?? <span className="text-fg-subtle">—</span>}</p>
                <p className="text-xs text-fg-muted">
                  {[l.person.student_code, l.person.sex, l.person.batch].filter(Boolean).join(" · ") || (l.subject ?? "")}
                </p>
              </div>
            ),
          },
          {
            key: "major",
            header: "Major",
            hideBelow: "lg" as const,
            cell: (l: Letter) => (
              <div className="text-[13px]">
                <p>{l.person.major ?? "—"}</p>
                {l.person.major_kh && <p className="text-xs text-fg-muted">{l.person.major_kh}</p>}
              </div>
            ),
          },
        ]
      : []),
    {
      key: "type",
      header: "Letter",
      cell: (l) => (
        <div>
          <p>{letterTypeLabel(l)}</p>
          {(l.language || l.note) && <p className="text-xs text-fg-muted">{[l.language, l.note].filter(Boolean).join(" · ")}</p>}
          {(l.is_one_time || l.replaces) && (
            <div className="mt-1 flex flex-wrap gap-1">
              {l.is_one_time && <Badge tone="info">One-time</Badge>}
              {l.replaces && <Badge tone="primary">Reissue</Badge>}
              {/* An old one-time letter without a record cannot count toward the one-time rule until it is linked. */}
              {l.is_one_time && !l.certificate_record_id && <Badge tone="warning">No record</Badge>}
            </div>
          )}
        </div>
      ),
    },
    { key: "issue", header: "Issued", hideBelow: "md", cell: (l) => formatDate(l.issue_date) || "—" },
    { key: "campus", header: "Campus", hideBelow: "md", cell: (l) => l.campus?.code ?? l.campus?.name_en ?? "—" },
    {
      key: "status",
      header: "Status",
      cell: (l) => (
        <div className="flex flex-col items-start gap-0.5">
          <LetterStatusBadge status={l.status} />
          {l.replaces && <span className="text-xs text-fg-muted">Replaces <span className="font-mono">{l.replaces.reference}</span></span>}
          {l.replaced_by && <span className="text-xs text-fg-muted">Replaced by <span className="font-mono">{l.replaced_by.reference}</span></span>}
          {l.pending_reissue && <span className="max-w-48 truncate text-xs text-fg-muted" title={l.pending_reissue.note ?? undefined}>{l.pending_reissue.reason_name} · asked by {l.pending_reissue.requested_by}</span>}
          {l.status === "cancelled" && l.cancel_reason && <span className="max-w-48 truncate text-xs text-fg-muted" title={l.cancel_reason}>{l.cancel_reason}</span>}
        </div>
      ),
    },
    ...(canEdit || canApprove || can("letters.view")
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (l: Letter) => {
              const actions = [];
              const open = l.status === "in_progress" || l.status === "done";
              // The Official Transcript prints on letterhead paper from its own page (opens in a new tab).
              if (l.letter_type === "transcript" && l.certificate_record_id && l.status !== "cancelled") {
                actions.push({ id: "print", label: "Print transcript", icon: Printer, onSelect: () => window.open(`/letters/${l.id}/transcript`, "_blank", "noopener") });
              }
              if (l.letter_type === "status_certification" && l.certificate_record_id && l.status !== "cancelled") {
                actions.push({ id: "print-status", label: "Print status certification", icon: Printer, onSelect: () => window.open(`/letters/${l.id}/status-certification`, "_blank", "noopener") });
              }
              if ((l.letter_type === "pro_certificate_aa" || l.letter_type === "pro_certificate_ba") && l.certificate_record_id && l.status !== "cancelled") {
                actions.push({ id: "print-provisional", label: "Print provisional certificate", icon: Printer, onSelect: () => window.open(`/letters/${l.id}/provisional`, "_blank", "noopener") });
              }
              if (canEdit && open) {
                actions.push({ id: "edit", label: "Edit", icon: Pencil, onSelect: () => setEditing(l) });
                actions.push(
                  l.status === "done"
                    ? { id: "reopen", label: "Back to in progress", icon: RefreshCw, onSelect: () => void setStatus.run({ letter: l, status: "in_progress" }) }
                    : { id: "done", label: "Mark done", icon: Check, onSelect: () => void setStatus.run({ letter: l, status: "done" }) },
                );
              }
              // A Done one-time document cannot just be cancelled: it is reissued with approval.
              if (canEdit && l.status === "done" && l.is_one_time) {
                actions.push({ id: "reissue", label: "Request reissue", icon: RotateCcw, onSelect: () => setReissuing(l) });
              }
              if (canEdit && open && !(l.status === "done" && l.is_one_time)) {
                actions.push({ id: "cancel", label: "Cancel letter", icon: CircleX, danger: true, onSelect: () => setCancelling(l) });
              }
              if (canEdit && l.is_one_time && !l.certificate_record_id) {
                actions.push({ id: "link", label: "Link to record", icon: Link2, onSelect: () => setLinking(l) });
              }
              // Nobody approves their own request (the server checks too).
              if (canApprove && l.pending_reissue && String(l.pending_reissue.requested_by_id) !== String(user?.id)) {
                actions.push({ id: "approve", label: "Approve reissue", icon: Check, onSelect: () => setDeciding({ letter: l, mode: "approve" }) });
                actions.push({ id: "reject", label: "Reject reissue", icon: CircleX, danger: true, onSelect: () => setDeciding({ letter: l, mode: "reject" }) });
              }

              return actions.length ? <RowActions subject={l.reference} actions={actions} /> : null;
            },
          },
        ]
      : []),
  ];

  return (
    <>
      <DataTable
        caption="Outgoing letters"
        columns={columns}
        rows={letters}
        getRowId={(l) => l.id}
        loading={loading}
        error={error}
        onRetry={onRetry}
        empty={<EmptyState compact icon={FileText} title={emptyTitle} />}
      />
      {editing && (
        <LetterFormModal
          letter={editing}
          lookups={lookups}
          onClose={() => setEditing(null)}
          onSaved={(l) => {
            setEditing(null);
            toast.success("Letter saved", { description: l.reference });
            onChanged();
          }}
        />
      )}
      {reissuing && (
        <ReissueModal
          letter={reissuing}
          onClose={() => setReissuing(null)}
          onRequested={() => {
            toast.success("Reissue requested", { description: `${reissuing.reference} now waits for approval. No number is taken yet.` });
            setReissuing(null);
            onChanged();
          }}
        />
      )}
      {deciding && (
        <DecideModal
          letter={deciding.letter}
          mode={deciding.mode}
          onClose={() => setDeciding(null)}
          onDecided={(result) => {
            toast.success(deciding.mode === "approve" ? `Reissued as ${result.reference}` : "Reissue rejected", {
              description: deciding.mode === "approve" ? `${deciding.letter.reference} is now Replaced.` : `${deciding.letter.reference} is unchanged.`,
            });
            setDeciding(null);
            onChanged();
          }}
        />
      )}
      {linking && (
        <LinkRecordModal
          letter={linking}
          onClose={() => setLinking(null)}
          onLinked={() => {
            toast.success("Letter linked", { description: `${linking.reference} now counts for the record's one-time documents.` });
            setLinking(null);
            onChanged();
          }}
        />
      )}
      {cancelling && (
        <CancelModal
          letter={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={() => {
            toast.success("Letter cancelled", { description: `${cancelling.reference} keeps its number.` });
            setCancelling(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

function CancelModal({ letter, onClose, onCancelled }: { letter: Letter; onClose: () => void; onCancelled: () => void }) {
  const [reason, setReason] = useState("");
  const { run, pending, error } = useAsyncAction(() => lettersApi.cancel(letter.id, reason.trim()), { onSuccess: onCancelled });
  const reasonError = error instanceof ApiError ? error.fieldError("reason") : undefined;

  return (
    <Modal
      open
      title={`Cancel letter ${letter.reference}?`}
      description="The number stays in the register as Cancelled and is never used again. A cancelled letter cannot be reopened."
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Keep letter
          </Button>
          <Button variant="danger" onClick={() => void run()} loading={pending} loadingText="Cancelling…" disabled={!reason.trim()}>
            Cancel letter
          </Button>
        </>
      }
    >
      {!!error && !reasonError && (
        <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
          {getErrorMessage(error)}
        </p>
      )}
      <Textarea id="cancel-reason" label="Reason" required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} error={reasonError} maxLength={255} />
    </Modal>
  );
}

/**
 * Links an old one-time letter (imported from the sheet) to the certificate record staff choose by ID or name. Never
 * matched automatically by name. The server refuses it when the record already has that document.
 */
function LinkRecordModal({ letter, onClose, onLinked }: { letter: Letter; onClose: () => void; onLinked: () => void }) {
  const [record, setRecord] = useState<Parameters<typeof RecordPicker>[0]["value"]>(null);
  const { run, pending, error } = useAsyncAction(() => lettersApi.linkRecord(letter.id, record!.id), { onSuccess: onLinked });
  const message = error instanceof ApiError ? (error.fieldError("certificate_record_id") ?? getErrorMessage(error)) : error ? getErrorMessage(error) : null;
  const printed = [letter.person.name, letter.person.student_code, letter.person.major].filter(Boolean).join(" · ");

  return (
    <Modal
      open
      title={`Link ${letter.reference} to a certificate record`}
      description="Find the student by ID or name. Once linked, this letter counts as the record's one-time document. What was printed on the letter is not changed."
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button leftIcon={Link2} onClick={() => void run()} loading={pending} loadingText="Linking…" disabled={!record || pending}>
            Link
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm">
          <span className="font-mono font-semibold">{letter.reference}</span> · {letterTypeLabel(letter)}
          {printed && <span className="block text-fg-muted">On the letter: {printed}</span>}
        </p>
        {message && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {message}
          </p>
        )}
        <RecordPicker value={record} onChange={setRecord} required />
      </div>
    </Modal>
  );
}

/** Ask for a reissue of a Done one-time document. No number is taken until someone else approves. */
function ReissueModal({ letter, onClose, onRequested }: { letter: Letter; onClose: () => void; onRequested: () => void }) {
  const [reason, setReason] = useState<ReissueReason | "">("");
  const [note, setNote] = useState("");
  const { run, pending, error } = useAsyncAction(() => lettersApi.requestReissue(letter.id, reason as ReissueReason, note.trim()), { onSuccess: onRequested });
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);

  return (
    <Modal
      open
      title={`Request reissue of ${letter.reference}?`}
      description="The letter will wait as Reissue pending. A different person with approval rights decides; only then is a new number taken."
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Back
          </Button>
          <Button onClick={() => void run()} loading={pending} loadingText="Requesting…" disabled={!reason}>
            Request reissue
          </Button>
        </>
      }
    >
      {!!error && !fieldError("reason") && (
        <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
          {getErrorMessage(error)}
        </p>
      )}
      <div className="grid gap-4">
        <ChoiceSelect label="Reason" required emptyLabel="— Choose —" value={reason} onChange={(v) => setReason(v as ReissueReason | "")} options={REISSUE_REASONS} error={fieldError("reason")} />
        <Textarea id="reissue-note" label="Note" value={note} onChange={(e) => setNote(e.target.value)} error={fieldError("note")} maxLength={1000} />
      </div>
    </Modal>
  );
}

/** Approve (creates the new letter with a new number) or reject (the old letter stays as it was). */
function DecideModal({ letter, mode, onClose, onDecided }: { letter: Letter; mode: "approve" | "reject"; onClose: () => void; onDecided: (result: Letter) => void }) {
  const [reason, setReason] = useState("");
  const request = letter.pending_reissue;
  const { run, pending, error } = useAsyncAction(
    () => (mode === "approve" ? lettersApi.approveReissue(request!.id) : lettersApi.rejectReissue(request!.id, reason.trim())),
    { onSuccess: onDecided },
  );
  const reasonError = error instanceof ApiError ? error.fieldError("reason") : undefined;
  const approve = mode === "approve";

  return (
    <Modal
      open
      title={approve ? `Approve reissue of ${letter.reference}?` : `Reject reissue of ${letter.reference}?`}
      description={
        approve
          ? "A new letter is created with a new number and the certificate record's current details. This letter becomes Replaced and keeps its number."
          : "The letter goes back to Done, unchanged. The reason is kept."
      }
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Back
          </Button>
          <Button variant={approve ? "primary" : "danger"} onClick={() => void run()} loading={pending} loadingText="Saving…" disabled={!approve && !reason.trim()}>
            {approve ? "Approve" : "Reject"}
          </Button>
        </>
      }
    >
      {request && (
        <p className="mb-3 rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm">
          <span className="font-medium">{request.reason_name}</span> · asked by {request.requested_by}
          {request.note && <span className="block text-fg-muted">{request.note}</span>}
        </p>
      )}
      {!!error && !reasonError && (
        <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
          {getErrorMessage(error)}
        </p>
      )}
      {!approve && <Textarea id="reject-reason" label="Reason for rejecting" required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} error={reasonError} maxLength={255} />}
    </Modal>
  );
}
