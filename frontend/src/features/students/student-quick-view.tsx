"use client";

import { useState, type ReactNode } from "react";
import { CircleCheck, ExternalLink, Phone, RefreshCw } from "@/components/icons";
import { Avatar, Badge, Button, ButtonLink, Drawer, ErrorState, Skeleton, SkeletonText, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { studentsApi, type Lookups, type StudentDetail, type TermRecord } from "./api";
import { DetailItem, formatDate, lookupLabel, optionName, StatusBadge } from "./shared";

/**
 * Side panel opened from the Students list: the student's key details, plus one quick action:
 * marking their current semester paid (Unpaid → Active). Anything else is done on the full profile.
 *
 * Render it with `key={studentId}` so the staged change resets when another student is opened.
 */
export function StudentQuickView({
  studentId,
  open,
  lookups: L,
  onClose,
  onSaved,
}: {
  studentId: number;
  open: boolean;
  lookups: Lookups | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { can } = useAuth();
  const canEdit = can("students.update");
  const { data: student, loading, error, refetch } = useRequest((signal) => studentsApi.get(studentId, signal), ["student", studentId]);

  // The button only stages the change; nothing is written until Save.
  const [markPaid, setMarkPaid] = useState(false);
  const current = student ? currentRecord(student) : null;
  const canMarkPaid = canEdit && current?.status === "unpaid";

  const save = useAsyncAction(
    async () => {
      if (!student || !current) return;
      // The update endpoint replaces the whole record, so every other field is sent back as it is.
      await studentsApi.saveTerm(
        student.id,
        {
          year_level: current.year_level,
          semester: current.semester,
          academic_year_id: current.academic_year_id,
          class_group_id: current.class_group_id,
          registered_at: current.registered_at,
          note: current.note,
          status: "active",
        },
        current.id,
      );
      return student;
    },
    {
      onSuccess: (saved) => {
        if (!saved) return;
        toast.success("Marked as Active", { description: `${saved.student_code} · ${saved.name_en} · ${current?.label}` });
        onSaved();
        onClose();
      },
      onError: (err) => toast.error("Could not save", { description: getErrorMessage(err) }),
    },
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="md"
      dismissible={!save.pending}
      title={student ? student.name_en : "Student"}
      description={student ? `${student.student_code} · ${lookupLabel(student.major)}` : undefined}
      footer={
        <>
          <ButtonLink href={`/students/${studentId}`} variant="outline" leftIcon={ExternalLink}>
            Open details
          </ButtonLink>
          {canEdit && (
            <Button onClick={() => void save.run()} disabled={!markPaid} loading={save.pending} loadingText="Saving…">
              Save
            </Button>
          )}
        </>
      }
    >
      {loading && !student ? (
        <QuickViewSkeleton />
      ) : error || !student ? (
        <ErrorState title="Could not load this student" error={error} onRetry={refetch} />
      ) : (
        <div className="flex flex-col gap-6">
          {/* Who */}
          <div className="flex items-center gap-4">
            <Avatar name={student.name_en} src={student.photo_url ?? undefined} size="lg" colorful className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{student.name_kh}</p>
              <p className="mt-0.5 text-sm text-fg-muted">
                {student.gender === "F" ? "Female" : "Male"}
                {student.age !== null ? ` · ${student.age} yrs` : ""}
                {student.date_of_birth ? ` · Born ${formatDate(student.date_of_birth)}` : ""}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex rounded-md border border-border bg-surface-muted px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-fg-muted">
                  {student.student_code}
                </span>
                {student.status && <Badge>{optionName(L, "student_status", student.status)}</Badge>}
              </div>
            </div>
          </div>

          {/* Current semester + the one quick action */}
          <section className="rounded-xl border border-border bg-surface-muted/40 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-fg-muted">Current semester</p>
                <p className="mt-0.5 text-lg font-bold">{current ? termName(current) : "No semester yet"}</p>
                {current && (
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {current.class_group ? `Group ${current.class_group.code ?? current.class_group.name_en} · ` : ""}
                    {current.registered_at ? `Registered ${formatDate(current.registered_at, true)}` : "No registration date"}
                  </p>
                )}
              </div>
              {current && (
                <StatusBadge
                  code={markPaid ? "active" : current.status}
                  label={optionName(L, "term_status", markPaid ? "active" : current.status)}
                />
              )}
            </div>

            {canMarkPaid && !markPaid && (
              <Button className="mt-4 w-full" variant="secondary" leftIcon={CircleCheck} onClick={() => setMarkPaid(true)}>
                Change Unpaid → Active
              </Button>
            )}
            {markPaid && (
              <Callout tone="success" icon={CircleCheck} className="mt-4" title="Will change to Active">
                <div className="flex items-center justify-between gap-3">
                  <span>Press Save to confirm. {current?.label} counts as paid after that.</span>
                  <Button size="sm" variant="ghost" leftIcon={RefreshCw} onClick={() => setMarkPaid(false)} disabled={save.pending}>
                    Undo
                  </Button>
                </div>
              </Callout>
            )}
          </section>

          <Section title="Study">
            <DetailItem label="Faculty">{lookupLabel(student.faculty)}</DetailItem>
            <DetailItem label="Major">{lookupLabel(student.major)}</DetailItem>
            <DetailItem label="Batch">{student.batch?.code ?? lookupLabel(student.batch)}</DetailItem>
            <DetailItem label="Degree">{lookupLabel(student.degree_type)}</DetailItem>
            <DetailItem label="Campus">{lookupLabel(student.campus)}</DetailItem>
            <DetailItem label="Shift">{lookupLabel(student.shift)}</DetailItem>
          </Section>

          <Section title="Contact & payment">
            <DetailItem label="Phone">
              {student.phone ? (
                <a href={`tel:${student.phone}`} className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
                  <Phone className="size-3.5" aria-hidden="true" />
                  {student.phone}
                </a>
              ) : null}
            </DetailItem>
            {/* The payment plan (Semester / Yearly), not whether they paid: that is the semester status above. */}
            <DetailItem label="Payment plan">{student.paid_from_acc ? lookupLabel(student.paid_from_acc) : null}</DetailItem>
            <DetailItem label="Scholarship" className="col-span-2">
              {latestScholarship(student)}
            </DetailItem>
          </Section>

          {student.term_records.length > 0 && (
            <section>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-fg-muted">Semester history</h3>
              <ol className="flex flex-col divide-y divide-border rounded-xl border border-border">
                {student.term_records.map((record) => (
                  <li key={record.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                    <span className="font-medium tabular-nums">{record.label}</span>
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="hidden truncate text-xs text-fg-muted sm:inline">{formatDate(record.registered_at)}</span>
                      <StatusBadge code={record.status} label={optionName(L, "term_status", record.status)} />
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
    </Drawer>
  );
}

/** The record of the semester the student is in now (the newest one if that semester was repeated). */
function currentRecord(student: StudentDetail): TermRecord | null {
  const matches = student.term_records.filter(
    (r) => r.year_level === student.current_year_level && r.semester === student.current_semester,
  );
  return matches.length ? matches.reduce((a, b) => (b.id > a.id ? b : a)) : null;
}

function termName(record: TermRecord) {
  return `Year ${record.year_level} · Semester ${record.semester}`;
}

function latestScholarship(student: StudentDetail): string | null {
  const x = student.scholarships.at(-1);
  if (!x) return null;
  return [x.discount, x.scholarship_type].filter(Boolean).join(" · ") || "Yes";
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-fg-muted">{title}</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</dl>
    </section>
  );
}

function QuickViewSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading student">
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        <div className="flex-1">
          <SkeletonText lines={2} />
        </div>
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <SkeletonText lines={4} />
      <SkeletonText lines={3} />
    </div>
  );
}
