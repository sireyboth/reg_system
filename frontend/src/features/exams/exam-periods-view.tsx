"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building, CalendarDays, ClipboardCheck, GraduationCap, Lock, Plus, Trash, Users, Wallet } from "@/components/icons";
import {
  Button,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  PageContainer,
  RowActions,
  Skeleton,
  useToast,
} from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examsApi, type ExamPeriodStatus, type ExamPeriodSummary } from "./api";
import { PeriodFormModal } from "./period-form-modal";
import { formatRange, StatusBadge } from "./shared";
import { ExamHero, ProgressBar, StatCard, toneStyle, useExamAccent, type Tone } from "./ui";

const STATUS_TONE: Record<ExamPeriodStatus, Tone> = { draft: "blue", locked: "indigo", closed: "green" };

export function ExamPeriodsView() {
  useExamAccent();
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<ExamPeriodSummary | null>(null);
  const { data, loading, error, refetch } = useRequest((signal) => examsApi.periods(signal), "periods");

  const list = data ?? [];
  const totals = list.reduce(
    (t, p) => ({
      students: t.students + p.candidates_count,
      registrations: t.registrations + p.registrations_count,
      paid: t.paid + p.paid_count,
      locked: t.locked + (p.status !== "draft" ? 1 : 0),
    }),
    { students: 0, registrations: 0, paid: 0, locked: 0 },
  );

  const newButton = can("exam-periods.create") && (
    <Button leftIcon={Plus} onClick={() => setCreating(true)}>
      New exam period
    </Button>
  );

  return (
    <PageContainer>
      <ExamHero
        eyebrow={
          <span className="exam-chip font-medium text-primary">
            <ClipboardCheck className="size-3.5" aria-hidden="true" /> Retake exams
          </span>
        }
        title="Exam Periods"
        chips={<p className="max-w-xl text-sm text-fg-muted">Each retake exam has its own import, payments, schedule and roster.</p>}
        actions={newButton}
      />

      {list.length > 0 && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard icon={CalendarDays} tone="indigo" label="Exam periods" value={list.length} hint={`${list.length - totals.locked} draft · ${totals.locked} locked`} />
          <StatCard icon={Users} tone="blue" label="Students" value={totals.students} hint="Across every period" delay={60} />
          <StatCard icon={GraduationCap} tone="purple" label="Subject registrations" value={totals.registrations} hint="One per student and subject" delay={120} />
          <StatCard icon={Wallet} tone="green" label="Paid subjects" value={totals.paid} of={totals.registrations} delay={180} />
        </div>
      )}

      {error && !data ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-strong bg-surface p-6">
          <EmptyState
            icon={CalendarDays}
            title="No exam periods yet"
            description="Create one for each retake exam, then import its student file."
            action={newButton || undefined}
          />
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {list.map((p, i) => (
            <li key={p.id} className="exam-rise" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
              <PeriodCard
                period={p}
                onOpen={() => router.push(`/exams/${p.id}`)}
                onDelete={can("exam-periods.delete") && p.status === "draft" ? () => setDeleting(p) : undefined}
              />
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <PeriodFormModal
          period={null}
          onClose={() => setCreating(false)}
          onSaved={(p) => {
            toast.success("Exam period created");
            router.push(`/exams/${p.id}`);
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await examsApi.deletePeriod(deleting.id);
            toast.success("Deleted", { description: deleting.title });
            refetch();
          } catch (err) {
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${deleting?.title ?? ""}?`}
        description="Its imported students, payments and schedule are deleted too. This cannot be undone."
        confirmLabel="Delete"
        tone="danger"
      />
    </PageContainer>
  );
}

function PeriodCard({ period: p, onOpen, onDelete }: { period: ExamPeriodSummary; onOpen: () => void; onDelete?: () => void }) {
  const tone = STATUS_TONE[p.status];
  return (
    <article
      style={toneStyle(tone)}
      onClick={onOpen}
      className={cn(
        "exam-stat group relative flex h-full cursor-pointer flex-col p-5",
        "before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-[linear-gradient(90deg,var(--tone),var(--exam-2))]",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2">
            <StatusBadge status={p.status} />
            {p.status !== "draft" && <Lock className="size-3.5 text-fg-subtle" aria-label="Schedule locked" />}
          </div>
          <h2 className="text-lg font-semibold leading-snug">
            <Link href={`/exams/${p.id}`} onClick={(e) => e.stopPropagation()} className="rounded-sm hover:underline focus-visible:outline-2">
              {p.title}
            </Link>
          </h2>
          {p.term_title && <p className="text-sm text-fg-muted">{p.term_title}</p>}
        </div>
        {onDelete && (
          <div onClick={(e) => e.stopPropagation()}>
            <RowActions subject={p.title} actions={[{ id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: onDelete }]} />
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-fg-muted">
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays className="size-3.5" aria-hidden="true" />
          {formatRange(p.start_date, p.end_date)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Building className="size-3.5" aria-hidden="true" />
          {p.campus ? p.campus.name_en : "No campus"}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-surface-muted p-3 text-center">
        <Metric label="Students" value={p.candidates_count} />
        <Metric label="Subjects" value={p.registrations_count} />
        <Metric label="Seated" value={p.assignments_count} />
      </dl>

      <div className="mt-4 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-fg-muted">Paid</span>
          <span className="font-semibold tabular-nums">
            {p.paid_count} <span className="font-normal text-fg-muted">/ {p.registrations_count}</span>
          </span>
        </div>
        <ProgressBar value={p.paid_count} max={p.registrations_count} tone="green" label="Paid subjects" />
      </div>

      <span className="mt-auto flex items-center gap-1 pt-4 text-sm font-medium text-primary">
        Open
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </span>
    </article>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-[11px] text-fg-muted">{label}</dt>
      <dd className="text-lg font-bold tabular-nums">{value.toLocaleString()}</dd>
    </div>
  );
}
