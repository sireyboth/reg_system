"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, CircleCheck, CircleX, FileStack, Hourglass, Paperclip, Phone } from "@/components/icons";
import { PublicLinkQr, SharePublicLink } from "@/components/public";
import { Badge, Button, Card, Drawer, EmptyState, ErrorState, Input, PageContainer, Pagination, SearchInput, Skeleton, useToast } from "@/components/ui";
import { ExamHero, SegmentedTabs, StatCard, useExamAccent } from "@/features/exams/ui";
import { Textarea } from "@/features/students/shared";
import { StudentLine } from "@/features/students/student-picker";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { DOCS_PORTAL_PATH, fileSize, staffRequestsApi, type RequestStatus, type RequestType, type StaffStudentRequest } from "./api";
import { ExportButton } from "./export-button";
import { REQUEST_STATUSES, REQUEST_TYPES, StatusPill } from "./request-meta";

const PAGE_SIZE = 20;
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)) : "");

/** "45 days away": length of a long leave, from the request date to the return date. */
function leaveDays(from: string, to: string): string {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  return `${days} day${days === 1 ? "" : "s"} of leave`;
}

/**
 * Digital Docs, staff side: one request type (Drop Out or Long Leave). Waiting requests come first,
 * oldest first; open one to read it, see the attachment and approve or reject it with the name of who
 * approved. Approving does not change the student's status: record the drop out / leave on the
 * student as usual.
 */
export function RequestsView({ type }: { type: RequestType }) {
  // Same look as the exam screens (ExamHero / StatCard need the exam accent colours).
  useExamAccent();
  const { can } = useAuth();
  const meta = REQUEST_TYPES[type];
  const [status, setStatus] = useState<RequestStatus | "all">("pending");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);

  const query = { type, status, search, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => staffRequestsApi.list(query, signal), query);
  const rows = data?.data;
  const counts = data?.counts;
  const opened = rows?.find((r) => r.id === openId) ?? null;

  return (
    <PageContainer>
      <ExamHero
        eyebrow={<Badge tone="neutral">Digital Docs</Badge>}
        title={meta.title.en}
        chips={<span className="text-sm text-fg-muted">{meta.title.km} · Requests students send from the Digital Docs portal.</span>}
        actions={
          <>
            {can("digital-docs.export") && <ExportButton disabled={!data?.meta.total} onExport={() => staffRequestsApi.export({ type, status, search })} />}
            <SharePublicLink path={DOCS_PORTAL_PATH} copyLabel="Copy student link" size="sm" />
            <PublicLinkQr
              path={DOCS_PORTAL_PATH}
              title="Digital Docs · ឯកសារឌីជីថល"
              subtitle="Drop Out · Long Leave Request"
              fileName="digital-docs-qr"
              size="sm"
              variant="outline"
            />
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 max-sm:[&>:first-child]:col-span-2 sm:grid-cols-3">
        <StatCard icon={Hourglass} tone="orange" label="Waiting for review" value={counts?.pending ?? 0} />
        <StatCard icon={CircleCheck} tone="green" label="Approved" value={counts?.approved ?? 0} delay={40} />
        <StatCard icon={CircleX} tone="rose" label="Rejected" value={counts?.rejected ?? 0} delay={80} />
      </div>

      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            className="sm:max-w-xs"
            placeholder="Search ID, name or request no…"
            loading={loading && !!search}
            onSearch={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
          <SegmentedTabs
            items={[
              { id: "pending" as const, label: `Waiting${counts ? ` (${counts.pending})` : ""}` },
              { id: "approved" as const, label: "Approved" },
              { id: "rejected" as const, label: "Rejected" },
              { id: "all" as const, label: "All" },
            ]}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          />
        </div>

        {loading && !rows && (
          <div className="flex flex-col gap-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        )}
        {!!error && !rows && <ErrorState compact error={error} onRetry={refetch} className="p-6" />}
        {rows?.length === 0 && (
          <EmptyState
            compact
            icon={status === "pending" ? CircleCheck : FileStack}
            title={search ? "No matching requests" : status === "pending" ? "Nothing waiting" : "No requests here"}
            description={search ? `Nothing matches “${search}”.` : status === "pending" ? "Every request has been decided." : undefined}
            className="py-10"
          />
        )}

        {rows && rows.length > 0 && (
          <ul className={cn("divide-y divide-border transition-opacity", loading && "opacity-60")}>
            {rows.map((request) => (
              <li key={request.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(request.id)}
                  className="flex w-full flex-col gap-2 p-4 text-left transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    {request.student && (
                      <StudentLine
                        student={{
                          id: request.student.id,
                          student_code: request.student.student_code,
                          name_en: request.student.name_en,
                          name_kh: request.student.name_kh,
                          major: request.student.major?.name_en,
                          batch: request.student.batch?.code || request.student.batch?.name_en,
                        }}
                      />
                    )}
                    <p className="mt-1.5 line-clamp-1 pl-11 text-sm text-fg-muted">{request.reason}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 pl-11 sm:flex-col sm:items-end sm:pl-0">
                    <StatusPill size="sm" status={request.status} label={REQUEST_STATUSES[request.status].label.en} />
                    <span className="text-xs text-fg-muted">
                      <span className="font-mono tabular-nums">{request.reference}</span> · {formatDate(request.submitted_at)}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-border px-4 py-3">
          <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
        </div>
      </Card>

      {opened && <RequestDrawer request={opened} canDecide={can("digital-docs.update")} onClose={() => setOpenId(null)} onDecided={refetch} />}
    </PageContainer>
  );
}

function RequestDrawer({ request, canDecide, onClose, onDecided }: { request: StaffStudentRequest; canDecide: boolean; onClose: () => void; onDecided: () => void }) {
  const toast = useToast();
  // Approve / Reject opens its form inside this same drawer (no pop-up on top of it).
  const [deciding, setDeciding] = useState<"approved" | "rejected" | null>(null);
  const [saving, setSaving] = useState(false);
  const [opening, setOpening] = useState(false);
  const student = request.student;
  const phoneChanged = !!request.phone_on_file && request.phone_on_file.replace(/\D/g, "") !== request.phone.replace(/\D/g, "");

  const openAttachment = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await staffRequestsApi.openAttachment(request.id);
    } catch (err) {
      toast.error("Could not open the attachment", { description: getErrorMessage(err) });
    } finally {
      setOpening(false);
    }
  };

  if (deciding) {
    const approve = deciding === "approved";
    return (
      <Drawer
        open
        size="md"
        onClose={onClose}
        dismissible={!saving}
        title={approve ? "Approve request" : "Reject request"}
        description={`${request.reference} · ${student?.name_en ?? ""}`}
        footer={
          <>
            <Button key="back" variant="outline" leftIcon={ArrowLeft} onClick={() => setDeciding(null)} disabled={saving}>
              Back
            </Button>
            {/* Own key: React must not reuse the Approve button that was just clicked, or that same click would submit this form. */}
            <Button key="submit-decision" type="submit" form="decision-form" variant={approve ? "primary" : "danger"} leftIcon={approve ? CircleCheck : CircleX} loading={saving} loadingText="Saving…">
              {approve ? "Approve" : "Reject"}
            </Button>
          </>
        }
      >
        <DecisionForm
          request={request}
          decision={deciding}
          pending={saving}
          onPendingChange={setSaving}
          onSaved={() => {
            setSaving(false);
            setDeciding(null);
            toast.success(approve ? "Request approved" : "Request rejected", { description: `${request.reference} · ${student?.name_en ?? ""}` });
            onDecided();
          }}
        />
      </Drawer>
    );
  }

  return (
    <Drawer
      open
      size="md"
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <span className="font-mono tabular-nums">{request.reference}</span>
          <StatusPill size="sm" status={request.status} label={REQUEST_STATUSES[request.status].label.en} />
        </span>
      }
      description={`${request.type_label.en} · sent ${formatDate(request.submitted_at)}`}
      footer={
        canDecide && (
          <>
            <Button variant="outline" leftIcon={CircleX} onClick={() => setDeciding("rejected")} className="text-danger">
              {request.status === "rejected" ? "Rejected" : "Reject"}
            </Button>
            <Button leftIcon={CircleCheck} onClick={() => setDeciding("approved")}>
              {request.status === "approved" ? "Approved" : "Approve"}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {student && (
          <Section title="Student">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <Fact
                label="Name"
                value={
                  <>
                    {student.name_en}
                    {student.name_kh && <span className="block text-fg-muted">{student.name_kh}</span>}
                  </>
                }
              />
              <Fact label="Student ID" value={<span className="font-mono tabular-nums">{student.student_code}</span>} />
              <Fact label="Major" value={student.major?.name_en ?? "—"} />
              <Fact label="Batch" value={student.batch?.code || student.batch?.name_en || "—"} />
              <Fact label="Campus" value={student.campus?.name_en ?? "—"} />
              <Fact label="Year / Semester" value={student.year_level ? `Y${student.year_level}${student.semester ? `S${student.semester}` : ""}` : "—"} />
            </dl>
            {student.deleted && (
              <p className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">This registration has since been deleted from the student list.</p>
            )}
          </Section>
        )}

        <Section title="Request">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Fact label="Request date" value={formatDate(request.request_date)} />
            {request.return_date && (
              <Fact
                label="Return date"
                value={
                  <>
                    {formatDate(request.return_date)}
                    <span className="block text-xs font-normal text-fg-muted">{leaveDays(request.request_date, request.return_date)}</span>
                  </>
                }
              />
            )}
            <Fact
              label="Phone (on the form)"
              value={
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Phone size={14} className="text-fg-muted" aria-hidden="true" />
                  {request.phone}
                </span>
              }
            />
          </dl>
          {phoneChanged && (
            <p className="mt-3 rounded-md bg-info-soft px-3 py-2 text-sm text-info-soft-fg">
              Different from the phone on the student record ({request.phone_on_file}). Update the student record if the new number is right.
            </p>
          )}
          <div className="mt-4">
            <p className="text-sm text-fg-muted">Reason</p>
            <p className="mt-1 whitespace-pre-line rounded-lg bg-surface-muted px-3 py-2 text-sm leading-relaxed break-words">{request.reason}</p>
          </div>
          <button
            type="button"
            onClick={() => void openAttachment()}
            disabled={opening}
            className="mt-4 flex w-full items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-surface-hover disabled:opacity-60"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-soft-fg">
              <Paperclip size={16} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{request.attachment.name}</span>
              <span className="block text-xs text-fg-muted">{opening ? "Opening…" : `${fileSize(request.attachment.size)} · Open in a new tab`}</span>
            </span>
          </button>
          <p className="mt-3 text-xs text-fg-muted">The student ticked: “{REQUEST_TYPES[request.type].acknowledgement.en}”</p>
        </Section>

        {request.status !== "pending" && (
          <Section title="Decision">
            <p className="text-sm">
              <span className="font-semibold">
                {request.status === "approved" ? "Approved" : "Rejected"} by {request.decided_by_name}
              </span>
              <span className="text-fg-muted"> · {formatDate(request.decided_at)}</span>
            </p>
            {request.decision_note && <p className="mt-2 whitespace-pre-line rounded-lg bg-surface-muted px-3 py-2 text-sm">{request.decision_note}</p>}
            {request.decided_by_user && <p className="mt-2 text-xs text-fg-muted">Recorded by {request.decided_by_user}. Every change is kept in the student&apos;s Change log.</p>}
          </Section>
        )}
      </div>
    </Drawer>
  );
}

/** Name of who approved / rejected (required) and an optional note to the student. */
function DecisionForm({
  request,
  decision,
  pending,
  onPendingChange,
  onSaved,
}: {
  request: StaffStudentRequest;
  decision: "approved" | "rejected";
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [name, setName] = useState(request.decided_by_name ?? user?.name ?? "");
  const [note, setNote] = useState(request.decision_note ?? "");
  const [errors, setErrors] = useState<{ name?: string; note?: string; form?: string }>({});
  const approve = decision === "approved";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) {
      setErrors({ name: `Type the name of who ${approve ? "approved" : "rejected"} this request.` });
      return;
    }
    onPendingChange(true);
    setErrors({});
    try {
      await staffRequestsApi.decide(request.id, { status: decision, decided_by_name: name.trim(), decision_note: note.trim() });
      onSaved();
    } catch (err) {
      setErrors(err instanceof ApiError && err.isValidation ? { name: err.fieldError("decided_by_name"), note: err.fieldError("decision_note") } : { form: getErrorMessage(err) });
      onPendingChange(false);
    }
  };

  return (
    <form id="decision-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
      {request.student && (
        <div className="rounded-xl border border-border bg-surface-muted/50 p-3">
          <StudentLine
            student={{
              id: request.student.id,
              student_code: request.student.student_code,
              name_en: request.student.name_en,
              name_kh: request.student.name_kh,
              major: request.student.major?.name_en,
              batch: request.student.batch?.code || request.student.batch?.name_en,
            }}
          />
          <p className="mt-2 line-clamp-3 text-sm text-fg-muted">{request.reason}</p>
        </div>
      )}
      {errors.form && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
          {errors.form}
        </p>
      )}
      <Input
        label={approve ? "Approved by" : "Rejected by"}
        hint="Full name, as it should appear to the student."
        required
        autoFocus
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        disabled={pending}
      />
      <Textarea
        id="decision-note"
        label="Note to the student"
        hint={approve ? "Optional, e.g. what to bring to the office." : "Optional, but it helps the student understand why."}
        rows={4}
        maxLength={2000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={errors.note}
        disabled={pending}
      />
      {approve && request.type === "drop_out" && (
        <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-fg-muted">
          Approving does not change the student&apos;s semester status. Record the drop out on the student as usual.
        </p>
      )}
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
