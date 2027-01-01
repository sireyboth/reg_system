"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight, Award, BookOpen, Building, CalendarDays, ChartColumn, Clock, DollarSign, FileSpreadsheet, FileText, GraduationCap,
  Hourglass, Layers, LayoutDashboard, LogIn, LogOut, MapPin, Printer, RotateCcw, Sun, TrendingUp, UserCheck, UserPlus, Users, UserX, Wallet,
} from "@/components/icons";
import { Button, Card, EmptyState, ErrorState, FilterPanel, PageContainer, Skeleton, Tabs, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { Callout, CardHeading, Chip, ExamHero, SegmentedTabs, ToneIcon, campusTone, useExamAccent } from "@/features/exams/ui";
import { LineChart } from "@/features/monthly-report/trend-charts";
import { ChoiceSelect } from "@/features/students/shared";
import { studentReportApi, type DashboardData, type DashboardFilters, type Dimension, type Period } from "./api";
import { Breakup, Delta, Kpi, show, value, type Part, type Sex } from "./dashboard-parts";
import { Breakdown, GroupTable, PeriodTable } from "./dashboard-tables";
import { OfficialSheet } from "./official-sheet";

type View = "overview" | "months" | Dimension | "sheet";

const DIMENSIONS = [
  { id: "campus", label: "Campus", icon: Building, tone: "orange" },
  { id: "batch", label: "Batch", icon: Layers, tone: "purple" },
  { id: "major", label: "Major", icon: BookOpen, tone: "blue" },
  { id: "shift", label: "Shift", icon: Sun, tone: "cyan" },
] as const;

const ACTIVE_PARTS: Part[] = [
  { key: "status_active", label: "Active", icon: UserCheck, tone: "green" },
  { key: "status_unpaid", label: "Unpaid", icon: DollarSign, tone: "orange" },
  { key: "status_re_enrolled", label: "Re-enrolled", icon: RotateCcw, tone: "blue" },
  { key: "status_campus_move_in", label: "Campus move in", icon: LogIn, tone: "cyan" },
  { key: "status_transferred", label: "Transferred in", icon: ArrowRight, tone: "purple" },
];

const NEW_PARTS: Part[] = [
  { key: "new_active", label: "Active", icon: UserCheck, tone: "green" },
  { key: "new_unpaid", label: "Unpaid", icon: DollarSign, tone: "orange" },
  { key: "re_enrolled", label: "Re-enrolled", icon: RotateCcw, tone: "blue" },
  { key: "campus_move_in", label: "Campus move in", icon: LogIn, tone: "cyan" },
  { key: "transferred", label: "Transferred in", icon: ArrowRight, tone: "purple" },
];

const LEFT = [
  { key: "dropout", label: "Dropout", icon: UserX, tone: "rose" },
  { key: "graduated", label: "Graduated", icon: GraduationCap, tone: "indigo" },
  { key: "campus_move_out", label: "Campus move out", icon: LogOut, tone: "orange" },
  { key: "deferred", label: "Deferred", icon: Hourglass, tone: "purple" },
] as const;

const LEFT_PARTS: Part[] = [...LEFT];
const LEFT_RECORD_PARTS: Part[] = LEFT.map((p) => ({ ...p, key: `status_${p.key}` }));

/** The Student Report on screen. The official sheet, Excel and print stay the registrar's own layout. */
export function StudentReportView() {
  useExamAccent();
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState<DashboardFilters>({ period: "month" });
  const [view, setView] = useState<View>("overview");
  const [sex, setSex] = useState<Sex>(0);
  const { data, loading, error, refetch } = useRequest((signal) => studentReportApi.dashboard(filters, signal), filters);
  const month = data?.month ?? undefined;
  const excel = useAsyncAction(() => studentReportApi.export(month), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });
  const set = (patch: Partial<DashboardFilters>) => setFilters((f) => ({ ...f, ...patch }));

  return (
    <PageContainer width="full">
      <ExamHero
        eyebrow={<Chip icon={GraduationCap} tone="indigo">Registrar&apos;s Office</Chip>}
        title="Student Report"
        titleInTabs
        chips={
          data?.month ? (
            <>
              <Chip icon={CalendarDays}>{data.period_label}</Chip>
              <Chip icon={TrendingUp}>{data.previous_label ? `Compared with ${data.previous_label}` : "Nothing earlier to compare with"}</Chip>
              {data.period !== "month" && <Chip icon={Clock}>Saved months: {data.period_months.join(", ")}</Chip>}
            </>
          ) : undefined
        }
        actions={
          <>
            {can("monthly-report.export") && (
              <Button variant="outline" leftIcon={FileSpreadsheet} disabled={!month} loading={excel.pending} loadingText="Exporting…" onClick={() => void excel.run()}>
                Excel
              </Button>
            )}
            <Button leftIcon={Printer} disabled={!month} onClick={() => window.open(`/monthly-report/summary/print?month=${month}`, "_blank", "noopener")}>
              Print / PDF
            </Button>
          </>
        }
      />

      {error && !data ? (
        <Card>
          <ErrorState error={error} onRetry={refetch} />
        </Card>
      ) : !data ? (
        <Skeleton className="h-[700px] rounded-xl" />
      ) : !data.month ? (
        <Card>
          <EmptyState title="No month saved yet" description="Press “Update” on the Monthly Report page first." action={<Link href="/monthly-report" className="underline">Open Monthly Report</Link>} />
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          <Filters data={data} filters={filters} sex={sex} view={view} set={set} onSex={setSex} onClear={() => setFilters((f) => ({ period: f.period, month: f.month }))} />
          <Tabs<View>
            label="Report view"
            value={view}
            onChange={setView}
            listClassName="max-w-full overflow-x-auto"
            items={[
              { value: "overview", label: "Overview", icon: LayoutDashboard },
              { value: "months", label: "By month", icon: CalendarDays },
              ...DIMENSIONS.map((d) => ({ value: d.id, label: `By ${d.label.toLowerCase()}`, icon: d.icon })),
              { value: "sheet", label: "Official sheet", icon: FileText },
            ]}
          />
          {error ? <ErrorState error={error} onRetry={refetch} /> : null}
          <div className={cn("transition-opacity", loading && "opacity-60")} aria-busy={loading}>
            <Body data={data} view={view} sex={sex} onSelect={(name, id) => (set({ [`${name}_id`]: id }), setView("overview"))} />
          </div>
        </div>
      )}
    </PageContainer>
  );
}

function Filters({ data, filters, sex, view, set, onSex, onClear }: { data: DashboardData; filters: DashboardFilters; sex: Sex; view: View; set: (patch: Partial<DashboardFilters>) => void; onSex: (sex: Sex) => void; onClear: () => void }) {
  const filtered = DIMENSIONS.some((d) => filters[`${d.id}_id`] !== undefined);
  // The official sheet is always one whole month: only the month choice applies to it.
  const sheet = view === "sheet";
  return (
    <Card>
      <div className="flex flex-col gap-4">
        {!sheet && data.options.campus.length > 1 && (
          <div className="max-w-full overflow-x-auto">
            <SegmentedTabs
              value={String(filters.campus_id ?? "")}
              onChange={(v) => set({ campus_id: v ? Number(v) : undefined })}
              items={[{ id: "", label: "All campuses" }, ...data.options.campus.map((c) => ({ id: String(c.id), label: c.label }))]}
            />
          </div>
        )}
        {!sheet && (
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedTabs<Period>
              value={filters.period}
              onChange={(period) => set({ period })}
              items={[
                { id: "month", label: "Month" },
                { id: "semester", label: "Semester" },
                { id: "year", label: "Academic year" },
              ]}
            />
            <SegmentedTabs<"0" | "1">
              value={sex === 1 ? "1" : "0"}
              onChange={(v) => onSex(v === "1" ? 1 : 0)}
              items={[
                { id: "0", label: "All students" },
                { id: "1", label: "♀ Female" },
              ]}
            />
            {filtered && (
              <Button variant="ghost" size="sm" onClick={onClear}>
                Clear filters
              </Button>
            )}
          </div>
        )}
        <FilterPanel active={["batch_id", "major_id", "shift_id"].filter((k) => filters[k as keyof DashboardFilters] !== undefined).length}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          <ChoiceSelect
            id="sr-month"
            label="Month"
            emptyLabel="Latest saved month"
            value={filters.month ?? ""}
            onChange={(v) => set({ month: v || undefined })}
            options={data.months.map((m) => ({ value: m.month, label: m.label }))}
          />
          {!sheet &&
            DIMENSIONS.filter((d) => d.id !== "campus").map((d) => (
              <ChoiceSelect
                key={d.id}
                id={`sr-${d.id}`}
                label={d.label}
                emptyLabel={`All ${d.label.toLowerCase()}${d.id === "batch" ? "es" : "s"}`}
                value={String(filters[`${d.id}_id`] ?? "")}
                onChange={(v) => set({ [`${d.id}_id`]: v ? Number(v) : undefined })}
                options={data.options[d.id].map((o) => ({ value: String(o.id), label: o.label }))}
              />
            ))}
        </div>
        </FilterPanel>
      </div>
    </Card>
  );
}

function Body({ data, view, sex, onSelect }: { data: DashboardData; view: View; sex: Sex; onSelect: (name: Dimension, id: number) => void }) {
  if (view === "sheet") return <OfficialSheet month={data.month} />;
  if (view === "overview") return <Overview data={data} sex={sex} onSelect={onSelect} />;
  if (view === "months") return <PeriodTable trend={data.trend} sex={sex} />;
  if (view === "campus") return <Campuses data={data} sex={sex} onSelect={onSelect} />;
  const d = DIMENSIONS.find((x) => x.id === view)!;
  return <Breakdown name={d.label} icon={d.icon} tone={d.tone} groups={data.breakdowns[view]} data={data} sex={sex} onSelect={(id) => onSelect(view, id)} />;
}

function Overview({ data, sex, onSelect }: { data: DashboardData; sex: Sex; onSelect: (name: Dimension, id: number) => void }) {
  const labels = data.trend.map((t) => t.label.replace("Semester ", "S"));
  const line = (key: string, label: string, color: string) => ({ key, label, color, values: data.trend.map((t) => value(t.values, key, sex)) });
  return (
    <div className="flex flex-col gap-5">
      {!data.previous_label && (
        <Callout tone="info" icon={CalendarDays} title="Increase and decrease need something to compare with">
          Changes appear once an earlier {data.period === "year" ? "academic year" : data.period} has a month saved on the Monthly Report page.
        </Callout>
      )}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
        <Kpi icon={Users} tone="indigo" label="Active (incl. unpaid)" hint="Studying" data={data} figure="active" sex={sex} />
        <Kpi icon={Wallet} tone="green" label="Paid" hint="Active, not unpaid" data={data} figure="paid" sex={sex} />
        <Kpi icon={DollarSign} tone="orange" label="Unpaid" hint="Part of Active" data={data} figure="unpaid" sex={sex} inverse />
        <Kpi icon={UserPlus} tone="blue" label="New" hint="Joined in this period" data={data} figure="new_total" sex={sex} />
        <Kpi icon={UserX} tone="rose" label="Drop-out" hint="Left in this period" data={data} figure="left_total" sex={sex} inverse />
      </div>

      <Card flush title={<CardHeading icon={Building} tone="orange">By campus</CardHeading>}>
        <GroupTable first="Campus" groups={data.breakdowns.campus} total={data} sex={sex} onSelect={(id) => onSelect("campus", id)} />
      </Card>

      <div className="grid gap-5 2xl:grid-cols-2">
        <Card title={<CardHeading icon={TrendingUp} tone="green">Active, paid and unpaid</CardHeading>}>
          <LineChart labels={labels} series={[line("active", "Active", "var(--exam-1)"), line("paid", "Paid", "var(--chart-green)"), line("unpaid", "Unpaid", "var(--chart-orange)")]} />
        </Card>
        <Card title={<CardHeading icon={ChartColumn} tone="blue">New against drop-out</CardHeading>}>
          <LineChart labels={labels} series={[line("new_total", "New", "var(--chart-blue)"), line("left_total", "Drop-out", "var(--chart-rose)")]} showPointValues />
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-4">
        <Breakup title="Active is made up of" icon={UserCheck} tone="green" parts={ACTIVE_PARTS} data={data} sex={sex} />
        <Breakup title="New in this period" icon={UserPlus} tone="blue" parts={NEW_PARTS} data={data} sex={sex} />
        <Breakup title="Left in this period" icon={LogOut} tone="rose" parts={LEFT_PARTS} data={data} sex={sex} inverse />
        <Breakup title="Drop-out on the list" icon={Award} tone="purple" parts={LEFT_RECORD_PARTS} data={data} sex={sex} inverse />
      </div>
    </div>
  );
}

/** Each campus on its own: headline figures, then its batches, majors or shifts. */
function Campuses({ data, sex, onSelect }: { data: DashboardData; sex: Sex; onSelect: (name: Dimension, id: number) => void }) {
  const [by, setBy] = useState<"batch" | "major" | "shift">("batch");
  const label = DIMENSIONS.find((d) => d.id === by)!.label;
  return (
    <div className="flex flex-col gap-5">
      <Breakdown name="Campus" icon={Building} tone="orange" groups={data.breakdowns.campus} data={data} sex={sex} onSelect={(id) => onSelect("campus", id)} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Each campus in detail</h2>
        <SegmentedTabs
          value={by}
          onChange={setBy}
          items={[
            { id: "batch", label: "By batch" },
            { id: "major", label: "By major" },
            { id: "shift", label: "By shift" },
          ]}
        />
      </div>
      {data.campuses.map((campus) => (
        <Card
          key={campus.id}
          flush
          title={
            <span className="flex items-center gap-2.5">
              <ToneIcon icon={MapPin} tone={campusTone(campus.id)} size="sm" />
              {campus.label}
            </span>
          }
          actions={
            <span className="flex items-center gap-2 text-sm">
              <span className="font-bold tabular-nums">{show(value(campus.current, "active", sex))}</span>
              <span className="text-fg-muted">active</span>
              <Delta now={value(campus.current, "active", sex)} before={value(campus.previous, "active", sex)} />
            </span>
          }
        >
          <GroupTable first={label} groups={campus[by]} total={campus} sex={sex} />
        </Card>
      ))}
    </div>
  );
}
