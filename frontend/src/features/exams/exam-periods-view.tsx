"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building, CalendarDays, ClipboardCheck, GraduationCap, Lock, Pencil, Plus, Search, Trash, Users, Wallet } from "@/components/icons";
import {
  Button,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  PageContainer,
  Pagination,
  RowActions,
  SearchInput,
  Select,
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
import { campusTone, ExamHero, ProgressBar, StatCard, toneStyle, useExamAccent, type Tone } from "./ui";

const STATUS_TONE: Record<ExamPeriodStatus, Tone> = { draft: "blue", locked: "indigo", closed: "green" };

/** 12 fills whole rows in both the 2- and 3-column grids. */
const PAGE_SIZE = 12;

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "locked", label: "Locked" },
  { value: "closed", label: "Closed" },
];

function CampusPill({ campus }: { campus: ExamPeriodSummary["campus"] }) {
  if (!campus) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium text-fg-muted ring-1 ring-inset ring-border">
        <Building className="size-3.5" aria-hidden="true" />
        No campus
      </span>
    );
  }
  return (
    <span
      style={toneStyle(campusTone(campus.id))}
      title={campus.name_kh ?? campus.name_en}
      className="inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--tone)_16%,transparent)] px-2.5 py-0.5 text-xs font-semibold text-(--tone) ring-1 ring-inset ring-[color-mix(in_srgb,var(--tone)_30%,transparent)]"
    >
      <Building className="size-3.5" aria-hidden="true" />
      {campus.name_en}
    </span>
  );
}

export function ExamPeriodsView() {
  useExamAccent();
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ExamPeriodSummary | null>(null);
  const [deleting, setDeleting] = useState<ExamPeriodSummary | null>(null);
  const { data, loading, error, refetch } = useRequest((signal) => examsApi.periods(signal), "periods");

  const list = useMemo(() => data ?? [], [data]);

  // The API returns every period (a few dozen at most), so search, filters and paging run in the browser.
  const [query, setQuery] = useState("");
  const [campusFilter, setCampusFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [searchKey, setSearchKey] = useState(0);

  const campusOptions = useMemo(() => {
    const seen = new Map<number, string>();
    list.forEach((p) => p.campus && seen.set(p.campus.id, p.campus.name_en));
    const options = [...seen].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => ({ value: String(id), label: name }));
    if (list.some((p) => !p.campus)) options.push({ value: "none", label: "No campus" });
    return [{ value: "all", label: "All campuses" }, ...options];
  }, [list]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return list.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (campusFilter === "none" ? p.campus : campusFilter !== "all" && String(p.campus?.id) !== campusFilter) return false;
      if (!q) return true;
      return [p.title, p.term_title, p.campus?.name_en, p.campus?.name_kh].some((v) => v?.toLowerCase().includes(q));
    });
  }, [list, query, campusFilter, statusFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const isFiltered = query !== "" || campusFilter !== "all" || statusFilter !== "all";
  const resetFilters = () => {
    setSearchKey((k) => k + 1);
    setQuery("");
    setCampusFilter("all");
    setStatusFilter("all");
    setPage(1);
  };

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
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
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
        <>
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            {/* SearchInput keeps its own text; a new key empties it when filters are cleared. */}
            <SearchInput
              key={searchKey}
              defaultValue={query}
              onSearch={(v) => {
                setQuery(v);
                setPage(1);
              }}
              placeholder="Search title, term or campus…"
              className="sm:max-w-xs"
            />
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <Select
                aria-label="Filter by campus"
                options={campusOptions}
                value={campusFilter}
                onValueChange={(v) => {
                  setCampusFilter(v);
                  setPage(1);
                }}
                className="sm:w-48"
              />
              <Select
                aria-label="Filter by status"
                options={STATUS_OPTIONS}
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v);
                  setPage(1);
                }}
                className="sm:w-36"
              />
            </div>
            {isFiltered && (
              <Button variant="ghost" size="sm" onClick={resetFilters} className="self-start sm:self-auto">
                Clear filters
              </Button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border-strong bg-surface p-6">
              <EmptyState
                icon={Search}
                title="No exam periods match"
                description="Try another search word, campus or status."
                action={
                  <Button variant="secondary" onClick={resetFilters}>
                    Clear filters
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {pageItems.map((p, i) => (
                  <li key={p.id} className="exam-rise" style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}>
                    <PeriodCard
                      period={p}
                      onOpen={() => router.push(`/exams/${p.id}`)}
                      onEdit={can("exam-periods.update") ? () => setEditing(p) : undefined}
                      onDelete={can("exam-periods.delete") ? () => setDeleting(p) : undefined}
                    />
                  </li>
                ))}
              </ul>
              <Pagination
                page={currentPage}
                pageCount={pageCount}
                onPageChange={setPage}
                total={filtered.length}
                pageSize={PAGE_SIZE}
                className="mt-4"
              />
            </>
          )}
        </>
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
      {editing && (
        <PeriodFormModal
          period={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Saved", { description: editing.title });
            refetch();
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

function PeriodCard({
  period: p,
  onOpen,
  onEdit,
  onDelete,
}: {
  period: ExamPeriodSummary;
  onOpen: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  // The card takes its campus colour so periods of one campus read as a group; no campus falls back to the status tone.
  const tone = p.campus ? campusTone(p.campus.id) : STATUS_TONE[p.status];
  return (
    <article
      style={toneStyle(tone)}
      onClick={onOpen}
      className={cn(
        "exam-stat group relative flex h-full cursor-pointer flex-col gap-2.5 px-4 pb-3.5 pt-4",
        "border-[color-mix(in_srgb,var(--tone)_28%,var(--border))]",
        "bg-[linear-gradient(160deg,color-mix(in_srgb,var(--tone)_12%,var(--surface))_0%,var(--surface)_65%)]",
        "before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-(--tone)",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <StatusBadge status={p.status} />
          {p.status !== "draft" && <Lock className="size-3.5 text-fg-subtle" aria-label="Schedule locked" />}
          <CampusPill campus={p.campus} />
        </div>
        {onEdit || onDelete ? (
          <div onClick={(e) => e.stopPropagation()} className="-my-1.5 -mr-1.5">
            <RowActions
              subject={p.title}
              actions={[
                { id: "edit", label: "Edit", icon: Pencil, hidden: !onEdit, onSelect: () => onEdit?.() },
                {
                  id: "delete",
                  // The server refuses to delete a locked or closed period: its schedule is final and
                  // may already be printed or shown to students. Keep the button visible but say why.
                  label: p.status === "draft" ? "Delete" : "Delete (unlock the schedule first)",
                  icon: Trash,
                  danger: true,
                  hidden: !onDelete,
                  disabled: p.status !== "draft",
                  onSelect: () => onDelete?.(),
                },
              ]}
            />
          </div>
        ) : (
          <ArrowRight className="size-4 shrink-0 text-(--tone) transition-transform group-hover:translate-x-1" aria-hidden="true" />
        )}
      </div>

      <div className="min-w-0">
        <h2 className="truncate text-base font-semibold leading-snug">
          <Link href={`/exams/${p.id}`} onClick={(e) => e.stopPropagation()} className="rounded-sm hover:underline focus-visible:outline-2">
            {p.title}
          </Link>
        </h2>
        <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-fg-muted">
          <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="shrink-0">{formatRange(p.start_date, p.end_date)}</span>
          {p.term_title && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate" title={p.term_title}>{p.term_title}</span>
            </>
          )}
        </p>
      </div>

      <dl className="flex items-center gap-4 text-[13px] text-fg-muted">
        <Metric label="students" value={p.candidates_count} />
        <Metric label="subjects" value={p.registrations_count} />
        <Metric label="seated" value={p.assignments_count} />
      </dl>

      <div className="flex items-center gap-3">
        <div className="flex-1">
          <ProgressBar value={p.paid_count} max={p.registrations_count} tone="green" label="Paid subjects" />
        </div>
        <span className="shrink-0 text-xs tabular-nums text-fg-muted">
          Paid <span className="font-semibold text-fg">{p.paid_count}</span> / {p.registrations_count}
        </span>
      </div>
    </article>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1">
      {/* dt must come first in the markup; order-2 shows the number before the word. */}
      <dt className="order-2">{label}</dt>
      <dd className="text-[15px] font-bold tabular-nums text-fg">{value.toLocaleString()}</dd>
    </div>
  );
}
