"use client";

import { Female } from "@/components/female";
import { useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Building,
  CalendarDays,
  ChartColumn,
  CircleCheck,
  CircleExclamationPoint,
  CircleX,
  Clock,
  Info,
  LogOut,
  Minus,
  RefreshCw,
  Trash,
  TriangleExclamationPoint,
  Upload,
  UserPlus,
  Users,
  Wallet,
  type IconComponent,
} from "@/components/icons";
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  IconButton,
  IconTile,
  Input,
  Modal,
  PageContainer,
  PageHeader,
  Skeleton,
  Tabs,
  useToast,
  type IconTileTone, FilterPanel
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { reportTable as rt } from "@/components/report-table";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect } from "@/features/students/shared";
import { UP_IS_BAD } from "./metrics";
import { ReportExportMenu } from "./export-menu";
import { OverviewSection } from "./overview-section";
import { SheetTable } from "./sheet-table";
import { monthlyReportApi, type MetricKey, type MetricValues, type MonthlyReport, type MonthlyReportFilters } from "./api";

const nf = new Intl.NumberFormat("en-US");

type Tone = Exclude<IconTileTone, "neutral">;


/** Each figure keeps the same icon and colour everywhere on the page. */
const LOOK: Record<MetricKey, { icon: IconComponent; tone: Tone }> = {
  total: { icon: Users, tone: "blue" },
  active: { icon: CircleCheck, tone: "green" },
  paid: { icon: Wallet, tone: "green" },
  unpaid: { icon: CircleExclamationPoint, tone: "orange" },
  transfer: { icon: ArrowUpRight, tone: "purple" },
  campus_move_in: { icon: ArrowDown, tone: "blue" },
  drop: { icon: CircleX, tone: "rose" },
  campus_move_out: { icon: ArrowUp, tone: "orange" },
  deferred: { icon: Clock, tone: "orange" },
  dropout: { icon: LogOut, tone: "rose" },
  other: { icon: CircleExclamationPoint, tone: "purple" },
  absent: { icon: Clock, tone: "rose" },
  re_enrolled: { icon: UserPlus, tone: "purple" },
};

const BAR: Record<Tone, string> = {
  blue: "bg-chart-blue",
  green: "bg-chart-green",
  orange: "bg-chart-orange",
  purple: "bg-chart-purple",
  rose: "bg-chart-rose",
};

const TILE_BG: Record<Tone, string> = {
  blue: "bg-tile-blue",
  green: "bg-tile-green",
  orange: "bg-tile-orange",
  purple: "bg-tile-purple",
  rose: "bg-tile-rose",
};

const TEXT: Record<Tone, string> = {
  blue: "text-chart-blue",
  green: "text-chart-green",
  orange: "text-chart-orange",
  purple: "text-chart-purple",
  rose: "text-chart-rose",
};

/** Heading and colour of each group of figures: a total first, then its parts. */
const GROUP_LOOK: Record<"active" | "drop", { title: string; hint: string; border: string; tint: string }> = {
  active: { title: "Active", hint: "Active (total) and the students counted in it", border: "border-l-chart-green", tint: "bg-tile-green/40" },
  drop: { title: "Drop out", hint: "Drop out (total) = Campus moved out + Dropped out + Deferred", border: "border-l-chart-rose", tint: "bg-tile-rose/40" },
};

/** The figures in display order, cut into runs: ungrouped figures, the Active group, the Drop out group... */
function sections(metrics: Metric[]): { group: Metric["group"]; items: Metric[] }[] {
  const out: { group: Metric["group"]; items: Metric[] }[] = [];
  for (const m of metrics) {
    const last = out.at(-1);
    if (last && last.group === m.group) last.items.push(m);
    else out.push({ group: m.group, items: [m] });
  }
  return out;
}

/** Colours given to campuses in order. */
const CAMPUS_TONES: Tone[] = ["blue", "purple", "orange", "green", "rose"];

type Metric = MonthlyReport["metrics"][number];
type Compare = Extract<NonNullable<MonthlyReport["compare"]>, { base: string }>;

/** good / bad / none for a change of `value` in `metric`. */
function verdict(metric: MetricKey, value: number): "good" | "bad" | "none" {
  if (value === 0) return "none";
  return (value > 0) !== UP_IS_BAD.has(metric) ? "good" : "bad";
}

const pct = (change: number, base: number) => (base > 0 ? Math.round((change / base) * 1000) / 10 : null);

/**
 * Monthly student report. Figures come from monthly snapshots: after the main lists of every campus are
 * imported, "Update" stores the student list as that month. Months are then shown side by side,
 * with the rise or fall from the month before, and any two months can be compared.
 */
export function MonthlyReportView() {
  const [filters, setFilters] = useState<MonthlyReportFilters>({});
  const { data, loading, error, refetch } = useRequest((signal) => monthlyReportApi.get(filters, signal), filters);
  const { can } = useAuth();
  const toast = useToast();
  const [saveOpen, setSaveOpen] = useState(false);
  const [tab, setTab] = useState<"overview" | "compare" | "figures" | "saved">("overview");

  return (
    <PageContainer>
      <PageHeader
        title="Monthly Report"
        titleInTabs
        description="Active, unpaid and dropped students by month."
        actions={
          <>
            {(data?.months.length ?? 0) > 0 && (
              <ReportExportMenu month={data?.compare?.target} campusId={filters.campus_id} excelFilters={filters} />
            )}
            {can("monthly-report.create") && (
              <Button leftIcon={Upload} onClick={() => setSaveOpen(true)}>
                Update
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-col gap-5">
        <FilterBar data={data} filters={filters} onChange={setFilters} loading={loading} onRefresh={refetch} />

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <ReportSkeleton />
        ) : data.snapshots.length === 0 ? (
          <Card>
            <EmptyState
              icon={ChartColumn}
              title="No months saved yet"
              description="Import every campus in Students, then press “Update”."
            />
          </Card>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            <Tabs
              label="Report view"
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              listClassName="max-w-full overflow-x-auto"
              items={[
                { value: "overview", label: "By month" },
                { value: "compare", label: "Compare" },
                { value: "figures", label: "All figures" },
                { value: "saved", label: "Saved months" },
              ]}
            />
            {tab === "overview" && (
              <>
                {/* The office reads the shift numbers first, so the sheet is on the opening tab too. */}
                {data.compare && <SheetTable data={data} grid={data.compare.grid} target={{ month: data.compare.target, label: data.compare.target_label }} />}
                <OverviewSection data={data} upTo={data.compare?.target} />
              </>
            )}
            {tab === "compare" && <CompareSection data={data} filters={filters} onChange={setFilters} />}
            {tab === "figures" && (
              <>
                <ExcludedNote data={data} />
                <MonthByMonthCard data={data} />
                <TrendCard data={data} />
              </>
            )}
            {tab === "saved" && <SavedMonthsCard data={data} onChanged={refetch} />}
          </div>
        )}
      </div>

      <SaveMonthModal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        saved={data?.snapshots.map((s) => s.month) ?? []}
        onSaved={(label, rows) => {
          toast.success(`${label} updated`, { description: `${nf.format(rows)} registrations from every campus.` });
          refetch();
        }}
      />
    </PageContainer>
  );
}

/** Explains that Master / Doctoral registrations are left out, and how the total breaks down. */
function ExcludedNote({ data }: { data: MonthlyReport }) {
  const month = data.compare?.target ?? data.months.at(-1)?.month;
  const values = data.months.find((m) => m.month === month)?.values;
  const items = (month && data.excluded[month]) || [];
  const left = items.reduce((s, i) => s + i.total, 0);
  if (!values) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning-soft-fg">
      <span className="flex items-center gap-2 font-semibold">
        <Info size={16} aria-hidden="true" />
        How the {nf.format(values.total + left)} students in the list are counted
      </span>
      <span>
        <strong>{nf.format(values.total)}</strong> Bachelor + Associate = <strong>{nf.format(values.active)}</strong> Active + <strong>{nf.format(values.drop)}</strong> Drop +{" "}
        <strong>{nf.format(values.other)}</strong> No status
      </span>
      {left > 0 && (
        <span>
          <strong>{nf.format(left)}</strong> not counted ({items.map((i) => `${i.label} ${nf.format(i.total)}`).join(", ")})
        </span>
      )}
    </div>
  );
}

/* Filters -------------------------------------------------------------------------------------- */

function FilterBar({
  data,
  filters,
  onChange,
  loading,
  onRefresh,
}: {
  data: MonthlyReport | undefined;
  filters: MonthlyReportFilters;
  onChange: (f: MonthlyReportFilters) => void;
  loading: boolean;
  onRefresh: () => void;
}) {
  const f = data?.filters;
  const set = (key: keyof MonthlyReportFilters) => (value: string) => {
    const next = { ...filters, [key]: value || undefined };
    // A major from another faculty would match nothing.
    if (key === "faculty_id") next.major_id = undefined;
    onChange(next);
  };
  const options = (items: { id: number; label: string }[] | undefined) => (items ?? []).map((i) => ({ value: String(i.id), label: i.label }));
  const majors = (f?.majors ?? []).filter((m) => !filters.faculty_id || String(m.faculty_id) === filters.faculty_id);
  const months = [...(data?.snapshots ?? [])].reverse().map((s) => ({ value: s.month, label: s.label }));
  // "Compared with" belongs to the comparison, so it is not counted as a filter.
  const active = Object.entries(filters).filter(([key, value]) => value && key !== "base").length;
  // Campus, Batch, Month, Year and Semester are the everyday filters; the rest stay folded until asked for.
  const [more, setMore] = useState(false);

  return (
    <Card>
      <FilterPanel active={Object.values(filters).filter(Boolean).length}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {(f?.campuses.length ?? 0) > 1 && (
            <ChoiceSelect id="mr-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={options(f?.campuses)} />
          )}
          <ChoiceSelect id="mr-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={options(f?.batches)} />
          <ChoiceSelect id="mr-month" label="Month" emptyLabel="Latest month" value={filters.target ?? ""} onChange={set("target")} options={[...months].reverse()} />
          <ChoiceSelect
            id="mr-year"
            label="Year"
            emptyLabel="All years"
            value={filters.year_level ?? ""}
            onChange={set("year_level")}
            options={(f?.year_levels ?? []).map((y) => ({ value: String(y), label: `Year ${y}` }))}
          />
          <ChoiceSelect
            id="mr-semester"
            label="Semester"
            emptyLabel="Both semesters"
            value={filters.semester ?? ""}
            onChange={set("semester")}
            options={[
              { value: "1", label: "Semester 1" },
              { value: "2", label: "Semester 2" },
            ]}
          />
          {more && (
            <>
              <ChoiceSelect id="mr-faculty" label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={set("faculty_id")} options={options(f?.faculties)} />
              <ChoiceSelect id="mr-major" label="Major" emptyLabel="All majors" value={filters.major_id ?? ""} onChange={set("major_id")} options={options(majors)} />
              <ChoiceSelect id="mr-shift" label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={set("shift_id")} options={options(f?.shifts)} />
              <ChoiceSelect id="mr-degree" label="Degree" emptyLabel="All degrees" value={filters.degree_type_id ?? ""} onChange={set("degree_type_id")} options={options(f?.degree_types)} />
              <ChoiceSelect id="mr-from" label="Table from" emptyLabel="Latest 12" value={filters.from ?? ""} onChange={set("from")} options={months} />
              <ChoiceSelect id="mr-to" label="Table to" emptyLabel="Latest" value={filters.to ?? ""} onChange={set("to")} options={months} />
            </>
          )}
          <div className="flex items-end gap-2">
            <Button variant="ghost" onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? "Fewer filters" : "More filters"}
            </Button>
            {active > 0 && (
              <Button variant="ghost" onClick={() => onChange({ base: filters.base })}>
                Clear {active}
              </Button>
            )}
            <IconButton icon={RefreshCw} label="Refresh figures" variant="outline" onClick={onRefresh} disabled={loading} />
          </div>
        </div>
      </FilterPanel>
    </Card>
  );
}

/* Change pill ---------------------------------------------------------------------------------- */

/** "▲ 8 (+15%)" on a green, red or grey background, depending on whether the change is good news. */
function ChangePill({ metric, change, base, size = "sm", className }: { metric: MetricKey; change: number | null | undefined; base?: number; size?: "sm" | "md"; className?: string }) {
  if (change === null || change === undefined) return <span className={cn("text-xs text-fg-subtle", className)}>—</span>;
  const v = verdict(metric, change);
  const p = base !== undefined ? pct(change, base) : null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full font-semibold tabular-nums",
        size === "md" ? "px-2.5 py-1 text-[13px]" : "px-2 py-0.5 text-[11.5px]",
        v === "good" && "bg-success-soft text-success-soft-fg",
        v === "bad" && "bg-danger-soft text-danger-soft-fg",
        v === "none" && "bg-surface-active text-fg-muted",
        className,
      )}
      title={change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} by ${nf.format(Math.abs(change))}`}
    >
      {change === 0 ? <Minus size={12} aria-hidden="true" /> : change > 0 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}
      {change === 0 ? "No change" : `${change > 0 ? "+" : "−"}${nf.format(Math.abs(change))}`}
      {p !== null && change !== 0 && <span className="font-medium opacity-75">({Math.abs(p)}%)</span>}
    </span>
  );
}

/* Compare two months --------------------------------------------------------------------------- */

function MonthPickers({ data, filters, onChange }: { data: MonthlyReport; filters: MonthlyReportFilters; onChange: (f: MonthlyReportFilters) => void }) {
  const months = data.snapshots.map((s) => ({ value: s.month, label: s.label }));
  return (
    <div className="flex flex-wrap items-end gap-2">
      <ChoiceSelect
        id="mr-target"
        label="Month"
        emptyLabel="Latest month"
        value={filters.target ?? ""}
        onChange={(v) => onChange({ ...filters, target: v || undefined })}
        options={months}
        containerClassName="w-40"
      />
      <ArrowRight size={16} className="mb-2.5 hidden rotate-180 text-fg-subtle sm:block" aria-hidden="true" />
      <ChoiceSelect
        id="mr-base"
        label="Compared with"
        emptyLabel="Month before"
        value={filters.base ?? ""}
        onChange={(v) => onChange({ ...filters, base: v || undefined })}
        options={months}
        containerClassName="w-40"
      />
    </div>
  );
}

function CompareSection({ data, filters, onChange }: { data: MonthlyReport; filters: MonthlyReportFilters; onChange: (f: MonthlyReportFilters) => void }) {
  const compare = data.compare;
  if (!compare) return null;

  // Only one month to look at: show its figures, without changes.
  if (!compare.base) {
    const month = data.months.find((m) => m.month === compare.target) ?? data.months.at(-1);
    const values = month?.values;
    return (
      <>
        <Hero
          title={compare.target_label}
          subtitle="Only one month is saved so far. Update next month to see what went up and down."
          total={values?.total ?? 0}
          pickers={<MonthPickers data={data} filters={filters} onChange={onChange} />}
        />
        <SheetTable data={data} grid={compare.grid} target={{ month: compare.target, label: compare.target_label }} />
        {values && <FigureCards metrics={data.metrics} now={values} female={month.female} />}
      </>
    );
  }

  const change = compare.target_values.total - compare.base_values.total;
  return (
    <>
      <Hero
        title={`${compare.target_label} compared with ${compare.base_label}`}
        subtitle={
          change === 0
            ? `The number of students stayed the same at ${nf.format(compare.target_values.total)}.`
            : `There are ${nf.format(Math.abs(change))} ${change > 0 ? "more" : "fewer"} students than in ${compare.base_label}: ${nf.format(compare.base_values.total)} → ${nf.format(compare.target_values.total)}.`
        }
        total={compare.target_values.total}
        change={<ChangePill metric="total" change={change} base={compare.base_values.total} size="md" className="bg-white/90 text-[#0a0a0a]" />}
        pickers={<MonthPickers data={data} filters={filters} onChange={onChange} />}
      />
      <SheetTable
        data={data}
        grid={compare.grid}
        target={{ month: compare.target, label: compare.target_label }}
        base={{ month: compare.base, label: compare.base_label }}
      />
      <WhatChanged metrics={data.metrics} compare={compare} />
      <FigureCards metrics={data.metrics} now={compare.target_values} female={compare.target_female} before={compare.base_values} beforeLabel={compare.base_label} />
      <CampusCards metrics={data.metrics} compare={compare} />
      <MovementCard compare={compare} />
    </>
  );
}

function Hero({ title, subtitle, total, change, pickers }: { title: string; subtitle: string; total: number; change?: ReactNode; pickers: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl bg-primary p-5 text-primary-fg shadow-sm sm:p-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] font-medium uppercase tracking-wide text-white/75">Students this month</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <span className="text-[44px] font-bold leading-none tabular-nums">{nf.format(total)}</span>
            {change}
          </div>
          <h2 className="mt-3 text-lg font-semibold">{title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-white/85">{subtitle}</p>
        </div>
        {/* The pickers keep their normal look on a light panel. */}
        <div className="rounded-lg bg-white p-3 text-fg shadow-sm dark:bg-card">{pickers}</div>
      </div>
    </section>
  );
}

/** Plain-language list: which figures moved in the right direction and which need attention. */
function WhatChanged({ metrics, compare }: { metrics: Metric[]; compare: Compare }) {
  const rows = metrics
    .filter((m) => m.key !== "total")
    .map((m) => {
      const a = compare.base_values[m.key];
      const b = compare.target_values[m.key];
      return { m, a, b, change: b - a, v: verdict(m.key, b - a) };
    })
    .sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
  const good = rows.filter((r) => r.v === "good");
  const bad = rows.filter((r) => r.v === "bad");
  const same = rows.filter((r) => r.v === "none");

  const sentence = (r: (typeof rows)[number]) => (
    <>
      <strong className="font-semibold">{r.m.label}</strong> {r.change > 0 ? "went up" : "went down"} by <strong className="font-semibold">{nf.format(Math.abs(r.change))}</strong>{" "}
      <span className="text-fg-muted">
        ({nf.format(r.a)} → {nf.format(r.b)})
      </span>
    </>
  );

  return (
    <div className="grid gap-5 md:grid-cols-2">
      <ChangeList tone="good" title="Good news" empty="Nothing improved this month." items={good.map((r) => ({ key: r.m.key, body: sentence(r) }))} />
      <ChangeList tone="bad" title="Needs attention" empty="Nothing got worse this month." items={bad.map((r) => ({ key: r.m.key, body: sentence(r) }))} />
      {same.length > 0 && (
        <p className="text-[13px] text-fg-muted md:col-span-2">
          <Minus size={13} className="mr-1 inline" aria-hidden="true" />
          No change: {same.map((r) => r.m.label).join(", ")}.
        </p>
      )}
    </div>
  );
}

function ChangeList({ tone, title, empty, items }: { tone: "good" | "bad"; title: string; empty: string; items: { key: MetricKey; body: ReactNode }[] }) {
  const good = tone === "good";
  return (
    <section className={cn("rounded-xl border p-4", good ? "border-success/30 bg-success-soft/50" : "border-danger/30 bg-danger-soft/50")}>
      <h3 className={cn("flex items-center gap-2 text-[15px] font-semibold", good ? "text-success-soft-fg" : "text-danger-soft-fg")}>
        {good ? <CircleCheck size={18} aria-hidden="true" /> : <TriangleExclamationPoint size={18} aria-hidden="true" />}
        {title}
        <span className="ml-auto rounded-full bg-card px-2 py-0.5 text-xs font-semibold">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{empty}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {items.map((i) => (
            <li key={i.key} className="flex items-start gap-2.5 text-sm">
              <IconTile icon={LOOK[i.key].icon} tone={LOOK[i.key].tone} size="sm" className="mt-[-3px] size-6" />
              <span>{i.body}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One colourful card per figure: the number now, and (when comparing) a before / now bar and the change. */
function FigureCards({ metrics, now, female, before, beforeLabel }: { metrics: Metric[]; now: MetricValues; female?: MetricValues; before?: MetricValues; beforeLabel?: string }) {
  return (
    <div className="flex flex-col gap-4">
      {sections(metrics).map((section) => {
        const cards = (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {section.items.map((m) => (
              <FigureCard key={m.key} m={m} now={now} female={female} before={before} beforeLabel={beforeLabel} />
            ))}
          </div>
        );
        if (!section.group) return <div key={section.items[0].key}>{cards}</div>;
        const look = GROUP_LOOK[section.group];
        return (
          <section key={section.group} className={cn("rounded-xl border border-l-4 border-border p-3", look.border, look.tint)}>
            <h3 className="mb-2.5 flex flex-wrap items-baseline gap-x-2 text-[14px] font-semibold">
              {look.title}
              <span className="text-xs font-normal text-fg-muted">{look.hint}</span>
            </h3>
            {cards}
          </section>
        );
      })}
    </div>
  );
}

function FigureCard({ m, now, female, before, beforeLabel }: { m: Metric; now: MetricValues; female?: MetricValues; before?: MetricValues; beforeLabel?: string }) {
  const look = LOOK[m.key];
  const b = now[m.key];
  const a = before?.[m.key];
  const max = Math.max(1, b, a ?? 0);
  const groupTotal = m.group !== null && !m.part;
  return (
    <div className={cn("flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 shadow-xs", groupTotal ? "border-2 border-fg/20" : "border-border")} title={m.description}>
      <div className="flex items-start justify-between gap-2">
        <IconTile icon={look.icon} tone={look.tone} size="sm" />
        {a !== undefined && <ChangePill metric={m.key} change={b - a} />}
      </div>
      <div className="min-w-0">
        <p className={cn("text-2xl font-bold leading-tight tabular-nums", b === 0 && "text-fg-subtle")}>{nf.format(b)}</p>
        <Female n={female?.[m.key]} of={b} />
        <p className={cn("truncate text-[13px]", groupTotal ? "font-bold" : "font-medium")}>{m.label}</p>
        <p className="truncate text-[11.5px] text-fg-muted">{m.label_kh}</p>
      </div>
      {a !== undefined && (
        <div className="mt-auto flex flex-col gap-1" aria-label={`${beforeLabel}: ${a}, now: ${b}`}>
          <Bar label={beforeLabel ?? "Before"} value={a} max={max} className="bg-chart-grey" />
          <Bar label="Now" value={b} max={max} className={BAR[look.tone]} />
        </div>
      )}
    </div>
  );
}

function Bar({ label, value, max, className }: { label: string; value: number; max: number; className: string }) {
  return (
    <div className="flex items-center gap-2 text-[10.5px] text-fg-muted">
      <span className="w-14 shrink-0 truncate">{label}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-active">
        <span className={cn("block h-full rounded-full", className)} style={{ width: `${(value / max) * 100}%` }} />
      </span>
      <span className="w-8 shrink-0 text-right tabular-nums">{nf.format(value)}</span>
    </div>
  );
}

/** One card per campus, each figure as "before → now" with the change. */
function CampusCards({ metrics, compare }: { metrics: Metric[]; compare: Compare }) {
  if (compare.campuses.length === 0) return null;
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
        <Building size={17} className="text-fg-muted" aria-hidden="true" /> By campus
      </h2>
      <p className="-mt-1.5 mb-3 text-sm text-fg-muted">
        A student moved with Campus Transfer is Move Out at the old campus and Move In at the new one, but counts once in All campuses. The campuses added together can be more than the total.
      </p>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {compare.campuses.map((c, i) => {
          const tone = CAMPUS_TONES[i % CAMPUS_TONES.length];
          const change = c.target.total - c.base.total;
          return (
            <div key={c.id} className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
              <div className={cn("h-1.5", BAR[tone])} />
              <div className="flex items-center gap-3 p-4 pb-3">
                <IconTile icon={Building} tone={tone} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{c.label}</p>
                  <p className="text-xs text-fg-muted">
                    {nf.format(c.base.total)} → <strong className="text-fg">{nf.format(c.target.total)}</strong> students
                  </p>
                </div>
                <ChangePill metric="total" change={change} base={c.base.total} size="md" />
              </div>
              <ul className="divide-y divide-border border-t border-border">
                {metrics
                  .filter((m) => m.key !== "total")
                  .map((m) => (
                    <li key={m.key} className={cn("flex items-center gap-2.5 py-2 pr-4 text-sm", m.part ? "pl-9" : "pl-4", m.group && !m.part && cn("font-semibold", GROUP_LOOK[m.group].tint))}>
                      <span className={cn("size-2 shrink-0 rounded-full", BAR[LOOK[m.key].tone])} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{m.label}</span>
                      <span className="text-xs text-fg-muted tabular-nums">{nf.format(c.base[m.key])} →</span>
                      <span className="w-12 text-right font-semibold tabular-nums">
                        {nf.format(c.target[m.key])}
                        <Female n={c.target_female[m.key]} of={c.target[m.key]} />
                      </span>
                      <ChangePill metric={m.key} change={c.target[m.key] - c.base[m.key]} className="w-[74px] justify-center" />
                    </li>
                  ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MovementCard({ compare }: { compare: Compare }) {
  const mv = compare.movement;
  const tiles: { label: string; hint: string; value: number; icon: IconComponent; tone: Tone; byCampus: { label: string; total: number }[] }[] = [
    { label: "New students", hint: `In ${compare.target_label}, not in ${compare.base_label}`, value: mv.joined, icon: UserPlus, tone: "green", byCampus: mv.joined_by_campus },
    { label: "Left the list", hint: `In ${compare.base_label}, not in ${compare.target_label}`, value: mv.left, icon: LogOut, tone: "rose", byCampus: mv.left_by_campus },
    { label: "Changed campus", hint: "Same student and major, other campus", value: mv.changed_campus, icon: Building, tone: "blue", byCampus: [] },
    { label: "Stayed", hint: "In both months", value: mv.stayed, icon: Users, tone: "purple", byCampus: [] },
  ];
  return (
    <Card
      title="Who came and who left"
      description={`Students matched by student ID and major, ${compare.base_label} → ${compare.target_label}`}
      actions={
        <span className="flex items-center gap-2 text-sm font-medium">
          Net <ChangePill metric="total" change={mv.net} size="md" />
        </span>
      }
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={cn("rounded-xl p-4", TILE_BG[t.tone])}>
            <div className="flex items-center justify-between">
              <IconTile icon={t.icon} tone={t.tone} size="sm" className="bg-card" />
              <span className={cn("text-[28px] font-bold leading-none tabular-nums", TEXT[t.tone])}>{nf.format(t.value)}</span>
            </div>
            <p className="mt-3 text-sm font-semibold">{t.label}</p>
            <p className="text-xs text-fg-muted">{t.hint}</p>
            {t.byCampus.length > 1 && <p className="mt-1 text-xs text-fg-muted">{t.byCampus.map((c) => `${c.label} ${nf.format(c.total)}`).join(" · ")}</p>}
          </div>
        ))}
      </div>
    </Card>
  );
}

/* Month by month ------------------------------------------------------------------------------- */

function MonthByMonthCard({ data }: { data: MonthlyReport }) {
  const [scope, setScope] = useState("all");
  const campus = data.campuses.find((c) => String(c.id) === scope);
  const months = data.months.map((m, i) => {
    const values = campus ? campus.months[m.month] : m.values;
    const female = campus ? campus.female_months[m.month] : m.female;
    const prev = i === 0 ? null : campus ? campus.months[data.months[i - 1].month] : data.months[i - 1].values;
    return { ...m, values, female, prev };
  });

  return (
    <Card
      title="Month by month"
      description="Green = better than the month before, red = worse."
      flush
      actions={
        data.campuses.length > 1 ? (
          <Tabs
            variant="segmented"
            label="Campus"
            value={scope}
            onChange={setScope}
            items={[{ value: "all", label: "All campuses" }, ...data.campuses.map((c) => ({ value: String(c.id), label: c.label }))]}
          />
        ) : undefined
      }
    >
      {months.length === 0 ? (
        <p className="px-4 py-6 text-sm text-fg-muted">No saved months in this range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={rt.table}>
            <thead>
              <tr>
                <th className={rt.th}>Figure</th>
                {months.map((m) => (
                  <th key={m.month} className={rt.th}>
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.metrics.map((metric) => (
                <tr
                  key={metric.key}
                  className={cn(rt.tr, metric.key === "total" && "bg-tile-blue/40", metric.group && !metric.part && GROUP_LOOK[metric.group].tint)}
                >
                  <td className={cn(rt.td, metric.part && "pl-10", metric.group && cn("border-l-4", GROUP_LOOK[metric.group].border))} title={metric.description}>
                    <div className="flex items-center gap-2.5">
                      <IconTile icon={LOOK[metric.key].icon} tone={LOOK[metric.key].tone} size="sm" className="size-7" />
                      <div>
                        <div className={metric.group && !metric.part ? "font-bold" : "font-medium"}>{metric.label}</div>
                        <div className="text-[11px] text-fg-subtle">{metric.label_kh}</div>
                      </div>
                    </div>
                  </td>
                  {months.map((m) => (
                    <td key={m.month} className={rt.td}>
                      <div className={cn("tabular-nums", metric.key === "total" || (metric.group && !metric.part) ? "text-base font-bold" : "font-semibold", m.values[metric.key] === 0 && "font-normal text-fg-subtle")}>{nf.format(m.values[metric.key])}</div>
                      <Female n={m.female[metric.key]} of={m.values[metric.key]} />
                      {m.prev && <ChangePill metric={metric.key} change={m.values[metric.key] - m.prev[metric.key]} className="mt-0.5" />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <MetricNotes metrics={data.metrics} />
    </Card>
  );
}

function MetricNotes({ metrics }: { metrics: Metric[] }) {
  return (
    <details className="border-t border-border px-4 py-3 text-xs text-fg-muted">
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium">
        <Info size={13} aria-hidden="true" /> How each figure is counted
      </summary>
      <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {metrics.map((m) => (
          <div key={m.key} className="flex gap-1.5">
            <dt className="font-medium text-fg">{m.label}:</dt>
            <dd>{m.description}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2">Semester status is the status of each student&apos;s current semester (Y1S1 … Y5S2) in the main list.</p>
    </details>
  );
}

/* Trend chart ---------------------------------------------------------------------------------- */

function TrendCard({ data }: { data: MonthlyReport }) {
  const [metric, setMetric] = useState<MetricKey>("total");
  const months = data.months;
  const max = Math.max(1, ...months.map((m) => m.values[metric]));
  const label = data.metrics.find((m) => m.key === metric)?.label ?? metric;

  if (months.length < 2) return null;

  return (
    <Card
      title="Trend"
      description={`${label}, every saved month in the range`}
      actions={
        <ChoiceSelect
          id="mr-trend"
          label="Figure"
          required
          value={metric}
          onChange={(v) => setMetric(v as MetricKey)}
          options={data.metrics.map((m) => ({ value: m.key, label: m.label }))}
          containerClassName="w-44"
        />
      }
    >
      <div role="img" aria-label={`${label} per month: ${months.map((m) => `${m.label} ${m.values[metric]}`).join(", ")}`} className="flex h-48 items-end gap-2 pt-6">
        {months.map((m) => {
          const v = m.values[metric];
          const change = m.change?.[metric] ?? null;
          const look = change === null ? "none" : verdict(metric, change);
          return (
            <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[11px] font-semibold tabular-nums">{nf.format(v)}</span>
              <div
                className={cn("w-full max-w-12 rounded-t-md", look === "good" ? "bg-chart-green" : look === "bad" ? "bg-chart-rose" : BAR[LOOK[metric].tone])}
                style={{ height: `${Math.max(2, (v / max) * 100)}%` }}
                title={`${m.label}: ${nf.format(v)}${change !== null ? ` (${change >= 0 ? "+" : "−"}${nf.format(Math.abs(change))})` : ""}`}
              />
            </div>
          );
        })}
      </div>
      <div aria-hidden="true" className="mt-2 flex gap-2">
        {months.map((m) => (
          <span key={m.month} className="min-w-0 flex-1 truncate text-center text-[11px] text-fg-muted">
            {m.label}
          </span>
        ))}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-fg-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-chart-green" aria-hidden="true" /> Better than the month before
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-chart-rose" aria-hidden="true" /> Worse than the month before
        </span>
      </p>
    </Card>
  );
}

/* Saved months --------------------------------------------------------------------------------- */

function SavedMonthsCard({ data, onChanged }: { data: MonthlyReport; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [deleting, setDeleting] = useState<string | null>(null);
  const target = data.snapshots.find((s) => s.month === deleting);

  return (
    <Card title="Saved months" description="The student list as it was when saved">
      <ul className="divide-y divide-border">
        {data.snapshots.map((s) => (
          <li key={s.month} className="flex items-center gap-3 py-2.5">
            <IconTile icon={CalendarDays} tone="blue" size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {s.label} <Badge className="ml-1.5">{nf.format(s.row_count)} registrations</Badge>
              </p>
              <p className="truncate text-xs text-fg-muted">
                Saved {s.taken_at ? new Date(s.taken_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—"}
                {s.taken_by && ` by ${s.taken_by}`}
                {s.note && ` · ${s.note}`}
              </p>
            </div>
            {can("monthly-report.delete") && <IconButton icon={Trash} label={`Delete ${s.label}`} variant="ghost" onClick={() => setDeleting(s.month)} />}
          </li>
        ))}
      </ul>
      <ConfirmationDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        tone="danger"
        title={`Delete ${target?.label ?? "this month"}?`}
        description="Its figures are removed from the report. Students are not changed. You can save the month again, but it will hold the student list as it is at that time."
        confirmLabel="Delete month"
        onConfirm={async () => {
          if (!deleting) return;
          await monthlyReportApi.deleteMonth(deleting);
          toast.success(`${target?.label ?? "Month"} deleted`);
          onChanged();
        }}
      />
    </Card>
  );
}

function SaveMonthModal({
  open,
  onClose,
  saved,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  saved: string[];
  onSaved: (label: string, rows: number) => void;
}) {
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const [month, setMonth] = useState(thisMonth);
  const [note, setNote] = useState("");
  const save = useAsyncAction(() => monthlyReportApi.saveMonth(month, note), {
    onSuccess: (res) => {
      onSaved(res.label, res.row_count);
      setNote("");
      onClose();
    },
  });
  const replacing = saved.includes(month);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Update month"
      description="Import every campus first. The current list becomes this month."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button onClick={() => void save.run()} loading={save.pending} disabled={!/^\d{4}-\d{2}$/.test(month)}>
            Update
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input id="mr-save-month" type="month" label="Month" value={month} max={thisMonth} onChange={(e) => setMonth(e.target.value)} required />
        <Input id="mr-save-note" label="Note" hint="Optional, e.g. “after the December import”" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} />
        {replacing && (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">
            Already saved. Updating replaces it with the current list.
          </p>
        )}
        {save.error ? <p className="text-sm text-danger">{getErrorMessage(save.error)}</p> : null}
      </div>
    </Modal>
  );
}

function ReportSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading report">
      <Skeleton className="h-[180px] rounded-xl" />
      <div className="grid gap-5 md:grid-cols-2">
        <Skeleton className="h-[200px] rounded-xl" />
        <Skeleton className="h-[200px] rounded-xl" />
      </div>
      <Skeleton className="h-[420px] rounded-xl" />
    </div>
  );
}
