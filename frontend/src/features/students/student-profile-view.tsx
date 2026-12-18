"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, BookOpen, GraduationCap, History, IdCard, Pencil, Plus, Trash, User, Wallet } from "@/components/icons";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  PageContainer,
  PageHeader,
  PageSkeleton,
  Pagination,
  RowActions,
  Tabs,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { CertificateBadge, certificateProgress, readGroups, SECTION_ID } from "./certificate-fields";
import { studentsApi, type ActivityEntry, type Lookups, type Scholarship, type StudentDetail, type TermRecord } from "./api";
import {
  ChoiceSelect,
  codeOptions,
  DetailItem,
  fixedName,
  fixedOptions,
  formatDate,
  lookupLabel,
  optionName,
  StatusBadge,
  toOptions,
  useLookups,
} from "./shared";

export function StudentProfileView({ id }: { id: number }) {
  const router = useRouter();
  const toast = useToast();
  const { can } = useAuth();
  const lookups = useLookups();
  const { data: student, error, loading, refetch } = useRequest((signal) => studentsApi.get(id, signal), ["student", id]);
  const [deleting, setDeleting] = useState(false);

  if (error) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={refetch} />
      </PageContainer>
    );
  }
  if ((loading && !student) || !student || !lookups.data) {
    return (
      <PageContainer>
        <PageSkeleton />
      </PageContainer>
    );
  }

  const L = lookups.data;

  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">ID {student.student_code}</span>
            <StatusBadge code={student.status} label={optionName(L, "student_status", student.status)} />
            {student.current_term && <Badge tone="info">{student.current_term}</Badge>}
          </span>
        }
        title={student.name_en}
        description={`${student.name_kh} · ${lookupLabel(student.major)} · ${lookupLabel(student.faculty)}`}
        actions={
          <div className="flex gap-2">
            {can("students.delete") && (
              <Button variant="danger-soft" leftIcon={Trash} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            )}
            {can("students.update") && (
              <ButtonLink href={`/students/${student.id}/edit`} leftIcon={Pencil}>
                Edit
              </ButtonLink>
            )}
          </div>
        }
      />

      <Tabs
        label="Student sections"
        items={[
          { value: "overview", label: "Overview", icon: User, content: <Overview student={student} lookups={L} /> },
          {
            value: "history",
            label: `Study history (${student.term_records.length})`,
            icon: History,
            content: <StudyHistory student={student} lookups={L} onChanged={refetch} />,
          },
          {
            value: "scholarships",
            label: `Scholarships (${student.scholarships.length})`,
            icon: Wallet,
            content: <Scholarships student={student} lookups={L} onChanged={refetch} />,
          },
          { value: "log", label: "Change log", icon: Activity, content: <ChangeLog studentId={student.id} lookups={L} /> },
        ]}
      />

      <ConfirmationDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          await studentsApi.remove(student.id);
          toast.success("Student deleted", { description: `${student.student_code} · ${student.name_en}` });
          router.push("/students");
        }}
        title="Delete student?"
        description={`${student.name_en} (${student.student_code}) will be hidden from lists. The record and its history are kept and can be restored from "Deleted" on the student list.`}
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        tone="danger"
      />
    </PageContainer>
  );
}

// ---- Overview ------------------------------------------------------------------------------

function Overview({ student: s, lookups: L }: { student: StudentDetail; lookups: Lookups }) {
  const edu = s.previous_education;
  const tr = s.transfer;
  return (
    <div className="grid gap-5 pt-4 xl:grid-cols-2">

      <InfoCard title="Personal" icon={User}>
        <DetailItem label="Khmer name">{s.name_kh}</DetailItem>
        <DetailItem label="English name">{s.name_en}</DetailItem>
        <DetailItem label="Date register">{formatDate(s.registered_at)}</DetailItem>
        <DetailItem label="Occupation">{s.occupation}</DetailItem>
        <DetailItem label="Family status">{fixedName(L.marital_statuses, s.marital_status)}</DetailItem>
        <DetailItem label="Personal phone">{s.phone}</DetailItem>
        <DetailItem label="Father's phone">{s.father_phone}</DetailItem>
        <DetailItem label="Mother's phone">{s.mother_phone}</DetailItem>
      </InfoCard>

      <InfoCard title="Study" icon={GraduationCap}>
        <DetailItem label="Faculty">{lookupLabel(s.faculty)}</DetailItem>
        <DetailItem label="Major / skill">{lookupLabel(s.major)}</DetailItem>
        <DetailItem label="Degree type">{lookupLabel(s.degree_type)}</DetailItem>
        <DetailItem label="Batch">{s.batch?.code ?? lookupLabel(s.batch)}</DetailItem>
        <DetailItem label="Intake">{lookupLabel(s.intake)}</DetailItem>
        <DetailItem label="Shift">{lookupLabel(s.shift)}</DetailItem>
        <DetailItem label="Campus">{lookupLabel(s.campus)}</DetailItem>
        <DetailItem label="Group">{s.class_group?.code ?? lookupLabel(s.class_group)}</DetailItem>
        <DetailItem label="Current semester">{s.current_term}</DetailItem>
        <DetailItem label="Scored through">{s.scoring.scored_through ? `Semester ${s.scoring.scored_through}` : null}</DetailItem>
        <DetailItem label="Paid through">{s.scoring.paid_through ? `Semester ${s.scoring.paid_through}` : null}</DetailItem>
        <DetailItem label="Cumulative GPA">{s.scoring.cumulative.gpa === null ? null : s.scoring.cumulative.gpa.toFixed(2)}</DetailItem>
        <DetailItem label="Credits completed">{s.scoring.cumulative.subjects_entered ? s.scoring.cumulative.credits_completed.toFixed(2) : null}</DetailItem>
        <DetailItem label="Status">{optionName(L, "student_status", s.status)}</DetailItem>
        <DetailItem label="Absent">{lookupLabel(s.absent)}</DetailItem>
        <DetailItem label="PAID From ACC">{lookupLabel(s.paid_from_acc)}</DetailItem>
        <DetailItem label="Account Approved">
          {s.account_approval ? `${lookupLabel(s.account_approval)}${s.account_approved_at ? ` · ${formatDate(s.account_approved_at)}` : ""}` : null}
        </DetailItem>
      </InfoCard>

      <InfoCard title="High school · មកពីវិទ្យាល័យ" icon={BookOpen}>
        {edu ? (
          <>
            <DetailItem label="High school" className="col-span-2">{edu.high_school}</DetailItem>
            <DetailItem label="Stream">{fixedName(L.high_school_tracks, edu.track)}</DetailItem>
            <DetailItem label="Result">{fixedName(L.exam_results, edu.exam_result)}</DetailItem>
            <DetailItem label="Exam year">{edu.exam_year}</DetailItem>
            <DetailItem label="Certificate no.">{edu.certificate_no}</DetailItem>
            <DetailItem label="Grade">{edu.grade}</DetailItem>
            <DetailItem label="Overall score">{edu.overall_score}</DetailItem>
          </>
        ) : (
          <p className="col-span-full text-sm text-fg-subtle">No high school information.</p>
        )}
      </InfoCard>

      <InfoCard title="Transfer · ផ្ទេរ" icon={GraduationCap}>
        {tr ? (
          <>
            <DetailItem label="From school">{tr.from_school}</DetailItem>
            <DetailItem label="Old major">{tr.old_major}</DetailItem>
            <DetailItem label="New major">{lookupLabel(tr.new_major)}</DetailItem>
            <DetailItem label="Enters">{tr.entry_year_level ? `Year ${tr.entry_year_level}, semester ${tr.entry_semester ?? "?"}` : null}</DetailItem>
            <DetailItem label="Note">{tr.note}</DetailItem>
          </>
        ) : (
          <p className="col-span-full text-sm text-fg-subtle">Not a transfer student.</p>
        )}
      </InfoCard>

      <Card title="Notes" className="xl:col-span-2">
        <p className="whitespace-pre-wrap text-sm">{s.note || <span className="text-fg-subtle">No notes.</span>}</p>
        <p className="mt-4 text-xs text-fg-subtle">
          Added {formatDate(s.created_at, true)}
          {s.created_by ? ` by ${s.created_by}` : ""} · last changed {formatDate(s.updated_at, true)}
        </p>
      </Card>
    </div>
  );
}

/** English and Khmer values side by side: each row of the grid holds the English one, then the Khmer one. */
/** The certificate details in the same 4 groups as the edit form, English and Khmer side by side. */
// Not shown any more: certificate data is typed on the Certificates page. Kept for now with the student fields.
export function CertificateCard({ student: s, canEdit }: { student: StudentDetail; canEdit: boolean }) {
  const progress = certificateProgress(s);
  return (
    <Card
      className="xl:col-span-2"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <IdCard className="size-4 text-fg-muted" aria-hidden="true" />
          Certificate details
          <CertificateBadge done={progress.done} total={progress.total} />
        </span>
      }
    >
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        {readGroups(s).map((group) => (
          <section key={group.section} aria-labelledby={`read-${group.section}`}>
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-border pb-1.5">
              <h3 id={`read-${group.section}`} className="text-sm font-semibold">{group.title}</h3>
              {canEdit && (
                <Link href={`/students/${s.id}/edit?focus=${SECTION_ID[group.section]}`} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  <Pencil className="size-3" aria-hidden="true" />
                  Edit
                </Link>
              )}
            </div>
            <dl className="flex flex-col gap-2.5">
              {group.rows.map((r) => (
                <div key={r.label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1fr)]">
                  <dt className="text-xs font-medium leading-6 text-fg-muted">{r.label}</dt>
                  <dd className="min-w-0 break-words text-sm">
                    <Value text={r.en} missing={r.missing} />
                  </dd>
                  {r.km !== undefined && (
                    <dd className="col-start-2 min-w-0 break-words text-sm sm:col-start-auto">
                      <Value text={r.km} missing={false} />
                    </dd>
                  )}
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Card>
  );
}

function Value({ text, missing }: { text: string; missing: boolean }) {
  if (text) return <>{text}</>;
  return <span className={missing ? "text-warning" : "text-fg-subtle"}>{missing ? "Missing" : "Not recorded"}</span>;
}

function InfoCard({ title, icon: IconComp, children }: { title: string; icon: typeof User; children: ReactNode }) {
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <IconComp className="size-4 text-fg-muted" />
          {title}
        </span>
      }
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">{children}</dl>
    </Card>
  );
}

// ---- Study history -------------------------------------------------------------------------

function StudyHistory({ student, lookups: L, onChanged }: { student: StudentDetail; lookups: Lookups; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<TermRecord | "new" | null>(null);
  const [deleting, setDeleting] = useState<TermRecord | null>(null);
  const canEdit = can("students.update");
  const [togglingPaid, setTogglingPaid] = useState<number | null>(null);

  /** The "paid" tick is copied by hand from the WU system; it feeds "Paid through" on the overview. */
  const setPaid = async (t: TermRecord, isPaid: boolean) => {
    setTogglingPaid(t.id);
    try {
      await studentsApi.saveTerm(
        student.id,
        {
          year_level: t.year_level,
          semester: t.semester,
          academic_year_id: t.academic_year_id,
          class_group_id: t.class_group_id,
          status: t.status,
          registered_at: t.registered_at,
          note: t.note,
          is_paid: isPaid,
        },
        t.id,
      );
      onChanged();
    } catch (err) {
      toast.error("Could not update paid", { description: getErrorMessage(err) });
    } finally {
      setTogglingPaid(null);
    }
  };

  const columns: DataTableColumn<TermRecord>[] = [
    { key: "label", header: "Semester", cell: (t) => <span className="font-medium">{t.label}</span> },
    { key: "status", header: "Status", cell: (t) => <StatusBadge code={t.status} label={optionName(L, "term_status", t.status)} /> },
    {
      key: "paid",
      header: "Paid",
      cell: (t) => (
        <Checkbox
          aria-label={`${t.label} paid`}
          checked={t.is_paid}
          disabled={!canEdit || togglingPaid === t.id}
          onCheckedChange={(checked) => void setPaid(t, checked)}
        />
      ),
    },
    { key: "academic_year", header: "Academic year", hideBelow: "md", cell: (t) => lookupLabel(t.academic_year) || "—" },
    { key: "group", header: "Group", hideBelow: "sm", cell: (t) => t.class_group?.code ?? (lookupLabel(t.class_group) || "—") },
    { key: "registered_at", header: "Registered", hideBelow: "md", cell: (t) => formatDate(t.registered_at, true) || "—" },
    { key: "note", header: "Note", hideBelow: "lg", cell: (t) => <span className="text-fg-muted">{t.note}</span> },
    ...(canEdit
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (t: TermRecord) => (
              <RowActions
                subject={t.label}
                actions={[
                  { id: "edit", label: "Edit", icon: Pencil, onSelect: () => setEditing(t) },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setDeleting(t) },
                ]}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-5 pt-4">
      <Card
        flush
        title="Semesters"
        description="One record per semester. Moving a student to a new semester adds a record; old records stay as history."
        actions={
          canEdit && (
            <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>
              Add semester
            </Button>
          )
        }
      >
        <DataTable
          caption="Semester records"
          columns={columns}
          rows={student.term_records}
          getRowId={(t) => t.id}
          empty={<EmptyState compact icon={History} title="No semesters yet" />}
        />
      </Card>

      <Card title="Status changes">
        {student.status_histories.length === 0 ? (
          <p className="text-sm text-fg-subtle">No status changes.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {student.status_histories.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-l-2 border-border pl-3 text-sm">
                <span className="w-28 shrink-0 text-xs text-fg-muted">{formatDate(h.effective_date)}</span>
                {h.from_status && (
                  <>
                    <StatusBadge code={h.from_status} label={optionName(L, "student_status", h.from_status)} />
                    <span className="text-fg-subtle">→</span>
                  </>
                )}
                <StatusBadge code={h.to_status} label={optionName(L, "student_status", h.to_status) || "Blank"} />
                {h.reason && <span>{h.reason}</span>}
                {h.changed_by && <span className="text-xs text-fg-muted">by {h.changed_by}</span>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {editing && (
        <TermModal
          studentId={student.id}
          record={editing === "new" ? null : editing}
          lookups={L}
          suggestion={nextTerm(student.term_records, L)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Semester saved");
            onChanged();
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await studentsApi.deleteTerm(student.id, deleting.id);
          toast.success("Semester deleted");
          onChanged();
        }}
        title={`Delete ${deleting?.label ?? ""}?`}
        description="The record is removed from the study history. The student's current semester moves back to the latest remaining record."
        confirmLabel="Delete"
        tone="danger"
      />
    </div>
  );
}

/** The semester after the latest record (Y1S2 after Y1S1, Y2S1 after Y1S2). */
function nextTerm(records: TermRecord[], L: Lookups) {
  const last = records.at(-1);
  if (!last) return { year_level: 1, semester: 1 };
  return last.semester < L.semesters_per_year
    ? { year_level: last.year_level, semester: last.semester + 1 }
    : { year_level: Math.min(last.year_level + 1, L.max_year_level), semester: 1 };
}

function TermModal({
  studentId,
  record,
  lookups: L,
  suggestion,
  onClose,
  onSaved,
}: {
  studentId: number;
  record: TermRecord | null;
  lookups: Lookups;
  suggestion: { year_level: number; semester: number };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    year_level: String(record?.year_level ?? suggestion.year_level),
    semester: String(record?.semester ?? suggestion.semester),
    academic_year_id: String(record?.academic_year_id ?? L.academic_years.find((y) => y.is_current)?.id ?? ""),
    class_group_id: String(record?.class_group_id ?? ""),
    status: record?.status ?? "active",
    registered_at: record?.registered_at ? record.registered_at.slice(0, 16) : new Date().toISOString().slice(0, 16),
    note: record?.note ?? "",
  });
  const [isPaid, setIsPaid] = useState(record?.is_paid ?? false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { run, pending, error } = useAsyncAction(
    () => studentsApi.saveTerm(studentId, { ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v || null])), is_paid: isPaid }, record?.id),
    { onSuccess: onSaved },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);

  return (
    <FormModal title={record ? `Edit ${record.label}` : "Add semester"} pending={pending} error={error} onClose={onClose} onSubmit={() => void run()}>
      <ChoiceSelect label="Year" required value={form.year_level} onChange={set("year_level")} error={fieldError("year_level")}
        options={Array.from({ length: L.max_year_level }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }))} />
      <ChoiceSelect label="Semester" required value={form.semester} onChange={set("semester")} error={fieldError("semester")}
        options={Array.from({ length: L.semesters_per_year }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }))} />
      <ChoiceSelect label="Status" required value={form.status} onChange={set("status")} error={fieldError("status")} options={codeOptions(L, "term_status")} />
      <ChoiceSelect label="Academic year" value={form.academic_year_id} onChange={set("academic_year_id")} options={toOptions(L.academic_years)} />
      <ChoiceSelect label="Group" value={form.class_group_id} onChange={set("class_group_id")} options={toOptions(L.class_groups)} />
      <Input label="Registered at" type="datetime-local" value={form.registered_at} onChange={(e) => set("registered_at")(e.target.value)} />
      <Checkbox label="Paid" description="Tick when the WU system shows this semester as paid." checked={isPaid} onCheckedChange={setIsPaid} />
      <Input label="Note" containerClassName="sm:col-span-2" value={form.note} onChange={(e) => set("note")(e.target.value)} />
    </FormModal>
  );
}

// ---- Scholarships ----------------------------------------------------------------------------

function Scholarships({ student, lookups: L, onChanged }: { student: StudentDetail; lookups: Lookups; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<Scholarship | "new" | null>(null);
  const [deleting, setDeleting] = useState<Scholarship | null>(null);
  const canEdit = can("students.update");
  const roman = (n: number | null) => (n ? ["I", "II", "III", "IV", "V", "VI"][n - 1] : "—");

  const columns: DataTableColumn<Scholarship>[] = [
    { key: "source", header: "From", cell: (x) => fixedName(L.scholarship_sources, x.source) },
    { key: "discount", header: "Discount", cell: (x) => <span className="font-medium">{x.discount ?? "—"}</span> },
    { key: "type", header: "Type", cell: (x) => x.scholarship_type ?? "—" },
    { key: "when", header: "Year / semester", hideBelow: "sm", cell: (x) => `${roman(x.year_level)} / ${roman(x.semester)}` },
    {
      key: "approved",
      header: "Approved",
      cell: (x) => (x.is_approved ? <Badge tone="success" dot>{x.approved_at ? formatDate(x.approved_at) : "Approved"}</Badge> : <Badge>Pending</Badge>),
    },
    ...(canEdit
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (x: Scholarship) => (
              <RowActions
                subject="scholarship"
                actions={[
                  { id: "edit", label: "Edit", icon: Pencil, onSelect: () => setEditing(x) },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setDeleting(x) },
                ]}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="pt-4">
      <Card
        flush
        title="Scholarships · អាហារូបករណ៍"
        actions={canEdit && <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>Add scholarship</Button>}
      >
        <DataTable
          caption="Scholarships"
          columns={columns}
          rows={student.scholarships}
          getRowId={(x) => x.id}
          empty={<EmptyState compact icon={Wallet} title="No scholarships" />}
        />
      </Card>

      {editing && (
        <ScholarshipModal
          studentId={student.id}
          scholarship={editing === "new" ? null : editing}
          lookups={L}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Scholarship saved");
            onChanged();
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await studentsApi.deleteScholarship(student.id, deleting.id);
          toast.success("Scholarship deleted");
          onChanged();
        }}
        title="Delete scholarship?"
        confirmLabel="Delete"
        tone="danger"
      />
    </div>
  );
}

function ScholarshipModal({
  studentId,
  scholarship: x,
  lookups: L,
  onClose,
  onSaved,
}: {
  studentId: number;
  scholarship: Scholarship | null;
  lookups: Lookups;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    source: x?.source ?? "school",
    discount: x?.discount ?? "",
    scholarship_type: x?.scholarship_type ?? "",
    year_level: String(x?.year_level ?? ""),
    semester: String(x?.semester ?? ""),
    approved_at: x?.approved_at ?? "",
    note: x?.note ?? "",
  });
  const [approved, setApproved] = useState(x?.is_approved ?? false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { run, pending, error } = useAsyncAction(
    () =>
      studentsApi.saveScholarship(
        studentId,
        { ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v || null])), is_approved: approved },
        x?.id,
      ),
    { onSuccess: onSaved },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);

  return (
    <FormModal title={x ? "Edit scholarship" : "Add scholarship"} pending={pending} error={error} onClose={onClose} onSubmit={() => void run()}>
      <ChoiceSelect label="From" required value={form.source} onChange={set("source")} options={fixedOptions(L.scholarship_sources)} error={fieldError("source")} />
      <Input label="Discount" hint="e.g. 15%, 720$, SHIFT" value={form.discount} onChange={(e) => set("discount")(e.target.value)} error={fieldError("discount")} />
      <Input label="Type" hint="Grade, Chairman, GOV…" value={form.scholarship_type} onChange={(e) => set("scholarship_type")(e.target.value)} />
      <ChoiceSelect label="Year" value={form.year_level} onChange={set("year_level")}
        options={Array.from({ length: L.max_year_level }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }))} />
      <ChoiceSelect label="Semester" value={form.semester} onChange={set("semester")}
        options={Array.from({ length: L.semesters_per_year }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }))} />
      <div className="flex items-end pb-2">
        <Checkbox label="Approved" checked={approved} onCheckedChange={setApproved} />
      </div>
      <Input label="Approved date" type="date" value={form.approved_at} onChange={(e) => set("approved_at")(e.target.value)} />
      <Input label="Note" containerClassName="sm:col-span-2" value={form.note} onChange={(e) => set("note")(e.target.value)} />
    </FormModal>
  );
}

function FormModal({
  title,
  pending,
  error,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <Modal
      open
      size="lg"
      title={title}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="sub-form" loading={pending} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <form id="sub-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {!!error && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {getErrorMessage(error)}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">{children}</div>
      </form>
    </Modal>
  );
}

// ---- Change log --------------------------------------------------------------------------------

const RECORD_NAMES: Record<string, string> = {
  Student: "Student",
  StudentTermRecord: "Semester",
  StudentScholarship: "Scholarship",
  StudentPreviousEducation: "High school",
  StudentTransfer: "Transfer",
  StudentSubjectResult: "Score",
  Letter: "Letter",
  LetterReissueRequest: "Letter reissue",
};

const FIELD_NAMES: Record<string, string> = {
  student_code: "ID", name_kh: "Khmer name", name_en: "English name", gender: "Sex", date_of_birth: "Date of birth",
  batch_id: "Batch", degree_type_id: "Degree type", shift_id: "Shift", major_id: "Major", campus_id: "Campus",
  intake_id: "Intake", class_group_id: "Group", status: "Status", registered_at: "Registered", phone: "Phone",
  father_phone: "Father's phone", mother_phone: "Mother's phone", absent_option_id: "Absent", paid_option_id: "PAID From ACC",
  account_approval_option_id: "Account Approved", account_approved_at: "Account approved date",
  year_level: "Year", semester: "Semester", academic_year_id: "Academic year", note: "Note",
  given_name: "Given name", surname: "Surname", is_paid: "Paid", score: "Score", special_code: "Code", letter: "Letter",
  grade_point: "Grade point", credits: "Credits", attempt_no: "Attempt",
  letter_type: "Letter type", copy_of_type: "Copy of", urgent: "Urgent", language: "Language", cancel_reason: "Cancel reason", issue_date: "Issue date", printed_at: "Print list date", recipient: "Recipient", subject: "Subject", number: "Number", year: "Year",
  en_surname: "English surname", en_given_name: "English given name", kh_surname: "Khmer surname", kh_given_name: "Khmer given name",
  place_of_birth_en: "Place of birth (EN)", place_of_birth_kh: "Place of birth (KH)", current_address_en: "Address (EN)", current_address_kh: "Address (KH)", academic_year: "Academic year",
  reason: "Reason", requested_by: "Requested by", requested_at: "Requested", decided_by: "Decided by", decided_at: "Decided", rejection_reason: "Rejection reason", new_letter_id: "New letter", replaces_letter_id: "Replaces letter",
};

function ChangeLog({ studentId, lookups: L }: { studentId: number; lookups: Lookups }) {
  const [page, setPage] = useState(1);
  const { data, loading, error, refetch } = useRequest((signal) => studentsApi.activity(studentId, page, signal), [studentId, page]);

  /** Shows ids as names where we know the list. */
  const show = (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === "") return "blank";
    const id = Number(value);
    const find = (items: { id: number; name_en: string; code: string | null }[]) => items.find((i) => i.id === id);
    const named: Record<string, () => string | undefined> = {
      batch_id: () => find(L.batches)?.code ?? undefined,
      major_id: () => find(L.majors)?.name_en,
      shift_id: () => find(L.shifts)?.name_en,
      campus_id: () => find(L.campuses)?.name_en,
      intake_id: () => find(L.intakes)?.name_en,
      degree_type_id: () => find(L.degree_types)?.name_en,
      class_group_id: () => find(L.class_groups)?.name_en,
      academic_year_id: () => find(L.academic_years)?.name_en,
      absent_option_id: () => L.options.absent.find((o) => o.id === id)?.name_en,
      paid_option_id: () => L.options.paid_from_acc.find((o) => o.id === id)?.name_en,
      account_approval_option_id: () => L.options.account_approval.find((o) => o.id === id)?.name_en,
    };
    return named[field]?.() ?? String(value);
  };

  return (
    <div className="pt-4">
      <Card flush title="Change log" description="Who changed what, and when.">
        {error ? (
          <div className="p-4">
            <ErrorState error={error} onRetry={refetch} compact />
          </div>
        ) : !data ? (
          <p className="p-4 text-sm text-fg-muted">Loading…</p>
        ) : data.data.length === 0 ? (
          <EmptyState compact icon={Activity} title="No changes recorded" />
        ) : (
          <ol className="divide-y divide-border">
            {data.data.map((entry: ActivityEntry) => {
              const changes = entry.event === "updated" ? Object.keys(entry.new ?? {}) : [];
              return (
                <li key={entry.id} className="flex flex-col gap-1.5 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={entry.event === "created" ? "success" : entry.event === "deleted" ? "danger" : "info"}>
                      {entry.event}
                    </Badge>
                    <span className="font-medium">{RECORD_NAMES[entry.record_type] ?? entry.record_type}</span>
                    {entry.context?.letter && <span className="font-mono text-[13px]">{entry.context.letter}</span>}
                    {entry.context?.subject && (
                      <span className="text-fg-muted">
                        {entry.context.subject}
                        {entry.context.attempt && entry.context.attempt > 1 ? ` (attempt ${entry.context.attempt})` : ""}
                      </span>
                    )}
                    <span className="text-xs text-fg-muted">
                      {formatDate(entry.created_at, true)}
                      {entry.causer ? ` · ${entry.causer}` : ""}
                    </span>
                  </div>
                  {changes.length > 0 && (
                    <ul className="flex flex-col gap-0.5 pl-1 text-[13px]">
                      {changes.map((field) => (
                        <li key={field}>
                          <span className="text-fg-muted">{FIELD_NAMES[field] ?? field}:</span>{" "}
                          <span className="line-through decoration-fg-subtle">{show(field, entry.old?.[field])}</span> →{" "}
                          <span className="font-medium">{show(field, entry.new?.[field])}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {data && data.last_page > 1 && (
          <div className="border-t border-border px-4 py-3">
            <Pagination page={page} pageCount={data.last_page} total={data.total} onPageChange={setPage} disabled={loading} />
          </div>
        )}
      </Card>
    </div>
  );
}
