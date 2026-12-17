"use client";

import { useState, type ReactNode } from "react";
import { Button, Checkbox, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import type { ImportReport } from "./api";
import { ReportView } from "./import-modal";

/**
 * "Register students not in the student list": a row whose ID is not registered becomes a new
 * student before its lines are added. Registering is the student import's job, so the option is
 * only on for users with that permission (the backend checks it too).
 */
export function useRegisterStudentsOption(): { createStudents: boolean; option: ReactNode } {
  const { can } = useAuth();
  const canRegister = can("students.import");
  const [checked, setChecked] = useState(true);
  const createStudents = canRegister && checked;

  return {
    createStudents,
    option: (
      <>
        {canRegister && (
          <Checkbox
            label="Register students not in the student list"
            description="A row whose ID is not registered becomes a new student (same checks as the student import). Untick to reject those rows instead."
            checked={checked}
            onCheckedChange={setChecked}
          />
        )}
        <p className="text-xs text-fg-muted">
          {createStudents
            ? "Rows that can't be registered (missing name, sex, batch…) are rejected: download them to check."
            : "The student must already be registered. Rows for students not found are rejected: download them to check."}{" "}
          Importing the same file twice adds nothing new.
        </p>
      </>
    ),
  };
}

/**
 * Import of one extra sheet of the registration workbook (Retake & Add Subject, Student's Problem).
 * Same two steps as the student import: "Check file" is a dry run, then "Import" saves.
 * Change `optionsKey` when an option above the file changes, so the preview is checked again.
 */
export function SheetImportModal({
  title,
  description,
  sheetName,
  addedLabel,
  unit,
  options,
  optionsKey,
  upload,
  onClose,
  onImported,
}: {
  title: string;
  description: ReactNode;
  /** The sheet read from the workbook, e.g. "Retake & Add Subject". */
  sheetName: string;
  /** Stat label: "Will be <addedLabel>". */
  addedLabel: string;
  /** Button text: "Import 12 <unit>". */
  unit: string;
  options?: ReactNode;
  optionsKey?: string;
  upload: (file: File, dryRun: boolean) => Promise<ImportReport>;
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [result, setResult] = useState<ImportReport | null>(null);
  const [checkedFor, setCheckedFor] = useState<string | undefined>(optionsKey);

  // An option changed after "Check file": the preview no longer matches what would be saved.
  if (checkedFor !== optionsKey) {
    setCheckedFor(optionsKey);
    setPreview(null);
  }

  const check = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    try {
      return await upload(file, true);
    } catch (err) {
      // A file the server can't use comes back as a 422 report with `fatal` set.
      if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) {
        return err.data as ImportReport;
      }
      throw err;
    }
  }, { onSuccess: setPreview });

  const save = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return upload(file, false);
  }, {
    onSuccess: (report) => {
      setResult(report);
      onImported();
      const registered = report.students_created ? `, ${report.students_created} new students registered` : "";
      toast.success("Import finished", { description: `${report.created} ${unit} added${registered}, ${report.failed} rows skipped.` });
    },
  });

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const error = check.error ?? save.error;
  const willSave = preview?.created ?? 0;

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!busy}
      title={title}
      description={description}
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
                {willSave === 0 ? "Nothing to import" : `Import ${willSave} ${unit}${preview.failed ? ` (skip ${preview.failed} rows)` : ""}`}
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
              <label htmlFor="sheet-import-file" className="text-[13px] font-semibold">
                Excel file <span className="text-danger">*</span>
              </label>
              <input
                id="sheet-import-file"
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
                The registration workbook: its “{sheetName}” sheet is read (a file with one sheet is read whatever its name).
              </p>
            </div>
            {options && <div className="flex flex-col gap-3">{options}</div>}
          </div>
        )}

        {!!report?.students_created && (
          <p className="rounded-md bg-info-soft px-3 py-2 text-sm text-info-soft-fg">
            {report.dry_run ? "Will register" : "Registered"} <strong>{report.students_created}</strong> new{" "}
            {report.students_created === 1 ? "student who was" : "students who were"} not in the student list. They are marked in the
            warnings below.
          </p>
        )}

        {report && <ReportView report={report} fileName={file?.name ?? "sheet"} addedLabel={addedLabel} showUpdated={false} />}
      </div>
    </Modal>
  );
}
