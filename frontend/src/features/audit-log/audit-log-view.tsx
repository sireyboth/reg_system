"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Activity,
  Download,
  History,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Trash,
  Upload,
  Users,
  X,
  type IconComponent,
} from "@/components/icons";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageContainer,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Tabs,
  type BadgeTone,
  FilterPanel,
} from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { dayStart } from "@/lib/utils";
import type { Lookups } from "@/features/students/api";
import { useLookups } from "@/features/students/shared";
import { ExportButton } from "@/features/digital-docs/export-button";
import { useAuth } from "@/providers/auth-provider";
import { Chip, ExamHero, StatCard, ToneIcon, type Tone } from "@/features/exams/ui";
import { auditLogApi, type AuditCategory, type AuditEntry, type AuditEvent, type AuditFilters } from "./api";
import { HIDDEN_VALUE, RECORD_NAMES, fieldName, formatValue, listChanges } from "./labels";

/** Radix Select cannot hold "" as a value, so "all" stands for "no filter". */
const ALL = "all";

const AREA_OPTIONS = [
  { value: ALL, label: "All areas" },
  { value: "students", label: "Students" },
  { value: "exams", label: "Examinations" },
  { value: "attendance", label: "Attendance" },
  { value: "setup", label: "Academic Setup" },
  { value: "users", label: "Users & roles" },
  { value: "student-home", label: "Student home page" },
  { value: "sign-ins", label: "Sign-ins" },
];

/** One tab per kind of student change staff look for. "All" also has exams, setup, users and sign-ins. */
const TABS: { value: AuditCategory | typeof ALL; label: string; about: string }[] = [
  { value: ALL, label: "All", about: "Everything that was changed, by anyone." },
  { value: "enrollment", label: "Enrollment", about: "Students added or restored, by form or by Excel import." },
  { value: "shift", label: "Change Shift", about: "Students whose shift was changed." },
  { value: "major", label: "Change Major", about: "Students whose major was changed." },
  { value: "batch", label: "Change Batch", about: "Students whose batch was changed." },
  { value: "campus", label: "Change Campus", about: "Campus transfers, and campuses corrected by hand." },
  { value: "status", label: "Status", about: "Semester status set or changed: active, unpaid, dropped out…" },
  { value: "scholarship", label: "Scholarship", about: "Scholarships added, changed or removed." },
  { value: "deleted", label: "Deleted", about: "Students who were deleted." },
];

/** What an enrollment line says at once, in this order. */
const PLACEMENT = ["major_id", "batch_id", "campus_id", "shift_id", "current_year_level", "current_semester"];

/** What was downloaded, by the record type the backend writes. */
const EXPORTS: Record<string, string> = {
  IdCardExport: "ID cards",
  CampusTransferExport: "the campus transfers",
  HomeNoticeExport: "the office notices",
  AuditLogExport: "the audit log",
};

/** How each kind of line looks: the verb in the sentence, its icon, colour and badge. */
const EVENTS: Record<AuditEvent, { label: string; verb: string; icon: IconComponent; tone: Tone; badge: BadgeTone }> = {
  created: { label: "Added", verb: "added", icon: Plus, tone: "green", badge: "success" },
  updated: { label: "Changed", verb: "changed", icon: Pencil, tone: "blue", badge: "info" },
  deleted: { label: "Deleted", verb: "deleted", icon: Trash, tone: "rose", badge: "danger" },
  restored: { label: "Restored", verb: "restored", icon: RotateCcw, tone: "purple", badge: "warning" },
  login: { label: "Signed in", verb: "signed in", icon: LogIn, tone: "cyan", badge: "neutral" },
  logout: { label: "Signed out", verb: "signed out", icon: LogOut, tone: "cyan", badge: "neutral" },
  login_failed: { label: "Failed sign-in", verb: "failed sign-in", icon: ShieldAlert, tone: "rose", badge: "danger" },
  imported: { label: "Imported", verb: "imported", icon: Upload, tone: "purple", badge: "primary" },
  exported: { label: "Exported", verb: "exported", icon: Download, tone: "orange", badge: "warning" },
  pruned: { label: "Log cleaned", verb: "removed", icon: History, tone: "orange", badge: "warning" },
};

const EVENT_OPTIONS = [
  { value: ALL, label: "All actions" },
  ...Object.entries(EVENTS).map(([value, e]) => ({ value, label: e.label })),
];

const EMPTY_FILTERS: AuditFilters = { category: "", search: "", user_id: "", area: "", event: "", from: "", to: "", page: 1 };

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fullFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "medium" });

function dayHeading(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return dayFormat.format(date);
}

export function AuditLogView() {
  const { can } = useAuth();
  // Picked days stay as typed ("2026-12-19"); the API gets exact instants in the user's time zone.
  const [days, setDays] = useState({ from: "", to: "" });
  // ?user_id= comes from the "History" action on the Users page: open already filtered to that person.
  const initialUser = useSearchParams().get("user_id") ?? "";
  const [filters, setFilters] = useState<AuditFilters>({ ...EMPTY_FILTERS, user_id: /^\d+$/.test(initialUser) ? initialUser : "" });
  // Bumped by "Clear filters" to empty the search box, which keeps its own text while typing.
  const [searchReset, setSearchReset] = useState(0);
  const query: AuditFilters = {
    ...filters,
    from: days.from ? dayStart(days.from) : "",
    to: days.to ? dayStart(days.to, true) : "",
  };

  const list = useRequest((signal) => auditLogApi.list(query, signal), query);
  const summary = useRequest((signal) => auditLogApi.summary(signal), "audit-summary");
  const { data: lookups } = useLookups();

  const setFilter = (key: keyof AuditFilters, value: string) =>
    setFilters((f) => ({ ...f, [key]: value === ALL ? "" : value, page: 1 }));
  const setDay = (key: "from" | "to", value: string) => {
    setDays((d) => ({ ...d, [key]: value }));
    setFilters((f) => ({ ...f, page: 1 }));
  };
  // A tab already says which records and actions it shows, so Area and Action are only offered under "All".
  const openTab = (value: AuditCategory | typeof ALL) =>
    setFilters((f) => ({ ...f, category: value === ALL ? "" : value, area: "", event: "", page: 1 }));
  const tab = TABS.find((t) => t.value === (filters.category || ALL)) ?? TABS[0];
  const filtered = Object.entries(filters).some(([k, v]) => k !== "page" && k !== "category" && v !== "") || days.from !== "" || days.to !== "";
  const clearFilters = () => {
    setFilters((f) => ({ ...EMPTY_FILTERS, category: f.category })); // stay on the open tab
    setDays({ from: "", to: "" });
    setSearchReset((n) => n + 1);
  };
  const refresh = () => {
    list.refetch();
    summary.refetch();
  };

  const stats = summary.data?.stats;
  const userOptions = [{ value: ALL, label: "Everyone" }, ...(summary.data?.users ?? []).map((u) => ({ value: String(u.id), label: u.name }))];
  const entries = list.data?.data ?? [];

  return (
    <PageContainer>
      <ExamHero
        eyebrow={<Badge tone="primary">Administration</Badge>}
        title="Audit Log"
        chips={
          <>
            <Chip icon={ShieldCheck}>Read only. Lines cannot be edited or removed</Chip>
            <Chip icon={History}>Students, exams, setup, users and sign-ins</Chip>
          </>
        }
        actions={
          <>
            <Button variant="secondary" size="sm" leftIcon={RefreshCw} onClick={refresh} loading={list.loading && !!list.data}>
              Refresh
            </Button>
            {can("audit-log.export") && <ExportButton disabled={!list.data?.meta.total} onExport={() => auditLogApi.export(query)} />}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {stats ? (
          <>
            <StatCard icon={Activity} tone="blue" label="Changes · last 24 hours" value={stats.day_total} hint={`${stats.week_total.toLocaleString()} in the last 7 days`} />
            <StatCard icon={Users} tone="green" label="People active · last 24 hours" value={stats.day_users} hint="Users who changed or signed in" delay={40} />
            <StatCard icon={Trash} tone="rose" label="Deletions · last 7 days" value={stats.week_deleted} hint="Records removed by anyone" delay={80} />
            <StatCard icon={ShieldAlert} tone="orange" label="Failed sign-ins · last 7 days" value={stats.week_failed_logins} hint="Wrong password on a real account" delay={120} />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[118px] rounded-2xl" />)
        )}
      </div>

      <Tabs items={TABS} value={tab.value} onChange={openTab} label="Kind of change" className="mb-4" />

      <Card className="mb-5">
        <div className={cn("grid gap-3 md:grid-cols-2", filters.category ? "lg:grid-cols-4" : "lg:grid-cols-3 2xl:grid-cols-[minmax(220px,1.4fr)_repeat(3,minmax(150px,1fr))_repeat(2,minmax(140px,0.9fr))]")}>
          <div className="flex flex-col gap-1.5">
            {/* SearchInput's own label is for screen readers only; this one lines it up with the other filters. */}
            <span aria-hidden className="text-[13px] font-semibold text-fg">Search</span>
            <SearchInput
              key={searchReset}
              label="Search by student ID, name or user"
              placeholder="ID, name or user…"
              onSearch={(value) => setFilter("search", value)}
              loading={list.loading && !!filters.search}
            />
          </div>
          <FilterPanel active={[filters.user_id, filters.area, filters.event, days.from, days.to].filter(Boolean).length}>
          <Select label="User" options={userOptions} value={filters.user_id || ALL} onValueChange={(v) => setFilter("user_id", v)} />
          {!filters.category && (
            <>
              <Select label="Area" options={AREA_OPTIONS} value={filters.area || ALL} onValueChange={(v) => setFilter("area", v)} />
              <Select label="Action" options={EVENT_OPTIONS} value={filters.event || ALL} onValueChange={(v) => setFilter("event", v)} />
            </>
          )}
          <Input label="From" type="date" value={days.from} max={days.to || undefined} onChange={(e) => setDay("from", e.target.value)} />
          <Input label="To" type="date" value={days.to} min={days.from || undefined} onChange={(e) => setDay("to", e.target.value)} />
          </FilterPanel>
        </div>
        {filtered && (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
            <span className="text-fg-muted">{list.data ? `${list.data.meta.total.toLocaleString()} matching entries` : "Filtering…"}</span>
            <Button variant="ghost" size="sm" leftIcon={X} onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        )}
      </Card>

      <Card flush title={filters.category ? tab.label : "Activity"} description={`${tab.about} Newest first, in your time zone.`}>
        {list.error ? (
          <div className="p-4">
            <ErrorState error={list.error} onRetry={list.refetch} compact />
          </div>
        ) : !list.data ? (
          <TimelineSkeleton />
        ) : entries.length === 0 ? (
          <EmptyState
            icon={ScrollText}
            title={filtered ? "Nothing matches these filters" : filters.category ? "No changes of this kind yet" : "Nothing logged yet"}
            description={filtered ? "Try a wider date range or another user." : "Changes appear here as soon as someone saves something."}
            action={filtered ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
          />
        ) : (
          <div className={cn("transition-opacity", list.loading && "opacity-60")} aria-busy={list.loading}>
            {groupByDay(entries).map(([day, group]) => (
              <section key={day} aria-label={dayHeading(group[0].created_at)}>
                <h3 className="sticky top-0 z-[1] border-b border-border bg-surface-muted/95 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-fg-muted backdrop-blur sm:px-5">
                  {dayHeading(group[0].created_at)}
                </h3>
                <ol className="divide-y divide-border">
                  {group.map((entry) => (
                    <AuditRow key={entry.id} entry={entry} lookups={lookups} />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
        {list.data && list.data.meta.last_page > 1 && (
          <div className="border-t border-border px-4 py-3">
            <Pagination
              page={list.data.meta.current_page}
              pageCount={list.data.meta.last_page}
              total={list.data.meta.total}
              onPageChange={(page) => setFilters((f) => ({ ...f, page }))}
              disabled={list.loading}
            />
          </div>
        )}
      </Card>
    </PageContainer>
  );
}

/** Lines of one page, by local day, keeping the newest-first order. */
function groupByDay(entries: AuditEntry[]): [string, AuditEntry[]][] {
  const groups = new Map<string, AuditEntry[]>();
  for (const entry of entries) {
    const day = new Date(entry.created_at).toDateString();
    groups.set(day, [...(groups.get(day) ?? []), entry]);
  }
  return [...groups.entries()];
}

function AuditRow({ entry, lookups }: { entry: AuditEntry; lookups?: Lookups }) {
  const [open, setOpen] = useState(false);
  const event = EVENTS[entry.event] ?? EVENTS.updated;
  const record = RECORD_NAMES[entry.record_type] ?? entry.record_type;
  // No signed-in user: an artisan command runs without a request (no IP); a public page (the student
  // ID photo page) has one. A failed sign-in has no user by definition.
  const who = entry.causer?.name ?? (entry.event === "login_failed" ? "Someone" : entry.ip_address ? "Public page" : "System command");

  // Changed fields are shown straight away; for an add or a delete the full record is behind a toggle.
  const changes = entry.event === "updated" ? Object.keys(entry.new ?? {}) : [];
  const snapshot = entry.event === "created" || entry.event === "deleted" ? (entry.event === "created" ? entry.new : entry.old) : null;
  const summary = ["imported", "exported", "login_failed", "pruned"].includes(entry.event) ? entry.new : null;

  return (
    <li className="flex gap-3 px-4 py-3.5 sm:px-5">
      <ToneIcon icon={event.icon} tone={event.tone} size="sm" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <p className="min-w-0 text-sm leading-6">
            <Sentence entry={entry} who={who} verb={event.verb} record={record} />
          </p>
          <time
            dateTime={entry.created_at}
            title={fullFormat.format(new Date(entry.created_at))}
            className="shrink-0 text-xs tabular-nums text-fg-muted sm:pt-1"
          >
            {timeFormat.format(new Date(entry.created_at))}
          </time>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          <Badge tone={event.badge}>{event.label}</Badge>
          {entry.causer && (
            <span className="inline-flex items-center gap-1.5">
              <Avatar name={entry.causer.name} size="xs" />
              {entry.causer.name}
              {entry.causer.deleted && <span className="text-fg-subtle">(account deleted)</span>}
            </span>
          )}
          {entry.ip_address && <span className="font-mono text-[11px]">IP {entry.ip_address}</span>}
        </div>

        {entry.placement && (
          <p className="mt-2 text-[13px]">
            {PLACEMENT.filter((field) => entry.placement?.[field]).map((field, i) => (
              <span key={field}>
                {i > 0 && <span className="text-fg-subtle"> · </span>}
                <span className="text-fg-muted">{fieldName(field)}:</span> <span className="font-medium">{formatValue(field, entry.placement?.[field], lookups)}</span>
              </span>
            ))}
          </p>
        )}

        {changes.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 rounded-lg border border-border bg-surface-muted/60 px-3 py-2 text-[13px]">
            {changes.map((field) => (
              <ChangeLine key={field} field={field} before={entry.old?.[field]} after={entry.new?.[field]} lookups={lookups} />
            ))}
          </ul>
        )}

        {summary && Object.keys(summary).length > 0 && (
          <p className="mt-2 text-[13px] text-fg-muted">
            {Object.entries(summary)
              .map(([k, v]) => `${fieldName(k)}: ${formatValue(k, v, lookups)}`)
              .join(" · ")}
          </p>
        )}

        {snapshot && Object.keys(snapshot).length > 0 && (
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="text-xs font-medium text-primary hover:underline"
            >
              {open ? "Hide details" : entry.event === "deleted" ? "Show what was deleted" : "Show details"}
            </button>
            {open && (
              <dl className="mt-2 grid gap-x-4 gap-y-1 rounded-lg border border-border bg-surface-muted/60 px-3 py-2 text-[13px] sm:grid-cols-2">
                {Object.entries(snapshot)
                  .filter(([k, v]) => k !== "id" && v !== null && v !== "")
                  .map(([k, v]) => (
                    <div key={k} className="flex min-w-0 gap-1.5">
                      <dt className="shrink-0 text-fg-muted">{fieldName(k)}:</dt>
                      <dd className="min-w-0 break-words">{formatValue(k, v, lookups)}</dd>
                    </div>
                  ))}
              </dl>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** "Sok Dara changed Semester of 0022909 · Chan Vanna". */
function Sentence({ entry, who, verb, record }: { entry: AuditEntry; who: string; verb: string; record: string }) {
  const actor = <strong className="font-semibold">{who}</strong>;
  const subject = <SubjectLink entry={entry} />;

  switch (entry.event) {
    case "login":
    case "logout":
      return <>{actor} {verb}</>;
    case "login_failed":
      return <>Failed sign-in to {subject}</>;
    case "exported":
      return <>{actor} exported <strong className="font-semibold">{EXPORTS[entry.record_type] ?? "the student list"}</strong></>;
    case "pruned":
      return <>{actor} removed <strong className="font-semibold">old audit log lines</strong></>;
    case "imported":
      return <>{actor} imported a <strong className="font-semibold">student file</strong></>;
  }

  // "changed Major Computer Science", but "changed Year 2 Semester 1 of 0022909 · Sok Dara" for a related row.
  return (
    <>
      {actor} {verb} {entry.term ? <strong className="font-semibold">Year {entry.term.year_level} Semester {entry.term.semester}</strong> : <span className="text-fg-muted">{record}</span>} {entry.subject.is_record ? subject : <>of {subject}</>}
    </>
  );
}

function SubjectLink({ entry }: { entry: AuditEntry }) {
  const { subject } = entry;
  const label: ReactNode = subject.code ? (
    <>
      <span className="font-mono">{subject.code}</span> · {subject.label}
    </>
  ) : (
    subject.label
  );
  const href = !subject.exists
    ? null
    : subject.type === "student"
      ? `/students/${subject.id}`
      : subject.type === "exam_period"
        ? `/exams/${subject.id}`
        : subject.type === "user"
          ? "/admin/users"
          : subject.type === "role"
            ? "/admin/roles"
            : null;

  return href ? (
    <Link href={href} className="font-semibold text-primary hover:underline">
      {label}
    </Link>
  ) : (
    <strong className="font-semibold">{label}</strong>
  );
}

function ChangeLine({ field, before, after, lookups }: { field: string; before: unknown; after: unknown; lookups?: Lookups }) {
  const list = listChanges(before, after);
  if (list && field !== "campuses") {
    return (
      <li className="flex flex-wrap items-center gap-1.5">
        <span className="text-fg-muted">{fieldName(field)}:</span>
        {list.added.map((v) => (
          <Badge key={`+${v}`} tone="success">+ {v}</Badge>
        ))}
        {list.removed.map((v) => (
          <Badge key={`-${v}`} tone="danger">− {v}</Badge>
        ))}
      </li>
    );
  }
  if (before === HIDDEN_VALUE && after === HIDDEN_VALUE) {
    return (
      <li>
        <span className="text-fg-muted">{fieldName(field)}:</span> <span className="font-medium">changed</span>
      </li>
    );
  }
  return (
    <li className="break-words">
      <span className="text-fg-muted">{fieldName(field)}:</span>{" "}
      <span className="text-fg-muted line-through decoration-fg-subtle">{formatValue(field, before, lookups)}</span>
      <span className="mx-1.5 text-fg-subtle" aria-label="changed to">→</span>
      <span className="font-medium">{formatValue(field, after, lookups)}</span>
    </li>
  );
}

function TimelineSkeleton() {
  return (
    <div className="divide-y divide-border" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex gap-3 px-5 py-4">
          <Skeleton className="size-8 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
