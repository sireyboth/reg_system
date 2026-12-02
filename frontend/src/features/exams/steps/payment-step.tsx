"use client";

import { useState } from "react";
import { Trash, Wallet } from "@/components/icons";
import {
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
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examsApi, type Candidate, type CandidateSubject, type ExamPeriodDetail } from "../api";

/** One row per student; each subject is marked Paid / No in the side panel. */
export function PaymentStep({ period, onChanged }: { period: ExamPeriodDetail; onChanged: () => void }) {
  const [search, setSearch] = useState("");
  const [batch, setBatch] = useState("");
  const [payment, setPayment] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const [override, setOverride] = useState<Record<number, Candidate>>({});
  const query = { search: search || undefined, batch: batch || undefined, payment: payment || undefined, page };
  const { data, loading, error, refetch } = useRequest((s) => examsApi.candidates(period.id, query, s), [period.id, query]);

  const rows = (data?.data ?? []).map((c) => override[c.id] ?? c);
  const open = rows.find((c) => c.id === openId) ?? null;

  const updated = (c: Candidate) => {
    setOverride((o) => ({ ...o, [c.id]: c }));
    onChanged();
  };

  const columns: DataTableColumn<Candidate>[] = [
    { key: "code", header: "Student ID", cell: (c) => <span className="tabular-nums">{c.student_code}</span> },
    { key: "name", header: "Full name", cell: (c) => <span className="font-medium">{c.full_name}</span> },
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
    <Card
      flush
      title="Payment verification"
      description="Open a student to mark each subject from the Customer Service invoice. Only Paid subjects can be scheduled."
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
          <p className="ml-auto text-sm text-fg-muted">
            <span className="font-semibold text-success tabular-nums">{data.totals.paid}</span> of{" "}
            <span className="tabular-nums">{data.totals.registrations}</span> subjects paid
          </p>
        )}
      </div>
      <DataTable
        caption="Students and payment"
        columns={columns}
        rows={rows}
        getRowId={(c) => c.id}
        onRowClick={(c) => setOpenId(c.id)}
        loading={loading}
        error={error}
        onRetry={refetch}
        empty={<EmptyState compact icon={Wallet} title={search || batch || payment ? "No matches" : "No students yet"} description={search || batch || payment ? undefined : "Import the student file first."} />}
      />
      {data && data.meta.last_page > 1 && (
        <div className="border-t border-border p-3">
          <Pagination page={page} pageCount={data.meta.last_page} onPageChange={setPage} total={data.meta.total} pageSize={data.meta.per_page} disabled={loading} />
        </div>
      )}

      {open && <PaymentDrawer period={period} candidate={open} onClose={() => setOpenId(null)} onUpdated={updated} onDeleted={() => { setOpenId(null); refetch(); onChanged(); }} />}
    </Card>
  );
}

function PaymentBadge({ c }: { c: Candidate }) {
  if (c.total > 0 && c.paid === c.total) return <Badge tone="success">All paid</Badge>;
  if (c.paid > 0) return <Badge tone="info">{c.paid} of {c.total} paid</Badge>;
  return <Badge tone="warning">Not paid</Badge>;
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
  const editable = can("exam-periods.update");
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
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-fg-muted">{candidate.total} registered subjects</span>
          {editable && candidate.paid < candidate.total && (
            <Button size="sm" variant="outline" onClick={() => void payAll.run()} loading={payAll.pending} loadingText="Saving…">
              Mark all Paid
            </Button>
          )}
        </div>
        {period.status !== "draft" && (
          <p className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-soft-fg">
            The schedule is locked. Subjects marked Paid now are placed with Add after lock on the Schedule step.
          </p>
        )}
        {candidate.subjects.map((s) => (
          <div key={s.registration_id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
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
        "min-h-9 min-w-14 rounded-md px-3 text-xs transition-colors disabled:cursor-not-allowed",
        on
          ? tone === "success"
            ? "bg-success-soft font-semibold text-success-soft-fg"
            : "bg-warning-soft font-semibold text-warning-soft-fg"
          : "text-fg-muted hover:bg-surface-hover disabled:hover:bg-transparent",
      )}
    >
      {children}
    </button>
  );
}
