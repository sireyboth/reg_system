"use client";

import { useState, type ReactNode } from "react";
import { CircleCheck, CircleExclamationPoint, Download, TriangleExclamationPoint } from "@/components/icons";
import { Badge, Button, Checkbox, Modal, RadioGroup, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { downloadFile, studentsApi, type ImportReport, type ImportRowMessage } from "./api";

type Mode = "create" | "update";

/**
 * Two steps: "Check file" runs the import as a dry run (nothing saved) and shows exactly what would
 * happen; "Import" then runs it for real with the same file and options.
 */
export function ImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<Mode>("create");
  const [createMissing, setCreateMissing] = useState(true);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [result, setResult] = useState<ImportReport | null>(null);

  const reportFromError = (err: unknown): ImportReport | null => {
    if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) {
      return err.data as ImportReport;
    }
    return null;
  };

  const check = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    try {
      return await studentsApi.import(file, mode, true, createMissing);
    } catch (err) {
      const report = reportFromError(err);
      if (report) return report;
      throw err;
    }
  }, { onSuccess: setPreview });

  const save = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return studentsApi.import(file, mode, false, createMissing);
  }, {
    onSuccess: (report) => {
      setResult(report);
      onImported();
      toast.success("Import finished", { description: `${report.created} added, ${report.updated} updated, ${report.failed} skipped.` });
    },
  });

  const resetPreview = () => {
    setPreview(null);
    setResult(null);
  };

  const template = useAsyncAction(() => downloadFile("/students/import/template", {}, "student-import-template.xlsx"));

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const willSave = preview ? preview.created + preview.updated : 0;
  const error = check.error ?? save.error ?? template.error;

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!busy}
      title="Import students from Excel"
      description="Use the registration sheet layout (the same columns as Export). Nothing is saved until you confirm."
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            {preview && !preview.fatal ? (
              <Button onClick={() => void save.run()} loading={save.pending} loadingText="Importing…" disabled={willSave === 0}>
                {willSave === 0
                  ? "Nothing to import"
                  : `Import ${willSave} student${willSave === 1 ? "" : "s"}${preview.failed ? ` (skip ${preview.failed})` : ""}`}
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
          <div className="grid gap-5 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="import-file" className="text-[13px] font-semibold">
                Excel file <span className="text-danger">*</span>
              </label>
              <input
                id="import-file"
                type="file"
                accept=".xlsx,.csv"
                disabled={busy}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  resetPreview();
                }}
                className="block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
              />
              <p className="text-xs text-fg-muted">
                .xlsx or .csv, first sheet, headers in the first row.{" "}
                <button type="button" className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => void template.run()}>
                  <Download className="size-3.5" /> Download template
                </button>
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <RadioGroup
                legend="Rows that already exist (same ID + Status + Major)"
                value={mode}
                onChange={(v) => {
                  setMode(v as Mode);
                  resetPreview();
                }}
                options={[
                  { value: "create", label: "Skip them and report", description: "Only new registrations are added." },
                  { value: "update", label: "Update them", description: "Existing registrations take the values in the file." },
                ]}
              />
              <Checkbox
                label="Add missing faculties, majors, batches…"
                description="Values not yet in Academic Setup are created. Untick to reject those rows instead."
                checked={createMissing}
                onCheckedChange={(checked) => {
                  setCreateMissing(checked);
                  resetPreview();
                }}
              />
            </div>
          </div>
        )}

        {report && <ReportView report={report} />}
      </div>
    </Modal>
  );
}

function ReportView({ report }: { report: ImportReport }) {
  if (report.fatal) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">
        <CircleExclamationPoint className="mt-0.5 size-5 shrink-0" />
        <p>{report.fatal}</p>
      </div>
    );
  }

  const verb = report.dry_run ? "Will be" : "Were";
  const setupEntries = Object.entries(report.created_setup);

  return (
    <div className="flex flex-col gap-4">
      <div className={cn("rounded-lg px-4 py-2.5 text-sm font-medium", report.dry_run ? "bg-info-soft text-info-soft-fg" : "bg-success-soft text-success-soft-fg")}>
        {report.dry_run ? "Preview: nothing has been saved yet." : "Import finished."}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Rows in file" value={report.total_rows} />
        <Stat label={`${verb} added`} value={report.created} tone="success" />
        <Stat label={`${verb} updated`} value={report.updated} tone="info" />
        <Stat label="Rejected" value={report.failed} tone={report.failed ? "danger" : undefined} />
      </div>

      {setupEntries.length > 0 && (
        <Section title={`${report.dry_run ? "Will be added" : "Added"} to Academic Setup`}>
          <div className="flex flex-col gap-2">
            {setupEntries.map(([list, names]) => (
              <div key={list} className="flex flex-wrap items-baseline gap-1.5 text-sm">
                <span className="w-28 shrink-0 text-xs font-medium text-fg-muted">{list}</span>
                {names.map((n) => (
                  <Badge key={n}>{n}</Badge>
                ))}
              </div>
            ))}
          </div>
        </Section>
      )}

      {report.errors.length > 0 && (
        <Section title={`Rejected rows (${report.failed})`} icon={<CircleExclamationPoint className="size-4 text-danger" />}>
          <MessageTable rows={report.errors} />
        </Section>
      )}

      {report.warnings.length > 0 && (
        <Section
          title={`Imported with warnings (${report.warning_rows})`}
          icon={<TriangleExclamationPoint className="size-4 text-warning" />}
        >
          <MessageTable rows={report.warnings} />
        </Section>
      )}

      {report.failed === 0 && report.warnings.length === 0 && (
        <p className="flex items-center gap-2 text-sm text-success">
          <CircleCheck className="size-4" /> Every row is valid.
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "success" | "info" | "danger" }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs text-fg-muted">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          tone === "success" && "text-success",
          tone === "info" && "text-info",
          tone === "danger" && "text-danger",
        )}
      >
        {value.toLocaleString()}
      </p>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

function MessageTable({ rows }: { rows: ImportRowMessage[] }) {
  return (
    <div className="max-h-72 overflow-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface-muted text-left text-xs text-fg-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Row</th>
            <th className="px-3 py-2 font-medium">ID</th>
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">Problem</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.row}-${r.messages[0]}`} className="border-t border-border align-top">
              <td className="px-3 py-2 tabular-nums">{r.row}</td>
              <td className="px-3 py-2 font-mono text-xs">{r.student_code ?? "—"}</td>
              <td className="px-3 py-2">{r.name ?? "—"}</td>
              <td className="px-3 py-2">
                {r.messages.map((m) => (
                  <p key={m}>{m}</p>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
