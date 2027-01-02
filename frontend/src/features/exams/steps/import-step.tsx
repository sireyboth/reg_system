"use client";

import { useState } from "react";
import {
  ArrowRight,
  CircleCheck,
  CircleExclamationPoint,
  CircleX,
  Download,
  FileSpreadsheet,
  FileUp,
  Info,
  Sparkles,
  TriangleExclamationPoint,
  Upload,
  type IconComponent,
} from "@/components/icons";
import { Badge, Button, Card, SearchInput, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { downloadFile } from "@/features/students/api";
import { matches } from "../shared";
import { Callout, CardHeading, SegmentedTabs, ToneIcon, toneStyle, type Tone } from "../ui";
import { examsApi, type ExamImportReport, type ExamPeriodDetail, type ExamSubject, type ImportProblem, type Lecturer } from "../api";

/**
 * Exam student file: Check file (nothing saved) shows what will happen and asks about names the
 * system does not know; Save import then saves with those choices.
 */
export function ImportStep({ period, onImported, onNext }: { period: ExamPeriodDetail; onImported: () => void; onNext: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ExamImportReport | null>(null);
  const [result, setResult] = useState<ExamImportReport | null>(null);
  const [mappings, setMappings] = useState<Record<string, number | string>>({});
  const [tab, setTab] = useState<"problems" | "all">("problems");
  const [dragging, setDragging] = useState(false);
  const pick = (next: File | null) => {
    setFile(next);
    setPreview(null);
    setResult(null);
  };
  const lecturers = useRequest((s) => examsApi.setupList<Lecturer>("lecturers", s), "lecturers");
  const subjects = useRequest((s) => examsApi.setupList<ExamSubject>("subjects", s), "subjects");

  const asReport = (err: unknown) => {
    if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) {
      return err.data as ExamImportReport;
    }
    throw err;
  };

  const check = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return examsApi.importFile(period.id, file, true, {}).catch(asReport);
  }, {
    onSuccess: (report) => {
      setPreview(report);
      setResult(null);
      setMappings(Object.fromEntries(report.unknown.map((u) => [u.key, u.choice])));
    },
  });

  const save = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return examsApi.importFile(period.id, file, false, mappings);
  }, {
    onSuccess: (report) => {
      setResult(report);
      setPreview(null);
      onImported();
      toast.success("Import saved", { description: `${report.ready} subject registrations for ${report.students} students.` });
    },
  });

  // .xlsx from the backend: Major, Subject, Lecturer and Batch are drop-downs of the names already in the system.
  const template = useAsyncAction(() => downloadFile("/exam-import-template", {}, "exam-import-template.xlsx"), {
    onError: (err) => toast.error("Could not download the template", { description: getErrorMessage(err) }),
  });

  if (!can("exam-periods.import")) {
    return <Card title="Import" description="You do not have permission to import student files." />;
  }

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const error = check.error ?? save.error;

  return (
    <div className="flex flex-col gap-5">
      <Card
        className="exam-accent-top"
        title={<CardHeading icon={FileUp} tone="blue">Import student file</CardHeading>}
        description="One row per student and subject."
        actions={
          <Button size="sm" variant="outline" leftIcon={Download} onClick={() => void template.run()} loading={template.pending} loadingText="Preparing…">
            Template
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped && !busy) pick(dropped);
            }}
            className={cn(
              "group relative flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-all",
              dragging
                ? "border-primary bg-primary-soft"
                : file
                  ? "border-success/50 bg-success-soft/40"
                  : "border-border-strong bg-surface-muted hover:border-primary hover:bg-primary-soft/50",
              busy && "pointer-events-none opacity-60",
            )}
          >
            <input
              aria-label="Student file"
              type="file"
              accept=".xlsx,.csv"
              disabled={busy}
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
            {file ? (
              <>
                <ToneIcon icon={FileSpreadsheet} tone="green" size="lg" />
                <div>
                  <p className="font-semibold">{file.name}</p>
                  <p className="text-xs text-fg-muted">{(file.size / 1024).toFixed(1)} KB · click or drop to choose another file</p>
                </div>
              </>
            ) : (
              <>
                <span className="exam-active grid size-12 place-items-center rounded-2xl transition-transform group-hover:-translate-y-0.5">
                  <Upload className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">
                    Drop the file here or <span className="text-primary underline underline-offset-2">browse</span>
                  </p>
                  <p className="text-xs text-fg-muted">.xlsx or .csv</p>
                </div>
              </>
            )}
          </label>
          <p className="flex items-start gap-2 text-xs text-fg-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Columns (any order, English or Khmer headers): N.O, Full Name, Student ID, Phone Number, Major, Subject, Lecturer, Batch. Rows already
              imported into this exam are skipped, so the same file can be imported again safely.
            </span>
          </p>
          {!!error && <Callout tone="danger" icon={CircleExclamationPoint}>{getErrorMessage(error)}</Callout>}
          <div className="flex flex-wrap gap-2">
            <Button variant={preview ? "outline" : "primary"} leftIcon={Sparkles} onClick={() => void check.run()} loading={check.pending} loadingText="Checking…" disabled={!file || busy}>
              Check file
            </Button>
            {preview && !preview.fatal && (
              <Button onClick={() => void save.run()} loading={save.pending} loadingText="Saving…" disabled={preview.ready === 0}>
                {preview.ready === 0 ? "Nothing new to import" : `Save import (${preview.ready} rows)`}
              </Button>
            )}
            {result && (
              <Button rightIcon={ArrowRight} onClick={onNext}>
                Go to payment
              </Button>
            )}
          </div>
        </div>
      </Card>

      {report?.fatal && <Callout tone="danger" icon={CircleExclamationPoint} title="This file cannot be imported">{report.fatal}</Callout>}

      {report && !report.fatal && (
        <>
          <Callout
            tone={report.dry_run ? "info" : "success"}
            icon={report.dry_run ? Info : CircleCheck}
            title={report.dry_run ? `Check of ${report.file_name}` : `Saved ${report.file_name}`}
          >
            {report.dry_run
              ? "Nothing has been saved yet. Review the results below, then click Save import."
              : `${report.new_students} new students, ${report.new_subjects} new subjects, ${report.new_lecturers} new lecturers.`}
          </Callout>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile icon={CircleCheck} label={report.dry_run ? "Ready" : "Imported"} value={report.ready} tone="green" />
            <Tile icon={Info} label="Names to confirm" value={report.unknown.length} tone="blue" />
            <Tile icon={TriangleExclamationPoint} label="Already imported, skipped" value={report.already_imported} tone="orange" />
            <Tile icon={CircleX} label="Errors, skipped" value={report.errors} tone="rose" />
          </div>

          {report.dry_run && report.unknown.length > 0 && (
            <Card
              title={<CardHeading icon={Sparkles} tone="purple">Names the system does not know yet</CardHeading>}
              description="Link or create. Remembered next time."
            >
              <div className="flex flex-col gap-2">
                {report.unknown.map((u) => {
                  const list = u.kind === "lecturer" ? lecturers.data ?? [] : subjects.data ?? [];
                  const sameAs = report.unknown
                    .filter((o) => o.kind === u.kind && o.key !== u.key && !String(mappings[o.key] ?? o.choice).startsWith("as:"))
                    .map((o) => ({ value: `as:${o.key}`, label: `Same as “${o.text}” (new in this file)${u.same_as === o.text ? " (suggested)" : ""}` }));
                  const options = [
                    { value: "new", label: `Create new ${u.kind}` },
                    ...sameAs,
                    ...list.map((x) => ({ value: String(x.id), label: x.name_en + (x.id === u.suggestion?.id ? " (suggested)" : "") })),
                  ];
                  return (
                    <div key={u.key} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-muted p-3">
                      <Badge tone={u.kind === "lecturer" ? "info" : "primary"}>{u.kind === "lecturer" ? "Lecturer" : "Subject"}</Badge>
                      <span className="min-w-48 text-sm">
                        &ldquo;{u.text}&rdquo; <span className="text-fg-muted">in {u.rows} rows</span>
                      </span>
                      <span className="text-sm text-fg-muted">becomes</span>
                      <Select
                        aria-label={`What "${u.text}" means`}
                        options={options}
                        value={String(mappings[u.key] ?? "new")}
                        onValueChange={(v) => setMappings((m) => ({ ...m, [u.key]: v === "new" || v.startsWith("as:") ? v : Number(v) }))}
                        containerClassName="min-w-64 flex-1"
                      />
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          <ProblemTable problems={report.problems} tab={tab} onTab={setTab} limit={report.details_limit} />
        </>
      )}
    </div>
  );
}

function Tile({ icon, label, value, tone }: { icon: IconComponent; label: string; value: number; tone: Tone }) {
  return (
    <div className="exam-stat flex items-center gap-3 p-4" style={toneStyle(tone)}>
      <ToneIcon icon={icon} tone={tone} />
      <div className="min-w-0">
        <p className="text-[13px] text-fg-muted">{label}</p>
        <p className={cn("text-2xl font-bold tabular-nums", value === 0 && "text-fg-subtle")}>{value}</p>
      </div>
    </div>
  );
}

function ProblemTable({ problems, tab, onTab, limit }: { problems: ImportProblem[]; tab: "problems" | "all"; onTab: (t: "problems" | "all") => void; limit: number }) {
  const [q, setQ] = useState("");
  const shown = (tab === "problems" ? problems.filter((p) => p.kind !== "warning") : problems).filter((p) =>
    matches(q, p.row, p.student_code, p.full_name, p.major, p.subject, p.lecturer, p.batch, p.message),
  );
  if (problems.length === 0) {
    return <Callout tone="success" icon={CircleCheck} title="Every row is valid." />;
  }
  return (
    <Card flush>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <SegmentedTabs
          value={tab}
          onChange={onTab}
          items={[
            { id: "problems", label: `Skipped rows (${problems.filter((p) => p.kind !== "warning").length})` },
            { id: "all", label: `All notes (${problems.length})` },
          ]}
        />
        <SearchInput className="ml-auto sm:max-w-xs" placeholder="Search ID, name, subject…" onSearch={setQ} />
      </div>
      <div className="max-h-[480px] overflow-auto">
        <table className="dt-stack w-full text-sm sm:min-w-[960px]">
          <thead className="sticky top-0 bg-surface-muted text-left text-xs text-fg-muted">
            <tr className="border-b border-border">
              {["Row", "Student ID", "Full name", "Major", "Subject", "Lecturer", "Batch", "Result"].map((h) => (
                <th key={h} data-plain className="px-3 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((p, i) => (
              <tr key={i} className="border-b border-border transition-colors last:border-0 hover:bg-surface-hover">
                <td data-label="Row" className="px-3 py-2 tabular-nums text-fg-muted">{p.row}</td>
                <td data-label="Student ID" className="px-3 py-2 tabular-nums">{p.student_code ?? "—"}</td>
                <td data-label="Full name" className="px-3 py-2">{p.full_name ?? "—"}</td>
                <td data-label="Major" className="px-3 py-2 text-fg-muted">{p.major ?? "—"}</td>
                <td data-label="Subject" className="px-3 py-2">{p.subject ?? "—"}</td>
                <td data-label="Lecturer" className="px-3 py-2">{p.lecturer ?? "—"}</td>
                <td data-label="Batch" className="px-3 py-2 text-fg-muted">{p.batch ?? "—"}</td>
                <td className="px-3 py-2">
                  <Badge tone={p.kind === "error" ? "danger" : p.kind === "skip" ? "neutral" : "warning"}>{p.message}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {problems.length >= limit && <p className="p-3 text-xs text-fg-muted">Only the first {limit} notes are listed.</p>}
    </Card>
  );
}
