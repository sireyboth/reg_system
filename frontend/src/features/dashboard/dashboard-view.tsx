"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight,
  Bookmark,
  ChartColumn,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleX,
  Clock,
  Eye,
  GraduationCap,
  Icon,
  Info,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  type IconComponent,
} from "@/components/icons";
import {
  Avatar,
  Badge,
  ButtonLink,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  IconTile,
  PageContainer,
  ProgressBar,
  RowActions,
  Skeleton,
  Tabs,
  type DataTableColumn,
  type IconTileTone,
} from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect, formatDate, StatusBadge } from "@/features/students/shared";
import { dashboardApi, type AccountApproval, type DashboardFilters, type RecentRegistration, type StudentDashboard } from "./api";

type Tone = Exclude<IconTileTone, "neutral">;

const nf = new Intl.NumberFormat("en-US");
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/** Bar colours for ranked lists, with the text colour that reads on each. */
const PALETTE: { color: string; dark: boolean }[] = [
  { color: "var(--chart-blue)", dark: false },
  { color: "var(--chart-green)", dark: true },
  { color: "var(--chart-orange)", dark: true },
  { color: "var(--chart-purple)", dark: false },
  { color: "var(--chart-rose)", dark: false },
  { color: "var(--chart-grey)", dark: true },
];

/**
 * Registration dashboard. Every figure comes from GET /dashboard/students and follows the filters at
 * the top (batch, campus, faculty, shift). Charts and rows open the Students list with the same filters
 * when the user may view students.
 */
export function DashboardView() {
  const [filters, setFilters] = useState<DashboardFilters>({});
  const { data, loading, error, refetch } = useRequest((signal) => dashboardApi.students(filters, signal), filters);
  const { can } = useAuth();
  const canOpen = can("students.view");

  /** Students list URL with the dashboard filters plus `extra`; null when the user cannot open it. */
  const listHref = (extra: Record<string, string | number | null | undefined> = {}) => {
    if (!canOpen) return null;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...filters, ...extra })) if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
    const query = params.toString();
    return query ? `/students?${query}` : "/students";
  };

  return (
    <PageContainer>
      <h1 className="sr-only">Dashboard</h1>
      <div className="flex flex-col gap-5">
        <FilterBar data={data} filters={filters} onChange={setFilters} loading={loading} onRefresh={refetch} />

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <DashboardSkeleton />
        ) : data.totals.registrations === 0 ? (
          <Card>
            <EmptyState icon={GraduationCap} title="No registrations" description="Nothing matches these filters yet. Clear a filter or import students." />
          </Card>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              <TotalStudentsCard data={data} listHref={listHref} />
              <GenderCard data={data} listHref={listHref} />
              <RegistrationTrendCard data={data} />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
              <MiniStats data={data} />
            </div>

            <TopMajorsCard data={data} listHref={listHref} />

            <div className="grid gap-5 lg:grid-cols-2">
              <SemesterStatusCard data={data} listHref={listHref} />
              <BreakdownCard data={data} listHref={listHref} />
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <HighSchoolCard data={data} />
              <div className="flex flex-col gap-5">
                <ScholarshipsCard data={data} />
                <AccountApprovalsCard rows={data.account_approvals} total={data.totals.account_approved} canOpen={canOpen} />
              </div>
            </div>

            <RecentRegistrationsCard rows={data.recent} listHref={listHref} canOpen={canOpen} />
          </div>
        )}
      </div>
    </PageContainer>
  );
}

type ListHref = (extra?: Record<string, string | number | null | undefined>) => string | null;
type SectionProps = { data: StudentDashboard; listHref: ListHref };

/* Filters -------------------------------------------------------------------------------------- */

function FilterBar({
  data,
  filters,
  onChange,
  loading,
  onRefresh,
}: {
  data: StudentDashboard | undefined;
  filters: DashboardFilters;
  onChange: (f: DashboardFilters) => void;
  loading: boolean;
  onRefresh: () => void;
}) {
  const f = data?.filters;
  const set = (key: keyof DashboardFilters) => (value: string) => onChange({ ...filters, [key]: value || undefined });
  const options = (items: { id: number; label: string }[] | undefined) => (items ?? []).map((i) => ({ value: String(i.id), label: i.label }));
  const active = Object.values(filters).filter(Boolean).length;

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="mr-auto min-w-0">
        <p className="text-[17px] font-bold">Registration overview</p>
        <p className="mt-0.5 text-[13px] text-fg-muted">
          {data ? `Updated ${new Date(data.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Loading figures…"}
          {active > 0 && ` · ${active} filter${active > 1 ? "s" : ""} applied`}
        </p>
      </div>
      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:items-end">
        <ChoiceSelect id="dash-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={options(f?.batches)} containerClassName="sm:w-36" />
        {(f?.campuses.length ?? 0) > 1 && (
          <ChoiceSelect id="dash-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={options(f?.campuses)} containerClassName="sm:w-40" />
        )}
        <ChoiceSelect id="dash-faculty" label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={set("faculty_id")} options={options(f?.faculties)} containerClassName="sm:w-52" />
        <ChoiceSelect id="dash-shift" label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={set("shift_id")} options={options(f?.shifts)} containerClassName="sm:w-36" />
      </div>
      <IconButton icon={RefreshCw} label="Refresh figures" variant="outline" onClick={onRefresh} disabled={loading} className="hidden sm:inline-flex" />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[222px] rounded-xl" />
        ))}
      </div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[150px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-[320px] rounded-xl" />
    </div>
  );
}

/* Shared bits ---------------------------------------------------------------------------------- */

/** A link when `href` is set, otherwise a plain element (users without access to the Students list). */
function MaybeLink({ href, className, children, label, style }: { href: string | null; className?: string; children?: ReactNode; label?: string; style?: CSSProperties }) {
  if (!href) return <div className={className} style={style} title={label}>{children}</div>;
  return (
    <Link href={href} className={cn("outline-none focus-visible:ring-2 focus-visible:ring-ring", className)} style={style} title={label} aria-label={label}>
      {children}
    </Link>
  );
}

function Change({ up, children, className }: { up: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[13px] font-medium", className)}>
      <Icon icon={up ? ChevronUp : ChevronDown} size={14} strokeWidth={2.2} />
      <span className="sr-only">{up ? "up" : "down"}</span>
      {children}
    </span>
  );
}

function StatHead({ value, change, label }: { value: string; change?: ReactNode; label: string }) {
  return (
    <div>
      <p className="flex items-baseline gap-1.5">
        <span className="text-[17px] font-bold">{value}</span>
        {change && <span className="text-[13px] font-semibold">{change}</span>}
      </p>
      <p className="mt-1 text-sm text-fg-muted">{label}</p>
    </div>
  );
}

function Legend({ items }: { items: { label: string; className: string }[] }) {
  return (
    <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-[11.5px] text-fg-muted">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className={cn("size-[7px] rounded-full", i.className)} aria-hidden="true" />
          {i.label}
        </span>
      ))}
    </p>
  );
}

/* Row 1: chart stat cards ---------------------------------------------------------------------- */

function TotalStudentsCard({ data, listHref }: SectionProps) {
  const { totals, batches } = data;
  const max = Math.max(1, ...batches.map((b) => b.total));
  return (
    <Card>
      <div className="flex min-h-[188px] flex-col gap-3">
        <StatHead
          value={nf.format(totals.students)}
          change={totals.this_month > 0 ? `+${nf.format(totals.this_month)} this month` : undefined}
          label={totals.registrations !== totals.students ? `Total Students · ${nf.format(totals.registrations)} registrations` : "Total Students"}
        />
        <div className="mt-auto">
          <div role="img" aria-label={`Registrations per batch: ${batches.map((b) => `${b.label} ${b.total}`).join(", ")}`} className="flex h-[110px] items-end justify-around">
            {batches.map((b) => (
              <MaybeLink
                key={b.id}
                href={listHref({ batch_id: b.id })}
                label={`${b.label}: ${nf.format(b.total)} registrations, ${nf.format(b.new)} new`}
                className="flex w-2.5 min-h-1.5 flex-col overflow-hidden rounded-full transition-opacity hover:opacity-80"
                style={{ height: `${Math.max(4, (b.total / max) * 100)}%` }}
              >
                <div className="bg-chart-purple" style={{ flex: b.total - b.new }} />
                <div className="bg-chart-green" style={{ flex: b.new }} />
              </MaybeLink>
            ))}
          </div>
          <div aria-hidden="true" className="flex justify-around pt-2 text-[11px] text-fg-muted">
            {batches.map((b) => (
              <span key={b.id} className="w-8 text-center">
                {b.label}
              </span>
            ))}
          </div>
        </div>
        <Legend items={[{ label: "New", className: "bg-chart-green" }, { label: "Other status", className: "bg-chart-purple" }]} />
      </div>
    </Card>
  );
}

function GenderCard({ data, listHref }: SectionProps) {
  const { totals, gender_by_faculty: faculties } = data;
  const max = Math.max(1, ...faculties.flatMap((f) => [f.female, f.male]));
  return (
    <Card>
      <div className="flex min-h-[188px] flex-col gap-3">
        <StatHead
          value={`${share(totals.female, totals.registrations)}% Female`}
          change={`${nf.format(totals.female)} F · ${nf.format(totals.male)} M`}
          label="Female and male by faculty"
        />
        <div role="img" aria-label={`Female and male per faculty: ${faculties.map((f) => `${f.label} ${f.female} female, ${f.male} male`).join("; ")}`} className="mt-auto flex h-[120px] items-end justify-around">
          {faculties.map((f) => (
            <div key={f.id} className="flex h-full items-end gap-0.5" title={`${f.label}: ${f.female} female, ${f.male} male`}>
              <MaybeLink href={listHref({ faculty_id: f.id, gender: "F" })} label={`${f.label}, female: ${f.female}`} className="w-2.5 rounded-t-[3px] bg-chart-green hover:opacity-80" style={{ height: `${(f.female / max) * 100}%` }} />
              <MaybeLink href={listHref({ faculty_id: f.id, gender: "M" })} label={`${f.label}, male: ${f.male}`} className="w-2.5 rounded-t-[3px] bg-chart-green-dim hover:opacity-80" style={{ height: `${(f.male / max) * 100}%` }} />
            </div>
          ))}
        </div>
        <Legend items={[{ label: "Female", className: "bg-chart-green" }, { label: "Male", className: "bg-chart-green-dim" }]} />
      </div>
    </Card>
  );
}

function RegistrationTrendCard({ data }: { data: StudentDashboard }) {
  const { monthly, totals } = data;
  const max = Math.max(1, ...monthly.map((m) => m.total));
  const step = 260 / Math.max(1, monthly.length - 1);
  const points = monthly.map((m, i) => `${Math.round(i * step)},${Math.round(76 - (m.total / max) * 70)}`).join(" ");
  const yearTotal = monthly.reduce((sum, m) => sum + m.total, 0);
  const change = totals.new_prev_30 > 0 ? Math.round(((totals.new_last_30 - totals.new_prev_30) / totals.new_prev_30) * 100) : null;
  const peak = monthly.reduce((a, b) => (b.total > a.total ? b : a), monthly[0]);

  return (
    <Card className="md:col-span-2 xl:col-span-1">
      <div className="flex min-h-[188px] flex-col gap-3">
        <StatHead value="Registrations" label={`Last 12 months · busiest ${peak?.label ?? "—"}`} />
        <svg
          role="img"
          aria-label={`Registrations per month: ${monthly.map((m) => `${m.label} ${m.total}`).join(", ")}`}
          viewBox="0 0 260 80"
          preserveAspectRatio="none"
          className="h-20 w-full flex-1"
        >
          <polyline points={points} fill="none" stroke="var(--chart-rose)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <div aria-hidden="true" className="flex justify-between text-[11px] text-fg-muted">
          <span>{monthly[0]?.label}</span>
          <span>{monthly.at(-1)?.label}</span>
        </div>
        <p className="flex items-center justify-between text-[15px] font-bold">
          <span>{nf.format(yearTotal)}</span>
          {change !== null && (
            <span className="inline-flex items-center gap-1.5 font-semibold" title="Last 30 days compared with the 30 days before">
              <Change up={change >= 0}>{Math.abs(change)}%</Change>
              <span className="text-xs font-normal text-fg-muted">vs prior 30 days</span>
            </span>
          )}
        </p>
      </div>
    </Card>
  );
}

/* Row 2: icon stat cards ----------------------------------------------------------------------- */

function MiniStats({ data }: { data: StudentDashboard }) {
  const t = data.totals;
  const delta = t.new_prev_30 > 0 ? Math.round(((t.new_last_30 - t.new_prev_30) / t.new_prev_30) * 100) : null;
  const stats: { icon: IconComponent; tone: Tone; value: number; label: string; period: string; aside: ReactNode }[] = [
    {
      icon: UserPlus,
      tone: "green",
      value: t.new_last_30,
      label: "New registrations",
      period: "Last 30 days",
      aside: delta !== null ? <Change up={delta >= 0} className="flex-row-reverse text-[13.5px] font-semibold">{`${Math.abs(delta)}%`}</Change> : null,
    },
    {
      icon: Bookmark,
      tone: "orange",
      value: t.scholarship_students,
      label: "With a scholarship",
      period: "ក្រសួង · សម្តេច · សាលា",
      aside: <span className="text-[13.5px] font-semibold">{share(t.scholarship_students, t.registrations)}%</span>,
    },
    {
      icon: Clock,
      tone: "rose",
      value: t.absent,
      label: "Marked absent",
      period: "Absent column",
      aside: <span className="text-[13.5px] font-semibold">{share(t.absent, t.registrations)}%</span>,
    },
    {
      icon: ShieldCheck,
      tone: "blue",
      value: t.account_approved,
      label: "Account approved",
      period: "Dro / Deff / Move / Out / Graduate",
      aside: <span className="text-[13.5px] font-semibold">{share(t.account_approved, t.registrations)}%</span>,
    },
  ];

  return stats.map((s) => (
    <Card key={s.label}>
      <div className="flex h-full flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <IconTile icon={s.icon} tone={s.tone} size="sm" />
          {s.aside}
        </div>
        <div>
          <p className="text-[17px] font-bold">{nf.format(s.value)}</p>
          <p className="mt-0.5 text-[13.5px] text-fg-muted">{s.label}</p>
        </div>
        <Badge className="mt-auto self-start">{s.period}</Badge>
      </div>
    </Card>
  ));
}

/* Top majors ----------------------------------------------------------------------------------- */

function TopMajorsCard({ data, listHref }: SectionProps) {
  const top = data.majors.slice(0, 6);
  const total = data.totals.registrations;
  const max = Math.max(1, ...top.map((m) => m.total));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(max * t));
  const others = data.majors.length - top.length;

  return (
    <Card title="Top Majors by Registration" description={others > 0 ? `Top 6 of ${data.majors.length} majors` : undefined}>
      <div className="grid items-center gap-8 pb-3 pt-2 lg:grid-cols-[1.1fr_1fr]">
        <figure role="img" aria-label={`Registrations by major: ${top.map((m) => `${m.label} ${m.total}`).join(", ")}`}>
          <div className="relative flex flex-col gap-3.5 pl-5">
            <div aria-hidden="true" className="absolute -inset-y-2 left-5 right-0 flex justify-between">
              {ticks.map((t, i) => (
                <span key={i} className="border-l border-dashed border-border" />
              ))}
            </div>
            {top.map((m, i) => (
              <div key={m.id} className="relative flex h-[22px] items-center">
                <span aria-hidden="true" className="absolute -left-5 text-[11.5px] text-fg-muted">
                  {i + 1}
                </span>
                <MaybeLink
                  href={listHref({ major_id: m.id })}
                  label={`${m.label}: ${m.total}`}
                  className={cn(
                    "flex h-5 min-w-5 items-center justify-center truncate rounded-full px-2 text-xs font-medium transition-opacity hover:opacity-85",
                    PALETTE[i].dark ? "text-[#0a0a0a]" : "text-white",
                  )}
                  style={{ width: `${(m.total / max) * 100}%`, background: PALETTE[i].color }}
                >
                  <span className="truncate">{m.label}</span>
                </MaybeLink>
              </div>
            ))}
          </div>
          <div aria-hidden="true" className="flex justify-between pl-5 pt-3.5 text-[11.5px] text-fg-muted">
            {ticks.map((t, i) => (
              <span key={i}>{nf.format(t)}</span>
            ))}
          </div>
        </figure>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-6">
          {top.map((m, i) => (
            <div key={m.id} className="min-w-0">
              <dt className="flex items-center gap-2.5 text-[13px] text-fg-muted">
                <span className="size-[7px] shrink-0 rounded-full" style={{ background: PALETTE[i].color }} aria-hidden="true" />
                <span className="truncate" title={m.label}>{m.label}</span>
              </dt>
              <dd className="ml-[17px] mt-1.5 flex items-baseline gap-2">
                <span className="text-base font-bold">{nf.format(m.total)}</span>
                <span className="text-xs text-fg-muted">{share(m.total, total)}%</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

/* Semester status + breakdown ------------------------------------------------------------------ */

function SemesterStatusCard({ data, listHref }: SectionProps) {
  const { items, with_term: withTerm, without_term: withoutTerm } = data.term_status;
  const active = items.find((i) => i.code === "active")?.total ?? 0;
  const shown = items.filter((i) => i.total > 0).slice(0, 5);

  // Area sparkline of weekly registrations.
  const weeks = data.weekly;
  const max = Math.max(1, ...weeks.map((w) => w.total));
  const step = 260 / Math.max(1, weeks.length - 1);
  const line = weeks.map((w, i) => `${i === 0 ? "M" : "L"}${Math.round(i * step)},${Math.round(56 - (w.total / max) * 48)}`).join(" ");

  return (
    <Card title="Semester status" description="Status of each registration's current semester">
      <div className="mb-6 mt-1 flex items-center gap-3">
        <span className="text-[28px] font-bold">{share(active, withTerm)}%</span>
        <span className="text-[13px] font-medium text-fg-muted">active</span>
        <svg role="img" aria-label={`Registrations per week, last ${weeks.length} weeks: ${weeks.map((w) => w.total).join(", ")}`} viewBox="0 0 260 60" preserveAspectRatio="none" className="h-[60px] min-w-20 flex-1">
          <path d={`${line} L260,60 L0,60 Z`} fill="var(--chart-green)" fillOpacity={0.12} />
          <path d={line} fill="none" stroke="var(--chart-green)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <ul className="flex flex-col gap-1 pb-1">
        {shown.map((s) => (
          <li key={s.code}>
            <MaybeLink href={listHref({ term_status: s.code })} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-hover">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-semibold">{s.label}</p>
                <p className="text-[12.5px] text-fg-muted">{nf.format(s.total)} registrations</p>
              </div>
              <ProgressBar value={s.total} max={Math.max(1, withTerm)} label={`${s.label} share`} className="hidden h-[5px] w-24 sm:block" />
              <span className="w-14 text-right text-[13px] font-medium">{share(s.total, withTerm)}%</span>
            </MaybeLink>
          </li>
        ))}
      </ul>
      {withoutTerm > 0 && <p className="mt-2 text-[12.5px] text-fg-muted">{nf.format(withoutTerm)} registrations have no semester record yet.</p>}
      <p className="mt-2 text-[11.5px] text-fg-muted">Sparkline: registrations per week, last {weeks.length} weeks.</p>
    </Card>
  );
}

type BreakdownTab = "shift" | "degree" | "year" | "paid";

function BreakdownCard({ data, listHref }: SectionProps) {
  const [tab, setTab] = useState<BreakdownTab>("shift");
  const items = data.breakdowns[tab];
  const total = data.totals.registrations;
  const largest = items.filter((i) => i.id !== null).reduce<(typeof items)[number] | null>((a, b) => (!a || b.total > a.total ? b : a), null);
  const param: Record<BreakdownTab, string | null> = { shift: "shift_id", degree: "degree_type_id", year: "year_level", paid: null };
  const noun: Record<BreakdownTab, string> = { shift: "shift", degree: "degree type", year: "year", paid: "payment plan" };

  return (
    <Card
      title={
        <span className="flex items-center gap-2.5">
          <Icon icon={ChartColumn} size={18} />
          Registrations by
        </span>
      }
    >
      <div className="flex flex-col gap-3.5">
        <Tabs<BreakdownTab>
          label="Group registrations by"
          value={tab}
          onChange={setTab}
          className="-mx-5 -mt-1 [&_[role=tab]]:flex-1 [&_[role=tablist]]:w-full"
          items={[
            { value: "shift", label: "Shift" },
            { value: "degree", label: "Degree" },
            { value: "year", label: "Year" },
            { value: "paid", label: "Payment" },
          ]}
        />
        <ul className="flex flex-col gap-2.5">
          {items.map((item, i) => {
            const key = param[tab];
            const href = key && item.id !== null ? listHref({ [key]: item.id }) : null;
            return (
              <li key={`${item.id}-${item.label}`}>
                <MaybeLink href={href} className={cn("flex flex-col gap-2.5 rounded-xl border border-border px-3.5 py-3", href && "transition-colors hover:bg-surface-hover")}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="size-[7px] shrink-0 rounded-full" style={{ background: item.id === null ? "var(--chart-grey)" : PALETTE[i % PALETTE.length].color }} aria-hidden="true" />
                      <span className={cn("truncate text-[14.5px] font-semibold", item.id === null && "text-fg-muted")}>{item.label}</span>
                    </span>
                    <span className="flex items-baseline gap-2">
                      <span className="text-base font-bold">{nf.format(item.total)}</span>
                      <span className="w-12 text-right text-xs text-fg-muted">{share(item.total, total)}%</span>
                    </span>
                  </div>
                  <ProgressBar value={item.total} max={Math.max(1, total)} label={`${item.label} share`} className="h-[5px]" />
                </MaybeLink>
              </li>
            );
          })}
        </ul>
        {largest && (
          <p className="mt-1 text-center text-[13px] text-fg-muted">
            <strong className="text-sm text-fg">{largest.label}</strong> is the largest {noun[tab]}, with {share(largest.total, total)}% of registrations.
          </p>
        )}
      </div>
    </Card>
  );
}

/* High school + scholarships + account approvals ----------------------------------------------- */

function HighSchoolCard({ data }: { data: StudentDashboard }) {
  const { results, grades } = data.high_school;
  const total = data.totals.registrations;
  const icon: Record<string, { icon: IconComponent; tone: IconTileTone; note: string }> = {
    pass: { icon: CircleCheck, tone: "green", note: "ជាប់ · passed the national exam" },
    fail: { icon: CircleX, tone: "rose", note: "ធ្លាក់ · did not pass" },
    none: { icon: Info, tone: "neutral", note: "No high school result in the record" },
  };
  const maxGrade = Math.max(1, ...grades.map((g) => g.total));
  const top = grades.reduce((a, b) => (b.total > a.total ? b : a), grades[0]);

  return (
    <Card title="High school results" description="Bac II result and grade (និន្ទេស)">
      <div className="flex h-full flex-col">
        <ul className="mt-1 flex flex-col gap-4">
          {results.map((r) => {
            const meta = icon[r.code ?? "none"] ?? icon.none;
            return (
              <li key={r.label} className="flex items-center gap-3">
                <IconTile icon={meta.icon} tone={meta.tone} />
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-semibold">{r.label}</p>
                  <p className="text-[12.5px] text-fg-muted">{meta.note}</p>
                </div>
                <span className="text-sm text-fg-muted">{nf.format(r.total)}</span>
                <span className="w-[60px] text-right text-[13px] font-medium">{share(r.total, total)}%</span>
              </li>
            );
          })}
        </ul>
        <figure role="img" aria-label={`Students per grade: ${grades.map((g) => `${g.grade} ${g.total}`).join(", ")}`} className="mt-7 flex min-h-[200px] flex-1 flex-col justify-end">
          <div className="flex min-h-[150px] flex-1 items-end justify-around">
            {grades.map((g) => (
              <div key={g.grade} className="flex h-full w-[30px] flex-col items-center justify-end gap-1" title={`Grade ${g.grade}: ${g.total}`}>
                <span className="text-[11px] font-medium text-fg-muted">{g.total > 0 ? nf.format(g.total) : ""}</span>
                <div
                  className={cn("w-full rounded-md", g.grade === top?.grade ? "bg-chart-orange" : "bg-chart-orange-dim")}
                  style={{ height: `${Math.max(g.total > 0 ? 3 : 0, (g.total / maxGrade) * 85)}%` }}
                />
              </div>
            ))}
          </div>
          <div aria-hidden="true" className="flex justify-around pt-2.5">
            {grades.map((g) => (
              <span key={g.grade} className="w-[30px] text-center text-xs text-fg-muted">
                {g.grade}
              </span>
            ))}
          </div>
        </figure>
      </div>
    </Card>
  );
}

const SOURCE_TONE: Record<string, Tone> = { ministry: "blue", samdech: "purple", school: "orange", other: "green" };

function ScholarshipsCard({ data }: { data: StudentDashboard }) {
  const withScholarship = data.totals.scholarship_students;
  return (
    <Card title="Scholarships" description={`${nf.format(withScholarship)} registrations have a scholarship`}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {data.scholarships.map((s) => (
          <li key={s.code} className="flex flex-col gap-2 rounded-xl border border-border px-3.5 py-3">
            <IconTile icon={Bookmark} tone={SOURCE_TONE[s.code] ?? "green"} size="sm" />
            <div>
              <p className="text-base font-bold">{nf.format(s.total)}</p>
              <p className="truncate text-[12.5px] text-fg-muted">{s.label}</p>
              <p className="truncate text-[12.5px] text-fg-muted">{s.label_kh}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AccountApprovalsCard({ rows, total, canOpen }: { rows: AccountApproval[]; total: number; canOpen: boolean }) {
  const router = useRouter();
  const columns: DataTableColumn<AccountApproval>[] = [
    {
      key: "student",
      header: "Student",
      cell: (r) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar name={r.name_en} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{r.name_en}</p>
            <p className="truncate text-[12.5px] text-fg-muted">
              {r.student_code}
              {r.major && ` · ${r.major}`}
            </p>
          </div>
        </div>
      ),
    },
    { key: "date", header: "Date", hideBelow: "sm", cell: (r) => <span className="text-[12.5px] text-fg-muted">{r.approved_at ? formatDate(r.approved_at) : "No date"}</span> },
    {
      key: "approval",
      header: "Decision",
      align: "right",
      cell: (r) => <Badge tone={r.approval_code === "approved" ? "success" : r.approval_code === "not_approved" ? "danger" : "neutral"} dot>{r.approval ?? "—"}</Badge>,
    },
  ];

  return (
    <Card title="Account approvals" description={total > rows.length ? `Latest ${rows.length} of ${nf.format(total)}` : "Dropout, deferral, move, out or graduate"} flush>
      <DataTable
        caption="Account approvals"
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        onRowClick={canOpen ? (r) => router.push(`/students/${r.id}`) : undefined}
        empty={<EmptyState compact icon={ShieldCheck} title="No account approvals yet" />}
      />
    </Card>
  );
}

/* Recent registrations ------------------------------------------------------------------------- */

function RecentRegistrationsCard({ rows, listHref, canOpen }: { rows: RecentRegistration[]; listHref: ListHref; canOpen: boolean }) {
  const router = useRouter();
  const allHref = listHref();
  const columns: DataTableColumn<RecentRegistration>[] = [
    {
      key: "student",
      header: "Student",
      cell: (r) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={r.name_en} size="md" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{r.name_en}</p>
            <p className="truncate text-xs text-fg-muted">
              {r.student_code} · {r.name_kh}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "major",
      header: "Major",
      hideBelow: "md",
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate">{r.major ?? "—"}</p>
          <p className="text-xs text-fg-muted">
            {[r.batch, r.shift].filter(Boolean).join(" · ")}
          </p>
        </div>
      ),
    },
    { key: "registered", header: "Registered", hideBelow: "lg", cell: (r) => <span className="text-fg-muted">{r.registered_at ? formatDate(r.registered_at) : "—"}</span> },
    {
      key: "semester",
      header: "Semester",
      hideBelow: "sm",
      cell: (r) => (
        <span className="inline-flex items-center gap-2">
          {r.current_term && <span className="text-xs font-medium text-fg-muted">{r.current_term}</span>}
          <StatusBadge code={r.term_status} label={r.term_status_label ?? ""} />
        </span>
      ),
    },
    { key: "status", header: "Status", cell: (r) => <StatusBadge code={r.status} label={r.status_label ?? ""} /> },
    ...(canOpen
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (r: RecentRegistration) => (
              <RowActions subject={r.name_en} actions={[{ id: "view", label: "View profile", icon: Eye, onSelect: () => router.push(`/students/${r.id}`) }]} />
            ),
          },
        ]
      : []),
  ];

  return (
    <Card
      title="Recent registrations"
      description="Latest by register date"
      actions={allHref && <ButtonLink href={allHref} variant="secondary" size="sm" rightIcon={ArrowRight}>View all</ButtonLink>}
      flush
    >
      <DataTable
        caption="Recent registrations"
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        onRowClick={canOpen ? (r) => router.push(`/students/${r.id}`) : undefined}
      />
    </Card>
  );
}
