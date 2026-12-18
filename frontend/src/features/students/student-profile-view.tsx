"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  BookOpen,
  Building,
  CalendarDays,
  Clock,
  Copy,
  GraduationCap,
  History,
  Info,
  Layers,
  Icon,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Sun,
  Tag,
  Trash,
  TriangleExclamationPoint,
  User,
  Users,
  Wallet,
  type IconComponent,
} from "@/components/icons";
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
  getInitials,
  IconButton,
  Input,
  Modal,
  PageContainer,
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
import { Callout, CardHeading, Chip, ToneIcon, type Tone } from "@/features/exams/ui";
import { cn } from "@/lib/cn";
import { studentsApi, type ActivityEntry, type Lookups, type Scholarship, type StudentDetail, type TermRecord } from "./api";
import {
  ChoiceSelect,
  codeOptions,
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
  const canEdit = can("students.update");
  const canDelete = can("students.delete");

  return (
    // On phones the Edit/Delete buttons move to a bar fixed at the bottom, so leave room for it.
    <PageContainer className={cn((canEdit || canDelete) && "pb-28 md:pb-6")}>
      <ProfileHeader
        student={student}
        lookups={L}
        actions={
          <>
            {canEdit && (
              <ButtonLink href={`/students/${student.id}/edit`} leftIcon={Pencil}>
                Edit
              </ButtonLink>
            )}
            {canDelete && (
              <Button variant="danger-soft" leftIcon={Trash} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            )}
          </>
        }
      />

      <KeyFacts student={student} lookups={L} />

      <Tabs
        label="Student sections"
        // Sticks right under the floating top bar while scrolling; scrolls sideways on narrow phones.
        listClassName="sticky top-[calc(var(--topbar-height)+0.75rem)] z-20 -mx-4 w-[calc(100%+2rem)] bg-bg px-4 sm:mx-0 sm:w-full sm:px-0 [scrollbar-width:none]"
        items={[
          { value: "overview", label: "Overview", icon: User, content: <Overview student={student} lookups={L} /> },
          {
            value: "history",
            label: <TabLabel short="History" long="Study history" count={student.term_records.length} />,
            icon: History,
            content: <StudyHistory student={student} lookups={L} onChanged={refetch} />,
          },
          {
            value: "scholarships",
            label: <TabLabel short="Scholarships" long="Scholarships" count={student.scholarships.length} />,
            icon: Wallet,
            content: <Scholarships student={student} lookups={L} onChanged={refetch} />,
          },
          { value: "log", label: <TabLabel short="Log" long="Change log" />, icon: Activity, content: <ChangeLog studentId={student.id} lookups={L} /> },
        ]}
      />

      {(canEdit || canDelete) && (
        <MobileActionBar>
          {canEdit && (
            <ButtonLink href={`/students/${student.id}/edit`} leftIcon={Pencil} size="lg" className="flex-1">
              Edit student
            </ButtonLink>
          )}
          {canDelete && (
            <Button variant="danger-soft" leftIcon={Trash} size="lg" className={canEdit ? undefined : "flex-1"} onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )}
        </MobileActionBar>
      )}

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

// ---- Header & key facts ---------------------------------------------------------------------

/**
 * The record for the student's current semester. Falls back to the latest record (they come
 * sorted oldest first) when the current year/semester has no record of its own.
 */
function currentTermRecord(s: StudentDetail): TermRecord | null {
  return s.term_records.find((t) => t.year_level === s.current_year_level && t.semester === s.current_semester) ?? s.term_records.at(-1) ?? null;
}

const isBlank = (value: ReactNode) => value === null || value === undefined || value === "";

function ProfileHeader({ student: s, lookups: L, actions }: { student: StudentDetail; lookups: Lookups; actions: ReactNode }) {
  const toast = useToast();

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(s.student_code);
      toast.success("Student ID copied", { description: s.student_code });
    } catch {
      toast.error("Could not copy the ID");
    }
  };

  // Where the student studies, at a glance. Empty values are skipped instead of showing "—".
  const placement: { icon: IconComponent; label: string; value: string; tone?: Tone }[] = [
    { icon: GraduationCap, label: "Major", value: lookupLabel(s.major), tone: "blue" },
    { icon: Building, label: "Faculty", value: lookupLabel(s.faculty) },
    { icon: Layers, label: "Batch", value: s.batch ? `Batch ${s.batch.code ?? s.batch.name_en}` : "" },
    { icon: Sun, label: "Shift", value: lookupLabel(s.shift) },
    { icon: MapPin, label: "Campus", value: lookupLabel(s.campus) },
    { icon: Users, label: "Group", value: s.class_group ? `Group ${s.class_group.code ?? s.class_group.name_en}` : "" },
  ];

  return (
    <Card className="mb-4">
      {/* Phones: a centred profile like a contacts app. Larger screens: photo on the left. */}
      <div className="flex flex-col items-center gap-4 py-1 text-center sm:flex-row sm:items-start sm:gap-5 sm:text-left">
        <StudentPhoto name={s.name_en} src={s.photo_url} />

        <div className="flex w-full min-w-0 flex-1 flex-col items-center sm:items-start">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <span className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface-muted py-0.5 pr-0.5 pl-2.5 font-mono text-sm font-semibold">
              ID {s.student_code}
              <IconButton icon={Copy} label="Copy student ID" size="sm" tooltip onClick={() => void copyId()} />
            </span>
            {s.current_term && <Badge tone="info">{s.current_term}</Badge>}
            {s.status && <StatusBadge code={s.status} label={optionName(L, "student_status", s.status)} />}
          </div>

          <h1 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-balance sm:text-[28px]">{s.name_en}</h1>
          {s.name_kh && (
            <p lang="km" className="mt-1 text-lg text-fg-muted">
              {s.name_kh}
            </p>
          )}

          <ul className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-2 sm:justify-start" aria-label="Study placement">
            {placement
              .filter((p) => p.value)
              .map((p) => (
                <li key={p.label} title={p.label}>
                  <Chip icon={p.icon} tone={p.tone}>
                    {p.value}
                  </Chip>
                </li>
              ))}
          </ul>

          <div className="mt-5 grid w-full grid-cols-3 gap-2 md:hidden">
            <QuickAction icon={Phone} label="Call" href={s.phone ? `tel:${dialable(s.phone)}` : undefined} />
            <QuickAction icon={MessageSquare} label="Message" href={s.phone ? `sms:${dialable(s.phone)}` : undefined} />
            <QuickAction icon={Copy} label="Copy ID" onClick={() => void copyId()} />
          </div>
        </div>

        {/* On phones these live in the bottom action bar instead. */}
        <div className="hidden shrink-0 gap-2 md:flex md:flex-col md:items-stretch">{actions}</div>
      </div>
    </Card>
  );
}

/** Round icon + label button under the profile, like a phone's contact screen. Greyed out without a target. */
function QuickAction({ icon, label, href, onClick }: { icon: IconComponent; label: string; href?: string; onClick?: () => void }) {
  const look = "flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl bg-surface-muted text-xs font-medium transition-colors";
  const content = (
    <>
      <Icon icon={icon} size={20} />
      {label}
    </>
  );
  if (href) {
    return (
      <a href={href} className={cn(look, "text-primary active:bg-surface-active")}>
        {content}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cn(look, "text-primary active:bg-surface-active")}>
        {content}
      </button>
    );
  }
  return (
    <span aria-disabled="true" title="No phone number" className={cn(look, "text-fg-subtle opacity-60")}>
      {content}
    </span>
  );
}

/** Bar fixed to the bottom of the screen on phones, so the main actions stay under the thumb. */
function MobileActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/90 backdrop-blur-lg md:hidden print:hidden">
      <div className="flex items-center gap-2 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{children}</div>
    </div>
  );
}

/** Short tab name on phones, full name from sm up, with an optional count bubble. */
function TabLabel({ short, long, count }: { short: string; long: string; count?: number }) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{long}</span>
      {count !== undefined && (
        <span className="min-w-5 rounded-full bg-surface-muted px-1.5 text-center text-[11px] font-semibold tabular-nums text-fg-muted">{count}</span>
      )}
    </>
  );
}

/** Phone number as tel:/sms: wants it: digits and a leading +. */
const dialable = (phone: string) => phone.replace(/[^\d+]/g, "");

function StudentPhoto({ name, src }: { name: string; src: string | null }) {
  // A broken storage link falls back to initials instead of a broken-image icon.
  const [failed, setFailed] = useState(false);
  const frame = "h-32 w-24 shrink-0 rounded-xl ring-1 ring-border";
  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- photos come from the storage bucket's own URLs.
      <img src={src} alt={`Photo of ${name}`} onError={() => setFailed(true)} className={cn(frame, "bg-surface-muted object-cover")} />
    );
  }
  return (
    <div className={cn(frame, "grid place-items-center bg-surface-muted text-center")} title="No photo">
      <span className="text-2xl font-semibold text-fg-muted" aria-hidden="true">
        {getInitials(name)}
      </span>
      <span className="sr-only">No photo</span>
    </div>
  );
}

/** The four things staff look up most, above the tabs so they're visible on every tab. */
function KeyFacts({ student: s, lookups: L }: { student: StudentDetail; lookups: Lookups }) {
  const term = currentTermRecord(s);
  const scholarship = s.scholarships[0]; // newest first
  // Unpaid comes only from the semester status, never from "PAID From ACC" (that is the payment plan).
  const unpaid = term?.status === "unpaid";

  return (
    <div className="mb-5 flex flex-col gap-3">
      {unpaid && term && (
        <Callout tone="danger" icon={TriangleExclamationPoint} title="Unpaid this semester">
          {term.label} is marked Unpaid in the semester records.
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        <FactTile icon={History} tone="blue" label="Current semester">
          <span className="flex flex-wrap items-center gap-2">
            {s.current_term ?? <Muted>Not set</Muted>}
            {term && <StatusBadge code={term.status} label={optionName(L, "term_status", term.status)} />}
          </span>
        </FactTile>

        <FactTile
          icon={Wallet}
          tone="green"
          label="Scholarship"
          hint={
            scholarship &&
            [scholarship.scholarship_type, scholarship.is_approved ? "Approved" : "Pending", s.scholarships.length > 1 ? `${s.scholarships.length} total` : null]
              .filter(Boolean)
              .join(" · ")
          }
        >
          {scholarship ? (scholarship.discount ?? fixedName(L.scholarship_sources, scholarship.source)) : <Muted>None</Muted>}
        </FactTile>

        <FactTile icon={User} tone="purple" label="Phone">
          {s.phone ? <PhoneLink phone={s.phone} /> : <Muted>Not recorded</Muted>}
        </FactTile>

        <FactTile icon={CalendarDays} tone="orange" label="Registered">
          {formatDate(s.registered_at) || <Muted>Not recorded</Muted>}
        </FactTile>
      </div>
    </div>
  );
}

function FactTile({ icon, tone, label, hint, children }: { icon: IconComponent; tone: Tone; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    // Phones: icon above the text so two tiles fit side by side. Larger screens: icon on the left.
    <div className="flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-border bg-surface p-3 shadow-xs sm:flex-row sm:gap-3 sm:rounded-xl sm:p-4">
      <ToneIcon icon={icon} tone={tone} size="sm" className="sm:size-10 sm:rounded-xl" />
      <div className="w-full min-w-0 flex-1">
        <p className="text-xs font-medium text-fg-muted">{label}</p>
        <div className="mt-0.5 text-[15px] font-semibold wrap-break-word sm:mt-1 sm:text-base">{children}</div>
        {hint && <p className="mt-0.5 truncate text-xs text-fg-muted">{hint}</p>}
      </div>
    </div>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <span className="font-normal text-fg-subtle">{children}</span>;

function PhoneLink({ phone }: { phone: string }) {
  return (
    <a href={`tel:${dialable(phone)}`} className="tabular-nums hover:text-primary hover:underline">
      {phone}
    </a>
  );
}

// ---- Overview ------------------------------------------------------------------------------

type Field = { label: string; value: ReactNode; wide?: boolean };

function Overview({ student: s, lookups: L }: { student: StudentDetail; lookups: Lookups }) {
  const edu = s.previous_education;
  const tr = s.transfer;

  const study: Field[] = [
    { label: "Major / skill", value: lookupLabel(s.major, true) },
    { label: "Faculty", value: lookupLabel(s.faculty, true) },
    { label: "Degree type", value: lookupLabel(s.degree_type) },
    { label: "Batch", value: s.batch?.code ?? lookupLabel(s.batch) },
    { label: "Intake", value: lookupLabel(s.intake) },
    { label: "Shift", value: lookupLabel(s.shift) },
    { label: "Campus", value: lookupLabel(s.campus) },
    { label: "Group", value: s.class_group?.code ?? lookupLabel(s.class_group) },
    { label: "Date register", value: formatDate(s.registered_at) },
    { label: "Status", value: optionName(L, "student_status", s.status) },
    { label: "Scored through", value: s.scoring.scored_through ? `Semester ${s.scoring.scored_through}` : null },
    { label: "Paid through", value: s.scoring.paid_through ? `Semester ${s.scoring.paid_through}` : null },
    { label: "Cumulative GPA", value: s.scoring.cumulative.gpa === null ? null : s.scoring.cumulative.gpa.toFixed(2) },
    { label: "Credits completed", value: s.scoring.cumulative.subjects_entered ? s.scoring.cumulative.credits_completed.toFixed(2) : null },
    { label: "Absent", value: lookupLabel(s.absent) },
    // "PAID From ACC" is the payment plan (Semester / Yearly), not whether the student has paid.
    { label: "PAID From ACC (plan)", value: lookupLabel(s.paid_from_acc) },
    {
      label: "Account approved",
      value: s.account_approval ? `${lookupLabel(s.account_approval)}${s.account_approved_at ? ` · ${formatDate(s.account_approved_at)}` : ""}` : null,
    },
  ];

  const personal: Field[] = [
    { label: "English name", value: s.name_en },
    { label: "Khmer name", value: s.name_kh },
    { label: "Sex", value: s.gender === "F" ? "Female" : "Male" },
    { label: "Date of birth", value: s.date_of_birth ? `${formatDate(s.date_of_birth)}${s.age ? ` (${s.age} yrs)` : ""}` : null },
    { label: "Nationality", value: s.nationality },
    { label: "Place of birth", value: s.place_of_birth },
    { label: "Occupation", value: s.occupation },
    { label: "Family status", value: fixedName(L.marital_statuses, s.marital_status) },
    { label: "Address", value: s.address, wide: true },
  ];

  const highSchool: Field[] = edu
    ? [
        { label: "High school", value: edu.high_school, wide: true },
        { label: "Stream", value: fixedName(L.high_school_tracks, edu.track) },
        { label: "Result", value: fixedName(L.exam_results, edu.exam_result) },
        { label: "Exam year", value: edu.exam_year },
        { label: "Certificate no.", value: edu.certificate_no },
        { label: "Grade", value: edu.grade },
        { label: "Overall score", value: edu.overall_score },
      ]
    : [];

  return (
    <div className="grid items-start gap-5 pt-4 lg:grid-cols-3">
      <div className="flex min-w-0 flex-col gap-5 lg:col-span-2">
        <FieldSection title="Study" icon={GraduationCap} tone="blue" fields={study} />
        <FieldSection title="Personal" icon={User} tone="purple" fields={personal} />
        <FieldSection title="High school · មកពីវិទ្យាល័យ" icon={BookOpen} tone="green" fields={highSchool} emptyText="No high school information." />
        {/* Only transfer students have this record, so the card is left out for everyone else. */}
        {tr && (
          <FieldSection
            title="Transfer · ផ្ទេរ"
            icon={Tag}
            tone="orange"
            fields={[
              { label: "From school", value: tr.from_school },
              { label: "Old major", value: tr.old_major },
              { label: "New major", value: lookupLabel(tr.new_major) },
              { label: "Enters", value: tr.entry_year_level ? `Year ${tr.entry_year_level}, semester ${tr.entry_semester ?? "?"}` : null },
              { label: "Note", value: tr.note, wide: true },
            ]}
          />
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <Card title={<CardHeading icon={Users} tone="rose">Contact</CardHeading>}>
          <dl className="flex flex-col divide-y divide-border">
            {[
              { label: "Personal phone", value: s.phone },
              { label: "Father's phone", value: s.father_phone },
              { label: "Mother's phone", value: s.mother_phone },
            ].map((c) => (
              <div key={c.label} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <dt className="text-sm text-fg-muted">{c.label}</dt>
                <dd className="text-sm font-medium">{c.value ? <PhoneLink phone={c.value} /> : <Muted>—</Muted>}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card title={<CardHeading icon={Info} tone="blue">Notes</CardHeading>}>
          {s.note ? <p className="text-sm leading-relaxed whitespace-pre-wrap">{s.note}</p> : <p className="text-sm text-fg-subtle">No notes.</p>}
          <p className="mt-4 flex items-start gap-1.5 border-t border-border pt-3 text-xs text-fg-subtle">
            <Clock className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Added {formatDate(s.created_at, true)}
              {s.created_by ? ` by ${s.created_by}` : ""} · last changed {formatDate(s.updated_at, true)}
            </span>
          </p>
        </Card>
      </div>
    </div>
  );
}

/**
 * Card of label/value pairs that shows only the filled fields. Blank ones are listed in one line
 * underneath, so staff can still see what's missing without reading a wall of "—".
 */
function FieldSection({ title, icon, tone, fields, emptyText = "Nothing recorded yet." }: { title: string; icon: IconComponent; tone: Tone; fields: Field[]; emptyText?: string }) {
  const filled = fields.filter((f) => !isBlank(f.value));
  const missing = fields.filter((f) => isBlank(f.value)).map((f) => f.label);

  return (
    <Card title={<CardHeading icon={icon} tone={tone}>{title}</CardHeading>}>
      {filled.length === 0 ? (
        <p className="text-sm text-fg-subtle">{emptyText}</p>
      ) : (
        // Phones: settings-app rows (label left, value right). Larger screens: a grid of label/value pairs.
        <dl className="flex flex-col divide-y divide-border sm:grid sm:grid-cols-2 sm:gap-x-6 sm:gap-y-4 sm:divide-y-0 xl:grid-cols-3">
          {filled.map((f) => (
            <div
              key={f.label}
              className={cn(
                "flex min-w-0 justify-between gap-4 py-2.5 first:pt-0 last:pb-0 sm:block sm:py-0",
                f.wide ? "flex-col gap-1 sm:col-span-2 xl:col-span-3" : "items-baseline",
              )}
            >
              <dt className="shrink-0 text-sm text-fg-muted sm:text-xs">{f.label}</dt>
              <dd className={cn("min-w-0 text-sm font-medium wrap-break-word sm:mt-1 sm:text-left", !f.wide && "text-right")}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {filled.length > 0 && missing.length > 0 && (
        <p className="mt-4 border-t border-border pt-3 text-xs text-fg-subtle">
          <span className="font-medium">Not recorded:</span> {missing.join(", ")}
        </p>
      )}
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
  const actionsFor = (t: TermRecord) => (
    <RowActions
      subject={t.label}
      actions={[
        { id: "edit", label: "Edit", icon: Pencil, onSelect: () => setEditing(t) },
        { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setDeleting(t) },
      ]}
    />
  );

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
            cell: actionsFor,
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
        <div className="hidden md:block">
          <DataTable
            caption="Semester records"
            columns={columns}
            rows={student.term_records}
            getRowId={(t) => t.id}
            empty={<EmptyState compact icon={History} title="No semesters yet" />}
          />
        </div>
        <MobileList
          items={student.term_records}
          empty={<EmptyState compact icon={History} title="No semesters yet" />}
          render={(t) => ({
            key: t.id,
            title: t.label,
            badge: <StatusBadge code={t.status} label={optionName(L, "term_status", t.status)} />,
            meta: [lookupLabel(t.academic_year), t.class_group ? `Group ${t.class_group.code ?? t.class_group.name_en}` : "", formatDate(t.registered_at)],
            note: t.note,
            actions: canEdit ? actionsFor(t) : null,
          })}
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
  const actionsFor = (x: Scholarship) => (
    <RowActions
      subject="scholarship"
      actions={[
        { id: "edit", label: "Edit", icon: Pencil, onSelect: () => setEditing(x) },
        { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setDeleting(x) },
      ]}
    />
  );
  const approvedBadge = (x: Scholarship) =>
    x.is_approved ? <Badge tone="success" dot>{x.approved_at ? formatDate(x.approved_at) : "Approved"}</Badge> : <Badge>Pending</Badge>;

  const columns: DataTableColumn<Scholarship>[] = [
    { key: "source", header: "From", cell: (x) => fixedName(L.scholarship_sources, x.source) },
    { key: "discount", header: "Discount", cell: (x) => <span className="font-medium">{x.discount ?? "—"}</span> },
    { key: "type", header: "Type", cell: (x) => x.scholarship_type ?? "—" },
    { key: "when", header: "Year / semester", hideBelow: "sm", cell: (x) => `${roman(x.year_level)} / ${roman(x.semester)}` },
    {
      key: "approved",
      header: "Approved",
      cell: approvedBadge,
    },
    ...(canEdit
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: actionsFor,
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
        <div className="hidden md:block">
          <DataTable
            caption="Scholarships"
            columns={columns}
            rows={student.scholarships}
            getRowId={(x) => x.id}
            empty={<EmptyState compact icon={Wallet} title="No scholarships" />}
          />
        </div>
        <MobileList
          items={student.scholarships}
          empty={<EmptyState compact icon={Wallet} title="No scholarships" />}
          render={(x) => ({
            key: x.id,
            title: x.discount ?? "—",
            badge: approvedBadge(x),
            meta: [fixedName(L.scholarship_sources, x.source), x.scholarship_type ?? "", x.year_level ? `Year ${roman(x.year_level)} / ${roman(x.semester)}` : ""],
            note: x.note,
            actions: canEdit ? actionsFor(x) : null,
          })}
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

/**
 * Phone version of a records table: one row per record with its title, a badge, a line of
 * details and the row menu, instead of a table squeezed down to two columns.
 */
function MobileList<T>({
  items,
  empty,
  render,
}: {
  items: T[];
  empty: ReactNode;
  render: (item: T) => { key: number; title: ReactNode; badge: ReactNode; meta: string[]; note?: string | null; actions: ReactNode };
}) {
  if (items.length === 0) return <div className="md:hidden">{empty}</div>;
  return (
    <ul className="divide-y divide-border md:hidden">
      {items.map((item) => {
        const row = render(item);
        const meta = row.meta.filter(Boolean).join(" · ");
        return (
          <li key={row.key} className="flex items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{row.title}</span>
                {row.badge}
              </div>
              {meta && <p className="mt-1 text-xs text-fg-muted">{meta}</p>}
              {row.note && <p className="mt-1 text-xs text-fg-subtle">{row.note}</p>}
            </div>
            {row.actions && <div className="-mr-1 shrink-0">{row.actions}</div>}
          </li>
        );
      })}
    </ul>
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
