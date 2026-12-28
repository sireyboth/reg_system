"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Download, KeyRound, Pencil, Plus, Lock, Trash, TriangleExclamationPoint, Upload, UserCheck } from "@/components/icons";
import { Badge, Button, Card, ConfirmationDialog, DataTable, IconButton, EmptyState, Input, Modal, Pagination, SearchInput, Switch, useToast, type BadgeTone } from "@/components/ui";
import { Callout, SegmentedTabs } from "@/features/exams/ui";
import { ChoiceSelect, toOptions, useLookups } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { attendanceApi, type AccountStatus, type LecturerImportReport, type LecturerInput, type LecturerRow } from "./api";
import { AttendanceShell } from "./shell";

const PAGE_SIZE = 20;

const STATUS: Record<AccountStatus, { label: string; tone: BadgeTone }> = {
  ready: { label: "Ready", tone: "success" },
  first_password: { label: "On first password", tone: "info" },
  locked: { label: "Locked", tone: "danger" },
  disabled: { label: "Turned off", tone: "neutral" },
  staff: { label: "Uses a staff account", tone: "neutral" },
  none: { label: "No sign-in yet", tone: "warning" },
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "Never");

export function LecturersView() {
  const toast = useToast();
  const { can } = useAuth();
  const canDelete = can("attendance.delete");
  const [deleting, setDeleting] = useState<LecturerRow | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"all" | "locked">("all");
  const [page, setPage] = useState(1);
  const [resetting, setResetting] = useState<LecturerRow | null>(null);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<LecturerRow | "new" | null>(null);
  const query = { search, locked: tab === "locked" ? (1 as const) : undefined, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => attendanceApi.lecturers(query, signal), ["attendance-lecturers", query]);
  const template = useAsyncAction(() => attendanceApi.lecturerTemplate(), { onError: (e) => toast.error("Download failed", { description: getErrorMessage(e) }) });

  return (
    <AttendanceShell
      description="Lecturers sign in with their lecturer ID. Import the list of the term to make their accounts and classes."
      actions={
        <>
          <Button variant="outline" leftIcon={Download} loading={template.pending} onClick={() => void template.run()}>
            Template
          </Button>
          <Button variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
            Import list
          </Button>
          <Button leftIcon={Plus} onClick={() => setEditing("new")}>
            New lecturer
          </Button>
        </>
      }
    >
      {!!data?.locked && tab === "all" && (
        <Callout tone="warning" icon={Lock} className="mb-4" title={`${data.locked} locked account${data.locked === 1 ? "" : "s"}`}>
          Five wrong passwords. Give a new password to open it again.{" "}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={() => {
              setTab("locked");
              setPage(1);
            }}
          >
            Show
          </button>
        </Callout>
      )}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <SegmentedTabs
          value={tab}
          onChange={(v) => {
            setTab(v);
            setPage(1);
          }}
          items={[
            { id: "all", label: "All lecturers" },
            { id: "locked", label: `Locked${data?.locked ? ` (${data.locked})` : ""}` },
          ]}
        />
        <SearchInput
          className="sm:ml-auto sm:w-72"
          placeholder="Search name or ID…"
          loading={loading && !!search}
          onSearch={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
      </div>

      <Card flush>
        <DataTable
          rows={data?.data}
          loading={loading}
          error={error}
          onRetry={refetch}
          getRowId={(l) => l.id}
          rowNumberOffset={(page - 1) * PAGE_SIZE}
          empty={<EmptyState compact icon={UserCheck} title={search ? "No matching lecturer" : tab === "locked" ? "No locked account" : "No lecturers yet"} description={search || tab === "locked" ? undefined : "Download the template, fill it in and import it."} />}
          columns={[
            {
              key: "name",
              header: "Lecturer",
              className: "min-w-48",
              cell: (l) => (
                <div>
                  <p className="font-medium">{l.name}</p>
                  <p className="text-xs text-fg-muted">{[l.code, l.name_kh].filter(Boolean).join(" · ") || "No ID"}</p>
                </div>
              ),
            },
            { key: "phone", header: "Phone", hideBelow: "lg", cell: (l) => l.phone ?? "—" },
            { key: "classes", header: "Classes", align: "center", hideBelow: "sm" },
            { key: "account", header: "Sign-in", cell: (l) => <Badge tone={STATUS[l.account].tone} dot>{STATUS[l.account].label}</Badge> },
            { key: "last_login_at", header: "Last sign-in", hideBelow: "md", cell: (l) => <span className="text-xs text-fg-muted">{when(l.last_login_at)}</span> },
            {
              key: "actions",
              header: <span className="sr-only">Actions</span>,
              align: "right",
              cell: (l) => (
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" leftIcon={Pencil} aria-label={`Edit ${l.name}`} onClick={() => setEditing(l)}>
                    Edit
                  </Button>
                  {l.account !== "staff" && (
                  <Button size="sm" variant={l.account === "locked" ? "primary" : "outline"} leftIcon={KeyRound} disabled={!l.code} title={l.code ? undefined : "Give this lecturer an ID first (Edit)"} onClick={() => setResetting(l)}>
                    {l.account === "none" ? "Create sign-in" : "Reset password"}
                  </Button>
                  )}
                  {canDelete && <IconButton icon={Trash} label={`Delete ${l.name}`} variant="danger" size="sm" tooltip onClick={() => setDeleting(l)} />}
                </div>
              ),
            },
          ]}
        />
      </Card>
      {data && data.meta.last_page > 1 && (
        <div className="mt-4">
          <Pagination page={page} pageCount={data.meta.last_page} total={data.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
        </div>
      )}

      {resetting && (
        <ResetModal
          lecturer={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setResetting(null);
            refetch();
          }}
        />
      )}
      {editing && (
        <LecturerModal
          value={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refetch();
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        tone="danger"
        title="Delete this lecturer?"
        description={deleting && `${deleting.name}${deleting.code ? ` (${deleting.code})` : ""} and their sign-in are removed. A lecturer with a class or an exam cannot be deleted.`}
        confirmLabel="Delete lecturer"
        onConfirm={async () => {
          if (!deleting) return;
          await attendanceApi.deleteLecturer(deleting.id);
          toast.success("Lecturer deleted");
          // The last row of a later page: go back one, or the list would look empty.
          if (page > 1 && data?.data.length === 1) setPage(page - 1);
          else refetch();
        }}
      />
      {importing && <ImportModal onClose={() => setImporting(false)} onImported={refetch} />}
    </AttendanceShell>
  );
}

/** One lecturer. A new one can sign in at once with their ID and the first password. */
function LecturerModal({ value, onClose, onSaved }: { value: LecturerRow | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ code: value?.code ?? "", name_en: value?.name ?? "", name_kh: value?.name_kh ?? "", phone: value?.phone ?? "", is_active: value?.is_active ?? true });
  const input: LecturerInput = { code: form.code.trim(), name_en: form.name_en.trim(), name_kh: form.name_kh.trim() || null, phone: form.phone.trim() || null, is_active: form.is_active };
  const save = useAsyncAction(() => attendanceApi.saveLecturer(value?.id ?? null, input), {
    onSuccess: () => {
      toast.success(value ? "Lecturer saved" : "Lecturer added", { description: value ? input.name_en : `${input.name_en} signs in with ID ${input.code} and the first password (123)` });
      onSaved();
    },
  });
  const error = (field: string) => (save.error instanceof ApiError ? save.error.fieldError(field) : undefined);
  const set = (key: "code" | "name_en" | "name_kh" | "phone") => ({ value: form[key], onChange: (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })), error: error(key), disabled: save.pending });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (input.code && input.name_en) void save.run();
  };
  return (
    <Modal
      open
      title={value ? "Edit lecturer" : "New lecturer"}
      description={value ? undefined : "The lecturer can sign in at once. Give them a class under Schedule."}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="lecturer-form" loading={save.pending} disabled={!input.code || !input.name_en}>
            {value ? "Save" : "Add lecturer"}
          </Button>
        </>
      }
    >
      <form id="lecturer-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {!!save.error && !(save.error instanceof ApiError && save.error.isValidation) && <Callout tone="danger" className="sm:col-span-2">{getErrorMessage(save.error)}</Callout>}
        <Input id="lec-code" label="Lecturer ID" hint="Used to sign in." maxLength={30} required {...set("code")} />
        <Input id="lec-phone" label="Phone" maxLength={30} {...set("phone")} />
        <Input id="lec-name" label="English name" required {...set("name_en")} />
        <Input id="lec-name-kh" label="Khmer name" {...set("name_kh")} />
        {value && (
          <div className="sm:col-span-2">
            <Switch checked={form.is_active} onChange={(on) => setForm((f) => ({ ...f, is_active: on }))} disabled={save.pending} label="Can sign in" description="Turn off when the lecturer has left. Classes and marks are kept." />
          </div>
        )}
      </form>
    </Modal>
  );
}

function ResetModal({ lecturer, onClose, onDone }: { lecturer: LecturerRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const isNew = lecturer.account === "none";
  const save = useAsyncAction(() => attendanceApi.resetPassword(lecturer.id, password.trim() || null), {
    onSuccess: () => {
      toast.success(isNew ? "Sign-in created" : "Password reset", { description: `${lecturer.name} signs in with ID ${lecturer.code}` });
      onDone();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run();
  };
  return (
    <Modal
      open
      size="sm"
      title={isNew ? "Create sign-in" : "Reset password"}
      description={`${lecturer.name} · ${lecturer.code}`}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="reset-password" loading={save.pending}>
            {isNew ? "Create" : "Reset"}
          </Button>
        </>
      }
    >
      <form id="reset-password" onSubmit={submit} className="space-y-4">
        {/* Plain text on purpose: the office reads this password to the lecturer. */}
        <Input
          id="new-password"
          label="New password"
          hint="At least 6 characters. Leave empty to use the first password (123)."
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={save.error ? ((save.error instanceof ApiError && save.error.fieldError("password")) || getErrorMessage(save.error)) : undefined}
          disabled={save.pending}
        />
        <p className="text-xs text-fg-muted">The lecturer is asked to choose their own password at the next sign-in. That one is kept secret: nobody can read it, you can only reset it.</p>
      </form>
    </Modal>
  );
}

/** The lecturer list of a term. "Check file" shows what would happen; "Import" saves it. */
function ImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const lookups = useLookups();
  const [file, setFile] = useState<File | null>(null);
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [year, setYear] = useState<string | null>(null);
  const [report, setReport] = useState<LecturerImportReport | null>(null);
  const yearId = year ?? String(lookups.data?.academic_years.find((y) => y.is_current)?.id ?? "");

  const run = useAsyncAction(
    async (dryRun: boolean) => {
      try {
        return await attendanceApi.importLecturers({ file: file!, starts_on: starts, ends_on: ends, academic_year_id: yearId ? Number(yearId) : null }, dryRun);
      } catch (err) {
        if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) return err.data as LecturerImportReport;
        throw err;
      }
    },
    {
      onSuccess: (r) => {
        setReport(r);
        if (!r.dry_run && !r.fatal) {
          onImported();
          toast.success("Import finished");
        }
      },
    },
  );
  const done = report && !report.dry_run && !report.fatal;
  const checked = report?.dry_run && !report.fatal;
  const ready = !!file && !!starts === !!ends;
  const change = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setReport(null);
  };
  const field = (name: string) => (run.error instanceof ApiError ? run.error.fieldError(name) : undefined);

  return (
    <Modal
      open
      size="lg"
      title="Import lecturer list"
      description="One row for each subject a lecturer teaches. Importing the same list again updates it, it never makes a second copy."
      onClose={onClose}
      dismissible={!run.pending}
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={run.pending}>
              Cancel
            </Button>
            <Button loading={run.pending} loadingText={checked ? "Importing…" : "Checking…"} disabled={!ready} onClick={() => void run.run(!checked)}>
              {checked ? "Import" : "Check file"}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {!!run.error && <Callout tone="danger">{getErrorMessage(run.error)}</Callout>}
        {!done && (
          <>
            <div>
              <label htmlFor="lecturer-file" className="text-[13px] font-semibold">
                File <span className="text-danger">*</span>
              </label>
              <input
                id="lecturer-file"
                type="file"
                accept=".xlsx,.csv"
                disabled={run.pending}
                onChange={(e) => change(setFile)(e.target.files?.[0] ?? null)}
                className="mt-2 block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
              />
              <p className="mt-2 text-xs text-fg-muted">Excel (.xlsx) or CSV with the columns of the template. Two majors in one class: TESOL + COMM. An empty time uses the usual time of the shift.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Input id="term-start" type="date" label="Term starts" value={starts} onChange={(e) => change(setStarts)(e.target.value)} error={field("starts_on")} />
              <Input id="term-end" type="date" label="Term ends" min={starts || undefined} value={ends} onChange={(e) => change(setEnds)(e.target.value)} error={field("ends_on")} />
              <ChoiceSelect label="Academic year" value={yearId} onChange={change(setYear)} options={toOptions(lookups.data?.academic_years)} />
              <p className="text-xs text-fg-muted sm:col-span-3">Leave the dates empty to use the academic calendar (Settings) for the year and semester of each row.</p>
            </div>
          </>
        )}
        {report && <Report report={report} />}
      </div>
    </Modal>
  );
}

function Report({ report }: { report: LecturerImportReport }) {
  if (report.fatal) return <Callout tone="danger" title="This file cannot be imported">{report.fatal}</Callout>;
  const counts: [string, number][] = [
    ["New lecturers", report.lecturers_created],
    ["Updated lecturers", report.lecturers_updated],
    ["New sign-ins", report.accounts_created],
    ["New classes", report.classes_created],
    ["Updated classes", report.classes_updated],
    ["Problems", report.problems.length],
  ];
  return (
    <div className="flex flex-col gap-4">
      <Callout tone={report.dry_run ? "info" : "success"}>{report.dry_run ? "Preview: nothing has been saved yet." : "Import finished."}</Callout>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {counts.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border p-3">
            <dt className="text-xs text-fg-muted">{label}</dt>
            <dd className={cn("text-xl font-semibold tabular-nums", label === "Problems" && value > 0 && "text-warning")}>{value}</dd>
          </div>
        ))}
      </dl>
      {report.problems.length > 0 && (
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            <TriangleExclamationPoint className="size-4 text-warning" />
            Fix these rows and import the file again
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
      )}
    </div>
  );
}
