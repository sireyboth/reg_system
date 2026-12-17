"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Palette as PaletteIcon, RefreshCw, Table } from "@/components/icons";
import { Button, Card, EmptyState, ErrorState, IconButton, PageContainer, PageHeader, Skeleton, Switch, Tabs, useToast } from "@/components/ui";
import { getErrorMessage } from "@/lib/api";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect } from "@/features/students/shared";
import { majorDetailApi, type DetailFilters, type MajorDetail, type MetricKey, type MetricValues } from "./api";
import { BarChart } from "./bar-chart";
import {
  bandFor,
  bandRange,
  bandsOrDefault,
  chartColorModeStore,
  colorKey,
  fromColorMap,
  makePalette,
  tint,
  toColorMap,
  type ChartColorMode,
  type Palette,
} from "./chart-colors";
import { ColorsModal } from "./colors-modal";
import { ReportExportMenu } from "./export-menu";

const nf = new Intl.NumberFormat("en-US");

/** Column groups of the table, in the registration office's sheet colours. ACTIVE and DROP are totals of the groups after them. */
const GROUPS: Partial<Record<MetricKey, { title: string; head: string; total: string }>> = {
  active: { title: "Active (total)", head: "#1e3a5f", total: "#163050" },
  re_enrolled: { title: "Re-enroll", head: "#3b2a85", total: "#2e206a" },
  transfer: { title: "Transferred", head: "#14532d", total: "#0f3f22" },
  unpaid: { title: "Unpaid", head: "#a0561c", total: "#8a4512" },
  campus_move_in: { title: "Move in", head: "#0e7490", total: "#0b5d73" },
  paid: { title: "Paid", head: "#166534", total: "#14532d" },
  drop: { title: "Drop out (total)", head: "#8b1a1a", total: "#701313" },
  campus_move_out: { title: "Move out", head: "#9a3412", total: "#7c2d12" },
  deferred: { title: "Deferred", head: "#6b3e12", total: "#55310e" },
  dropout: { title: "Dropped out", head: "#b91c1c", total: "#991b1b" },
  other: { title: "No status", head: "#52525b", total: "#3f3f46" },
  absent: { title: "Absence", head: "#6b21a8", total: "#581c87" },
  total: { title: "All students", head: "#334155", total: "#1e293b" },
};

/** Active and its parts, then Drop and its parts. */
const DEFAULT_GROUPS: MetricKey[] = ["active", "re_enrolled", "transfer", "unpaid", "campus_move_in", "drop", "campus_move_out", "dropout", "deferred"];
const DEGREE_COLORS = ["#b5651d", "#3f7d3a", "#1d4ed8", "#7c3aed", "#0e7490"];
const BATCH_BG = ["#dbeafe", "#fef3c7", "#fce7e7", "#e0f2e9", "#ede9fe", "#fdf6d8"];

/**
 * Detail report of one saved month: every major split by degree type and shift, for one campus and
 * batch, with a batch overview and charts in colours an admin can change.
 */
export function MajorDetailView() {
  const [filters, setFilters] = useState<DetailFilters>({});
  const [chartMetric, setChartMetric] = useState<MetricKey>("active");
  const [colorsOpen, setColorsOpen] = useState(false);
  const { data, loading, error, refetch } = useRequest((signal) => majorDetailApi.get(filters, signal), filters);
  const { can } = useAuth();
  const toast = useToast();

  // Colours picked by clicking a bar show at once; they are saved shortly after the last click so
  // dragging through the colour picker does not send a request per step.
  const [localColors, setLocalColors] = useState<Map<string, string> | null>(null);
  const colorMap = useMemo(() => localColors ?? (data ? toColorMap(data.colors) : new Map<string, string>()), [localColors, data]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(saveTimer.current), []);
  const changeColor = (key: string, color: string | null) => {
    const next = new Map(colorMap);
    if (color === null) next.delete(key);
    else next.set(key, color);
    setLocalColors(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      majorDetailApi.saveColors(fromColorMap(next)).then(
        () => toast.success("Colour saved"),
        (err) => toast.error("Could not save the colour", { description: getErrorMessage(err) }),
      );
    }, 700);
  };

  const set = (key: keyof DetailFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value || undefined }));
  const palette = useMemo(
    () => (data ? makePalette(colorMap, data.shifts.map((s) => s.id), (data.faculties ?? []).map((f) => f.id)) : null),
    [data, colorMap],
  );
  const termValue = filters.year_level ? (filters.semester ? `${filters.year_level}-${filters.semester}` : filters.year_level) : "";
  const setTerm = (value: string) => {
    const [year, semester] = value.split("-");
    setFilters((f) => ({ ...f, year_level: year || undefined, semester: semester || undefined }));
  };
  const termLabel = !filters.year_level ? "All years" : filters.semester ? `Y${filters.year_level}S${filters.semester}` : `Year ${filters.year_level}`;
  const campusLabel = data?.campuses.find((c) => String(c.id) === filters.campus_id)?.label ?? "All campuses";
  const batchLabel = data?.batches?.find((b) => String(b.id) === filters.batch_id)?.label ?? "All batches";

  return (
    <PageContainer>
      <PageHeader
        title="Detail by Major"
        description="One saved month: every major split by degree and shift, with the batch overview and charts. Pick a campus and batch to look closer."
        actions={
          data?.month ? (
            <>
              <ReportExportMenu
                month={data.month}
                campusId={filters.campus_id}
                excelFilters={{ target: data.month, campus_id: filters.campus_id, batch_id: filters.batch_id, year_level: filters.year_level, semester: filters.semester }}
              />
              {can("monthly-report.update") && (
                <Button variant="outline" leftIcon={PaletteIcon} onClick={() => setColorsOpen(true)}>
                  Chart colours
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-5">
        <Card>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <ChoiceSelect id="md-month" label="Month" required value={filters.month ?? data?.month ?? ""} onChange={set("month")} options={(data?.months ?? []).map((m) => ({ value: m.month, label: m.label }))} />
            <ChoiceSelect id="md-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={(data?.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))} />
            <ChoiceSelect id="md-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={(data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.label }))} />
            <ChoiceSelect id="md-term" label="Year / Semester" emptyLabel="All years" value={termValue} onChange={setTerm} options={termOptions(data)} />
            <ChoiceSelect
              id="md-chart"
              label="Charts show"
              required
              value={chartMetric}
              onChange={(v) => setChartMetric(v as MetricKey)}
              options={(data?.metrics ?? []).map((m) => ({ value: m.key, label: m.label }))}
            />
            <div className="flex items-end">
              <IconButton icon={RefreshCw} label="Refresh" variant="outline" onClick={refetch} disabled={loading} />
            </div>
          </div>
        </Card>

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data || !palette ? (
          <div className="flex flex-col gap-5">
            <Skeleton className="h-[260px] rounded-xl" />
            <Skeleton className="h-[520px] rounded-xl" />
          </div>
        ) : !data.month ? (
          <Card>
            <EmptyState icon={Table} title="No months saved yet" description="Save a month on the Monthly Report page first. This page shows that month by major." />
          </Card>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            <div className="rounded-xl bg-gradient-to-r from-[#5c0f0f] via-[#8b1a1a] to-[#1e3a5f] px-5 py-4 text-white shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-white/75">Showing</p>
              <p className="text-xl font-bold">
                {campusLabel} · {batchLabel} · {termLabel} · {data.month_label}
              </p>
            </div>
            <TermOverview data={data} palette={palette} selected={termValue} onSelect={setTerm} />
            <BatchOverview data={data} palette={palette} selected={filters.batch_id} />
            <MajorTable data={data} palette={palette} />
            <Charts
              data={data}
              palette={palette}
              metric={chartMetric}
              canEditColors={can("monthly-report.update")}
              onEditColors={() => setColorsOpen(true)}
              isSet={(key) => colorMap.has(key)}
              onColorChange={changeColor}
            />
          </div>
        )}
      </div>

      {data?.month && palette && (
        <ColorsModal
          open={colorsOpen}
          onClose={() => setColorsOpen(false)}
          data={{ ...data, colors: fromColorMap(colorMap) }}
          onSaved={() => {
            setColorsOpen(false);
            setLocalColors(null);
            refetch();
          }}
        />
      )}
    </PageContainer>
  );
}

type Props = { data: MajorDetail; palette: Palette };

/** Adds up `values` of the rows that pass `match`. */
function sum<T extends { values: MetricValues }>(rows: T[], match: (r: T) => boolean, metric: MetricKey) {
  let n = 0;
  for (const r of rows) if (match(r)) n += r.values[metric] ?? 0;
  return n;
}

/* Year and semester -------------------------------------------------------------------------- */

/** Y1S1 ... Y5S2 options; a year alone covers both of its semesters. */
function termOptions(data: MajorDetail | undefined) {
  const years = data?.year_levels ?? 5;
  const semesters = data?.semesters_per_year ?? 2;
  const options: { value: string; label: string }[] = [];
  for (let y = 1; y <= years; y++) {
    options.push({ value: String(y), label: `Year ${y} (all semesters)` });
    for (let s = 1; s <= semesters; s++) options.push({ value: `${y}-${s}`, label: `Y${y}S${s}` });
  }
  return options;
}

const YEAR_BG = ["#dbeafe", "#fef3c7", "#e0f2e9", "#ede9fe", "#fce7e7", "#fdf6d8"];

/**
 * Every semester of the four (five) years for the chosen campus and batch: Active, Unpaid and Drop by
 * shift, with a subtotal per year. Clicking a row narrows the rest of the page to that semester.
 */
function TermOverview({ data, palette, selected, onSelect }: Props & { selected: string; onSelect: (value: string) => void }) {
  const rows = data.term_cells ?? [];
  const years = data.year_levels ?? 5;
  const semesters = data.semesters_per_year ?? 2;
  const v = (year: number | null, semester: number | null, shift: number | null, metric: MetricKey, none = false) =>
    sum(
      rows,
      (r) =>
        (none ? r.year_level === null : year === null || r.year_level === year) && (semester === null || r.semester === semester) && (shift === null || r.shift_id === shift),
      metric,
    );
  const pct = (drop: number, active: number) => (active > 0 ? `${((drop / active) * 100).toFixed(2)}%` : "—");
  const withoutTerm = v(null, null, null, "total", true);

  const line = (key: string, label: string, year: number | null, semester: number | null, kind: "term" | "year" | "total", bg: string) => {
    const active = v(year, semester, null, "active");
    const drop = v(year, semester, null, "drop");
    const value = kind === "term" ? `${year}-${semester}` : kind === "year" ? String(year) : "";
    const isSelected = selected === value;
    return (
      <tr
        key={key}
        onClick={() => onSelect(isSelected ? "" : value)}
        className={cn(
          "cursor-pointer transition-[filter] hover:brightness-95",
          kind !== "term" && "font-bold",
          kind === "total" && "text-white",
          isSelected && "outline outline-2 -outline-offset-2 outline-[#8b1a1a]",
        )}
        style={{ background: bg }}
        title={isSelected ? "Show every semester again" : `Show only ${label}`}
      >
        <td className={cn("border px-3 py-1.5 text-left", kind === "total" ? "border-white/40" : "border-white")}>{label}</td>
        <td className={cn("border px-2 py-1.5 text-[15px] font-bold", kind === "total" ? "border-white/40 text-[#fde047]" : "border-white text-[#1e3a5f]")}>{nf.format(active)}</td>
        {data.shifts.map((s) => (
          <TermNum key={s.id} value={v(year, semester, s.id, "active")} dark={kind === "total"} />
        ))}
        <TermNum value={v(year, semester, null, "unpaid")} dark={kind === "total"} className={kind === "total" ? "" : "text-[#a0561c]"} />
        <td className={cn("border px-2 py-1.5 text-[15px] font-bold", kind === "total" ? "border-white/40 text-[#fca5a5]" : "border-white text-[#8b1a1a]")}>{nf.format(drop)}</td>
        {data.shifts.map((s) => (
          <TermNum key={s.id} value={v(year, semester, s.id, "drop")} dark={kind === "total"} />
        ))}
        <td className={cn("border px-2 py-1.5", kind === "total" ? "border-white/40" : "border-white")}>{pct(drop, active)}</td>
      </tr>
    );
  };

  const body: React.ReactNode[] = [];
  for (let y = 1; y <= years; y++) {
    // Each year has its own colour; the year subtotal is a stronger pink, as in the sheet.
    for (let s = 1; s <= semesters; s++) body.push(line(`${y}-${s}`, `Y${y}S${s}`, y, s, "term", YEAR_BG[(y - 1) % YEAR_BG.length]));
    body.push(line(`y${y}`, `Year ${y} total`, y, null, "year", "#f1d0d0"));
  }

  return (
    <Card
      title="By year and semester"
      description="Y1S1 to Y5S2 for the chosen campus and batch. Click a row to show only that semester (or year) below; click it again to show all."
      flush
    >
      <div className="overflow-x-auto p-4 pt-3">
        <table className="w-full min-w-max border-collapse text-center text-[13px] text-[#111]">
          <thead className="text-white">
            <tr>
              <th rowSpan={2} className="border border-white/40 bg-[#5c0f0f] px-3 py-1.5 text-left">Year / Semester</th>
              <th colSpan={data.shifts.length + 2} className="border border-white/40 bg-[#1e3a5f] px-2 py-1.5">Active</th>
              <th colSpan={data.shifts.length + 1} className="border border-white/40 bg-[#8b1a1a] px-2 py-1.5">Drop</th>
              <th rowSpan={2} className="border border-white/40 bg-[#5c0f0f] px-2 py-1.5">Drop %</th>
            </tr>
            <tr className="text-[11.5px]">
              <th className="border border-white/40 bg-[#163050] px-2 py-1">TOTAL</th>
              {data.shifts.map((s) => (
                <th key={s.id} className="border border-white/40 px-2 py-1" style={{ background: palette.shift(s.id) }}>
                  {s.short}
                </th>
              ))}
              <th className="border border-white/40 bg-[#a0561c] px-2 py-1">Unpaid</th>
              <th className="border border-white/40 bg-[#701313] px-2 py-1">TOTAL</th>
              {data.shifts.map((s) => (
                <th key={s.id} className="border border-white/40 px-2 py-1" style={{ background: palette.shift(s.id) }}>
                  {s.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{body}</tbody>
          <tfoot>{line("total", "TOTAL · សរុបរួម", null, null, "total", "#1e3a5f")}</tfoot>
        </table>
      </div>
      {withoutTerm > 0 && (
        <p className="border-t border-border px-4 py-2.5 text-xs text-fg-muted">
          {nf.format(withoutTerm)} student{withoutTerm === 1 ? " has" : "s have"} no semester record yet, so {withoutTerm === 1 ? "is" : "are"} counted only in the total.
        </p>
      )}
    </Card>
  );
}

function TermNum({ value, dark, className }: { value: number; dark?: boolean; className?: string }) {
  return (
    <td className={cn("border px-2 py-1.5 tabular-nums", dark ? "border-white/40" : "border-white", value === 0 ? (dark ? "text-white/70" : "text-[#4b5563]") : "font-semibold", className)}>
      {nf.format(value)}
    </td>
  );
}

/* Batch overview ------------------------------------------------------------------------------- */

function BatchOverview({ data, palette, selected }: Props & { selected?: string }) {
  const rows = data.batch_cells ?? [];
  const batches = data.batches ?? [];
  const v = (batch: number | null, shift: number | null, metric: MetricKey) =>
    sum(rows, (r) => (batch === null || r.batch_id === batch) && (shift === null || r.shift_id === shift), metric);
  const dropPct = (batch: number | null) => {
    const active = v(batch, null, "active");
    return active > 0 ? `${((v(batch, null, "drop") / active) * 100).toFixed(2)}%` : "—";
  };

  if (batches.length === 0) return null;
  const cols: (number | null)[] = [...batches.map((b) => b.id), null];
  const head = (id: number | null) => (id === null ? "TOTAL" : (batches.find((b) => b.id === id)?.label ?? ""));

  return (
    <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
      <Card title="Students by batch and shift" description="Whole campus for this month" flush>
        <div className="overflow-x-auto p-4 pt-3">
          <table className="w-full min-w-max border-collapse text-center text-[13px] text-[#111]">
            <thead className="text-white">
              <tr>
                <th rowSpan={2} className="border border-white/40 bg-[#5c0f0f] px-3 py-1.5">Batch</th>
                <th colSpan={data.shifts.length + 2} className="border border-white/40 bg-[#1e3a5f] px-2 py-1.5">Active (និស្សិតកំពុងសិក្សា)</th>
                <th colSpan={data.shifts.length + 1} className="border border-white/40 bg-[#8b1a1a] px-2 py-1.5">Drop (និស្សិតបោះបង់ការសិក្សា)</th>
              </tr>
              <tr className="text-[11.5px]">
                <th className="border border-white/40 bg-[#163050] px-2 py-1">TOTAL</th>
                <th className="border border-white/40 bg-[#a0561c] px-2 py-1">Unpaid</th>
                {data.shifts.map((s) => (
                  <th key={s.id} className="border border-white/40 px-2 py-1" style={{ background: palette.shift(s.id) }}>
                    {s.short}
                  </th>
                ))}
                <th className="border border-white/40 bg-[#701313] px-2 py-1">TOTAL</th>
                {data.shifts.map((s) => (
                  <th key={s.id} className="border border-white/40 px-2 py-1" style={{ background: palette.shift(s.id) }}>
                    {s.short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cols.map((b, i) => {
                const isTotal = b === null;
                return (
                  <tr
                    key={b ?? "total"}
                    className={cn(isTotal && "font-bold", String(b) === selected && "outline outline-2 -outline-offset-2 outline-[#8b1a1a]")}
                    style={{ background: isTotal ? "#f1d0d0" : BATCH_BG[i % BATCH_BG.length] }}
                  >
                    <td className="border border-white px-3 py-1.5 font-semibold">{head(b)}</td>
                    <td className="border border-white px-2 py-1.5 font-bold">{nf.format(v(b, null, "active"))}</td>
                    <td className="border border-white px-2 py-1.5 text-[#a0561c]">{nf.format(v(b, null, "unpaid"))}</td>
                    {data.shifts.map((s) => (
                      <Num key={s.id} value={v(b, s.id, "active")} />
                    ))}
                    <td className="border border-white px-2 py-1.5 font-bold text-[#8b1a1a]">{nf.format(v(b, null, "drop"))}</td>
                    {data.shifts.map((s) => (
                      <Num key={s.id} value={v(b, s.id, "drop")} />
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Active and dropout" description="Drop = move out + deferred + dropout. Drop % = drop ÷ active." flush>
        <div className="overflow-x-auto p-4 pt-3">
          <table className="w-full min-w-max border-collapse text-center text-[#111]">
            <thead>
              <tr className="text-[13px]">
                <th className="border border-white bg-[#f1d0d0] px-2 py-1.5">ជំនាន់</th>
                {cols.map((b, i) => (
                  <th key={b ?? "total"} className="border border-white px-3 py-1.5" style={{ background: b === null ? "#e6e0f0" : BATCH_BG[i % BATCH_BG.length] }}>
                    {head(b)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <BigRow label="ACTIVE" cols={cols} className="text-[26px] font-bold text-[#5c0f0f]" value={(b) => nf.format(v(b, null, "active"))} />
              <BigRow label="Unpaid" cols={cols} className="text-base text-[#a0561c]" value={(b) => nf.format(v(b, null, "unpaid"))} />
              <tr>
                <td colSpan={cols.length + 1} className="bg-[#5c0f0f] py-1 text-center text-sm font-semibold text-white">
                  និស្សិតបោះបង់ការសិក្សា
                </td>
              </tr>
              <BigRow label="DROP" cols={cols} className="text-[26px] font-bold text-[#8b1a1a]" value={(b) => nf.format(v(b, null, "drop"))} />
              <BigRow label="%" cols={cols} className="text-sm font-medium" value={dropPct} />
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function BigRow({ label, cols, value, className }: { label: string; cols: (number | null)[]; value: (b: number | null) => string; className: string }) {
  return (
    <tr>
      <td className="border border-white bg-[#f1d0d0] px-3 py-1.5 text-sm font-semibold">{label}</td>
      {cols.map((b, i) => (
        <td key={b ?? "total"} className={cn("border border-white px-3 py-1.5 tabular-nums", className)} style={{ background: b === null ? "#e6e0f0" : BATCH_BG[i % BATCH_BG.length] }}>
          {value(b)}
        </td>
      ))}
    </tr>
  );
}

/** A number cell: zeros are faded so the real figures stand out. */
function Num({ value, className, style }: { value: number; className?: string; style?: React.CSSProperties }) {
  return (
    <td className={cn("border border-white px-1.5 py-1.5 tabular-nums", value === 0 ? "text-[#7b8190]" : "font-semibold", className)} style={style}>
      {nf.format(value)}
    </td>
  );
}

/* Major table ---------------------------------------------------------------------------------- */

function MajorTable({ data, palette }: Props) {
  const [groups, setGroups] = useState<MetricKey[]>(DEFAULT_GROUPS);
  const [split, setSplit] = useState(true);
  const cells = data.cells ?? [];
  const majors = data.majors ?? [];
  const degrees = [...(data.degrees ?? [])];
  if (cells.some((c) => c.degree_type_id === null)) degrees.push({ id: 0, label: "No degree" });
  const shifts = data.shifts;
  const faculties = new Map((data.faculties ?? []).map((f) => [f.id, f]));

  const v = (major: number | null, degree: number | null, shift: number | null, metric: MetricKey) =>
    sum(cells, (c) => (major === null || c.major_id === major) && (degree === null || (c.degree_type_id ?? 0) === degree) && (shift === null || c.shift_id === shift), metric);

  const available = data.metrics.filter((m) => GROUPS[m.key]);
  const shown = available.filter((m) => groups.includes(m.key)).map((m) => m.key);
  const toggle = (key: MetricKey) => setGroups((g) => (g.includes(key) ? g.filter((x) => x !== key) : [...g, key]));
  const span = (split ? degrees.length * shifts.length : 0) + shifts.length + 1;

  const row = (major: number | null) =>
    shown.map((g) => (
      <Fragment key={g}>
        {split &&
          degrees.map((d) =>
            shifts.map((s) => <Num key={`${d.id}-${s.id}`} value={v(major, d.id, s.id, g)} className="bg-white" />),
          )}
        {shifts.map((s) => (
          <Num key={`t-${s.id}`} value={v(major, null, s.id, g)} style={{ background: tint(GROUPS[g]!.head, "1a") }} />
        ))}
        <Num value={v(major, null, null, g)} className="font-bold" style={{ background: tint(GROUPS[g]!.head, "33") }} />
      </Fragment>
    ));

  return (
    <Card
      title="All majors"
      description="Active (total) = re-enroll + campus move in + other active students; transferred and unpaid are counted among them. Drop (total) = move out + deferred + dropout. Each split by degree and shift (M A E W)."
      flush
      actions={<Switch label="Split by degree" checked={split} onChange={setSplit} />}
    >
      <div className="flex flex-wrap items-center gap-1.5 px-4 py-3">
        <span className="mr-1 text-xs font-medium text-fg-muted">Columns:</span>
        {available.map((m) => {
          const on = groups.includes(m.key);
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => toggle(m.key)}
              aria-pressed={on}
              className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors", on ? "border-transparent text-white" : "border-border text-fg-muted hover:bg-surface-hover")}
              style={on ? { background: GROUPS[m.key]!.head } : undefined}
            >
              {GROUPS[m.key]!.title}
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? (
        <p className="px-4 pb-6 text-sm text-fg-muted">Pick at least one column above.</p>
      ) : (
        <div className="max-h-[75vh] overflow-auto px-4 pb-4">
          <table className="w-full min-w-max border-collapse text-center text-[13px] text-[#111]">
            <thead className="sticky top-0 z-10 text-white">
              <tr>
                <th rowSpan={3} className="sticky left-0 z-20 border border-white/40 bg-[#1e3a5f] px-2">No</th>
                <th rowSpan={3} className="sticky left-8 z-20 min-w-48 border border-white/40 bg-[#1e3a5f] px-3 text-left">
                  Major · មុខជំនាញ
                </th>
                <th rowSpan={3} className="border border-white/40 bg-[#1e3a5f] px-2">Code</th>
                {shown.map((g) => (
                  <th key={g} colSpan={span} className="border border-white/40 px-2 py-1.5 text-[14px] font-bold" style={{ background: GROUPS[g]!.head }}>
                    {GROUPS[g]!.title}
                  </th>
                ))}
              </tr>
              <tr className="text-[12px]">
                {shown.map((g) => (
                  <Fragment key={g}>
                    {split &&
                      degrees.map((d, i) => (
                        <th key={d.id} colSpan={shifts.length} className="border border-white/40 px-2 py-1" style={{ background: DEGREE_COLORS[i % DEGREE_COLORS.length] }}>
                          {d.label}
                        </th>
                      ))}
                    <th colSpan={shifts.length + 1} className="border border-white/40 px-2 py-1 uppercase" style={{ background: GROUPS[g]!.total }}>
                      Total {GROUPS[g]!.title}
                    </th>
                  </Fragment>
                ))}
              </tr>
              <tr className="text-[11px]">
                {shown.map((g) => (
                  <Fragment key={g}>
                    {split &&
                      degrees.map((d, i) =>
                        shifts.map((s) => (
                          <th key={`${d.id}-${s.id}`} className="border border-white/40 px-1.5 py-1" style={{ background: DEGREE_COLORS[i % DEGREE_COLORS.length] }} title={`${d.label}, ${s.label}`}>
                            {s.label.charAt(0)}
                          </th>
                        )),
                      )}
                    {shifts.map((s) => (
                      <th key={s.id} className="border border-white/40 px-1.5 py-1" style={{ background: GROUPS[g]!.total }} title={s.label}>
                        {s.short}
                      </th>
                    ))}
                    <th className="border border-white/40 px-1.5 py-1 text-[#fde047]" style={{ background: GROUPS[g]!.total }}>
                      TOTAL
                    </th>
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {majors.map((m, i) => {
                const faculty = m.faculty_id ? faculties.get(m.faculty_id) : undefined;
                const bg = tint(palette.faculty(m.faculty_id));
                return (
                  <tr key={m.id} title={faculty?.label}>
                    <td className="sticky left-0 border border-white px-2 py-1.5" style={{ background: bg }}>
                      {i + 1}
                    </td>
                    <td className="sticky left-8 border border-white px-3 py-1.5 text-left font-medium" style={{ background: bg }}>
                      <span className="mr-2 inline-block size-2 rounded-full align-middle" style={{ background: palette.faculty(m.faculty_id) }} aria-hidden="true" />
                      {m.label}
                    </td>
                    <td className="border border-white px-2 py-1.5 font-semibold" style={{ background: bg }}>
                      {m.code}
                    </td>
                    {row(m.id)}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 text-white">
              <tr className="bg-[#1e3a5f] font-bold">
                <td colSpan={3} className="sticky left-0 border border-white/40 bg-[#1e3a5f] px-3 py-2 text-left">
                  TOTAL · សរុបរួម
                </td>
                {shown.map((g) => (
                  <Fragment key={g}>
                    {split && degrees.map((d) => shifts.map((s) => <FootNum key={`${d.id}-${s.id}`} value={v(null, d.id, s.id, g)} />))}
                    {shifts.map((s) => (
                      <FootNum key={s.id} value={v(null, null, s.id, g)} />
                    ))}
                    <FootNum value={v(null, null, null, g)} strong />
                  </Fragment>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <FacultyLegend data={data} palette={palette} />
    </Card>
  );
}

function FootNum({ value, strong }: { value: number; strong?: boolean }) {
  return <td className={cn("border border-white/40 px-1.5 py-2 tabular-nums", strong && "text-[#fde047]")}>{nf.format(value)}</td>;
}

function FacultyLegend({ data, palette }: Props) {
  const used = new Set((data.majors ?? []).map((m) => m.faculty_id));
  const faculties = (data.faculties ?? []).filter((f) => used.has(f.id));
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-3 text-xs text-fg-muted">
      <span className="font-medium">Row colour = faculty:</span>
      {faculties.map((f) => (
        <span key={f.id} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: palette.faculty(f.id) }} aria-hidden="true" />
          {f.label}
        </span>
      ))}
    </p>
  );
}

/* Charts --------------------------------------------------------------------------------------- */

function Charts({
  data,
  palette,
  metric,
  canEditColors,
  onEditColors,
  isSet,
  onColorChange,
}: Props & {
  metric: MetricKey;
  canEditColors: boolean;
  onEditColors: () => void;
  isSet: (key: string) => boolean;
  onColorChange: (key: string, color: string | null) => void;
}) {
  const mode = useSyncExternalStore(chartColorModeStore.subscribe, chartColorModeStore.get, chartColorModeStore.getServerSnapshot);
  const bands = bandsOrDefault(data.count_bands);
  const usingDefaults = !data.count_bands?.length;
  // Per-bar colours show only with group colours; in student-count mode the ranges decide.
  const pickMajors = canEditColors && mode === "group";
  const cells = data.cells ?? [];
  const majors = data.majors ?? [];
  const label = data.metrics.find((m) => m.key === metric)?.label ?? metric;
  const usedFaculties = new Set(majors.map((m) => m.faculty_id));
  const majorOf = new Map(majors.map((m) => [m.id, m]));

  const byFaculty = (data.faculties ?? [])
    .filter((f) => usedFaculties.has(f.id))
    .map((f) => ({
      key: f.id,
      label: f.code,
      title: f.label,
      value: sum(cells, (c) => c.major_id !== null && majorOf.get(c.major_id)?.faculty_id === f.id, metric),
      color: palette.faculty(f.id),
      custom: isSet(colorKey("faculty", f.id)),
    }));

  const byMajor = (shiftId: number | null) =>
    majors.map((m) => ({
      key: m.id,
      label: m.code,
      title: m.label,
      value: sum(cells, (c) => c.major_id === m.id && (shiftId === null || c.shift_id === shiftId), metric),
      color: shiftId === null ? palette.major(m.id) : palette.majorInShift(m.id, shiftId),
      custom: isSet(colorKey("major", m.id, shiftId)),
    }))
    // In student-count mode each bar takes the colour of the range its count falls in.
    .map((bar) => {
      if (mode !== "count") return bar;
      const band = bandFor(bands, bar.value);
      return { ...bar, color: band.color, custom: false, title: `${bar.title}: ${nf.format(bar.value)}${band.label ? ` · ${band.label}` : ""}` };
    });

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">Bar colours</span>
            <Tabs<ChartColorMode>
              variant="segmented"
              label="Bar colours"
              value={mode}
              onChange={chartColorModeStore.set}
              items={[
                { value: "group", label: "Group colours" },
                { value: "count", label: "By student count" },
              ]}
            />
          </div>
          {mode === "count" && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <ul aria-label="Student count ranges" className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                {bands.map((b, i) => (
                  <li key={b.min_students} className="inline-flex items-center gap-2">
                    <span className="size-3 shrink-0 rounded-sm" style={{ background: b.color }} aria-hidden="true" />
                    <span className="font-medium tabular-nums">{bandRange(bands, i)}</span>
                    {b.label && <span className="text-fg-muted">{b.label}</span>}
                  </li>
                ))}
              </ul>
              {canEditColors && (
                <Button variant="ghost" size="sm" leftIcon={PaletteIcon} onClick={onEditColors}>
                  {usingDefaults ? "Set your ranges" : "Edit ranges"}
                </Button>
              )}
            </div>
          )}
        </div>
        {pickMajors && (
          <p className="mt-2 text-xs text-fg-muted">
            <span className="font-medium text-fg">Click any bar to change its colour.</span> Each shift chart has its own colours, so ACC can be one colour in the morning and
            another in the afternoon. To show classes that are combined (for example ACC and BF for an exam), give their bars the same colour with “Same colour as”.
            Changes save automatically.
          </p>
        )}
        {mode === "count" && (
          <p className="mt-2 text-xs text-fg-muted">
            Applies to the major charts: each bar is one major (in one shift, on the shift charts) coloured by its number of students. The faculty chart keeps its group colours.
            {usingDefaults && " These are the starting ranges; an admin can change them in Chart colours."}
            {canEditColors && " To pick a colour per bar, switch to Group colours."}
          </p>
        )}
      </Card>
      <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
      <BarChart
        title={`${label} by faculty`}
        color={palette.faculty(byFaculty[0]?.key ?? null)}
        bars={byFaculty}
        onColorChange={canEditColors ? (bar, c) => onColorChange(colorKey("faculty", Number(bar.key)), c) : undefined}
      />
      <BarChart
        title={`${label} by major`}
        color={palette.major(majors[0]?.id ?? 0)}
        bars={byMajor(null)}
        onColorChange={pickMajors ? (bar, c) => onColorChange(colorKey("major", Number(bar.key)), c) : undefined}
      />
      {data.shifts.map((s) => (
        <BarChart
          key={s.id}
          title={`${label} · ${s.label}`}
          color={palette.shift(s.id)}
          bars={byMajor(s.id)}
          onColorChange={pickMajors ? (bar, c) => onColorChange(colorKey("major", Number(bar.key), s.id), c) : undefined}
        />
      ))}
      </div>
    </div>
  );
}
