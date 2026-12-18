"use client";

import { useMemo, useState, type FormEvent } from "react";
import { BookOpen, CircleCheck, Download, Pencil, Plus, TriangleExclamationPoint, Trash } from "@/components/icons";
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  Input,
  Modal,
  RowActions,
  SearchInput,
  Switch,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { downloadFile, studentsApi, type CurriculumSubject, type Lookups, type SubjectImportReport } from "./api";
import { ChoiceSelect, toOptions } from "./shared";

/** Y1S1 ... Y4S2 */
const SEMESTERS = Array.from({ length: 8 }, (_, i) => `Y${Math.floor(i / 2) + 1}S${(i % 2) + 1}`);
const SEMESTER_OPTIONS = SEMESTERS.map((s) => ({ value: s, label: s }));

/** Academic Setup > Subjects: the curriculum, always listed by display order (never by code). */
export function SubjectsSetup({ lookups, importing, onCloseImport }: { lookups: Lookups | undefined; importing: boolean; onCloseImport: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [majorId, setMajorId] = useState("");
  const [degreeId, setDegreeId] = useState("");
  const [semester, setSemester] = useState("");
  const [editing, setEditing] = useState<CurriculumSubject | "new" | null>(null);
  const [deleting, setDeleting] = useState<CurriculumSubject | null>(null);

  const params = useMemo(() => {
    const p: Record<string, string> = {};
    if (search.trim()) p.search = search.trim();
    if (majorId) p.major_id = majorId;
    if (degreeId) p.degree_type_id = degreeId;
    if (semester) p.semester = semester;
    return p;
  }, [search, majorId, degreeId, semester]);
  const { data, loading, error, refetch } = useRequest((signal) => studentsApi.subjects(params, signal), JSON.stringify(params));

  const canEdit = can("academic-setup.update");
  const columns: DataTableColumn<CurriculumSubject>[] = [
    { key: "semester", header: "Semester", className: "w-24", cell: (s) => <span className="font-medium">{s.semester}</span> },
    { key: "order", header: "Order", className: "w-16", cell: (s) => <span className="tabular-nums text-fg-muted">{s.display_order}</span> },
    { key: "code", header: "Code", className: "w-28", cell: (s) => <span className="font-mono text-[13px]">{s.code}</span> },
    {
      key: "name",
      header: "Subject",
      cell: (s) => (
        <div>
          <p className="font-medium">{s.name_en}</p>
          {s.name_kh && <p className="text-xs text-fg-muted">{s.name_kh}</p>}
        </div>
      ),
    },
    { key: "major", header: "Major", hideBelow: "md", cell: (s) => `${s.major?.code ?? s.major?.name_en ?? ""} · ${s.degree_type?.name_en ?? ""}` },
    { key: "credits", header: "Credits", hideBelow: "sm", cell: (s) => (s.is_special ? <Badge tone="warning">Typed by hand</Badge> : s.credits) },
    {
      key: "batches",
      header: "Batches",
      hideBelow: "lg",
      cell: (s) => (s.from_batch || s.to_batch ? `${s.from_batch?.code ?? "…"} → ${s.to_batch?.code ?? "…"}` : <span className="text-fg-subtle">All</span>),
    },
    { key: "active", header: "Active", cell: (s) => (s.is_active ? <Badge tone="success" dot>Active</Badge> : <Badge dot>Inactive</Badge>) },
    ...(canEdit || can("academic-setup.delete")
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (s: CurriculumSubject) => (
              <RowActions
                subject={s.code}
                actions={[
                  { id: "edit", label: "Edit", icon: Pencil, hidden: !canEdit, onSelect: () => setEditing(s) },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, hidden: !can("academic-setup.delete"), onSelect: () => setDeleting(s) },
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
      title="Subjects"
      description="The curriculum of each major, by semester. Listed by display order."
      actions={
        can("academic-setup.create") && (
          <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>
            Add
          </Button>
        )
      }
    >
      <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-4">
        <SearchInput placeholder="Search code or name…" onSearch={setSearch} debounceMs={250} />
        <ChoiceSelect aria-label="Major" value={majorId} onChange={setMajorId} emptyLabel="All majors" options={toOptions(lookups?.majors)} />
        <ChoiceSelect aria-label="Degree type" value={degreeId} onChange={setDegreeId} emptyLabel="All degrees" options={toOptions(lookups?.degree_types)} />
        <ChoiceSelect aria-label="Semester" value={semester} onChange={setSemester} emptyLabel="All semesters" options={SEMESTER_OPTIONS} />
      </div>
      <DataTable
        caption="Subjects"
        columns={columns}
        rows={data ?? []}
        getRowId={(s) => s.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        empty={<EmptyState compact icon={BookOpen} title={Object.keys(params).length ? "No matches" : "No subjects yet"} description={Object.keys(params).length ? undefined : "Add a subject, or import a list from Excel."} />}
      />

      {editing && (
        <SubjectModal
          subject={editing === "new" ? null : editing}
          lookups={lookups}
          defaults={{ major_id: majorId, degree_type_id: degreeId, semester }}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Saved");
            refetch();
          }}
        />
      )}
      {importing && <SubjectImportModal onClose={onCloseImport} onImported={refetch} />}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await studentsApi.deleteSubject(deleting.id);
            toast.success("Deleted", { description: deleting.code });
            refetch();
          } catch (err) {
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${deleting?.code ?? ""}?`}
        description="A subject that students already have results for cannot be deleted; mark it inactive instead."
        confirmLabel="Delete"
        tone="danger"
      />
    </Card>
  );
}

function SubjectModal({
  subject,
  lookups,
  defaults,
  onClose,
  onSaved,
}: {
  subject: CurriculumSubject | null;
  lookups: Lookups | undefined;
  defaults: { major_id: string; degree_type_id: string; semester: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    code: subject?.code ?? "",
    name_en: subject?.name_en ?? "",
    name_kh: subject?.name_kh ?? "",
    major_id: String(subject?.major_id ?? defaults.major_id),
    degree_type_id: String(subject?.degree_type_id ?? defaults.degree_type_id),
    semester: subject?.semester ?? defaults.semester,
    display_order: subject ? String(subject.display_order) : "",
    credits: String(subject?.credits ?? 3),
    from_batch_id: String(subject?.from_batch_id ?? ""),
    to_batch_id: String(subject?.to_batch_id ?? ""),
  });
  const [special, setSpecial] = useState(subject?.is_special ?? false);
  const [active, setActive] = useState(subject?.is_active ?? true);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { run, pending, error } = useAsyncAction(
    () => {
      const payload: Record<string, unknown> = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() === "" ? null : v.trim()]));
      payload.is_special = special;
      payload.is_active = active;
      return studentsApi.saveSubject(payload, subject?.id);
    },
    { onSuccess: onSaved },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
  const generalError = error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;
  const batches = toOptions(lookups?.batches);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  return (
    <Modal
      open
      size="lg"
      title={subject ? `Edit ${subject.code}` : "Add subject"}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="subject-form" loading={pending} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <form id="subject-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg sm:col-span-2">
            {generalError}
          </p>
        )}
        <Input label="Code" required value={form.code} onChange={(e) => set("code")(e.target.value)} error={fieldError("code")} />
        <ChoiceSelect label="Semester" required value={form.semester} onChange={set("semester")} options={SEMESTER_OPTIONS} error={fieldError("semester")} />
        <Input label="English name" required containerClassName="sm:col-span-2" value={form.name_en} onChange={(e) => set("name_en")(e.target.value)} error={fieldError("name_en")} />
        <Input label="Khmer name" containerClassName="sm:col-span-2" value={form.name_kh} onChange={(e) => set("name_kh")(e.target.value)} error={fieldError("name_kh")} />
        <ChoiceSelect label="Major" required value={form.major_id} onChange={set("major_id")} options={toOptions(lookups?.majors)} error={fieldError("major_id")} />
        <ChoiceSelect label="Degree type" required value={form.degree_type_id} onChange={set("degree_type_id")} options={toOptions(lookups?.degree_types)} error={fieldError("degree_type_id")} />
        <Input label="Display order" type="number" min={0} hint="Blank = last in the semester." value={form.display_order} onChange={(e) => set("display_order")(e.target.value)} error={fieldError("display_order")} />
        <Input
          label="Credits"
          type="number"
          min={0}
          step="0.5"
          disabled={special}
          hint={special ? "Typed for each student on the Scores tab." : undefined}
          value={form.credits}
          onChange={(e) => set("credits")(e.target.value)}
          error={fieldError("credits")}
        />
        <ChoiceSelect label="From batch" emptyLabel="— Any —" value={form.from_batch_id} onChange={set("from_batch_id")} options={batches} error={fieldError("from_batch_id")} />
        <ChoiceSelect label="To batch" emptyLabel="— Any —" value={form.to_batch_id} onChange={set("to_batch_id")} options={batches} error={fieldError("to_batch_id")} />
        <div className="flex flex-col gap-1">
          <Switch label="Special subject" description="Internship, thesis, report or practicum (Y4 only)." checked={special} onChange={setSpecial} />
          {fieldError("is_special") && <p className="text-xs text-danger">{fieldError("is_special")}</p>}
        </div>
        <Switch label="Active" description="Inactive subjects are no longer offered for scores." checked={active} onChange={setActive} />
      </form>
    </Modal>
  );
}

function SubjectImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SubjectImportReport | null>(null);
  const [result, setResult] = useState<SubjectImportReport | null>(null);

  const check = useAsyncAction(
    async () => {
      if (!file) throw new Error("Choose a file first.");
      try {
        return await studentsApi.importSubjects(file, true);
      } catch (err) {
        // A file that cannot be imported comes back as a report with `fatal` set.
        if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) return err.data as SubjectImportReport;
        throw err;
      }
    },
    { onSuccess: setPreview },
  );
  const save = useAsyncAction(
    async () => {
      if (!file) throw new Error("Choose a file first.");
      return studentsApi.importSubjects(file, false);
    },
    {
      onSuccess: (report) => {
        setResult(report);
        onImported();
        toast.success("Import finished", { description: `${report.created} added, ${report.updated} updated.` });
      },
    },
  );
  const template = useAsyncAction(() => downloadFile("/curriculum-subjects/template", {}, "subjects-template.csv"));

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const changes = preview ? preview.created + preview.updated : 0;
  const error = check.error ?? save.error ?? template.error;

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!busy}
      title="Import subjects"
      description="Add or update subjects from Excel or CSV. Nothing is saved until you confirm."
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            {preview && !preview.fatal ? (
              <Button onClick={() => void save.run()} loading={save.pending} loadingText="Importing…" disabled={changes === 0}>
                {changes === 0 ? "Nothing to import" : `Import ${changes} row${changes === 1 ? "" : "s"}`}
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
      <div className="flex flex-col gap-4">
        {!!error && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {getErrorMessage(error)}
          </p>
        )}
        {!result && (
          <div className="flex flex-col gap-2">
            <label htmlFor="subject-import-file" className="text-[13px] font-semibold">
              File (.xlsx or .csv) <span className="text-danger">*</span>
            </label>
            <input
              id="subject-import-file"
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
              Columns: Code, English name, Khmer name, Major, Degree, Semester (Y1S1…Y4S2), Order, Credits, Special, From batch, To batch, Active. Major, degree and batches are
              matched by code or English name. A row whose code, major, degree and first batch already exist updates that subject.
            </p>
            <p className="text-xs">
              <button type="button" className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => void template.run()}>
                <Download className="size-3.5" /> Download template
              </button>
            </p>
          </div>
        )}
        {report &&
          (report.fatal ? (
            <p className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">{report.fatal}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="rounded-lg bg-info-soft px-4 py-2.5 text-sm font-medium text-info-soft-fg">
                {report.dry_run ? "Preview: nothing has been saved yet. " : "Import finished. "}
                {report.created} {report.dry_run ? "will be added" : "added"}, {report.updated} {report.dry_run ? "will be updated" : "updated"}, {report.skipped} skipped.
              </p>
              {report.problems.length > 0 ? (
                <div className="max-h-64 overflow-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-surface-muted text-left text-xs text-fg-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">
                          <TriangleExclamationPoint className="mr-1 inline size-4 text-warning" />
                          Problem
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.problems.map((p, i) => (
                        <tr key={i} className="border-t border-border align-top">
                          <td className="px-3 py-2 tabular-nums">{p.row}</td>
                          <td className="px-3 py-2">{p.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-success">
                  <CircleCheck className="size-4" /> Every row is valid.
                </p>
              )}
            </div>
          ))}
      </div>
    </Modal>
  );
}
