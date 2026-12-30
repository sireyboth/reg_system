"use client";

import { useState } from "react";
import { BookPlus, Icon, Pencil, Plus, RotateCcw, Trash, Upload } from "@/components/icons";
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  PageContainer,
  PageHeader,
  Pagination,
  RowActions,
  SearchInput,
  Select,
  Skeleton,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { useAuth } from "@/providers/auth-provider";
import { SegmentedTabs } from "@/features/exams/ui";
import { useLookups } from "@/features/students/shared";
import { StudentLine, type StudentBrief } from "@/features/students/student-picker";
import { RETAKE_TYPES, RETAKE_YEARS, retakesApi, type RetakeLine, type RetakeStudent, type RetakeType } from "./api";
import { RetakeEditModal, RetakeEntryModal, RetakeImportModal } from "./retake-forms";

const PAGE_SIZE = 20;
const ALL = "all";

export const typeLabel = (type: RetakeType) => RETAKE_TYPES.find((t) => t.id === type)?.en ?? type;

/** Retake = orange, Add = blue, everywhere on these pages. */
export function TypeBadge({ type }: { type: RetakeType }) {
  return (
    <Badge tone={type === "retake" ? "warning" : "info"} dot>
      {typeLabel(type)}
    </Badge>
  );
}

export function RetakesView() {
  const { can } = useAuth();
  const lookups = useLookups();
  const [search, setSearch] = useState("");
  const [type, setType] = useState<RetakeType | "">("");
  const [year, setYear] = useState<number | "">("");
  const [batchId, setBatchId] = useState<number | "">("");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<StudentBrief | null>(null);
  const [importing, setImporting] = useState(false);

  const query = { search, type, year_level: year, with_batch_id: batchId, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => retakesApi.list(query, signal), query);
  const filtered = !!(search || type || year || batchId);

  const batchOptions = [
    { value: ALL, label: "Any batch" },
    ...(lookups.data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en })),
  ];

  const columns: DataTableColumn<RetakeStudent>[] = [
    { key: "student", header: "Student", cardTitle: true, cell: (row) => <StudentLine student={row} /> },
    {
      key: "retake_count",
      header: "Retake",
      align: "center",
      cell: (row) => <CountPill value={row.retake_count} tone="retake" />,
    },
    {
      key: "add_count",
      header: "Add",
      align: "center",
      cell: (row) => <CountPill value={row.add_count} tone="add" />,
    },
  ];

  const resetPage = () => setPage(1);

  return (
    <PageContainer>
      <PageHeader
        eyebrow={<Badge tone="neutral">Not counted in official reports</Badge>}
        title="Retake & Add Subject"
        description="Subjects a student retakes after failing, or adds, by year and semester. Kept apart from the semester statuses."
        actions={
          can("retakes.create") && (
            <>
              <Button variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
                Import Excel
              </Button>
              <Button leftIcon={Plus} onClick={() => setAdding(true)}>
                Add subjects
              </Button>
            </>
          )
        }
      />

      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
          <SearchInput
            className="lg:max-w-xs"
            placeholder="Search ID or name…"
            loading={loading && !!search}
            onSearch={(value) => {
              setSearch(value);
              resetPage();
            }}
          />
          <SegmentedTabs
            items={[{ id: "" as const, label: "All" }, ...RETAKE_TYPES.map((t) => ({ id: t.id, label: t.en }))]}
            value={type}
            onChange={(value) => {
              setType(value);
              resetPage();
            }}
          />
          <div className="grid grid-cols-2 gap-3 lg:ml-auto lg:flex">
            <Select
              aria-label="Year"
              className="lg:w-36"
              options={[{ value: ALL, label: "Any year" }, ...RETAKE_YEARS.map((y) => ({ value: String(y), label: `Year ${y}` }))]}
              value={year === "" ? ALL : String(year)}
              onValueChange={(v) => {
                setYear(v === ALL ? "" : Number(v));
                resetPage();
              }}
            />
            <Select
              aria-label="Studied with batch"
              className="lg:w-40"
              options={batchOptions}
              value={batchId === "" ? ALL : String(batchId)}
              onValueChange={(v) => {
                setBatchId(v === ALL ? "" : Number(v));
                resetPage();
              }}
            />
          </div>
        </div>
        <DataTable
          caption="Students with retake or added subjects"
          rowNumberOffset={data ? (data.meta.current_page - 1) * data.meta.per_page : 0}
          columns={columns}
          rows={data?.data}
          getRowId={(row) => row.id}
          loading={loading}
          error={error}
          onRetry={refetch}
          onRowClick={(row) => setOpened(row)}
          empty={
            <EmptyState
              compact
              icon={RotateCcw}
              title={filtered ? "No matching students" : "No retake or added subjects yet"}
              description={filtered ? "Try another search or filter." : "Use “Add subjects” to record a student's retake or added subjects."}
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

      {adding && (
        <RetakeEntryModal
          student={null}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            refetch();
          }}
        />
      )}

      {importing && <RetakeImportModal onClose={() => setImporting(false)} onImported={refetch} />}

      {opened && <StudentRetakesDrawer student={opened} onClose={() => setOpened(null)} onChanged={refetch} />}
    </PageContainer>
  );
}

function CountPill({ value, tone }: { value: number; tone: RetakeType }) {
  if (!value) return <span className="text-fg-subtle">–</span>;
  return (
    <span
      className={
        tone === "retake"
          ? "inline-flex min-w-8 justify-center rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-warning-soft-fg"
          : "inline-flex min-w-8 justify-center rounded-full bg-info-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-info-soft-fg"
      }
    >
      {value}
    </span>
  );
}

/** Everything one student retakes or adds, grouped by year and semester. */
function StudentRetakesDrawer({ student, onClose, onChanged }: { student: StudentBrief; onClose: () => void; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const lines = useRequest((signal) => retakesApi.forStudent(student.id, signal), student.id);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<RetakeLine | null>(null);
  const [deleting, setDeleting] = useState<RetakeLine | null>(null);

  const changed = () => {
    lines.refetch();
    onChanged();
  };

  const years = RETAKE_YEARS.map((y) => ({ year: y, lines: (lines.data ?? []).filter((l) => l.year_level === y) })).filter((g) => g.lines.length);

  return (
    <Drawer
      open
      onClose={onClose}
      size="lg"
      title={student.name_en}
      description={`${student.student_code}${student.name_kh ? ` · ${student.name_kh}` : ""}`}
      footer={
        can("retakes.create") && (
          <Button leftIcon={Plus} onClick={() => setAdding(true)}>
            Add subjects
          </Button>
        )
      }
    >
      {lines.loading && !lines.data && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      )}
      {!!lines.error && <ErrorState compact error={lines.error} onRetry={lines.refetch} />}
      {lines.data?.length === 0 && <EmptyState compact icon={BookPlus} title="No subjects left" description="Every subject of this student was removed." />}

      <div className="flex flex-col gap-4">
        {years.map(({ year, lines: yearLines }) => (
          <section key={year} className="rounded-xl border border-border">
            <h3 className="border-b border-border bg-surface-muted px-4 py-2.5 text-sm font-semibold">Year {year}</h3>
            {[1, 2].map((semester) => {
              const items = yearLines.filter((l) => l.semester === semester);
              if (!items.length) return null;
              return (
                <div key={semester} className="px-4 py-3 not-last:border-b not-last:border-border">
                  <p className="mb-2 text-xs font-medium tracking-wide text-fg-muted uppercase">Semester {semester}</p>
                  <ul className="flex flex-col gap-2">
                    {items.map((line) => (
                      <li key={line.id} className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {line.subject ? (
                            <p className="font-medium">{line.subject}</p>
                          ) : (
                            // Lines imported from Excel: the subject is only written in the note.
                            <p className="font-medium text-warning-soft-fg">Subject not set yet</p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                            <TypeBadge type={line.type} />
                            {line.with_batch && <span>Studied with {line.with_batch}</span>}
                          </div>
                          {line.note && <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-xs text-fg-muted">{line.note}</p>}
                        </div>
                        <RowActions
                          subject={line.subject ?? `Year ${line.year_level} Semester ${line.semester}`}
                          actions={[
                            { id: "edit", label: "Edit", icon: Pencil, hidden: !can("retakes.update"), onSelect: () => setEditing(line) },
                            { id: "delete", label: "Remove", icon: Trash, danger: true, hidden: !can("retakes.delete"), onSelect: () => setDeleting(line) },
                          ]}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        ))}
      </div>

      {adding && (
        <RetakeEntryModal
          student={student}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            changed();
          }}
        />
      )}
      {editing && (
        <RetakeEditModal
          studentId={student.id}
          line={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Subject updated");
            changed();
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await retakesApi.remove(student.id, deleting.id);
          toast.success("Subject removed", { description: deleting.subject ?? undefined });
          changed();
        }}
        title="Remove this subject?"
        description={
          deleting ? (
            <>
              <Icon icon={RotateCcw} size={14} className="mr-1 inline" />
              {typeLabel(deleting.type)}: {deleting.subject ?? "subject not set"}, Year {deleting.year_level} Semester {deleting.semester}.
            </>
          ) : undefined
        }
        confirmLabel="Remove"
        pendingLabel="Removing…"
        tone="danger"
      />
    </Drawer>
  );
}
