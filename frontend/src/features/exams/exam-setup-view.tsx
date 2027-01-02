"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  BookOpen,
  ChevronDown,
  CircleCheck,
  CircleExclamationPoint,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Trash,
  TriangleExclamationPoint,
  Upload,
} from "@/components/icons";
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  DataTable,
  Dropdown,
  EmptyState,
  Input,
  Modal,
  PageContainer,
  PageHeader,
  RowActions,
  SearchInput,
  Switch,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useActiveInView } from "@/hooks/use-active-in-view";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { downloadFile } from "@/features/students/api";
import { ChoiceSelect, toOptions, useLookups } from "@/features/students/shared";
import { examsApi, type ExamRoom, type ExamSetupItem, type ExamSetupType, type ExamSubject, type Lecturer, type LecturerImportReport } from "./api";

type FieldDef = { key: string; label: string; type?: "text" | "number"; required?: boolean; hint?: string; wide?: boolean };

type ListDef = {
  type: ExamSetupType;
  label: string;
  singular: string;
  description: string;
  fields: FieldDef[];
};

const LISTS: ListDef[] = [
  {
    type: "lecturers",
    label: "Lecturers",
    singular: "lecturer",
    description: "The lecturer ID is printed on the Roster of Examination Graders.",
    fields: [
      { key: "code", label: "Lecturer ID", required: true },
      { key: "phone", label: "Phone" },
      { key: "name_en", label: "English name", required: true, wide: true },
      { key: "name_kh", label: "Khmer name", wide: true },
    ],
  },
  {
    type: "subjects",
    label: "Subjects",
    singular: "subject",
    description: "Subjects are also added automatically when an exam file is imported.",
    fields: [
      { key: "name_en", label: "Subject name", required: true, wide: true },
      { key: "name_kh", label: "Khmer name", wide: true },
      { key: "code", label: "Code", hint: "Optional." },
    ],
  },
  {
    type: "rooms",
    label: "Rooms",
    singular: "room",
    description: "Each room belongs to one campus and is only offered to that campus's exam periods. Seats are numbered 1 to the seat limit.",
    fields: [
      { key: "code", label: "Room number", required: true },
      { key: "capacity", label: "Seat limit", type: "number", required: true },
      { key: "building", label: "Building", wide: true },
    ],
  },
];

export function ExamSetupView() {
  const { can } = useAuth();
  const toast = useToast();
  const [active, setActive] = useState<ExamSetupType>("lecturers");
  const strip = useActiveInView<HTMLElement>(active);
  const list = LISTS.find((l) => l.type === active) ?? LISTS[0];
  const exporting = useAsyncAction(
    (format: "xlsx" | "csv") =>
      downloadFile("/exam-setup-export", { format, list: format === "csv" ? list.type : undefined }, `exam-setup.${format}`),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );

  return (
    <PageContainer>
      <PageHeader
        title="Exam Setup"
        description="Lecturers, subjects and rooms."
        actions={
          can("exam-setup.export") && (
            <Dropdown
              align="end"
              items={[
                { id: "xlsx", label: "Excel (.xlsx)", icon: FileSpreadsheet, description: "Every list, one sheet each", onSelect: () => void exporting.run("xlsx") },
                { id: "csv", label: "CSV", icon: FileSpreadsheet, description: `${list.label} only`, onSelect: () => void exporting.run("csv") },
              ]}
              trigger={(props) => (
                <Button {...props} variant="outline" leftIcon={Download} rightIcon={ChevronDown} loading={exporting.pending} loadingText="Exporting…">
                  Export
                </Button>
              )}
            />
          )
        }
      />
      <div className="grid gap-5 lg:grid-cols-[180px_minmax(0,1fr)]">
        <nav ref={strip} aria-label="Exam setup lists" className="tab-strip flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {LISTS.map((l) => (
            <button
              key={l.type}
              type="button"
              onClick={() => setActive(l.type)}
              aria-current={l.type === active ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover",
                l.type === active ? "bg-surface-active font-semibold text-fg" : "text-fg-muted",
              )}
            >
              {l.label}
            </button>
          ))}
        </nav>
        <SetupList key={list.type} list={list} />
      </div>
    </PageContainer>
  );
}

function SetupList({ list }: { list: ListDef }) {
  const { can } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ExamSetupItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<ExamSetupItem | null>(null);
  const [importing, setImporting] = useState(false);
  const [campus, setCampus] = useState("");
  const { data, loading, error, refetch } = useRequest((signal) => examsApi.setupList(list.type, signal), list.type);
  const isRooms = list.type === "rooms";
  const lookups = useLookups();
  const campusOptions = toOptions(lookups.data?.campuses);
  // Rooms of several campuses only need a Campus column and filter when the user sees more than one.
  const showCampus = isRooms && campusOptions.length > 1;

  const name = (i: ExamSetupItem) => ("name_en" in i ? i.name_en : `Room ${i.code}`);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let items = data ?? [];
    if (isRooms && campus) {
      items = items.filter((i) => (campus === "none" ? (i as ExamRoom).campus_id === null : String((i as ExamRoom).campus_id) === campus));
    }
    if (!q) return items;
    return items.filter((i) =>
      Object.values(i).some((v) => typeof v === "string" && v.toLowerCase().includes(q)),
    );
  }, [data, search, campus, isRooms]);
  const noCampusCount = isRooms ? (data ?? []).filter((i) => (i as ExamRoom).campus_id === null).length : 0;

  const columns: DataTableColumn<ExamSetupItem>[] = [
    ...(list.type === "lecturers"
      ? [
          { key: "code", header: "Lecturer ID", className: "w-32", cell: (i: ExamSetupItem) => <span className="font-mono text-[13px]">{(i as Lecturer).code}</span> },
          { key: "name", header: "Name", cardTitle: true, cell: (i: ExamSetupItem) => <NameCell en={(i as Lecturer).name_en} kh={(i as Lecturer).name_kh} /> },
          { key: "phone", header: "Phone", hideBelow: "md" as const, cell: (i: ExamSetupItem) => (i as Lecturer).phone ?? <span className="text-fg-subtle">—</span> },
        ]
      : list.type === "subjects"
        ? [
            { key: "name", header: "Subject", cardTitle: true, cell: (i: ExamSetupItem) => <NameCell en={(i as ExamSubject).name_en} kh={(i as ExamSubject).name_kh} /> },
            { key: "code", header: "Code", hideBelow: "md" as const, cell: (i: ExamSetupItem) => (i as ExamSubject).code ?? <span className="text-fg-subtle">—</span> },
          ]
        : [
            { key: "code", header: "Room", cell: (i: ExamSetupItem) => <span className="font-semibold">{(i as ExamRoom).code}</span> },
            ...(showCampus || noCampusCount > 0
              ? [
                  {
                    key: "campus",
                    header: "Campus",
                    cell: (i: ExamSetupItem) => {
                      const c = (i as ExamRoom).campus;
                      return c ? c.name_en : <Badge tone="warning" dot>No campus</Badge>;
                    },
                  },
                ]
              : []),
            { key: "building", header: "Building", hideBelow: "md" as const, cell: (i: ExamSetupItem) => (i as ExamRoom).building ?? <span className="text-fg-subtle">—</span> },
            { key: "capacity", header: "Seat limit", cell: (i: ExamSetupItem) => <span className="tabular-nums">{(i as ExamRoom).capacity}</span> },
          ]),
    {
      key: "is_active",
      header: "Status",
      cell: (i) => (i.is_active ? <Badge tone="success" dot>Active</Badge> : <Badge dot>Not used</Badge>),
    },
    ...(can("exam-setup.update") || can("exam-setup.delete")
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (i: ExamSetupItem) => (
              <RowActions
                subject={name(i)}
                actions={[
                  { id: "edit", label: "Edit", icon: Pencil, hidden: !can("exam-setup.update"), onSelect: () => setEditing(i) },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, hidden: !can("exam-setup.delete"), onSelect: () => setDeleting(i) },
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
      title={list.label}
      description={list.description}
      actions={
        <div className="flex gap-2">
          {list.type === "lecturers" && can("exam-setup.import") && (
            <Button size="sm" variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
              Import
            </Button>
          )}
          {can("exam-setup.create") && (
            <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>
              Add
            </Button>
          )}
        </div>
      }
    >
      {noCampusCount > 0 && (
        <div role="status" className="flex items-start gap-2 border-b border-border bg-warning-soft px-4 py-3 text-sm text-warning-soft-fg">
          <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0" />
          <p>
            {noCampusCount} room{noCampusCount === 1 ? " has" : "s have"} no campus yet and {noCampusCount === 1 ? "is" : "are"} not offered to any
            exam schedule. Edit {noCampusCount === 1 ? "it" : "them"} and choose a campus.
          </p>
        </div>
      )}
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
        <SearchInput className="sm:max-w-xs" placeholder={`Search ${list.label.toLowerCase()}…`} onSearch={setSearch} debounceMs={100} />
        {showCampus && (
          <ChoiceSelect
            aria-label="Filter by campus"
            value={campus}
            onChange={setCampus}
            options={[...campusOptions, ...(noCampusCount > 0 ? [{ value: "none", label: "No campus" }] : [])]}
            emptyLabel="All campuses"
            containerClassName="sm:w-56"
          />
        )}
      </div>
      <DataTable
        caption={list.label}
        columns={columns}
        rows={rows}
        getRowId={(i) => i.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        empty={<EmptyState compact icon={BookOpen} title={search ? "No matches" : `No ${list.label.toLowerCase()} yet`} />}
      />

      {editing && (
        <ItemModal
          list={list}
          item={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Saved");
            refetch();
          }}
        />
      )}
      {importing && <LecturerImportModal onClose={() => setImporting(false)} onImported={refetch} />}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await examsApi.setupDelete(list.type, deleting.id);
            toast.success("Deleted", { description: name(deleting) });
            refetch();
          } catch (err) {
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${deleting ? name(deleting) : ""}?`}
        description="Items used by an exam cannot be deleted. Turn off Active instead so they are no longer offered."
        confirmLabel="Delete"
        tone="danger"
      />
    </Card>
  );
}

function NameCell({ en, kh }: { en: string; kh: string | null }) {
  return (
    <div>
      <p className="font-medium">{en}</p>
      {kh && <p className="text-xs text-fg-muted">{kh}</p>}
    </div>
  );
}

function ItemModal({ list, item, onClose, onSaved }: { list: ListDef; item: ExamSetupItem | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Record<string, string>>(() =>
    Object.fromEntries(list.fields.map((f) => {
      const v = item ? (item as Record<string, unknown>)[f.key] : "";
      return [f.key, v === null || v === undefined ? "" : String(v)];
    })),
  );
  const [active, setActive] = useState(item?.is_active ?? true);
  const isRooms = list.type === "rooms";
  const lookups = useLookups();
  const campusOptions = toOptions(lookups.data?.campuses);
  const [campusPick, setCampusPick] = useState(() => {
    const id = item && "campus_id" in item ? item.campus_id : null;
    return id ? String(id) : "";
  });
  // A user with a single campus does not need to pick: it is chosen for them.
  const campusId = campusPick || (campusOptions.length === 1 ? campusOptions[0].value : "");

  const { run, pending, error } = useAsyncAction(
    () => {
      const payload: Record<string, unknown> = { is_active: active };
      if (isRooms) payload.campus_id = campusId ? Number(campusId) : null;
      for (const f of list.fields) {
        const v = form[f.key].trim();
        payload[f.key] = v === "" ? null : f.type === "number" ? Number(v) : v;
      }
      return examsApi.setupSave(list.type, payload, item?.id);
    },
    { onSuccess: onSaved },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
  const generalError = error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  return (
    <Modal
      open
      title={`${item ? "Edit" : "Add"} ${list.singular}`}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="exam-setup-form" loading={pending} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <form id="exam-setup-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg sm:col-span-2">
            {generalError}
          </p>
        )}
        {isRooms && (
          <ChoiceSelect
            label="Campus"
            required
            value={campusId}
            onChange={setCampusPick}
            options={campusOptions}
            placeholder={lookups.loading ? "Loading…" : "Choose a campus"}
            hint="Only this campus's exam periods can put students in this room."
            error={fieldError("campus_id")}
            disabled={pending}
            containerClassName="sm:col-span-2"
          />
        )}
        {list.fields.map((f) => (
          <Input
            key={f.key}
            label={f.label}
            required={f.required}
            hint={f.hint}
            type={f.type ?? "text"}
            min={f.type === "number" ? 1 : undefined}
            inputMode={f.type === "number" ? "numeric" : undefined}
            value={form[f.key]}
            onChange={(e) => setForm((x) => ({ ...x, [f.key]: e.target.value }))}
            error={fieldError(f.key)}
            containerClassName={f.wide ? "sm:col-span-2" : undefined}
          />
        ))}
        <div className="sm:col-span-2">
          <Switch label="Active" description="Inactive items stay on past exams but are no longer offered." checked={active} onChange={setActive} />
        </div>
      </form>
    </Modal>
  );
}

/** Lecturer list from Excel or CSV. "Check file" previews; "Import" saves. Existing IDs are updated. */
function LecturerImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<LecturerImportReport | null>(null);
  const [result, setResult] = useState<LecturerImportReport | null>(null);

  const asReport = (err: unknown) => {
    if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) {
      return err.data as LecturerImportReport;
    }
    throw err;
  };

  const check = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return examsApi.importLecturers(file, true).catch(asReport);
  }, { onSuccess: setPreview });

  const save = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return examsApi.importLecturers(file, false);
  }, {
    onSuccess: (report) => {
      setResult(report);
      onImported();
      toast.success("Import finished", { description: `${report.created} added, ${report.updated} updated.` });
    },
  });

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const changes = preview ? preview.created + preview.updated : 0;
  const error = check.error ?? save.error;

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      dismissible={!busy}
      title="Import lecturers"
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
              <Button onClick={() => void save.run()} loading={save.pending} loadingText="Importing…" disabled={changes === 0}>
                {changes === 0 ? "Nothing to import" : `Import ${changes} lecturer${changes === 1 ? "" : "s"}`}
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
            <label htmlFor="lecturer-import-file" className="text-[13px] font-semibold">
              File <span className="text-danger">*</span>
            </label>
            <input
              id="lecturer-import-file"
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
              Excel (.xlsx, first sheet) or CSV with the columns <span className="font-medium text-fg">ID</span>,{" "}
              <span className="font-medium text-fg">English Name</span>, <span className="font-medium text-fg">Khmer Name</span>,{" "}
              <span className="font-medium text-fg">Phone</span>. A lecturer ID that already exists is updated.
            </p>
          </div>
        )}
        {report && <ImportReportView report={report} />}
      </div>
    </Modal>
  );
}

function ImportReportView({ report }: { report: LecturerImportReport }) {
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
          [`${verb} updated`, report.updated, "text-info"],
          ["Skipped", report.skipped, "text-warning"],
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
            Skipped rows ({report.problems.length})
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
