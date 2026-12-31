"use client";

import { Fragment, useState } from "react";
import { Female } from "@/components/female";
import { FileSpreadsheet } from "@/components/icons";
import { BAND_COLORS, cellTone, reportTable as t } from "@/components/report-table";
import { Button, Card, EmptyState, ErrorState, FilterPanel, PageContainer, PageHeader, Skeleton, useToast } from "@/components/ui";
import { byYearApi, type ByYear, type ByYearFilters, type MajorFigures, type MajorRow, type Pair, type Section } from "@/features/enrollment-by-year/api";
import { NowTable, ProgressTable, type Step } from "@/features/enrollment-by-year/by-year-view";
import { SegmentedTabs } from "@/features/exams/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";

const nf = new Intl.NumberFormat("en-US");
const yearColor = (y: number) => BAND_COLORS[y % BAND_COLORS.length];
/** Dropped ÷ studying, as on Detail by Major. */
const dropRate = (dropped: number, studying: number) => (studying > 0 ? `${Math.round((dropped / studying) * 1000) / 10}%` : "—");

function Count({ value }: { value: Pair }) {
  if (value[0] === 0) return <span className="text-fg-subtle">–</span>;
  return (
    <>
      <span className="block font-semibold">{nf.format(value[0])}</span>
      <Female n={value[1]} />
    </>
  );
}

const add = (rows: Pair[]): Pair => rows.reduce<Pair>((sum, p) => [sum[0] + p[0], sum[1] + p[1]], [0, 0]);

/** Each major for all campuses together, then campus by campus. */
function MajorTable({ majors, years, splitCampus }: { majors: MajorRow[]; years: number; splitCampus: boolean }) {
  const columns = Array.from({ length: years }, (_, i) => i);
  const rows = majors.filter((m) => m.total[0] + m.dropped[0] > 0);
  if (rows.length === 0) return <EmptyState title="No students match" description="Clear a filter." />;

  const cells = (figures: Omit<MajorFigures, "id" | "label" | "intake">, strong: boolean) => (
    <>
      {columns.map((y) => (
        <td key={y} className={t.td} style={cellTone(yearColor(y), strong ? 11 : 5)}>
          <Count value={figures.years[y]} />
        </td>
      ))}
      <td className={t.td} style={cellTone("#2563eb", strong ? 18 : 10)}>
        <Count value={figures.total} />
      </td>
      <td className={t.td} style={cellTone("#e11d48", strong ? 15 : 8)}>
        <Count value={figures.dropped} />
      </td>
      <td className={t.td}>{dropRate(figures.dropped[0], figures.total[0])}</td>
    </>
  );
  const total = {
    years: columns.map((y) => add(rows.map((m) => m.years[y]))),
    total: add(rows.map((m) => m.total)),
    dropped: add(rows.map((m) => m.dropped)),
  };

  return (
    <div className={t.wrap}>
      <table className={t.table}>
        <thead>
          <tr>
            <th className={t.th}>Major</th>
            {columns.map((y) => (
              <th key={y} className={t.th} style={cellTone(yearColor(y), 16)}>
                Year {y + 1}
              </th>
            ))}
            <th className={t.th} style={cellTone("#2563eb", 20)}>
              Studying
            </th>
            <th className={t.th} style={cellTone("#e11d48", 18)}>
              Dropped
            </th>
            <th className={t.th}>Drop %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <Fragment key={m.id}>
              <tr className={cn(t.tr, splitCampus && "font-bold")}>
                <td className={t.td}>{m.label}</td>
                {cells(m, splitCampus)}
              </tr>
              {splitCampus &&
                m.campuses
                  .filter((c) => c.total[0] + c.dropped[0] > 0)
                  .map((c) => (
                    <tr key={c.id} className={t.tr}>
                      <td className={cn(t.td, "!pl-7 !font-normal text-fg-muted")}>{c.label}</td>
                      {cells(c, false)}
                    </tr>
                  ))}
            </Fragment>
          ))}
          <tr className={t.total}>
            <td className={t.td}>Total</td>
            {cells(total, true)}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** Below this, a percentage only misleads (1 student to 67 reads as +6600%). */
const MIN_FOR_PERCENT = 10;

/** How many registered in each batch: is a major drawing more or fewer students than the batch before? */
function IntakeTable({ section, showOlder }: { section: Section; showOlder: boolean }) {
  const shown = section.batches.filter((b) => showOlder || !b.older);
  // Oldest on the left, so the trend reads forwards. A batch with no student is left out.
  const batches = [...shown].reverse().filter((b) => section.majors.some((m) => m.intake[b.id]));
  const majors = section.majors.filter((m) => batches.some((b) => m.intake[b.id]));
  if (majors.length === 0) return <EmptyState title="No students match" description="Clear a filter." />;
  const of = (m: MajorRow, id: number): Pair => m.intake[id] ?? [0, 0];

  return (
    <div className={t.wrap}>
      <table className={t.table}>
        <thead>
          <tr>
            <th className={t.th}>Major</th>
            {batches.map((b, i) => (
              <th key={b.id} className={t.th} style={cellTone(yearColor(i), 16)}>
                {b.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {majors.map((m) => (
            <tr key={m.id} className={t.tr}>
              <td className={t.td}>{m.label}</td>
              {batches.map((b, i) => {
                const now = of(m, b.id);
                const before = i > 0 ? of(m, batches[i - 1].id)[0] : 0;
                const diff = now[0] - before;
                return (
                  <td key={b.id} className={t.td} style={cellTone(yearColor(i), 5)}>
                    <Count value={now} />
                    {before >= MIN_FOR_PERCENT && diff !== 0 && (
                      <span className={cn("block text-xs font-semibold", diff < 0 ? "text-danger" : "text-success")}>
                        {diff > 0 ? "+" : "−"}
                        {Math.round((Math.abs(diff) / before) * 100)}%
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className={t.total}>
            <td className={t.td}>Total</td>
            {batches.map((b) => (
              <td key={b.id} className={t.td}>
                <Count value={add(majors.map((m) => of(m, b.id)))} />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** For the Dean's Office: a faculty or major by study year and campus, to plan marketing and development. */
export function FacultyReportView() {
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState<ByYearFilters>({});
  const [degree, setDegree] = useState("all");
  const [step, setStep] = useState<Step>("year");
  const [showOlder, setShowOlder] = useState(false);
  const { data, loading, error, refetch } = useRequest((signal) => byYearApi.get(filters, signal), filters);
  const section = data?.sections.find((s) => s.key === degree) ?? data?.sections[0];
  const excel = useAsyncAction(() => byYearApi.export(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });

  return (
    <PageContainer width="full">
      <PageHeader
        title="Faculty Report"
        description="Each major by study year and campus, for the Dean's Office."
        actions={
          can("monthly-report.export") ? (
            <Button leftIcon={FileSpreadsheet} loading={excel.pending} loadingText="Exporting…" disabled={!data} onClick={() => void excel.run()}>
              Excel
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-5">
        <Card>
          <FilterPanel active={Object.values(filters).filter(Boolean).length}>
            <Filters data={data} filters={filters} onChange={setFilters} />
          </FilterPanel>
        </Card>

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data || !section ? (
          <Skeleton className="h-[500px] rounded-xl" />
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            <div className="max-w-full overflow-x-auto">
              <SegmentedTabs items={data.sections.map((s) => ({ id: s.key, label: s.label }))} value={section.key} onChange={setDegree} />
            </div>
            <Summary section={section} />

            <Card flush title="Majors by study year" description={data.options.campus.length > 1 ? "All campuses, then each campus." : undefined}>
              <MajorTable majors={section.majors} years={data.year_levels} splitCampus={!filters.campus_id && data.options.campus.length > 1} />
            </Card>

            <Card flush title="By campus">
              <NowTable data={data} section={section} group="campus" />
            </Card>
            <Card flush title="By shift">
              <NowTable data={data} section={section} group="shift" />
            </Card>

            <Card flush title="New students by batch" description="Everyone registered in the batch, with the change from the batch before.">
              <IntakeTable section={section} showOlder={showOlder} />
              {section.batches.some((b) => b.older) && (
                <div className="p-3">
                  <Button variant="ghost" size="sm" onClick={() => setShowOlder(!showOlder)}>
                    {showOlder ? "Hide older batches" : "Show older batches"}
                  </Button>
                </div>
              )}
            </Card>

            <Card
              flush
              title="How each batch carries on"
              description="Red is fewer than the step before."
              actions={
                <SegmentedTabs<Step>
                  items={[
                    { id: "year", label: "Year" },
                    { id: "semester", label: "Semester" },
                  ]}
                  value={step}
                  onChange={setStep}
                />
              }
            >
              <ProgressTable data={data} section={section} step={step} female={false} showOlder={showOlder} />
            </Card>
          </div>
        )}
      </div>
    </PageContainer>
  );
}

function Filters({ data, filters, onChange }: { data: ByYear | undefined; filters: ByYearFilters; onChange: (f: ByYearFilters) => void }) {
  const majors = (data?.options.major ?? []).filter((m) => !filters.faculty_id || String(m.faculty_id) === filters.faculty_id);
  const options = (items: { id: number; label: string }[] | undefined) => (items ?? []).map((i) => ({ value: String(i.id), label: i.label }));
  const set = (key: keyof ByYearFilters) => (value: string) => onChange({ ...filters, [key]: value || undefined, ...(key === "faculty_id" ? { major_id: undefined } : {}) });

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ChoiceSelect id="fr-faculty" label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={set("faculty_id")} options={options(data?.options.faculty)} />
      <ChoiceSelect id="fr-major" label="Major" emptyLabel="All majors" value={filters.major_id ?? ""} onChange={set("major_id")} options={options(majors)} />
      <ChoiceSelect id="fr-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={options(data?.options.campus)} />
      <ChoiceSelect id="fr-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={options(data?.options.batch)} />
    </div>
  );
}

/** The figures a SWOT starts from. */
function Summary({ section }: { section: Section }) {
  const [studying, female] = section.now.total;
  const dropped = add(section.majors.map((m) => m.dropped));
  const bySize = section.majors.filter((m) => m.total[0] > 0).sort((a, b) => b.total[0] - a.total[0]);
  const largest = bySize[0];
  const smallest = bySize.length > 1 ? bySize[bySize.length - 1] : undefined;
  const cards = [
    { label: "Studying now", value: nf.format(studying), sub: `♀ ${nf.format(female)} (${studying ? Math.round((female / studying) * 100) : 0}%)`, color: "#2563eb" },
    { label: "Dropped", value: nf.format(dropped[0]), sub: `♀ ${nf.format(dropped[1])} · ${dropRate(dropped[0], studying)} of studying`, color: "#e11d48" },
    { label: "Largest major", value: largest ? nf.format(largest.total[0]) : "—", sub: largest?.label ?? "No students", color: "#16a34a" },
    { label: "Smallest major", value: smallest ? nf.format(smallest.total[0]) : "—", sub: smallest?.label ?? "Only one major", color: "#d97706" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map((c) => (
        <div key={c.label} className="rounded-xl border border-border p-4 shadow-xs" style={cellTone(c.color, 10)}>
          <p className="text-xs font-medium text-fg-muted">{c.label}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{c.value}</p>
          <p className="truncate text-xs text-fg-muted" title={c.sub}>
            {c.sub}
          </p>
        </div>
      ))}
    </div>
  );
}
