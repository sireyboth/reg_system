"use client";

import { useState } from "react";
import { CircleCheck, CircleExclamationPoint, Download, TriangleExclamationPoint } from "@/components/icons";
import { Button, Checkbox, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { downloadFile, studentsApi, type SetupImportReport } from "./api";

/**
 * Import Academic Setup from Excel (one sheet per list), CSV (one list: the one open on screen)
 * or JSON. "Check file" is a dry run; "Import" then saves the same file with the same options.
 */
export function SetupImportModal({
  list,
  columns,
  onClose,
  onImported,
}: {
  /** The list open on screen: where a CSV file goes. */
  list: { id: string; label: string };
  /** Set when opened from one list's own page: its columns. The title and template are then for that list. */
  columns?: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const { can } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<SetupImportReport | null>(null);
  const [result, setResult] = useState<SetupImportReport | null>(null);

  const isCsv = file?.name.toLowerCase().endsWith(".csv") ?? false;
  const options = (dryRun: boolean) => ({ dryRun, overwrite, list: list.id });

  const check = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    try {
      return await studentsApi.setupImport(file, options(true));
    } catch (err) {
      // A file that cannot be imported comes back as a report with `fatal` set.
      if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) {
        return err.data as SetupImportReport;
      }
      throw err;
    }
  }, { onSuccess: setPreview });

  const save = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return studentsApi.setupImport(file, options(false));
  }, {
    onSuccess: (report) => {
      setResult(report);
      onImported();
      const t = totals(report);
      toast.success("Import finished", { description: `${t.created} added, ${t.updated} updated.` });
    },
  });

  const template = useAsyncAction(() =>
    columns
      ? downloadFile("/setup-export", { format: "csv", list: list.id, template: "1" }, `${list.id}-template.csv`)
      : downloadFile("/setup-export", { format: "xlsx", template: "1" }, "academic-setup-template.xlsx"),
  );

  const reset = () => {
    setPreview(null);
    setResult(null);
  };

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const changes = preview ? totals(preview).created + totals(preview).updated : 0;
  const error = check.error ?? save.error ?? template.error;

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!busy}
      title={columns ? `Import ${list.label.toLowerCase()}` : "Import Academic Setup"}
      description={columns ? "Excel, CSV or JSON. Nothing is saved until you confirm." : "Add faculties, majors, batches and the other lists from a file. Nothing is saved until you confirm."}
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
      <div className="flex flex-col gap-5">
        {!!error && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {getErrorMessage(error)}
          </p>
        )}

        {!result && (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="setup-import-file" className="text-[13px] font-semibold">
                File <span className="text-danger">*</span>
              </label>
              <input
                id="setup-import-file"
                type="file"
                accept=".xlsx,.csv,.json"
                disabled={busy}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  reset();
                }}
                className="block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
              />
              <ul className="flex flex-col gap-1 text-xs text-fg-muted">
                <li>
                  <span className="font-medium text-fg">Excel (.xlsx):</span> one sheet per list, named Faculties, Majors, Batches…
                </li>
                <li>
                  <span className="font-medium text-fg">CSV:</span> one list, loaded into{" "}
                  <span className={cn("font-medium", isCsv ? "text-primary" : "text-fg")}>{list.label}</span>.
                </li>
                <li>
                  <span className="font-medium text-fg">JSON:</span> a file from Export → JSON.
                </li>
              </ul>
              {columns && (
                <p className="text-xs text-fg-muted">
                  <span className="font-medium text-fg">Columns:</span> {columns}. Batch and major are written as their code or English name; the courses must already be on the Courses page.
                </p>
              )}
              <p className="text-xs text-fg-muted">
                <button type="button" className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => void template.run()}>
                  <Download className="size-3.5" /> Download {columns ? "CSV" : "Excel"} template
                </button>
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <p className="text-[13px] text-fg-muted">
                {columns ? (
                  "Rows are matched by batch, major and course code. Courses already on a list are not added twice."
                ) : (
                  <>
                    Rows are matched by <span className="font-medium text-fg">Code</span>, or by English name when there is no code. Majors and groups
                    point to their faculty, major, shift and campus by code or English name.
                  </>
                )}
              </p>
              <Checkbox
                label="Update rows that already exist"
                description={
                  can("academic-setup.update")
                    ? "Existing rows take the names and values in the file. Unticked, they are left as they are."
                    : "Needs the Academic Setup edit permission."
                }
                checked={overwrite}
                disabled={!can("academic-setup.update")}
                onCheckedChange={(checked) => {
                  setOverwrite(checked);
                  reset();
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

function totals(report: SetupImportReport) {
  return report.lists.reduce(
    (t, l) => ({ created: t.created + l.created, updated: t.updated + l.updated, skipped: t.skipped + l.skipped }),
    { created: 0, updated: 0, skipped: 0 },
  );
}

function ReportView({ report }: { report: SetupImportReport }) {
  if (report.fatal) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">
        <CircleExclamationPoint className="mt-0.5 size-5 shrink-0" />
        <div className="flex flex-col gap-1">
          <p>{report.fatal}</p>
          {report.ignored_sheets.length > 0 && <p className="text-xs">Sheets found: {report.ignored_sheets.join(", ")}</p>}
        </div>
      </div>
    );
  }

  const verb = report.dry_run ? "Will be" : "Were";

  return (
    <div className="flex flex-col gap-4">
      <div className={cn("rounded-lg px-4 py-2.5 text-sm font-medium", report.dry_run ? "bg-info-soft text-info-soft-fg" : "bg-success-soft text-success-soft-fg")}>
        {report.dry_run ? "Preview: nothing has been saved yet." : "Import finished."}
      </div>

      <div className="overflow-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-left text-xs text-fg-muted">
            <tr>
              <th className="px-3 py-2 font-medium">List</th>
              <th className="px-3 py-2 text-right font-medium">{verb} added</th>
              <th className="px-3 py-2 text-right font-medium">{verb} updated</th>
              <th className="px-3 py-2 text-right font-medium">{report.overwrite ? "Unchanged / skipped" : "Already there (kept)"}</th>
            </tr>
          </thead>
          <tbody>
            {report.lists.map((l) => (
              <tr key={l.list} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{l.list}</td>
                <td className={cn("px-3 py-2 text-right tabular-nums", l.created > 0 && "font-semibold text-success")}>{l.created}</td>
                <td className={cn("px-3 py-2 text-right tabular-nums", l.updated > 0 && "font-semibold text-info")}>{l.updated}</td>
                <td className="px-3 py-2 text-right tabular-nums text-fg-muted">{l.skipped}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {report.ignored_sheets.length > 0 && (
        <p className="flex items-start gap-2 text-sm text-fg-muted">
          <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0 text-warning" />
          Not imported (sheet name matches no list): {report.ignored_sheets.join(", ")}
        </p>
      )}

      {report.problems.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <TriangleExclamationPoint className="size-4 text-warning" />
            Problems ({report.problems.length})
          </h3>
          <div className="max-h-72 overflow-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-muted text-left text-xs text-fg-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">List</th>
                  <th className="px-3 py-2 font-medium">Row</th>
                  <th className="px-3 py-2 font-medium">Problem</th>
                </tr>
              </thead>
              <tbody>
                {report.problems.map((p, i) => (
                  <tr key={i} className="border-t border-border align-top">
                    <td className="px-3 py-2 whitespace-nowrap">{p.list}</td>
                    <td className="px-3 py-2 tabular-nums">{p.row ?? p.name ?? "—"}</td>
                    <td className="px-3 py-2">{p.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <p className="flex items-center gap-2 text-sm text-success">
          <CircleCheck className="size-4" /> Every row is valid.
        </p>
      )}
    </div>
  );
}
