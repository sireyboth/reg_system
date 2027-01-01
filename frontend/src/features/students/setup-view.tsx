"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ChevronDown, Download, FileSpreadsheet, Pencil, Plus, Settings, Trash, Upload } from "@/components/icons";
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
import { downloadFile, studentsApi, type Lookups, type SetupItem } from "./api";
import { SetupImportModal } from "./setup-import-modal";
import { CoursesSetup } from "./courses-setup";
import { FoundationCoursesSetup } from "./foundation-courses-setup";
import { ChoiceSelect, formatDate, toOptions, useLookups } from "./shared";

type FieldKind = "number" | "date" | "bool" | "faculty" | "major" | "year" | "place_kind";
type ExtraField = { key: string; label: string; kind: FieldKind; required?: boolean };
type ListDef = {
  id: string;
  /** /api/setup/{type} */
  type: string;
  label: string;
  description: string;
  optionType?: string;
  extra?: ExtraField[];
};

const LISTS: ListDef[] = [
  { id: "faculties", type: "faculties", label: "Faculties", description: "Faculties group majors." },
  {
    id: "majors",
    type: "majors",
    label: "Majors / skills",
    description: "Each major belongs to one faculty.",
    extra: [{ key: "faculty_id", label: "Faculty", kind: "faculty", required: true }],
  },
  { id: "batches", type: "batches", label: "Batches", description: "B19, B24…", extra: [{ key: "start_year", label: "Start year", kind: "number" }] },
  { id: "intakes", type: "intakes", label: "Intakes", description: "Intake 1, Intake 2…", extra: [{ key: "start_date", label: "Start date", kind: "date" }] },
  {
    id: "academic-years",
    type: "academic-years",
    label: "Academic years",
    description: "Only one can be the current year.",
    extra: [
      { key: "start_year", label: "Start year", kind: "number" },
      { key: "end_year", label: "End year", kind: "number" },
      { key: "is_current", label: "Current year", kind: "bool" },
    ],
  },
  {
    id: "class-groups",
    type: "class-groups",
    label: "Groups",
    description: "Class groups (A, B…).",
    extra: [
      { key: "major_id", label: "Major", kind: "major" },
      { key: "year_level", label: "Year", kind: "year" },
    ],
  },
  { id: "courses", type: "courses", label: "Courses", description: "Code, title and credits offered on the score page." },
  { id: "foundation-courses", type: "foundation-courses", label: "Foundation courses", description: "Foundation Certificate courses, per batch and major." },
  { id: "degree-types", type: "degree-types", label: "Degree types", description: "Associate, Bachelor…", extra: [{ key: "duration_years", label: "Years", kind: "number" }] },
  {
    id: "provinces",
    type: "provinces",
    label: "Provinces",
    description: "Place of birth and current address on certificates. Enter the bare Khmer name: ខេត្ត / រាជធានី and “Province” are added when printed.",
    extra: [{ key: "kind", label: "Kind", kind: "place_kind", required: true }],
  },
  { id: "shifts", type: "shifts", label: "Shifts", description: "Morning, Afternoon, Evening, Weekend." },
  { id: "campuses", type: "campuses", label: "Campuses", description: "Toul Kork…" },
  { id: "student_status", type: "options", optionType: "student_status", label: "Status", description: "Student status (New, Old…). Stored by code." },
  { id: "term_status", type: "options", optionType: "term_status", label: "Semester status", description: "Active, Retake Subject, Dropout… (Y1S1 … Y5S2)." },
  { id: "absent", type: "options", optionType: "absent", label: "Absent", description: "Values of the Absent column." },
  { id: "paid_from_acc", type: "options", optionType: "paid_from_acc", label: "PAID From ACC", description: "Payment plan: Semester, Yearly…" },
  { id: "letter_type", type: "options", optionType: "letter_type", label: "Letter types", description: "Types of outgoing letter (Transcript, Copy…). Stored by code; the code \"copy\" marks a copy." },
  { id: "account_approval", type: "options", optionType: "account_approval", label: "Account Approved", description: "Accounting's decision on Dropout / Deferral / Move / Out / Graduate." },
];

type ExportFormat = "xlsx" | "csv" | "json";

export function SetupView() {
  const { can } = useAuth();
  const [active, setActive] = useState(LISTS[0].id);
  const strip = useActiveInView<HTMLElement>(active);
  const [importing, setImporting] = useState(false);
  const [version, setVersion] = useState(0);
  const list = LISTS.find((l) => l.id === active) ?? LISTS[0];
  // The course pages have their Import button on their own card, so no second one up here.
  const ownImport = list.id === "courses" || list.id === "foundation-courses";
  const lookups = useLookups();
  const toast = useToast();
  const exporting = useAsyncAction(
    (format: ExportFormat) =>
      downloadFile("/setup-export", { format, list: format === "csv" ? list.id : undefined }, `academic-setup.${format}`),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );

  return (
    <PageContainer>
      <PageHeader
        title="Academic Setup"
        description="Choices used in forms and Excel import."
        actions={
          <>
            {can("academic-setup.create") && !ownImport && (
              <Button variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
                Import
              </Button>
            )}
            <Dropdown
              align="end"
              items={[
                { id: "xlsx", label: "Excel (.xlsx)", icon: FileSpreadsheet, description: "Every list, one sheet each", onSelect: () => void exporting.run("xlsx") },
                { id: "csv", label: "CSV", icon: FileSpreadsheet, description: `${list.label} only`, onSelect: () => void exporting.run("csv") },
                { id: "json", label: "JSON", icon: Download, description: "Every list, for another system", onSelect: () => void exporting.run("json") },
              ]}
              trigger={(props) => (
                <Button {...props} variant="outline" leftIcon={Download} rightIcon={ChevronDown} loading={exporting.pending} loadingText="Exporting…">
                  Export
                </Button>
              )}
            />
          </>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[180px_minmax(0,1fr)]">
        <nav ref={strip} aria-label="Setup lists" className="tab-strip flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {LISTS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setActive(l.id)}
              aria-current={l.id === active ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover",
                l.id === active ? "bg-surface-active font-semibold text-fg" : "text-fg-muted",
              )}
            >
              {l.label}
            </button>
          ))}
        </nav>
        {list.id === "courses" ? (
          <CoursesSetup />
        ) : list.id === "foundation-courses" ? (
          <FoundationCoursesSetup />
        ) : (
          <SetupList key={`${list.id}-${version}`} list={list} lookups={lookups.data} onChanged={lookups.refetch} />
        )}
      </div>

      {importing && !ownImport && (
        <SetupImportModal
          list={{ id: list.id, label: list.label }}
          onClose={() => setImporting(false)}
          onImported={() => {
            setVersion((v) => v + 1);
            lookups.refetch();
          }}
        />
      )}
    </PageContainer>
  );
}

function SetupList({ list, lookups, onChanged }: { list: ListDef; lookups: Lookups | undefined; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<SetupItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<SetupItem | null>(null);
  const { data, loading, error, refetch } = useRequest((signal) => studentsApi.setupList(list.type, signal), list.type);

  const rows = useMemo(() => {
    const all = (data ?? []).filter((item) => !list.optionType || item.type === list.optionType);
    const q = search.trim().toLowerCase();
    return q ? all.filter((i) => [i.code, i.name_en, i.name_kh].some((v) => v?.toLowerCase().includes(q))) : all;
  }, [data, list.optionType, search]);

  const display = (field: ExtraField, item: SetupItem) => {
    const value = item[field.key];
    if (value === null || value === undefined || value === "") return <span className="text-fg-subtle">—</span>;
    switch (field.kind) {
      case "bool":
        return value ? <Badge tone="primary">Yes</Badge> : "";
      case "date":
        return formatDate(String(value).slice(0, 10));
      case "faculty":
        return lookups?.faculties.find((f) => f.id === value)?.name_en ?? String(value);
      case "major":
        return lookups?.majors.find((m) => m.id === value)?.name_en ?? String(value);
      case "year":
        return `Year ${value}`;
      case "place_kind":
        return value === "capital" ? "Capital" : "Province";
      default:
        return String(value);
    }
  };

  const columns: DataTableColumn<SetupItem>[] = [
    { key: "code", header: "Code", className: "w-28", cell: (i) => <span className={i.code ? "font-mono text-[13px]" : "max-sm:hidden"}>{i.code ?? "—"}</span> },
    {
      key: "name",
      header: "Name",
      cardTitle: true,
      cell: (i) => (
        <div>
          <p className="font-medium">{i.name_en}</p>
          {i.name_kh && <p className="text-xs text-fg-muted">{i.name_kh}</p>}
        </div>
      ),
    },
    ...(list.extra ?? []).map((field) => ({ key: field.key, header: field.label, hideBelow: "md" as const, cell: (i: SetupItem) => display(field, i) })),
    {
      key: "is_active",
      header: "Active",
      cell: (i) => (i.is_active ? <Badge tone="success" dot>Active</Badge> : <Badge dot>Inactive</Badge>),
    },
    ...(can("academic-setup.update") || can("academic-setup.delete")
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (i: SetupItem) => (
              <RowActions
                subject={i.name_en}
                actions={[
                  { id: "edit", label: "Edit", icon: Pencil, hidden: !can("academic-setup.update"), onSelect: () => setEditing(i) },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, hidden: !can("academic-setup.delete"), onSelect: () => setDeleting(i) },
                ]}
              />
            ),
          },
        ]
      : []),
  ];

  const changed = () => {
    refetch();
    onChanged();
  };

  return (
    <Card
      flush
      title={list.label}
      description={list.description}
      actions={
        can("academic-setup.create") && (
          <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>
            Add
          </Button>
        )
      }
    >
      <div className="border-b border-border p-4">
        <SearchInput className="sm:max-w-xs" placeholder={`Search ${list.label.toLowerCase()}…`} onSearch={setSearch} debounceMs={100} />
      </div>
      <DataTable
        caption={list.label}
        columns={columns}
        rows={rows}
        getRowId={(i) => i.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        empty={<EmptyState compact icon={Settings} title={search ? "No matches" : "Nothing here yet"} />}
      />

      {editing && (
        <SetupItemModal
          list={list}
          item={editing === "new" ? null : editing}
          lookups={lookups}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success("Saved");
            changed();
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await studentsApi.setupDelete(list.type, deleting.id);
            toast.success("Deleted", { description: deleting.name_en });
            changed();
          } catch (err) {
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${deleting?.name_en ?? ""}?`}
        description="Used values can only be made inactive."
        confirmLabel="Delete"
        tone="danger"
      />
    </Card>
  );
}

function SetupItemModal({
  list,
  item,
  lookups,
  onClose,
  onSaved,
}: {
  list: ListDef;
  item: SetupItem | null;
  lookups: Lookups | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isOption = list.type === "options";
  const [form, setForm] = useState<Record<string, string>>(() => {
    const base: Record<string, string> = {
      code: item?.code ?? "",
      name_en: item?.name_en ?? "",
      name_kh: item?.name_kh ?? "",
      sort_order: String(item?.sort_order ?? 0),
    };
    for (const f of list.extra ?? []) {
      const v = item?.[f.key];
      base[f.key] = v === null || v === undefined ? (f.kind === "place_kind" ? "province" : "") : f.kind === "date" ? String(v).slice(0, 10) : String(v);
    }
    return base;
  });
  const [active, setActive] = useState(item?.is_active ?? true);
  const [flags, setFlags] = useState<Record<string, boolean>>(() =>
    Object.fromEntries((list.extra ?? []).filter((f) => f.kind === "bool").map((f) => [f.key, Boolean(item?.[f.key])])),
  );
  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { run, pending, error } = useAsyncAction(
    () => {
      const payload: Record<string, unknown> = { is_active: active };
      for (const [k, v] of Object.entries(form)) payload[k] = v.trim() === "" ? null : v.trim();
      payload.sort_order = Number(form.sort_order) || 0;
      Object.assign(payload, flags);
      if (isOption) payload.type = list.optionType;
      return studentsApi.setupSave(list.type, payload, item?.id);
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
      title={`${item ? "Edit" : "Add"} ${list.label.toLowerCase()}`}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="setup-form" loading={pending} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <form id="setup-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg sm:col-span-2">
            {generalError}
          </p>
        )}
        <Input label="English name" required value={form.name_en} onChange={(e) => set("name_en")(e.target.value)} error={fieldError("name_en")} containerClassName="sm:col-span-2" />
        <Input label="Khmer name" value={form.name_kh} onChange={(e) => set("name_kh")(e.target.value)} error={fieldError("name_kh")} containerClassName="sm:col-span-2" />
        <Input
          label="Code"
          required={isOption && !item}
          disabled={isOption && !!item}
          hint={isOption ? (item ? "Stored on records; cannot change." : "Lowercase letters, digits and _ (e.g. retake_subject).") : "Short code, optional."}
          value={form.code}
          onChange={(e) => set("code")(e.target.value)}
          error={fieldError("code")}
        />
        <Input label="Sort order" type="number" min={0} value={form.sort_order} onChange={(e) => set("sort_order")(e.target.value)} />
        {(list.extra ?? []).map((f) => {
          switch (f.kind) {
            case "bool":
              return (
                <Switch key={f.key} label={f.label} checked={flags[f.key] ?? false} onChange={(on) => setFlags((x) => ({ ...x, [f.key]: on }))} />
              );
            case "faculty":
              return <ChoiceSelect key={f.key} label={f.label} required={f.required} value={form[f.key]} onChange={set(f.key)} options={toOptions(lookups?.faculties)} error={fieldError(f.key)} />;
            case "major":
              return <ChoiceSelect key={f.key} label={f.label} value={form[f.key]} onChange={set(f.key)} options={toOptions(lookups?.majors)} error={fieldError(f.key)} />;
            case "place_kind":
              return (
                <ChoiceSelect key={f.key} label={f.label} required value={form[f.key]} onChange={set(f.key)} error={fieldError(f.key)}
                  options={[{ value: "province", label: "Province · ខេត្ត" }, { value: "capital", label: "Capital · រាជធានី" }]} />
              );
            case "year":
              return (
                <ChoiceSelect key={f.key} label={f.label} value={form[f.key]} onChange={set(f.key)} error={fieldError(f.key)}
                  options={Array.from({ length: lookups?.max_year_level ?? 5 }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }))} />
              );
            default:
              return (
                <Input key={f.key} label={f.label} type={f.kind === "date" ? "date" : "number"} value={form[f.key]}
                  onChange={(e) => set(f.key)(e.target.value)} error={fieldError(f.key)} />
              );
          }
        })}
        <div className="sm:col-span-2">
          <Switch label="Active" description="Inactive values stay on existing records but are no longer offered." checked={active} onChange={setActive} />
        </div>
      </form>
    </Modal>
  );
}
