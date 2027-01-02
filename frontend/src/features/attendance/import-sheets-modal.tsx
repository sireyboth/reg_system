"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "@/components/icons";
import { Badge, Button, Modal } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type SheetImportReport } from "./api";

type Result = { file: File; path: string; report: SheetImportReport | null; error: string | null };
type Stage = "choose" | "checking" | "checked" | "importing" | "done";

const count = (n: number, word: string, plural = `${word}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? word : plural}`;
const pathOf = (file: File) => file.webkitRelativePath || file.name;
const isReady = (r: Result) => r.report?.status === "ready";
const isSkipped = (r: Result) => r.report?.status === "skipped";

/**
 * The office imports the lecturers' own attendance files, a whole folder at once. Every file is checked first and
 * nothing is saved until Import. Files go to the server one by one, so a big folder never becomes one long request.
 */
export function ImportSheetsModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [stage, setStage] = useState<Stage>("choose");
  const [results, setResults] = useState<Result[]>([]);
  const [total, setTotal] = useState(0);
  const stopped = useRef(false);
  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  const busy = stage === "checking" || stage === "importing";

  const run = async (files: File[], dryRun: boolean) => {
    setStage(dryRun ? "checking" : "importing");
    setTotal(files.length);
    setResults([]);
    for (const file of files) {
      let result: Result;
      try {
        result = { file, path: pathOf(file), report: await attendanceApi.importSheet(file, dryRun), error: null };
      } catch (err) {
        result = { file, path: pathOf(file), report: null, error: getErrorMessage(err) };
      }
      if (stopped.current) return;
      setResults((all) => [...all, result]);
    }
    setStage(dryRun ? "checked" : "done");
    if (!dryRun) onImported();
  };

  const choose = (list: FileList | null) => {
    // "~$..." is the lock file of a workbook that is open in Excel.
    const files = [...(list ?? [])].filter((f) => /\.xlsx$/i.test(f.name) && !f.name.startsWith("~$")).sort((a, b) => pathOf(a).localeCompare(pathOf(b)));
    if (files.length) void run(files, true);
  };

  const ready = results.filter(isReady);
  const refused = results.filter((r) => !isReady(r) && !isSkipped(r));
  const skipped = results.filter(isSkipped);
  const sum = (key: "added" | "kept" | "days") => ready.reduce((n, r) => n + (r.report?.[key] ?? 0), 0);
  const added = sum("added");

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      dismissible={!busy}
      title="Import attendance"
      description="Use the lecturers' own Excel files. No template is needed."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={stage === "importing"}>
            {stage === "done" ? "Close" : "Cancel"}
          </Button>
          {(stage === "checked" || stage === "importing") && (
            <Button onClick={() => void run(ready.map((r) => r.file), false)} loading={stage === "importing"} loadingText="Importing…" disabled={added === 0}>
              {added === 0 ? "Nothing new to import" : `Import ${count(added, "mark")}`}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {(stage === "choose" || stage === "checked") && (
          <div className="grid gap-3 sm:grid-cols-2">
            <FilePicker id="sheets-folder" label="Choose a folder" hint="All Excel files in it, subfolders too" folder onPick={choose} />
            <FilePicker id="sheets-files" label="Or choose files" hint="One or many .xlsx files" onPick={choose} />
          </div>
        )}

        {busy && (
          <div role="status" className="space-y-2">
            <p className="text-sm font-medium">
              {stage === "checking" ? "Checking" : "Importing"} file {Math.min(results.length + 1, total)} of {total}…
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
              <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${total ? (results.length / total) * 100 : 0}%` }} />
            </div>
            {stage === "importing" && <p className="text-xs text-fg-muted">Keep this window open until it is finished.</p>}
          </div>
        )}

        {(stage === "checked" || stage === "done") && (
          <>
            <Callout
              tone={stage === "done" ? "success" : "info"}
              title={stage === "done" ? `${count(added, "mark")} imported` : "Nothing is saved yet"}
            >
              {count(ready.length, "class", "classes")} {stage === "done" ? "done" : "ready"}, {count(sum("days"), "class day")}.
              {refused.length > 0 && ` ${count(refused.length, "file")} not imported.`}
              {skipped.length > 0 && ` ${count(skipped.length, "file")} skipped (not an attendance file, or a copy).`}
              {sum("kept") > 0 && ` ${count(sum("kept"), "mark")} different in the system: the system's stay.`}
            </Callout>

            <ResultList title="Not imported" results={refused} />
            <ResultList title={stage === "done" ? "Imported" : "Ready"} results={ready} />

            <Button size="sm" variant="outline" leftIcon={Download} onClick={() => saveReport(results)}>
              Download this list
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}

function FilePicker({ id, label, hint, folder, onPick }: { id: string; label: string; hint: string; folder?: boolean; onPick: (files: FileList | null) => void }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        type="file"
        accept=".xlsx"
        multiple
        // React has no typed prop for choosing a folder.
        {...(folder ? { webkitdirectory: "" } : {})}
        onChange={(e) => onPick(e.target.files)}
        className="block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
      />
      <p className="text-xs text-fg-muted">{hint}</p>
    </div>
  );
}

function ResultList({ title, results }: { title: string; results: Result[] }) {
  if (!results.length) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">
        {title} ({results.length})
      </h3>
      <ul className="max-h-72 divide-y divide-border overflow-auto rounded-lg border border-border text-sm">
        {results.map(({ path, report, error }) => {
          const notes = report ? [...report.problems.map((p) => `Not imported: ${p}`), ...report.fixed.map((f) => `Corrected: ${f}`)] : [];
          return (
            <li key={path} className="space-y-1 px-3 py-2.5">
              <p className="flex flex-wrap items-center gap-2 font-medium break-words">
                {report?.class ?? path}
                {report?.new_class && <Badge tone="info">New class</Badge>}
              </p>
              {report?.status === "ready" ? (
                <p className="text-xs text-fg-muted">
                  {count(report.students, "student")} · {count(report.days, "class day")} · {count(report.added, "new mark")}
                  {report.makeup > 0 && ` · ${count(report.makeup, "make-up day")}`}
                </p>
              ) : (
                <p className="text-xs text-danger">{error ?? report?.reason}</p>
              )}
              {notes.length > 0 && (
                <details className="text-xs text-fg-muted">
                  <summary className="cursor-pointer font-medium">
                    {[report?.problems.length && `${report.problems.length} not imported`, report?.fixed.length && `${report.fixed.length} corrected`].filter(Boolean).join(", ")}
                  </summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every correction and refusal as a .csv that Excel opens. */
function saveReport(results: Result[]) {
  const lines = [["File", "Class", "Result", "Detail"]];
  for (const { path, report, error } of results) {
    const name = report?.class ?? "";
    if (report?.status === "ready") lines.push([path, name, "OK", `${report.students} students, ${report.days} class days, ${report.added} new marks`]);
    else lines.push([path, name, report?.status === "skipped" ? "Skipped" : "Refused", error ?? report?.reason ?? ""]);
    report?.problems.forEach((p) => lines.push([path, name, "Not imported", p]));
    report?.fixed.forEach((f) => lines.push([path, name, "Corrected", f]));
  }
  // A leading ' keeps Excel from running a cell that starts like a formula.
  const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
  const url = URL.createObjectURL(new Blob(["\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "attendance-import.csv";
  a.click();
  URL.revokeObjectURL(url);
}
