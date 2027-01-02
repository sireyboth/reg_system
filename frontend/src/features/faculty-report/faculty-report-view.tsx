"use client";

import { Fragment, useState } from "react";
import { Female } from "@/components/female";
import { FileSpreadsheet, Printer } from "@/components/icons";
import { BAND_COLORS, cellTone, headTone, reportTable as t } from "@/components/report-table";
import { Button, ButtonLink, Card, EmptyState, ErrorState, FilterPanel, PageContainer, PageHeader, Skeleton, useToast } from "@/components/ui";
import { byYearApi, type ByYear, type ByYearFilters, type MajorFigures, type MajorRow, type Pair, type Section } from "@/features/enrollment-by-year/api";
import { NowTable, ProgressTable, type Step } from "@/features/enrollment-by-year/tables";
import { SegmentedTabs } from "@/features/exams/ui";
import { facultyColor } from "@/features/monthly-report/chart-colors";
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { MonthCard } from "./month-card";

const nf = new Intl.NumberFormat("en-US");
const yearColor = (y: number) => BAND_COLORS[y % BAND_COLORS.length];
/** Dropped ÷ everyone who started (active + dropped), as on the registrar's sheet. */
const dropRate = (dropped: number, active: number) => (active + dropped > 0 ? `${Math.round((dropped / (active + dropped)) * 1000) / 10}%` : "—");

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

type Faculty = ByYear["options"]["faculty"][number];
type FacultyGroup = { id: number | null; label: string; color: string; majors: MajorRow[] };

/** The majors under their faculty, in the order the server sends them. */
function byFaculty(majors: MajorRow[], faculties: Faculty[]): FacultyGroup[] {
  const groups: FacultyGroup[] = [];
  for (const m of majors) {
    const last = groups.at(-1);
    if (last && last.id === m.faculty_id) {
      last.majors.push(m);
      continue;
    }
    const faculty = faculties.find((f) => f.id === m.faculty_id);
    groups.push({ id: m.faculty_id, label: faculty?.label ?? "No faculty", color: facultyColor(faculty), majors: [m] });
  }
  return groups;
}

/** Long major names wrap onto a second line, so the figures stay on the screen. */
const NAME_CELL = "!whitespace-normal min-w-36 max-w-60";

/** The row that opens a faculty's block, in its colour. */
function FacultyRow({ group, columns }: { group: FacultyGroup; columns: number }) {
  return (
    <tr>
      {/* Across the whole table, so a long faculty name does not widen the major column. */}
      <td colSpan={columns + 1} className="border-b border-border px-3 py-2 text-left text-sm font-bold" style={headTone(group.color)}>
        <span className="sticky left-3">{group.label}</span>
      </td>
    </tr>
  );
}

/** A major's name cell: the faculty's colour down its side. */
const nameTone = (color: string) => ({ ...cellTone(color, 9), boxShadow: `inset 4px 0 0 ${color}` });
const totalsOf = (rows: MajorRow[], years: number[]) => ({
  years: years.map((y) => add(rows.map((m) => m.years[y]))),
  total: add(rows.map((m) => m.total)),
  dropped: add(rows.map((m) => m.dropped)),
});

/** What is listed under each major. */
type Split = "campus" | "shift" | "none";

/** Each major for all together, then campus by campus or shift by shift, under its faculty. */
function MajorTable({ majors, faculties, years, split, byCode, totalsOnly }: { majors: MajorRow[]; faculties: Faculty[]; years: number; split: Split; byCode: boolean; totalsOnly: boolean }) {
  const all = Array.from({ length: years }, (_, i) => i);
  const columns = totalsOnly ? [] : all;
  const rows = majors.filter((m) => m.total[0] + m.dropped[0] > 0);
  if (rows.length === 0) return <EmptyState title="No students match" description="Clear a filter." />;

  const cells = (figures: Omit<MajorFigures, "id" | "label" | "intake">, strong: boolean) => (
    <>
      {columns.map((y) => (
        <td key={y} className={t.td}>
          <Count value={figures.years[y]} />
        </td>
      ))}
      <td className={t.td} style={cellTone("#2563eb", strong ? 12 : 6)}>
        <Count value={figures.total} />
      </td>
      <td className={t.td} style={cellTone("#e11d48", strong ? 10 : 5)}>
        <Count value={figures.dropped} />
      </td>
      <td className={t.td}>{dropRate(figures.dropped[0], figures.total[0])}</td>
    </>
  );
  const total = totalsOf(rows, columns);
  const span = columns.length + 3;

  return (
    <div className={t.wrap}>
      <table className={t.table}>
        <thead>
          <tr>
            <th className={t.th}>Major</th>
            {columns.map((y) => (
              <th key={y} className={t.th}>
                Year {y + 1}
              </th>
            ))}
            <th className={t.th} style={cellTone("#2563eb", 20)}>
              Active
            </th>
            <th className={t.th} style={cellTone("#e11d48", 18)}>
              Dropped
            </th>
            <th className={t.th}>Drop %</th>
          </tr>
        </thead>
        <tbody>
          {byFaculty(rows, faculties).map((group) => (
            <Fragment key={group.id ?? "none"}>
              <FacultyRow group={group} columns={span} />
              {group.majors.map((m) => (
                <Fragment key={m.id}>
                  <tr className={cn(t.tr, split !== "none" && "font-bold")}>
                    <td className={cn(t.td, "!pl-5", !byCode && NAME_CELL)} style={nameTone(group.color)} title={m.label}>
                      {byCode ? m.code : m.label}
                    </td>
                    {cells(m, split !== "none")}
                  </tr>
                  {split !== "none" &&
                    (split === "shift" ? m.shifts : m.campuses)
                      .filter((c) => c.total[0] + c.dropped[0] > 0)
                      .map((c) => (
                        <tr key={c.id} className={t.tr}>
                          <td className={cn(t.td, "!pl-9 !font-normal text-fg-muted")} style={{ boxShadow: `inset 4px 0 0 ${group.color}` }}>
                            {c.label}
                          </td>
                          {cells(c, false)}
                        </tr>
                      ))}
                </Fragment>
              ))}
              <tr className="font-bold">
                <td className={t.td} style={nameTone(group.color)}>
                  Faculty total
                </td>
                {cells(totalsOf(group.majors, columns), true)}
              </tr>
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
function IntakeTable({ section, faculties, showOlder, byCode }: { section: Section; faculties: Faculty[]; showOlder: boolean; byCode: boolean }) {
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
          {byFaculty(majors, faculties).map((group) => (
            <Fragment key={group.id ?? "none"}>
              <FacultyRow group={group} columns={batches.length} />
              {group.majors.map((m) => (
            <tr key={m.id} className={t.tr}>
              <td className={cn(t.td, "!pl-5", !byCode && NAME_CELL)} style={nameTone(group.color)} title={m.label}>
                {byCode ? m.code : m.label}
              </td>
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
            </Fragment>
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

/** The printable pages, with the same filters as the screen. */
function printHref(filters: ByYearFilters, layout?: "detail") {
  const query = new URLSearchParams(Object.entries({ ...filters, layout }).filter((e): e is [string, string] => Boolean(e[1]))).toString();
  return `/monthly-report/faculty/print${query ? `?${query}` : ""}`;
}

/** For the Dean's Office: a faculty or major by study year and campus, to plan marketing and development. */
export function FacultyReportView() {
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState<ByYearFilters>({});
  const [degree, setDegree] = useState("all");
  const [step, setStep] = useState<Step>("year");
  const [showOlder, setShowOlder] = useState(false);
  const [names, setNames] = useState<"name" | "code">("name");
  const [columns, setColumns] = useState<"years" | "totals">("years");
  const [group, setGroup] = useState<"campus" | "shift" | "batch">("campus");
  const [rows, setRows] = useState<Split>("campus");
  const [sex, setSex] = useState<"all" | "female">("all");
  const { data, loading, error, refetch } = useRequest((signal) => byYearApi.get(filters, signal), filters);
  const section = data?.sections.find((s) => s.key === degree) ?? data?.sections[0];
  const excel = useAsyncAction(() => byYearApi.export(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });

  return (
    <PageContainer width="full">
      <PageHeader
        title="Faculty Report"
        titleInTabs
        description="Each major by study year and campus, for the Dean's Office."
        actions={
          <>
            <ButtonLink href={printHref(filters)} variant="outline" leftIcon={Printer}>
              Print report
            </ButtonLink>
            <ButtonLink href={printHref(filters, "detail")} variant="outline" leftIcon={Printer}>
              Dean&apos;s detail
            </ButtonLink>
            {can("monthly-report.export") && (
              <Button leftIcon={FileSpreadsheet} loading={excel.pending} loadingText="Exporting…" disabled={!data} onClick={() => void excel.run()}>
                Excel
              </Button>
            )}
          </>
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
          <div className={cn("flex flex-col gap-5 transition-opacity [&_table]:text-base [&_table_.text-xs]:text-[13px] [&_table_span[class*=leading-tight]]:text-[13px]", loading && "opacity-60")}>
            <div className="max-w-full overflow-x-auto">
              <SegmentedTabs items={data.sections.map((s) => ({ id: s.key, label: s.label }))} value={section.key} onChange={setDegree} />
            </div>
            <Summary section={section} />
            <FacultyCards section={section} faculties={data.options.faculty} selected={filters.faculty_id} onSelect={(id) => setFilters({ ...filters, faculty_id: id, major_id: undefined })} />

            <MonthCard filters={{ ...filters, degree_type_id: section.key === "all" ? undefined : section.key }} options={data.options} />

            <Card flush title="Majors by study year" description={rows === "shift" ? "All shifts, then each shift." : rows === "campus" && data.options.campus.length > 1 ? "All campuses, then each campus." : undefined}>
              <div className="flex flex-wrap gap-2 p-3">
                <SegmentedTabs<"years" | "totals">
                  items={[
                    { id: "years", label: "By year" },
                    { id: "totals", label: "Active & dropped only" },
                  ]}
                  value={columns}
                  onChange={setColumns}
                />
                <SegmentedTabs<"name" | "code">
                  items={[
                    { id: "name", label: "Major name" },
                    { id: "code", label: "Code only" },
                  ]}
                  value={names}
                  onChange={setNames}
                />
                <SegmentedTabs<Split>
                  items={[
                    { id: "campus", label: "By campus" },
                    { id: "shift", label: "By shift" },
                    { id: "none", label: "Major only" },
                  ]}
                  value={rows}
                  onChange={setRows}
                />
              </div>
              <MajorTable majors={section.majors} faculties={data.options.faculty} years={data.year_levels} split={rows === "campus" && (filters.campus_id || data.options.campus.length < 2) ? "none" : rows} byCode={names === "code"} totalsOnly={columns === "totals"} />
            </Card>

            <Card
              flush
              title="Active now"
              actions={
                <SegmentedTabs
                  items={[
                    { id: "campus" as const, label: "Campus" },
                    { id: "shift" as const, label: "Shift" },
                    { id: "batch" as const, label: "Batch" },
                  ]}
                  value={group}
                  onChange={setGroup}
                />
              }
            >
              <NowTable data={data} section={section} group={group} />
            </Card>

            <Card flush title="New students by batch" description="Everyone registered in the batch, with the change from the batch before.">
              <IntakeTable section={section} faculties={data.options.faculty} showOlder={showOlder} byCode={names === "code"} />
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
                <div className="flex flex-wrap gap-2">
                  <SegmentedTabs<Step>
                    items={[
                      { id: "year", label: "Year" },
                      { id: "semester", label: "Semester" },
                    ]}
                    value={step}
                    onChange={setStep}
                  />
                  <SegmentedTabs<"all" | "female">
                    items={[
                      { id: "all", label: "All" },
                      { id: "female", label: "♀ Female" },
                    ]}
                    value={sex}
                    onChange={setSex}
                  />
                </div>
              }
            >
              <ProgressTable data={data} section={section} step={step} female={sex === "female"} showOlder={showOlder} />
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
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <ChoiceSelect id="fr-faculty" label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={set("faculty_id")} options={options(data?.options.faculty)} />
      <ChoiceSelect id="fr-major" label="Major" emptyLabel="All majors" value={filters.major_id ?? ""} onChange={set("major_id")} options={options(majors)} />
      <ChoiceSelect id="fr-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={options(data?.options.campus)} />
      <ChoiceSelect id="fr-shift" label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={set("shift_id")} options={options(data?.options.shift)} />
      <ChoiceSelect id="fr-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={options(data?.options.batch)} />
    </div>
  );
}

/** One card per faculty in its colour; pressing it shows that faculty only. */
function FacultyCards({ section, faculties, selected, onSelect }: { section: Section; faculties: Faculty[]; selected?: string; onSelect: (id: string | undefined) => void }) {
  const groups = byFaculty(section.majors, faculties).filter((g) => g.id !== null);
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {groups.map((g) => {
        const on = selected === String(g.id);
        const studying = add(g.majors.map((m) => m.total));
        const dropped = add(g.majors.map((m) => m.dropped));
        return (
          <button
            key={g.id}
            type="button"
            aria-pressed={on}
            title={on ? "Show every faculty" : `Show ${g.label} only`}
            onClick={() => onSelect(on ? undefined : String(g.id))}
            className={cn("rounded-xl border border-border p-3 text-left shadow-xs", on && "ring-2 ring-primary")}
            style={{ ...cellTone(g.color, 12), borderTop: `4px solid ${g.color}` }}
          >
            <span className="block min-h-8 text-xs font-bold leading-4">{g.label}</span>
            <span className="mt-1 block text-3xl font-bold tabular-nums">{nf.format(studying[0])}</span>
            <span className="block text-sm text-fg-muted">
              ♀ {nf.format(studying[1])} · {nf.format(dropped[0])} dropped
            </span>
          </button>
        );
      })}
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
    { label: "Active now", value: nf.format(studying), sub: `♀ ${nf.format(female)} (${studying ? Math.round((female / studying) * 100) : 0}%)`, color: "#2563eb" },
    { label: "Dropped", value: nf.format(dropped[0]), sub: `♀ ${nf.format(dropped[1])} · ${dropRate(dropped[0], studying)} of all who started`, color: "#e11d48" },
    { label: "Largest major", value: largest ? nf.format(largest.total[0]) : "—", sub: largest?.label ?? "No students", color: "#16a34a" },
    { label: "Smallest major", value: smallest ? nf.format(smallest.total[0]) : "—", sub: smallest?.label ?? "Only one major", color: "#d97706" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map((c) => (
        <div key={c.label} className="rounded-xl border border-border p-4 shadow-xs" style={cellTone(c.color, 10)}>
          <p className="text-xs font-medium text-fg-muted">{c.label}</p>
          <p className="mt-1 text-3xl font-bold tabular-nums">{c.value}</p>
          <p className="truncate text-xs text-fg-muted" title={c.sub}>
            {c.sub}
          </p>
        </div>
      ))}
    </div>
  );
}
