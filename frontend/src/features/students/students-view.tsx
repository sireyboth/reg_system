"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, ChevronUp, Download, GraduationCap, IdCard, RefreshCw, UserPlus, X } from "@/components/icons";
import {
  Avatar,
  Button,
  ButtonLink,
  Card,
  DataTable,
  Dropdown,
  EmptyState,
  FilterPanel,
  PageContainer,
  PageHeader,
  Pagination,
  RowActions,
  SearchInput,
  Switch,
  useToast,
  type DataTableColumn,
  type SortState,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { downloadFile, studentsApi, type StudentFilters, type StudentListItem } from "./api";
import { BulkActionBar } from "./bulk-actions";
import { ImportModal } from "./import-modal";
import { StudentQuickView } from "./student-quick-view";
import { ChoiceSelect, codeOptions, lookupLabel, optionName, StatusBadge, toOptions, useLookups } from "./shared";

const PAGE_SIZE = 20;

/** Filters kept behind "More filters" so the list starts higher on the page. */
const MORE_FILTERS = ["degree_type_id", "status", "year_level", "semester", "gender", "intake_id"] as const;

const URL_FILTERS = [
  "search", "faculty_id", "major_id", "batch_id", "campus_id", "shift_id", "degree_type_id", "intake_id",
  "status", "term_status", "gender", "year_level", "semester",
] as const satisfies readonly (keyof StudentFilters)[];

function filtersFromParams(params: { get(key: string): string | null }): StudentFilters {
  const filters: StudentFilters = {};
  for (const key of URL_FILTERS) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  return filters;
}

export function StudentsView() {
  const router = useRouter();
  const toast = useToast();
  const { can } = useAuth();
  const lookups = useLookups();
  const params = useSearchParams();
  // Filters can arrive in the URL, e.g. from a dashboard chart: /students?major_id=3&batch_id=6
  const [filters, setFilters] = useState<StudentFilters>(() => filtersFromParams(params));
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState>(null);
  const [importing, setImporting] = useState(false);
  // The student shown in the side panel. `open` turns false on close but the id stays,
  // so the panel can slide out with its content still in place.
  const [quick, setQuick] = useState<{ id: number; open: boolean } | null>(null);
  // Open from the start when a link arrives with one of the hidden filters set.
  const [moreOpen, setMoreOpen] = useState(() => MORE_FILTERS.some((key) => !!params.get(key)));

  const query = {
    ...filters,
    page,
    per_page: PAGE_SIZE,
    sort: sort?.key,
    direction: sort?.direction,
  };
  const { data, loading, error, refetch } = useRequest((signal) => studentsApi.list(query, signal), query);

  // Ticked rows (ids) for bulk actions. Kept across pages; cleared when the filters change,
  // so the selection never holds students the list no longer shows.
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const canBulk = can("students.update") || can("students.delete") || can("students.export");

  const setFilter = (key: keyof StudentFilters, value: string) => {
    setSelected(new Set());
    setFilters((f) => {
      const next = { ...f, [key]: value || undefined };
      // A major from another faculty would match nothing.
      if (key === "faculty_id") next.major_id = undefined;
      return next;
    });
    setPage(1);
  };

  const activeFilters = Object.entries(filters).filter(([key, v]) => key !== "search" && v).length;
  const showingDeleted = filters.trashed === "1";
  const moreActive = MORE_FILTERS.filter((key) => filters[key]).length;

  const restore = useAsyncAction(async (row: StudentListItem) => {
    await studentsApi.restore(row.id);
    return row;
  }, {
    onSuccess: (row) => {
      toast.success("Student restored", { description: `${row.student_code} · ${row.name_en}` });
      refetch();
    },
    onError: (err) => toast.error("Could not restore", { description: getErrorMessage(err) }),
  });

  const exporting = useAsyncAction(() => downloadFile("/students/export", { ...filters }, "students.xlsx"), {
    onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }),
  });

  const L = lookups.data;
  // Staff limited to one campus have nothing to choose, so they do not see the filter.
  const showCampus = (L?.campuses.length ?? 0) > 1;

  /** Opens the ID Cards page with what is on screen: the search for "individually", the filters for "by academic setup". */
  const idCardUrl = (tab: "individual" | "setup") => {
    const params = new URLSearchParams({ tab });
    if (filters.search) params.set("search", filters.search);
    if (tab === "setup") {
      for (const key of ["campus_id", "faculty_id", "major_id", "batch_id", "shift_id", "year_level", "semester"] as const) {
        if (filters[key]) params.set(key, filters[key]);
      }
    }
    return `/id-cards?${params}`;
  };
  const majors = useMemo(
    () => (L?.majors ?? []).filter((m) => !filters.faculty_id || String(m.faculty_id) === filters.faculty_id),
    [L, filters.faculty_id],
  );

  const columns: DataTableColumn<StudentListItem>[] = [
    {
      key: "student_code",
      header: "ID",
      sortable: true,
      className: "w-24",
      cell: (row) => (
        <span className="inline-flex rounded-md border border-border bg-surface-muted px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-fg-muted">
          {row.student_code}
        </span>
      ),
    },
    {
      key: "name_en",
      header: "Student", cardTitle: true,
      sortable: true,
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={row.name_en} size="md" colorful className="shrink-0" />
          <div className="min-w-0">
            <p className="truncate font-medium transition-colors group-hover/row:text-primary">{row.name_en}</p>
            <p className="truncate text-xs text-fg-muted">
              {row.name_kh} · {row.gender === "F" ? "Female" : "Male"}
              {row.age !== null ? ` · ${row.age} yrs` : ""}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "major",
      header: "Major",
      hideBelow: "md",
      cell: (row) => (
        <div className="min-w-0 max-w-72">
          <p className="truncate">{lookupLabel(row.major)}</p>
          <p className="truncate text-xs text-fg-muted">{lookupLabel(row.faculty)}</p>
        </div>
      ),
    },
    {
      key: "batch",
      header: "Batch",
      hideBelow: "lg",
      cell: (row) => (
        <div>
          <p>{row.batch?.code ?? lookupLabel(row.batch)}</p>
          <p className="text-xs text-fg-muted">{lookupLabel(row.shift)}</p>
        </div>
      ),
    },
    {
      key: "term",
      header: "Semester",
      hideBelow: "sm",
      cell: (row) =>
        row.current_term ? (
          <div>
            <span className="inline-flex rounded-full bg-info-soft px-2 py-0.5 text-xs font-semibold text-info-soft-fg">{row.current_term}</span>
            {row.class_group && <p className="mt-0.5 text-xs text-fg-muted">Group {row.class_group.code ?? row.class_group.name_en}</p>}
          </div>
        ) : (
          <span className="text-xs text-fg-subtle">—</span>
        ),
    },
    {
      key: "status",
      header: "Status",
      // The current semester's status (Active, Unpaid, Dropout...), not the New/Old column.
      cell: (row) => <StatusBadge code={row.current_term_status} label={optionName(L, "term_status", row.current_term_status)} />,
    },
    ...(showingDeleted && can("students.delete")
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (row: StudentListItem) => (
              <RowActions subject={row.name_en} actions={[{ id: "restore", label: "Restore", icon: RefreshCw, onSelect: () => void restore.run(row) }]} />
            ),
          },
        ]
      : []),
  ];

  return (
    // Room under the table so the floating bulk bar never hides the pagination.
    <PageContainer className={selected.size > 0 ? "pb-24" : undefined}>
      <PageHeader
        title="Students"
        description="Every registration: one row per student ID, major and batch."
        actions={
          <div className="flex flex-wrap gap-2">
            {can("students.import") && (
              <Button variant="outline" onClick={() => setImporting(true)}>
                Import Excel
              </Button>
            )}
            {(can("students.export") || can("id-cards.view")) && (
              <Dropdown
                align="end"
                trigger={(props) => (
                  <Button variant="outline" leftIcon={Download} rightIcon={ChevronDown} loading={exporting.pending} loadingText="Exporting…" {...props}>
                    Export
                  </Button>
                )}
                items={[
                  ...(can("students.export")
                    ? [{ id: "excel", label: "Excel file (.xlsx)", icon: Download, description: "Students matching the current filters", onSelect: () => void exporting.run() }]
                    : []),
                  ...(can("id-cards.view")
                    ? [
                        { id: "card-individual", label: "ID card · individually", icon: IdCard, description: "Search one student ID and print their card", onSelect: () => router.push(idCardUrl("individual")) },
                        { id: "card-setup", label: "ID cards · by academic setup", icon: IdCard, description: "Faculty, major, batch, shift, year… (uses the current filters)", onSelect: () => router.push(idCardUrl("setup")) },
                      ]
                    : []),
                ]}
              />
            )}
            {can("students.create") && (
              <ButtonLink href="/students/new" leftIcon={UserPlus}>
                Add student
              </ButtonLink>
            )}
          </div>
        }
      />

      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              className="sm:max-w-sm"
              placeholder="Search ID, name (English or Khmer), phone…"
              loading={loading && !!filters.search}
              onSearch={(value) => setFilter("search", value)}
            />
            <div className="flex items-center gap-3">
              {activeFilters > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={X}
                  onClick={() => {
                    setSelected(new Set());
                    setFilters((f) => ({ search: f.search }));
                    setPage(1);
                  }}
                >
                  Clear {activeFilters} filter{activeFilters > 1 ? "s" : ""}
                </Button>
              )}
              {can("students.delete") && (
                <Switch size="sm" label="Deleted" checked={showingDeleted} onChange={(on) => setFilter("trashed", on ? "1" : "")} />
              )}
            </div>
          </div>

          <FilterPanel active={activeFilters}>
          <div className={`grid grid-cols-2 items-end gap-3 ${showCampus ? "md:grid-cols-4 2xl:grid-cols-7" : "md:grid-cols-3 xl:grid-cols-6"}`}>
            {showCampus && (
              <ChoiceSelect label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={(v) => setFilter("campus_id", v)} options={toOptions(L?.campuses)} />
            )}
            <ChoiceSelect label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={(v) => setFilter("faculty_id", v)} options={toOptions(L?.faculties)} />
            <ChoiceSelect label="Major" emptyLabel="All majors" value={filters.major_id ?? ""} onChange={(v) => setFilter("major_id", v)} options={toOptions(majors)} />
            <ChoiceSelect label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={(v) => setFilter("batch_id", v)} options={(L?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code ?? b.name_en }))} />
            <ChoiceSelect label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={(v) => setFilter("shift_id", v)} options={toOptions(L?.shifts)} />
            {/* Matches the Status column: the current semester's status, not New/Old. */}
            <ChoiceSelect label="Status" emptyLabel="Any status" value={filters.term_status ?? ""} onChange={(v) => setFilter("term_status", v)} options={[{ value: "active_group", label: "ACTIVE (Active, Move In, Re-enrolled, Unpaid)" }, ...codeOptions(L, "term_status")]} />
            <Button
              variant={moreActive > 0 ? "secondary" : "outline"}
              rightIcon={moreOpen ? ChevronUp : ChevronDown}
              aria-expanded={moreOpen}
              aria-controls="student-more-filters"
              onClick={() => setMoreOpen((o) => !o)}
            >
              {moreOpen ? "Fewer filters" : "More filters"}
              {moreActive > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-fg tabular-nums">{moreActive}</span>}
            </Button>
          </div>

          <div id="student-more-filters" hidden={!moreOpen} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <ChoiceSelect label="Degree" emptyLabel="All degrees" value={filters.degree_type_id ?? ""} onChange={(v) => setFilter("degree_type_id", v)} options={toOptions(L?.degree_types)} />
            <ChoiceSelect label="New / Old" emptyLabel="Any" value={filters.status ?? ""} onChange={(v) => setFilter("status", v)} options={codeOptions(L, "student_status")} />
            <ChoiceSelect
              label="Year"
              emptyLabel="Any year"
              value={filters.year_level ?? ""}
              onChange={(v) => setFilter("year_level", v)}
              options={Array.from({ length: L?.max_year_level ?? 5 }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }))}
            />
            <ChoiceSelect
              label="Semester"
              emptyLabel="Any semester"
              value={filters.semester ?? ""}
              onChange={(v) => setFilter("semester", v)}
              options={Array.from({ length: L?.semesters_per_year ?? 2 }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }))}
            />
            <ChoiceSelect
              label="Sex"
              emptyLabel="Any"
              value={filters.gender ?? ""}
              onChange={(v) => setFilter("gender", v)}
              options={(L?.genders ?? []).map((g) => ({ value: g.value, label: g.en }))}
            />
            <ChoiceSelect label="Intake" emptyLabel="All intakes" value={filters.intake_id ?? ""} onChange={(v) => setFilter("intake_id", v)} options={toOptions(L?.intakes)} />
          </div>
          </FilterPanel>
        </div>

        <DataTable
          caption="Students"
          rowNumberOffset={data ? (data.meta.current_page - 1) * data.meta.per_page : 0}
          columns={columns}
          rows={data?.data}
          getRowId={(row) => row.id}
          selection={
            canBulk
              ? {
                  selected,
                  onChange: (update) => setSelected((prev) => update(prev) as Set<number>),
                  rowLabel: (row) => `${row.student_code} ${row.name_en}`,
                }
              : undefined
          }
          loading={loading}
          error={error}
          onRetry={refetch}
          sort={sort}
          onSortChange={(next) => {
            setSort(next);
            setPage(1);
          }}
          onRowClick={showingDeleted ? undefined : (row) => setQuick({ id: row.id, open: true })}
          empty={
            <EmptyState
              compact
              icon={GraduationCap}
              title={filters.search || activeFilters ? "No matching students" : "No students yet"}
              description={filters.search || activeFilters ? "Try other filters." : "Add a student or import your Excel sheet."}
            />
          }
        />
        <div className="border-t border-border px-4 py-3">
          <Pagination
            page={page}
            pageCount={data?.meta.last_page ?? 1}
            total={data?.meta.total}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            disabled={loading}
          />
        </div>
      </Card>

      {selected.size > 0 && (
        <BulkActionBar
          ids={[...selected]}
          deletedView={showingDeleted}
          can={can}
          lookups={L}
          onClear={() => setSelected(new Set())}
          onDone={() => {
            setSelected(new Set());
            refetch();
          }}
        />
      )}

      {quick && (
        <StudentQuickView
          key={quick.id}
          studentId={quick.id}
          open={quick.open}
          lookups={L}
          onClose={() => setQuick((q) => (q ? { ...q, open: false } : q))}
          onSaved={refetch}
        />
      )}

      {importing && (
        <ImportModal
          onClose={() => setImporting(false)}
          onImported={() => {
            refetch();
            lookups.refetch();
          }}
        />
      )}
    </PageContainer>
  );
}
