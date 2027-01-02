"use client";

import { Female } from "@/components/female";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, CalendarDays, ChartColumn, Minus, RefreshCw, TrendingUp, UserPlus } from "@/components/icons";
import { Card, EmptyState, ErrorState, FilterPanel, IconButton, IconTile, Input, PageContainer, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { ChoiceSelect } from "@/features/students/shared";
import { trendsApi, type EnrollmentTrends, type MetricKey, type MetricValues, type TrendFilters } from "./api";
import { BarChart } from "./bar-chart";
import { ComparisonCard } from "./comparison-card";
import { ReportExportMenu } from "./export-menu";
import { percentChange, verdict } from "./metrics";
import { DivergingBars, LineChart } from "./trend-charts";

const nf = new Intl.NumberFormat("en-US");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** One colour per figure, used for its line and bars everywhere on the page. */
const COLOR: Record<MetricKey, string> = {
  total: "#334155",
  active: "#2563eb",
  re_enrolled: "#7c3aed",
  transfer: "#059669",
  unpaid: "#ea8a00",
  paid: "#166534",
  campus_move_in: "#0e7490",
  drop: "#e11d48",
  campus_move_out: "#9a3412",
  deferred: "#a16207",
  dropout: "#b91c1c",
  other: "#71717a",
  absent: "#6b21a8",
};

/** The figures management looks at first. */
const KEY_FIGURES: MetricKey[] = ["active", "drop", "unpaid", "re_enrolled", "transfer", "campus_move_in", "campus_move_out", "dropout", "deferred"];

type Snapshot = EnrollmentTrends["snapshots"][number];
type Metric = EnrollmentTrends["metrics"][number];

const zeros = (metrics: Metric[]) => Object.fromEntries(metrics.map((m) => [m.key, 0])) as MetricValues;

/** A month's figures for every study year together, or for one ("1" ... "5"). */
function valuesOf(s: Snapshot, studyYear: string, metrics: Metric[]): MetricValues {
  return studyYear ? (s.by_year_level[studyYear] ?? zeros(metrics)) : s.values;
}

function femaleOf(s: Snapshot, studyYear: string, metrics: Metric[]): MetricValues {
  return studyYear ? (s.female_by_year_level[studyYear] ?? zeros(metrics)) : s.female;
}

type Period = { label: string; values: MetricValues; female: MetricValues };

/**
 * Enrollment trends for finance, academic affairs, accounting, student affairs, campus directors and
 * marketing: how each figure rises or falls between any two months, two years or two study years, the
 * trend over every saved month, and new registrations per day and month.
 */
export function TrendsView() {
  const [filters, setFilters] = useState<TrendFilters>({});
  const { data, loading, error, refetch } = useRequest((signal) => trendsApi.get(filters, signal), filters);

  return (
    <PageContainer>
      <PageHeader
        title="Enrollment Trends"
        titleInTabs
        description="Enrollment over months and years."
        actions={
          data && data.snapshots.length > 0 ? (
            <ReportExportMenu
              month={data.snapshots.at(-1)?.month}
              campusId={filters.campus_id}
              excelFilters={{
                campus_id: filters.campus_id,
                batch_id: filters.batch_id,
                faculty_id: filters.faculty_id,
                major_id: filters.major_id,
                shift_id: filters.shift_id,
                degree_type_id: filters.degree_type_id,
              }}
            />
          ) : undefined
        }
      />
      <div className="flex flex-col gap-5">
        <FilterCard data={data} filters={filters} onChange={setFilters} loading={loading} onRefresh={refetch} />

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <div className="flex flex-col gap-5">
            <Skeleton className="h-[420px] rounded-xl" />
            <Skeleton className="h-[320px] rounded-xl" />
          </div>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            <ComparisonCard data={data} />
            {data.snapshots.length === 0 ? (
              <Card>
                <EmptyState icon={ChartColumn} title="No months saved yet" description="Press “Update” on Monthly Report to compare." />
              </Card>
            ) : (
              <>
                <CompareCard data={data} />
                <div className="grid gap-5 xl:grid-cols-2">
                  <StudyYearCard data={data} />
                  <TrendCard data={data} />
                </div>
              </>
            )}
            <RegistrationsCard data={data} month={filters.day_month} onMonth={(m) => setFilters((f) => ({ ...f, day_month: m || undefined }))} />
          </div>
        )}
      </div>
    </PageContainer>
  );
}

/* Filters -------------------------------------------------------------------------------------- */

function FilterCard({
  data,
  filters,
  onChange,
  loading,
  onRefresh,
}: {
  data: EnrollmentTrends | undefined;
  filters: TrendFilters;
  onChange: (f: TrendFilters) => void;
  loading: boolean;
  onRefresh: () => void;
}) {
  const f = data?.filters;
  const set = (key: keyof TrendFilters) => (value: string) => onChange({ ...filters, [key]: value || undefined, ...(key === "faculty_id" ? { major_id: undefined } : {}) });
  const options = (items: { id: number; label: string }[] | undefined) => (items ?? []).map((i) => ({ value: String(i.id), label: i.label }));
  const majors = (f?.majors ?? []).filter((m) => !filters.faculty_id || String(m.faculty_id) === filters.faculty_id);
  return (
    <Card>
      <FilterPanel active={Object.values(filters).filter(Boolean).length}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <ChoiceSelect id="tr-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={options(f?.campuses)} />
        <ChoiceSelect id="tr-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={options(f?.batches)} />
        <ChoiceSelect id="tr-faculty" label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={set("faculty_id")} options={options(f?.faculties)} />
        <ChoiceSelect id="tr-major" label="Major" emptyLabel="All majors" value={filters.major_id ?? ""} onChange={set("major_id")} options={options(majors)} />
        <ChoiceSelect id="tr-shift" label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={set("shift_id")} options={options(f?.shifts)} />
        <ChoiceSelect id="tr-degree" label="Degree" emptyLabel="Bachelor + Associate" value={filters.degree_type_id ?? ""} onChange={set("degree_type_id")} options={options(f?.degree_types)} />
        <div className="flex items-end">
          <IconButton icon={RefreshCw} label="Refresh" variant="outline" onClick={onRefresh} disabled={loading} />
        </div>
      </div>
      </FilterPanel>
    </Card>
  );
}

/* Shared bits ---------------------------------------------------------------------------------- */

function Pct({ metric, before, after, size = "sm" }: { metric: MetricKey; before: number; after: number; size?: "sm" | "lg" }) {
  const change = after - before;
  const p = percentChange(before, after);
  const v = verdict(metric, change);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full font-bold tabular-nums",
        size === "lg" ? "px-3 py-1 text-base" : "px-2 py-0.5 text-xs",
        v === "good" && "bg-success-soft text-success-soft-fg",
        v === "bad" && "bg-danger-soft text-danger-soft-fg",
        v === "none" && "bg-surface-active text-fg-muted",
      )}
      title={`${nf.format(before)} → ${nf.format(after)}`}
    >
      {change === 0 ? <Minus size={13} aria-hidden="true" /> : change > 0 ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" />}
      {change === 0 ? "0%" : p === null ? "new" : `${Math.abs(p)}%`}
    </span>
  );
}

function SelectRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-end gap-2">{children}</div>;
}

/* Compare two periods -------------------------------------------------------------------------- */

type Mode = "month" | "year" | "study";

function CompareCard({ data }: { data: EnrollmentTrends }) {
  const snaps = data.snapshots;
  const metrics = data.metrics;
  const [mode, setMode] = useState<Mode>("month");

  // Month vs month
  const [monthA, setMonthA] = useState(snaps.at(-2)?.month ?? "");
  const [monthB, setMonthB] = useState(snaps.at(-1)?.month ?? "");
  const [studyYear, setStudyYear] = useState("");
  // Year vs year: each year's latest saved month.
  const yearEnds = Object.values(Object.fromEntries(snaps.map((s) => [s.month.slice(0, 4), s]))) as Snapshot[];
  const [yearA, setYearA] = useState(yearEnds.at(-2)?.month.slice(0, 4) ?? "");
  const [yearB, setYearB] = useState(yearEnds.at(-1)?.month.slice(0, 4) ?? "");
  // Study year vs study year, within one month.
  const [studyMonth, setStudyMonth] = useState(snaps.at(-1)?.month ?? "");
  const [levelA, setLevelA] = useState("1");
  const [levelB, setLevelB] = useState("2");

  const byMonth = new Map(snaps.map((s) => [s.month, s]));
  const monthOptions = snaps.map((s) => ({ value: s.month, label: s.label }));
  const levelOptions = [1, 2, 3, 4, 5].map((y) => ({ value: String(y), label: `Year ${y}` }));

  let a: Period | null = null;
  let b: Period | null = null;
  let pickers: ReactNode;

  if (mode === "month") {
    const sa = byMonth.get(monthA);
    const sb = byMonth.get(monthB);
    const scope = studyYear ? ` · Year ${studyYear}` : "";
    a = sa ? { label: sa.label + scope, values: valuesOf(sa, studyYear, metrics), female: femaleOf(sa, studyYear, metrics) } : null;
    b = sb ? { label: sb.label + scope, values: valuesOf(sb, studyYear, metrics), female: femaleOf(sb, studyYear, metrics) } : null;
    pickers = (
      <SelectRow>
        <ChoiceSelect id="cmp-ma" label="From month" required value={monthA} onChange={setMonthA} options={monthOptions} containerClassName="min-w-28 flex-1 sm:w-36 sm:flex-none" />
        <ChoiceSelect id="cmp-mb" label="To month" required value={monthB} onChange={setMonthB} options={monthOptions} containerClassName="min-w-28 flex-1 sm:w-36 sm:flex-none" />
        <ChoiceSelect id="cmp-sy" label="Study year" emptyLabel="All years" value={studyYear} onChange={setStudyYear} options={levelOptions} containerClassName="w-32" />
      </SelectRow>
    );
  } else if (mode === "year") {
    const sa = yearEnds.find((s) => s.month.startsWith(yearA));
    const sb = yearEnds.find((s) => s.month.startsWith(yearB));
    a = sa ? { label: `${yearA} (as of ${sa.label})`, values: sa.values, female: sa.female } : null;
    b = sb ? { label: `${yearB} (as of ${sb.label})`, values: sb.values, female: sb.female } : null;
    const yearOptions = yearEnds.map((s) => ({ value: s.month.slice(0, 4), label: s.month.slice(0, 4) }));
    pickers = (
      <SelectRow>
        <ChoiceSelect id="cmp-ya" label="From year" required value={yearA} onChange={setYearA} options={yearOptions} containerClassName="min-w-28 flex-1 sm:w-28 sm:flex-none" />
        <ChoiceSelect id="cmp-yb" label="To year" required value={yearB} onChange={setYearB} options={yearOptions} containerClassName="min-w-28 flex-1 sm:w-28 sm:flex-none" />
      </SelectRow>
    );
  } else {
    const s = byMonth.get(studyMonth);
    a = s ? { label: `Year ${levelA} · ${s.label}`, values: valuesOf(s, levelA, metrics), female: femaleOf(s, levelA, metrics) } : null;
    b = s ? { label: `Year ${levelB} · ${s.label}`, values: valuesOf(s, levelB, metrics), female: femaleOf(s, levelB, metrics) } : null;
    pickers = (
      <SelectRow>
        <ChoiceSelect id="cmp-sm" label="Month" required value={studyMonth} onChange={setStudyMonth} options={monthOptions} containerClassName="min-w-28 flex-1 sm:w-36 sm:flex-none" />
        <ChoiceSelect id="cmp-la" label="Compare" required value={levelA} onChange={setLevelA} options={levelOptions} containerClassName="min-w-28 flex-1 sm:w-28 sm:flex-none" />
        <ChoiceSelect id="cmp-lb" label="With" required value={levelB} onChange={setLevelB} options={levelOptions} containerClassName="min-w-28 flex-1 sm:w-28 sm:flex-none" />
      </SelectRow>
    );
  }

  const ready = a && b && a.label !== b.label;
  const shown = metrics.filter((m) => KEY_FIGURES.includes(m.key));

  return (
    <Card
      title="Compare"
      description="Green = good, red = needs attention."
      actions={
        <Tabs<Mode>
          variant="segmented"
          label="Compare by"
          listClassName="max-w-full overflow-x-auto"
          value={mode}
          onChange={setMode}
          items={[
            { value: "month", label: "Month vs month" },
            { value: "year", label: "Year vs year" },
            { value: "study", label: "Year 1 vs Year 2…" },
          ]}
        />
      }
    >
      <div className="flex flex-col gap-5">
        {pickers}

        {!ready ? (
          <p className="rounded-lg bg-surface-muted px-4 py-6 text-center text-sm text-fg-muted">
            {mode === "year" && yearEnds.length < 2
              ? "Only one calendar year is saved so far. Year-on-year comparison starts once months of a second year are saved."
              : mode === "month" && snaps.length < 2
                ? "Only one month is saved so far. Save next month to compare."
                : "Pick two different periods to compare."}
          </p>
        ) : (
          <>
            <Headline a={a!} b={b!} />
            <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
              <section>
                <h3 className="mb-3 text-sm font-semibold">% change at a glance</h3>
                <DivergingBars
                  rows={shown.map((m) => ({
                    key: m.key,
                    label: m.label,
                    percent: percentChange(a!.values[m.key], b!.values[m.key]),
                    change: b!.values[m.key] - a!.values[m.key],
                    good: verdict(m.key, b!.values[m.key] - a!.values[m.key]),
                  }))}
                />
              </section>
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {shown.map((m) => (
                  <FigureCompare key={m.key} metric={m} a={a!} b={b!} />
                ))}
              </section>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

function Headline({ a, b }: { a: Period; b: Period }) {
  const before = a.values.active;
  const after = b.values.active;
  const change = after - before;
  const p = percentChange(before, after);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-primary p-5 text-primary-fg sm:flex-row sm:items-center">
      <IconTile icon={TrendingUp} tone="blue" size="lg" className="bg-white/15 text-white" />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-white/80">
          Active students, {a.label} → {b.label}
        </p>
        <p className="text-2xl font-bold tabular-nums">
          {nf.format(before)} → {nf.format(after)}
        </p>
        <p className="text-sm text-white/80">
          ♀ {nf.format(a.female.active)} → {nf.format(b.female.active)}
        </p>
      </div>
      <div className="text-left sm:text-right">
        <p className="text-3xl font-bold tabular-nums">
          {change === 0 ? "No change" : `${change > 0 ? "▲ +" : "▼ −"}${nf.format(Math.abs(change))}`}
        </p>
        {p !== null && change !== 0 && <p className="text-sm text-white/85">{`${p > 0 ? "an increase" : "a decrease"} of ${Math.abs(p)}%`}</p>}
      </div>
    </div>
  );
}

function FigureCompare({ metric, a, b }: { metric: Metric; a: Period; b: Period }) {
  const va = a.values[metric.key];
  const vb = b.values[metric.key];
  const max = Math.max(1, va, vb);
  const color = COLOR[metric.key];
  return (
    <div className="rounded-xl border border-border p-3" title={metric.description}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" style={{ color }}>
            {metric.label}
          </p>
          <p className="truncate text-[11px] text-fg-muted">{metric.label_kh}</p>
        </div>
        <Pct metric={metric.key} before={va} after={vb} />
      </div>
      <div className="mt-2.5 flex flex-col gap-1.5">
        {[
          { label: a.label, value: va, female: a.female[metric.key], fill: `${color}55` },
          { label: b.label, value: vb, female: b.female[metric.key], fill: color },
        ].map((row) => (
          <div key={row.label} className="flex items-center gap-2 text-[11px]">
            <span className="w-24 shrink-0 truncate text-fg-muted" title={row.label}>
              {row.label}
            </span>
            <span className="h-3 flex-1 overflow-hidden rounded-full bg-surface-active">
              <span className="block h-full rounded-full" style={{ width: `${(row.value / max) * 100}%`, background: row.fill }} />
            </span>
            <span className="w-12 shrink-0 text-right font-semibold tabular-nums">
              {nf.format(row.value)}
              <Female n={row.female} of={row.value} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Study years ---------------------------------------------------------------------------------- */

/** Y1 ... Y5 of one month, each compared with the study year before it. */
function StudyYearCard({ data }: { data: EnrollmentTrends }) {
  const snaps = data.snapshots;
  const [month, setMonth] = useState(snaps.at(-1)?.month ?? "");
  const [metric, setMetric] = useState<MetricKey>("active");
  const s = snaps.find((x) => x.month === month) ?? snaps.at(-1);
  const levels = [1, 2, 3, 4, 5].map((y) => ({ year: y, value: s?.by_year_level[String(y)]?.[metric] ?? 0, female: s?.female_by_year_level[String(y)]?.[metric] ?? 0 }));
  const max = Math.max(1, ...levels.map((l) => l.value));
  const color = COLOR[metric];
  const label = data.metrics.find((m) => m.key === metric)?.label ?? metric;

  return (
    <Card title="By study year" description={`${label} in Year 1 to Year 5, each compared with the year before it`}>
      <SelectRow>
        <ChoiceSelect id="sy-month" label="Month" required value={s?.month ?? ""} onChange={setMonth} options={snaps.map((x) => ({ value: x.month, label: x.label }))} containerClassName="min-w-28 flex-1 sm:w-36 sm:flex-none" />
        <ChoiceSelect id="sy-metric" label="Figure" required value={metric} onChange={(v) => setMetric(v as MetricKey)} options={data.metrics.map((m) => ({ value: m.key, label: m.label }))} containerClassName="w-44" />
      </SelectRow>
      <ul className="mt-5 flex flex-col gap-3">
        {levels.map((l, i) => (
          <li key={l.year} className="grid grid-cols-[4.5rem_1fr_3.5rem_5.5rem] items-center gap-3 text-sm">
            <span className="font-semibold">Year {l.year}</span>
            <span className="h-6 overflow-hidden rounded-md bg-surface-active">
              <span
                className="flex h-full items-center justify-end rounded-md pr-2 text-[11px] font-semibold text-white"
                style={{ width: `${Math.max(l.value > 0 ? 6 : 0, (l.value / max) * 100)}%`, background: `linear-gradient(90deg, ${color}aa, ${color})` }}
              />
            </span>
            <span className="text-right font-bold tabular-nums">
              {nf.format(l.value)}
              <Female n={l.female} of={l.value} />
            </span>
            <span className="text-right">{i > 0 ? <Pct metric={metric} before={levels[i - 1].value} after={l.value} /> : <span className="text-xs text-fg-muted">—</span>}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-fg-muted">The % compares each study year with the one before it (e.g. Year 2 against Year 1), which shows how many students carry on.</p>
    </Card>
  );
}

/* Trend over months ---------------------------------------------------------------------------- */

function TrendCard({ data }: { data: EnrollmentTrends }) {
  const [picked, setPicked] = useState<MetricKey[]>(["active", "drop", "unpaid"]);
  const [studyYear, setStudyYear] = useState("");
  const snaps = data.snapshots;
  const toggle = (key: MetricKey) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
  const metrics = data.metrics.filter((m) => picked.includes(m.key));

  return (
    <Card title="Trend over months" description="Each saved month, with the % change from the month before">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {data.metrics.map((m) => {
            const on = picked.includes(m.key);
            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(m.key)}
                className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors", on ? "border-transparent text-white" : "border-border text-fg-muted hover:bg-surface-hover")}
                style={on ? { background: COLOR[m.key] } : undefined}
              >
                {m.label}
              </button>
            );
          })}
        </div>
        <ChoiceSelect id="tr-sy" label="Study year" emptyLabel="All years" value={studyYear} onChange={setStudyYear} options={[1, 2, 3, 4, 5].map((y) => ({ value: String(y), label: `Year ${y}` }))} containerClassName="w-32" />
      </div>

      {snaps.length < 2 ? (
        <p className="mt-4 rounded-lg bg-surface-muted px-4 py-6 text-center text-sm text-fg-muted">The trend line appears once two or more months are saved.</p>
      ) : metrics.length === 0 ? (
        <p className="mt-4 text-sm text-fg-muted">Pick at least one figure.</p>
      ) : (
        <>
          <div className="mt-4">
            <LineChart
              labels={snaps.map((s) => s.label)}
              showPointValues
              series={metrics.map((m) => ({ key: m.key, label: m.label, color: COLOR[m.key], values: snaps.map((s) => valuesOf(s, studyYear, data.metrics)[m.key]) }))}
            />
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-fg-muted">
                  <th className="py-1.5 pr-3 text-left font-medium">Change from month before</th>
                  {snaps.slice(1).map((s) => (
                    <th key={s.month} className="whitespace-nowrap px-2 py-1.5 text-right font-medium">
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {metrics.map((m) => (
                  <tr key={m.key} className="border-t border-border">
                    <td className="py-1.5 pr-3 font-semibold" style={{ color: COLOR[m.key] }}>
                      {m.label}
                    </td>
                    {snaps.slice(1).map((s, i) => (
                      <td key={s.month} className="px-2 py-1.5 text-right">
                        <Pct metric={m.key} before={valuesOf(snaps[i], studyYear, data.metrics)[m.key]} after={valuesOf(s, studyYear, data.metrics)[m.key]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

/* New registrations ---------------------------------------------------------------------------- */

function RegistrationsCard({ data, month, onMonth }: { data: EnrollmentTrends; month?: string; onMonth: (m: string) => void }) {
  const r = data.registrations;
  const total = r.days.reduce((s, n) => s + n, 0);
  const previous = r.previous_days.reduce((s, n) => s + n, 0);
  const best = r.days.reduce((bestDay, n, i) => (n > r.days[bestDay] ? i : bestDay), 0);
  const cumulative = (days: number[]) => days.reduce<number[]>((acc, n) => [...acc, (acc.at(-1) ?? 0) + n], []);
  const length = Math.max(r.days.length, r.previous_days.length);
  const thisCum = cumulative(r.days);
  const prevCum = cumulative(r.previous_days);

  // Year on year: totals from January up to the chosen month, so a year in progress is compared fairly.
  const upTo = Number(r.month.slice(5, 7));
  const ytd = r.years.map((y) => ({ year: y.year, total: y.months.slice(0, upTo).reduce((s, n) => s + n, 0) }));
  const yearColors = ["#94a3b8", "#ea8a00", "#2563eb"];

  return (
    <Card
      title="New registrations"
      description={`From each student's "Date Register": day by day for marketing, and month by month against earlier years`}
      actions={<Input id="reg-month" type="month" label="Month" value={month ?? r.month} onChange={(e) => onMonth(e.target.value)} containerClassName="w-44" />}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={UserPlus} tone="blue" label={`New in ${r.month_label}`} value={nf.format(total)} aside={<Pct metric="active" before={previous} after={total} />} />
        <Stat icon={CalendarDays} tone="purple" label={`New in ${r.previous_label}`} value={nf.format(previous)} />
        <Stat icon={TrendingUp} tone="green" label="Busiest day" value={total > 0 ? `${best + 1} ${r.month_label.split(" ")[0].slice(0, 3)} · ${nf.format(r.days[best])}` : "—"} />
        <Stat icon={ChartColumn} tone="orange" label="Daily average" value={(total / Math.max(1, r.days.length)).toFixed(1)} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <BarChart
          title={`Per day · ${r.month_label}`}
          color="#2563eb"
          bars={r.days.map((n, i) => ({ key: i, label: String(i + 1), value: n, color: "#2563eb", title: `${i + 1} ${r.month_label}: ${n}` }))}
        />
        <Card>
          <h3 className="text-[15px] font-bold uppercase tracking-wide text-[#7c3aed]">Running total</h3>
          <p className="text-xs text-fg-muted">
            {r.month_label} against {r.previous_label}, day by day
          </p>
          <div className="mt-3">
            <LineChart
              labels={Array.from({ length }, (_, i) => String(i + 1))}
              series={[
                { key: "prev", label: r.previous_label, color: "#94a3b8", values: Array.from({ length }, (_, i) => prevCum[i] ?? null), dashed: true },
                { key: "now", label: r.month_label, color: "#7c3aed", values: Array.from({ length }, (_, i) => thisCum[i] ?? null) },
              ]}
            />
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[2fr_1fr]">
        <Card>
          <h3 className="text-[15px] font-bold uppercase tracking-wide text-[#ea8a00]">Per month, year on year</h3>
          <div className="mt-3">
            <LineChart
              labels={MONTHS}
              showPointValues
              series={r.years.map((y, i) => ({ key: String(y.year), label: String(y.year), color: yearColors[i % yearColors.length], values: y.months, dashed: i === 0 }))}
            />
          </div>
        </Card>
        <Card title="Year on year" description={`January to ${MONTHS[upTo - 1]} of each year`}>
          <ul className="flex flex-col gap-3">
            {ytd.map((y, i) => (
              <li key={y.year} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-semibold">
                  <span className="size-2.5 rounded-full" style={{ background: yearColors[i % yearColors.length] }} aria-hidden="true" />
                  {y.year}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-lg font-bold tabular-nums">{nf.format(y.total)}</span>
                  {i > 0 ? <Pct metric="active" before={ytd[i - 1].total} after={y.total} /> : <span className="w-12" />}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Card>
  );
}

function Stat({ icon, tone, label, value, aside }: { icon: typeof UserPlus; tone: "blue" | "green" | "orange" | "purple" | "rose"; label: string; value: string; aside?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border p-3.5">
      <div className="flex items-center justify-between">
        <IconTile icon={icon} tone={tone} size="sm" />
        {aside}
      </div>
      <p className="mt-2.5 text-xl font-bold tabular-nums">{value}</p>
      <p className="text-[12.5px] text-fg-muted">{label}</p>
    </div>
  );
}
