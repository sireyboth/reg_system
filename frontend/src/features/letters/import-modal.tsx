"use client";

import { useState } from "react";
import { CircleCheck, Download, TriangleExclamationPoint } from "@/components/icons";
import { Button, Checkbox, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { downloadFile } from "@/features/students/api";
import { lettersApi, type LetterImportReport } from "./api";

/** Imports the old Google Sheet. "Check file" is a dry run; "Import" then saves the same file. */
export function LetterImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [createTypes, setCreateTypes] = useState(false);
  const [preview, setPreview] = useState<LetterImportReport | null>(null);
  const [result, setResult] = useState<LetterImportReport | null>(null);

  const check = useAsyncAction(
    async () => {
      if (!file) throw new Error("Choose a file first.");
      try {
        return await lettersApi.import(file, true, createTypes);
      } catch (err) {
        // A file that cannot be imported comes back as a report with `fatal` set.
        if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) return err.data as LetterImportReport;
        throw err;
      }
    },
    { onSuccess: setPreview },
  );
  const save = useAsyncAction(
    async () => {
      if (!file) throw new Error("Choose a file first.");
      return lettersApi.import(file, false, createTypes);
    },
    {
      onSuccess: (report) => {
        setResult(report);
        onImported();
        toast.success("Import finished", { description: `${report.created} letters added.` });
      },
    },
  );
  const template = useAsyncAction(() => downloadFile("/letters/template", {}, "outgoing-letters-template.csv"));

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const error = check.error ?? save.error ?? template.error;
  const reset = () => setPreview(null);

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!busy}
      title="Import the old letter sheet"
      description="Every row keeps its original number and year. Nothing is saved until you confirm."
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            {preview && !preview.fatal ? (
              <Button onClick={() => void save.run()} loading={save.pending} loadingText="Importing…" disabled={preview.created === 0}>
                {preview.created === 0 ? "Nothing to import" : `Import ${preview.created} letter${preview.created === 1 ? "" : "s"}`}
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
          <div className="grid gap-5 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="letter-import-file" className="text-[13px] font-semibold">
                File (.xlsx or .csv) <span className="text-danger">*</span>
              </label>
              <input
                id="letter-import-file"
                type="file"
                accept=".xlsx,.csv"
                disabled={busy}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  reset();
                }}
                className="block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
              />
              <p className="text-xs text-fg-muted">
                Columns: N0, Number, Name, Sex, ID, Batch, Major, ឯកទេស, Faculty, Letter, Phone, Issue Date, Print List, Action, Remark, Campus, Other.
              </p>
              <button type="button" className="inline-flex items-center gap-1 self-start text-xs font-medium text-primary hover:underline" onClick={() => void template.run()}>
                <Download className="size-3.5" /> Download template
              </button>
            </div>
            <div className="flex flex-col gap-3 text-[13px] text-fg-muted">
              <p>
                Rows with no Name and no Letter are skipped. Students are matched by ID exactly as written; a row that matches no student keeps its name as text. A number that
                already exists is skipped, never overwritten.
              </p>
              <Checkbox
                label="Create missing letter types"
                description="A Letter value that is not in Academic Setup is added as a new letter type. Unticked, those rows are skipped."
                checked={createTypes}
                onCheckedChange={(v) => {
                  setCreateTypes(v);
                  reset();
                }}
              />
            </div>
          </div>
        )}

        {report &&
          (report.fatal ? (
            <p className="rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">{report.fatal}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="rounded-lg bg-info-soft px-4 py-2.5 text-sm font-medium text-info-soft-fg">
                {report.dry_run ? "Preview: nothing has been saved yet. " : "Import finished. "}
                {report.created} letter{report.created === 1 ? "" : "s"} {report.dry_run ? "will be added" : "added"}, {report.skipped} skipped, {report.ignored_empty} empty row
                {report.ignored_empty === 1 ? "" : "s"} ignored. Certificate records matched: {report.records_matched}; kept as text: {report.records_unmatched}.
              </p>
              {Object.keys(report.counters).length > 0 && (
                <p className="text-sm">
                  Next numbers:{" "}
                  {Object.entries(report.counters).map(([year, next]) => (
                    <span key={year} className="mr-3 font-mono font-semibold">{next}</span>
                  ))}
                </p>
              )}
              {report.created_types.length > 0 && <p className="text-sm text-fg-muted">New letter types: {report.created_types.join(", ")}.</p>}
              <Issues title="Skipped rows" items={report.problems} />
              <Issues title="Warnings" items={report.warnings} />
              {report.problems.length === 0 && report.warnings.length === 0 && (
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

function Issues({ title, items }: { title: string; items: { row: number; message: string }[] }) {
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <TriangleExclamationPoint className="size-4 text-warning" />
        {title} ({items.length})
      </h3>
      <div className="max-h-56 overflow-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <tbody>
            {items.map((p, i) => (
              <tr key={i} className="border-t border-border align-top first:border-t-0">
                <td className="w-16 px-3 py-1.5 tabular-nums text-fg-muted">Row {p.row}</td>
                <td className="px-3 py-1.5">{p.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
