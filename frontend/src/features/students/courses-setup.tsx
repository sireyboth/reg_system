"use client";

import { useMemo, useState, type FormEvent } from "react";
import { BookOpen, CircleCheck, CircleExclamationPoint, Pencil, Plus, Trash, TriangleExclamationPoint, Upload } from "@/components/icons";
import { Badge, Button, Card, ConfirmationDialog, DataTable, EmptyState, Input, Modal, Pagination, RowActions, SearchInput, Switch, useToast, type DataTableColumn, type SortState } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { studentsApi, type Course, type CourseImportReport } from "./api";

const PAGE_SIZE = 25;

/**
 * Academic Setup > Courses: the catalogue behind the score page's autocomplete. Courses typed while saving scores are
 * added here by themselves (Source = "Score input"); a title is only ever changed from this page.
 */
export function CoursesSetup() {
  const { can } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [autoOnly, setAutoOnly] = useState(false);
  const [sort, setSort] = useState<SortState>({ key: "code", direction: "asc" });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Course | "new" | null>(null);
  const [deleting, setDeleting] = useState<Course | null>(null);
  const [importing, setImporting] = useState(false);

  const params = useMemo(() => {
    const p: Record<string, string> = { page: String(page), per_page: String(PAGE_SIZE), sort: sort?.direction === "desc" ? "-code" : "code" };
    if (search.trim()) p.search = search.trim();
    if (autoOnly) p.auto_added = "1";
    return p;
  }, [search, autoOnly, sort, page]);
  const { data, loading, error, refetch } = useRequest((signal) => studentsApi.courses(params, signal), JSON.stringify(params));
  const filtered = !!search.trim() || autoOnly;

  const canEdit = can("academic-setup.update");
  const columns: DataTableColumn<Course>[] = [
    { key: "code", header: "Code", sortable: true, className: "w-32", cell: (c) => <span className="font-mono text-[13px] font-medium">{c.code}</span> },
    {
      key: "title",
      header: "Course title",
      cell: (c) => (
        <div>
          <p>{c.title}</p>
          {c.title_kh && <p className="text-xs text-fg-muted">{c.title_kh}</p>}
        </div>
      ),
    },
    { key: "credits", header: "Credits", align: "right", className: "w-24", cell: (c) => <span className="tabular-nums">{c.credits}</span> },
    { key: "source", header: "Source", hideBelow: "sm", cell: (c) => (c.source === "score_input" ? <Badge tone="info">Score input</Badge> : <Badge>Manual</Badge>) },
    { key: "created_by", header: "Created by", hideBelow: "md", cell: (c) => c.created_by ?? <span className="text-fg-subtle">—</span> },
    { key: "created_at", header: "Created at", hideBelow: "lg", cell: (c) => (c.created_at ? new Date(c.created_at).toLocaleDateString() : "") },
    ...(canEdit || can("academic-setup.delete")
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (c: Course) => (
              <RowActions
                subject={c.code}
                actions={[
                  { id: "edit", label: "Edit", icon: Pencil, hidden: !canEdit, onSelect: () => setEditing(c) },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, hidden: !can("academic-setup.delete"), onSelect: () => setDeleting(c) },
                ]}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <Card
      flush
      title="Courses"
      description="Code, title and credits offered while typing scores. New codes saved with scores are added here."
      actions={
        can("academic-setup.create") && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
              Import
            </Button>
            <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>
              Add
            </Button>
          </div>
        )
      }
    >
      <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <SearchInput placeholder="Search code or title…" onSearch={(v) => { setSearch(v); setPage(1); }} debounceMs={250} />
        <Switch label="Auto-added from score input" checked={autoOnly} onChange={(v) => { setAutoOnly(v); setPage(1); }} />
      </div>
      <DataTable
        caption="Courses"
        columns={columns}
        rows={data?.data}
        getRowId={(c) => c.id}
        sort={sort}
        onSortChange={(s) => { setSort(s); setPage(1); }}
        loading={loading}
        error={error}
        onRetry={refetch}
        empty={<EmptyState compact icon={BookOpen} title={filtered ? "No matches" : "No courses yet"} description={filtered ? undefined : "Add a course, or save scores: new codes are added automatically."} />}
      />
      <div className="border-t border-border px-4 py-3">
        <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
      </div>

      {editing && (
        <CourseModal
          course={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Saved");
            refetch();
          }}
        />
      )}
      {importing && (
        <CourseImportModal
          onClose={() => setImporting(false)}
          onImported={() => {
            setPage(1);
            refetch();
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await studentsApi.deleteCourse(deleting.id);
            toast.success("Deleted", { description: deleting.code });
            refetch();
          } catch (err) {
            // e.g. "This course is used by 3 saved scores and cannot be deleted."
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${deleting?.code ?? ""}?`}
        description="A course that saved scores use cannot be deleted."
        confirmLabel="Delete"
        tone="danger"
      />
    </Card>
  );
}

/** Also used by Foundation courses, which needs the saved course to add it to a list. */
export function CourseModal({ course, onClose, onSaved }: { course: Pick<Course, "id" | "code" | "title" | "title_kh" | "credits"> | null; onClose: () => void; onSaved: (saved: Course) => void }) {
  const [form, setForm] = useState({ code: course?.code ?? "", title: course?.title ?? "", title_kh: course?.title_kh ?? "", credits: String(course?.credits ?? 3) });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { run, pending, error } = useAsyncAction(() => studentsApi.saveCourse({ code: form.code, title: form.title, title_kh: form.title_kh, credits: form.credits.trim() === "" ? null : form.credits }, course?.id), { onSuccess: (res) => onSaved((res as { data: Course }).data) });
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
  const generalError = error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  return (
    <Modal
      open
      title={course ? `Edit ${course.code}` : "Add course"}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="course-form" loading={pending} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <form id="course-form" onSubmit={submit} noValidate className="grid gap-4">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {generalError}
          </p>
        )}
        <Input label="Code" required value={form.code} onChange={(e) => set("code")(e.target.value)} hint="Saved without spaces, in capitals (ENG 102 → ENG102)." error={fieldError("code")} />
        <Input label="Course title" required value={form.title} onChange={(e) => set("title")(e.target.value)} error={fieldError("title")} />
        <Input label="Khmer title" lang="km" value={form.title_kh} onChange={(e) => set("title_kh")(e.target.value)} hint="Needed on the Foundation Certificate." error={fieldError("title_kh")} />
        <Input label="Credits" required type="number" min={0.5} step="0.5" value={form.credits} onChange={(e) => set("credits")(e.target.value)} error={fieldError("credits")} />
      </form>
    </Modal>
  );
}

/** Courses from Excel or CSV. "Check file" previews; "Import" saves. Codes already in the catalogue are skipped, never updated. */
function CourseImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CourseImportReport | null>(null);
  const [result, setResult] = useState<CourseImportReport | null>(null);

  const check = useAsyncAction(
    async () => {
      if (!file) throw new Error("Choose a file first.");
      try {
        return await studentsApi.importCourses(file, true);
      } catch (err) {
        // A file the server can't use comes back as a 422 report with `fatal` set.
        if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) {
          return err.data as CourseImportReport;
        }
        throw err;
      }
    },
    { onSuccess: setPreview },
  );

  const save = useAsyncAction(
    async () => {
      if (!file) throw new Error("Choose a file first.");
      return studentsApi.importCourses(file, false);
    },
    {
      onSuccess: (report) => {
        setResult(report);
        onImported();
        toast.success("Import finished", { description: `${report.created} added, ${report.existing} already existed.` });
      },
    },
  );

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const error = check.error ?? save.error;
  const willAdd = preview?.created ?? 0;

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      dismissible={!busy}
      title="Import courses"
      description="Nothing is saved until you click Import."
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            {preview && !preview.fatal ? (
              <Button onClick={() => void save.run()} loading={save.pending} loadingText="Importing…" disabled={willAdd === 0}>
                {willAdd === 0 ? "Nothing to import" : `Import ${willAdd} course${willAdd === 1 ? "" : "s"}`}
              </Button>
            ) : (
              <Button onClick={() => void check.run()} loading={check.pending} loadingText="Checking…" disabled={!file}>
                Check file
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {!!error && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {getErrorMessage(error)}
          </p>
        )}
        {!result && (
          <div className="flex flex-col gap-2">
            <label htmlFor="course-import-file" className="text-[13px] font-semibold">
              File <span className="text-danger">*</span>
            </label>
            <input
              id="course-import-file"
              type="file"
              accept=".xlsx,.csv"
              disabled={busy}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPreview(null);
              }}
              className="block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
            />
            <p className="text-xs text-fg-muted">
              Excel (.xlsx, first sheet) or CSV with the columns <span className="font-medium text-fg">Code</span>,{" "}
              <span className="font-medium text-fg">Title</span>, <span className="font-medium text-fg">Khmer title</span> (optional) and <span className="font-medium text-fg">Credits</span> (optional, blank = 3).
              A code that already exists is skipped: its title and credits are not changed.
            </p>
          </div>
        )}
        {report && <CourseImportReportView report={report} />}
      </div>
    </Modal>
  );
}

function CourseImportReportView({ report }: { report: CourseImportReport }) {
  if (report.fatal) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">
        <CircleExclamationPoint className="mt-0.5 size-5 shrink-0" />
        <p>{report.fatal}</p>
      </div>
    );
  }
  const verb = report.dry_run ? "Will be" : "Were";
  return (
    <div className="flex flex-col gap-4">
      <div className={cn("rounded-lg px-4 py-2.5 text-sm font-medium", report.dry_run ? "bg-info-soft text-info-soft-fg" : "bg-success-soft text-success-soft-fg")}>
        {report.dry_run ? "Preview: nothing has been saved yet." : "Import finished."}
      </div>
      <dl className="grid grid-cols-3 gap-3 text-sm">
        {[
          [`${verb} added`, report.created, "text-success"],
          ["Already exist (unchanged)", report.existing, "text-info"],
          ["Rejected", report.skipped, "text-warning"],
        ].map(([label, value, color]) => (
          <div key={label as string} className="rounded-lg border border-border p-3">
            <dt className="text-xs text-fg-muted">{label}</dt>
            <dd className={cn("text-xl font-semibold tabular-nums", (value as number) > 0 && (color as string))}>{value}</dd>
          </div>
        ))}
      </dl>
      {report.problems.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <TriangleExclamationPoint className="size-4 text-warning" />
            Rejected rows ({report.problems.length})
          </h3>
          <ul className="max-h-60 overflow-auto rounded-lg border border-border text-sm">
            {report.problems.map((p, i) => (
              <li key={i} className="flex gap-3 border-t border-border px-3 py-2 first:border-t-0">
                <span className="w-16 shrink-0 tabular-nums text-fg-muted">Row {p.row}</span>
                <span>{p.message}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="flex items-center gap-2 text-sm text-success">
          <CircleCheck className="size-4" /> Every row is valid.
        </p>
      )}
    </div>
  );
}
