"use client";

import { useState } from "react";
import { CircleCheck, Download, Lock, Pencil, Plus, Trash, UserPlus, Wallet } from "@/components/icons";
import {
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  DataTable,
  Drawer,
  EmptyState,
  IconButton,
  Pagination,
  SearchInput,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { AddRegistrationDialog } from "../add-registration-dialog";
import { EditCandidateDialog } from "../edit-candidate-dialog";
import { SignersEditor } from "../signers-editor";
import { examDownloads, examsApi, type Candidate, type CandidateSubject, type ExamPeriodDetail } from "../api";
import { Callout, CardHeading, ProgressBar } from "../ui";

/** One row per student; each subject is marked Paid / No in the side panel. */
export function PaymentStep({ period, onChanged }: { period: ExamPeriodDetail; onChanged: () => void }) {
  const { can } = useAuth();
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [batch, setBatch] = useState("");
  const [payment, setPayment] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const [override, setOverride] = useState<Record<number, Candidate>>({});
  const query = { search: search || undefined, batch: batch || undefined, payment: payment || undefined, page };
  const { data, loading, error, refetch } = useRequest((s) => examsApi.candidates(period.id, query, s), [period.id, query]);
  const toast = useToast();
  const [signers, setSigners] = useState(period.payment_signers);
  // Same filters as the list on screen, but every page.
  const excel = useAsyncAction(
    () => downloadFile(examDownloads.students(period.id), { search: search || undefined, batch: batch || undefined, payment: payment || undefined }, "exam-students.xlsx"),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );

  const rows = (data?.data ?? []).map((c) => override[c.id] ?? c);
  // A student just added by hand may be on another page of the list; the saved copy still opens.
  const open = rows.find((c) => c.id === openId) ?? (openId !== null ? override[openId] : undefined) ?? null;

  const updated = (c: Candidate) => {
    setOverride((o) => ({ ...o, [c.id]: c }));
    onChanged();
  };

  const columns: DataTableColumn<Candidate>[] = [
    { key: "code", header: "Student ID", cell: (c) => <span className="tabular-nums">{c.student_code}</span> },
    {
      key: "name",
      header: "Full name",
      cell: (c) => (
        <span className="flex items-center gap-2.5">
          <Avatar name={c.full_name} size="sm" colorful />
          <span className="font-medium">{c.full_name}</span>
        </span>
      ),
    },
    { key: "phone", header: "Phone", hideBelow: "lg", cell: (c) => <span className="tabular-nums text-fg-muted">{c.phone ?? "—"}</span> },
    { key: "major", header: "Major", hideBelow: "md", cell: (c) => <span className="text-fg-muted">{c.major ?? "—"}</span> },
    { key: "batch", header: "Batch", hideBelow: "md", cell: (c) => <span className="text-fg-muted">{c.batch ?? "—"}</span> },
    { key: "subjects", header: "Subjects", align: "right", cell: (c) => <span className="tabular-nums">{c.total}</span> },
    { key: "payment", header: "Payment", cell: (c) => <PaymentBadge c={c} /> },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      cell: (c) => (
        <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setOpenId(c.id); }}>
          Verify
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Card
        flush
        className="exam-accent-top"
        title={<CardHeading icon={Wallet} tone="green">Payment verification</CardHeading>}
        description="Open a student to mark each subject from the Customer Service invoice. Only Paid subjects can be scheduled."
        actions={
          <div className="flex flex-wrap gap-2">
            {can("exam-periods.export") && (
              <Button
                variant="outline"
                leftIcon={Download}
                onClick={() => void excel.run()}
                loading={excel.pending}
                loadingText="Exporting…"
                disabled={data?.meta.total === 0}
                title="Every student and subject matching the filters, with Paid / Not paid"
              >
                Excel
              </Button>
            )}
            {can("exam-periods.update") && (
              <Button leftIcon={UserPlus} onClick={() => setAdding(true)}>
                Add student
              </Button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          <SearchInput className="sm:max-w-xs" placeholder="Search ID, name, phone…" onSearch={(v) => { setSearch(v); setPage(1); }} />
          <ChoiceSelect
            label="Batch"
            emptyLabel="All batches"
            value={batch}
            onChange={(v) => { setBatch(v); setPage(1); }}
            options={(data?.batches ?? []).map((b) => ({ value: b, label: b }))}
            containerClassName="w-40"
          />
          <ChoiceSelect
            label="Payment"
            emptyLabel="All"
            value={payment}
            onChange={(v) => { setPayment(v); setPage(1); }}
            options={[
              { value: "paid", label: "All paid" },
              { value: "partial", label: "Partly paid" },
              { value: "none", label: "Not paid" },
            ]}
            containerClassName="w-40"
          />
          {data && (
            <div className="ml-auto flex w-full min-w-56 flex-col gap-1.5 rounded-xl border border-border bg-surface-muted px-3 py-2 sm:w-64">
              <p className="flex items-center justify-between text-xs text-fg-muted">
                <span>Subjects paid</span>
                <span>
                  <span className="font-semibold text-success tabular-nums">{data.totals.paid}</span> / <span className="tabular-nums">{data.totals.registrations}</span>
                </span>
              </p>
              <ProgressBar value={data.totals.paid} max={data.totals.registrations} tone="green" label="Subjects paid" />
            </div>
          )}
        </div>
        <DataTable
          caption="Students and payment"
          rowNumberOffset={data ? (data.meta.current_page - 1) * data.meta.per_page : 0}
          columns={columns}
          rows={rows}
          getRowId={(c) => c.id}
          onRowClick={(c) => setOpenId(c.id)}
          loading={loading}
          error={error}
          onRetry={refetch}
          empty={<EmptyState compact icon={Wallet} title={search || batch || payment ? "No matches" : "No students yet"} description={search || batch || payment ? undefined : "Import the student file, or add a student by hand."} />}
        />
        {data && data.meta.last_page > 1 && (
          <div className="border-t border-border p-3">
            <Pagination page={page} pageCount={data.meta.last_page} onPageChange={setPage} total={data.meta.total} pageSize={data.meta.per_page} disabled={loading} />
          </div>
        )}

        {open && <PaymentDrawer period={period} candidate={open} onClose={() => setOpenId(null)} onUpdated={updated} onDeleted={() => { setOpenId(null); refetch(); onChanged(); }} />}
        {adding && (
          <AddRegistrationDialog
            periodId={period.id}
            onClose={() => setAdding(false)}
            onAdded={(c) => {
              // Reload the list (the new student may land on another page), then open them to mark payment.
              setOverride((o) => ({ ...o, [c.id]: c }));
              refetch();
              onChanged();
              setOpenId(c.id);
            }}
          />
        )}
      </Card>
      {can("exam-periods.export") && (
        <SignersEditor
          signers={signers}
          labels={SIGNER_LABELS}
          description="Printed under the Excel payment list. Leave a block empty to hide it. The right block also gets the export day's lunar and solar date."
          editable={can("exam-periods.update")}
          save={(s) => examsApi.savePaymentSigners(period.id, s)}
          onSaved={setSigners}
        />
      )}
    </div>
  );
}

const SIGNER_LABELS = ["1st: approved by", "2nd: checked by", "3rd: optional", "Right: prepared by"];

function PaymentBadge({ c }: { c: Candidate }) {
  if (c.total > 0 && c.paid === c.total) return <Badge tone="success" dot>All paid</Badge>;
  if (c.paid > 0) return <Badge tone="info" dot>{c.paid} of {c.total} paid</Badge>;
  return <Badge tone="warning" dot>Not paid</Badge>;
}

function PaymentDrawer({
  period,
  candidate,
  onClose,
  onUpdated,
  onDeleted,
}: {
  period: ExamPeriodDetail;
  candidate: Candidate;
  onClose: () => void;
  onUpdated: (c: Candidate) => void;
  onDeleted: () => void;
}) {
  const { can } = useAuth();
  const toast = useToast();
  const [deleting, setDeleting] = useState<CandidateSubject | null>(null);
  const [addingSubject, setAddingSubject] = useState(false);
  const [editingStudent, setEditingStudent] = useState(false);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const editable = can("exam-periods.update");
  // Same rule as one subject: a student with a seat is taken out of the schedule before removal.
  const hasSeat = candidate.subjects.some((s) => s.scheduled);
  const onError = (err: unknown) => toast.error("Not saved", { description: getErrorMessage(err) });

  const setPaid = useAsyncAction((registrationId: number, isPaid: boolean) => examsApi.setPayment(period.id, registrationId, isPaid), {
    onSuccess: onUpdated,
    onError,
  });
  const payAll = useAsyncAction(() => examsApi.payAll(period.id, candidate.id), { onSuccess: onUpdated, onError });

  return (
    <Drawer
      open
      onClose={onClose}
      title={candidate.full_name}
      description={[candidate.student_code, candidate.major, candidate.batch && `Batch ${candidate.batch}`, candidate.phone].filter(Boolean).join(" · ")}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface-muted p-3">
          <Avatar name={candidate.full_name} size="md" colorful />
          <div className="min-w-0 flex-1">
            <p className="flex items-center justify-between text-xs text-fg-muted">
              <span>{candidate.total} registered subjects</span>
              <span className="font-semibold tabular-nums text-fg">
                {candidate.paid}/{candidate.total} paid
              </span>
            </p>
            <div className="mt-1.5">
              <ProgressBar value={candidate.paid} max={candidate.total} tone="green" label="Paid subjects" />
            </div>
          </div>
        </div>
        {(editable || can("exam-periods.delete")) && (
          <div className="flex flex-wrap items-center gap-2">
            {editable && (
              <Button size="sm" variant="secondary" leftIcon={Pencil} onClick={() => setEditingStudent(true)}>
                Edit student
              </Button>
            )}
            {can("exam-periods.delete") && (
              <Button
                size="sm"
                variant="danger-soft"
                leftIcon={Trash}
                disabled={hasSeat}
                title={hasSeat ? "This student has a seat. Remove it from the schedule first." : undefined}
                onClick={() => setDeletingStudent(true)}
              >
                Delete student
              </Button>
            )}
            {editable && (
              <div className="ml-auto flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" leftIcon={Plus} onClick={() => setAddingSubject(true)}>
                  Add subject
                </Button>
                {candidate.paid < candidate.total && (
                  <Button size="sm" variant="outline" leftIcon={CircleCheck} onClick={() => void payAll.run()} loading={payAll.pending} loadingText="Saving…">
                    Mark all Paid
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        {period.status !== "draft" && (
          <Callout tone="warning" icon={Lock} className="text-xs">
            The schedule is locked. Subjects marked Paid now are placed with Add after lock on the Schedule step.
          </Callout>
        )}
        {candidate.subjects.map((s) => (
          <div
            key={s.registration_id}
            className={cn(
              "flex items-center justify-between gap-3 rounded-xl border border-l-4 border-border p-3 transition-colors",
              s.is_paid ? "border-l-success bg-success-soft/30" : "border-l-warning",
            )}
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">{s.subject}</p>
              <p className="text-xs text-fg-muted">
                {s.lecturer ?? "No lecturer"}
                {s.scheduled && " · in the schedule"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <div role="group" aria-label={`Payment for ${s.subject}`} className="flex gap-0.5 rounded-lg border border-border bg-surface-muted p-0.5">
                <SegButton
                  on={s.is_paid}
                  tone="success"
                  disabled={!editable || setPaid.pending}
                  onClick={() => !s.is_paid && void setPaid.run(s.registration_id, true)}
                >
                  Paid
                </SegButton>
                <SegButton
                  on={!s.is_paid}
                  tone="warning"
                  disabled={!editable || setPaid.pending || s.scheduled}
                  title={s.scheduled ? "Remove it from the schedule first" : undefined}
                  onClick={() => s.is_paid && void setPaid.run(s.registration_id, false)}
                >
                  No
                </SegButton>
              </div>
              {can("exam-periods.delete") && !s.scheduled && (
                <IconButton icon={Trash} label={`Remove ${s.subject} (imported by mistake)`} variant="ghost" size="sm" onClick={() => setDeleting(s)} />
              )}
            </div>
          </div>
        ))}
      </div>
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await examsApi.deleteRegistration(period.id, deleting.registration_id);
            toast.success("Subject removed", { description: deleting.subject });
            onDeleted();
          } catch (err) {
            toast.error("Cannot remove", { description: getErrorMessage(err) });
          }
        }}
        title={`Remove ${deleting?.subject ?? ""}?`}
        description="Use this only for a subject imported by mistake. A student with no subjects left is removed from this exam."
        confirmLabel="Remove"
        tone="danger"
      />
      <ConfirmationDialog
        open={deletingStudent}
        onClose={() => setDeletingStudent(false)}
        onConfirm={async () => {
          try {
            await examsApi.deleteCandidate(period.id, candidate.id);
            toast.success("Student deleted", { description: `${candidate.full_name} · ${candidate.student_code}` });
            onDeleted();
          } catch (err) {
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${candidate.full_name}?`}
        description={`${candidate.student_code} and all ${candidate.total} of their subjects and payments are removed from this exam. This cannot be undone.`}
        confirmLabel="Delete student"
        tone="danger"
      />
      {editingStudent && (
        <EditCandidateDialog periodId={period.id} candidate={candidate} onClose={() => setEditingStudent(false)} onSaved={onUpdated} />
      )}
      {addingSubject && <AddRegistrationDialog periodId={period.id} candidate={candidate} onClose={() => setAddingSubject(false)} onAdded={onUpdated} />}
    </Drawer>
  );
}

function SegButton({
  on,
  tone,
  children,
  ...props
}: { on: boolean; tone: "success" | "warning"; children: React.ReactNode } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={on}
      {...props}
      className={cn(
        "min-h-9 min-w-14 rounded-md px-3 text-xs transition-all disabled:cursor-not-allowed",
        on
          ? tone === "success"
            ? "bg-success font-semibold text-white shadow-[0_4px_12px_-4px_var(--success)]"
            : "bg-warning font-semibold text-white shadow-[0_4px_12px_-4px_var(--warning)]"
          : "text-fg-muted hover:bg-surface-hover disabled:hover:bg-transparent",
      )}
    >
      {children}
    </button>
  );
}
