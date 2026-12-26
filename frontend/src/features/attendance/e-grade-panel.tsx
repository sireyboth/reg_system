"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Eye, GraduationCap, Info, Pencil } from "@/components/icons";
import { Button, Card, ErrorState, Skeleton, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { attendanceApi, type GradeField, type GradeSheet, type GradeStudent } from "./api";
import { GradeMaxModal } from "./grade-max-modal";
import { AlertBadge, NoMatch, scoreText, type ListedStudent } from "./ui";

type Column = { field: GradeField | "remark"; label: string; title: string; max?: keyof GradeSheet["max"] };

/** The columns the lecturer types in, in the order of the registrar's E-Grade. */
const COLUMNS: Column[] = [
  { field: "attendance", label: "Att.", title: "Attendance", max: "attendance" },
  { field: "homework_1", label: "HW 1", title: "Homework, test or quiz 1", max: "homework" },
  { field: "homework_2", label: "HW 2", title: "Homework, test or quiz 2", max: "homework" },
  { field: "homework_3", label: "HW 3", title: "Homework, test or quiz 3", max: "homework" },
  { field: "assignment", label: "Assign.", title: "Assignment or project", max: "assignment" },
  { field: "midterm", label: "Mid-Term", title: "Mid-term exam", max: "midterm" },
  { field: "final", label: "Final", title: "Semester exam", max: "final" },
];

const everyone = () => true;

/** The scores of the class. With no students yet, or on request, a made-up sample shows what a filled list looks like. */
export function EGradePanel({ classId, canUpdate, shown }: { classId: number; canUpdate: boolean; shown: (s: ListedStudent) => boolean }) {
  const request = useRequest((signal) => attendanceApi.grades(classId, signal), ["attendance-grades", classId]);
  const [adjusting, setAdjusting] = useState(false);
  const [sampling, setSampling] = useState(false);

  if (request.error && !request.data) return <ErrorState title="Could not load the E-Grade" error={request.error} onRetry={request.refetch} />;
  if (!request.data) return <Skeleton className="h-80 rounded-2xl" />;
  const { max, students, sample } = request.data;
  const empty = students.length === 0;
  const showSample = empty || sampling;

  return (
    <Card
      flush
      title="Official E-Grade"
      description="Type a score and press Enter to go down: each score is saved by itself. Attendance is counted from the marks (P 1, E 0.5, U -1, every 3 L -1) and turned into its share of the 100; type over it to change it, clear it to go back."
      actions={
        <div className="flex flex-wrap justify-end gap-2">
          {!empty && (
            <Button variant="ghost" size="sm" leftIcon={sampling ? GraduationCap : Eye} onClick={() => setSampling((v) => !v)}>
              {sampling ? "My students" : "See a sample"}
            </Button>
          )}
          {canUpdate && (
            <Button variant="outline" size="sm" leftIcon={Pencil} onClick={() => setAdjusting(true)}>
              Adjust marks
            </Button>
          )}
        </div>
      }
    >
      {showSample && (
        <div className="p-3 sm:p-4">
          <Callout tone="info" icon={Info} title={empty ? "This is a sample: your class has no students yet" : "This is a sample"}>
            These students and scores are made up, to show how a filled list looks. They are not saved or exported.{empty && " Your own students appear here when they are on the class list."}
          </Callout>
        </div>
      )}
      {showSample && <GradeTable key={`sample-${JSON.stringify(max)}`} classId={classId} max={max} students={sample} canUpdate={false} shown={everyone} />}
      {/* Kept while the sample is shown: its rows hold the scores typed since the page was opened. */}
      {!empty && (
        <div hidden={sampling}>
          <GradeTable key={JSON.stringify(max)} classId={classId} max={max} students={students} canUpdate={canUpdate} shown={shown} />
        </div>
      )}
      {adjusting && (
        <GradeMaxModal
          classId={classId}
          sheet={request.data}
          onClose={() => setAdjusting(false)}
          onSaved={() => {
            setAdjusting(false);
            request.refetch();
          }}
        />
      )}
    </Card>
  );
}

function GradeTable({ classId, max, students, canUpdate, shown }: { classId: number; max: GradeSheet["max"]; students: GradeStudent[]; canUpdate: boolean; shown: (s: ListedStudent) => boolean }) {
  const table = useRef<HTMLTableElement>(null);
  const th = "border-b border-border px-1.5 py-2 text-center text-xs font-semibold text-fg-muted whitespace-nowrap";
  const cap = (n: number | undefined) => <span className="block text-[11px] font-normal text-info">/{n}</span>;

  // Enter and the up / down arrows move in the column, like Excel.
  const move = (e: KeyboardEvent<HTMLTableElement>) => {
    const input = e.target as HTMLInputElement;
    const step = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || !input.dataset.col) return;
    e.preventDefault();
    // Rows hidden by the search are skipped.
    const column = [...(table.current?.querySelectorAll<HTMLInputElement>(`tr:not([hidden]) input[data-col="${input.dataset.col}"]`) ?? [])];
    const next = column[column.indexOf(input) + step];
    if (next) {
      next.focus();
      next.select();
    } else input.blur();
  };

  return (
    <div className="overflow-x-auto">
      <table ref={table} onKeyDown={move} className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className={cn(th, "w-10")}>Nº</th>
            <th className={cn(th, "sticky left-0 z-10 min-w-40 border-r bg-surface text-left sm:min-w-52")}>Name</th>
            <th className={cn(th, "text-left")}>ID</th>
            {COLUMNS.flatMap((c) => [
              <th key={c.field} className={th} title={c.title}>
                {c.label}
                {cap(max[c.max!])}
              </th>,
              ...(c.field === "homework_3"
                ? [
                    <th key="homework" className={cn(th, "bg-surface-muted")} title="Average of the homework scores typed so far">
                      HW avg
                      {cap(max.homework)}
                    </th>,
                  ]
                : []),
            ])}
            <th className={cn(th, "bg-surface-muted")}>
              Total
              {cap(Object.values(max).reduce((a, b) => a + b, 0))}
            </th>
            <th className={th}>Grade</th>
            <th className={th}>GPA</th>
            <th className={th}>Result</th>
            <th className={cn(th, "min-w-52 text-left")}>Lec. remark</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s, i) => (
            <GradeRow key={s.id} hidden={!shown(s)} classId={classId} index={i} initial={s} max={max} canUpdate={canUpdate} />
          ))}
        </tbody>
      </table>
      {!students.some(shown) && <NoMatch />}
    </div>
  );
}

function GradeRow({ classId, index, initial, max, canUpdate, hidden }: { classId: number; index: number; hidden: boolean; initial: GradeStudent; max: GradeSheet["max"]; canUpdate: boolean }) {
  const toast = useToast();
  const [row, setRow] = useState(initial);
  /** What is typed and not saved yet, per column. */
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [bad, setBad] = useState<Record<string, boolean>>({});
  // One request at a time per student, in the order typed, so an older answer never replaces a newer one.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const saved = (field: Column["field"]) => {
    const v = field === "attendance" ? row.attendance_typed : row[field];
    return v === null ? "" : typeof v === "number" ? scoreText(v) : v;
  };

  const save = (column: Column) => {
    const { field } = column;
    const text = draft[field]?.trim();
    if (text === undefined) return;
    const clear = () =>
      setDraft((d) => {
        if (d[field]?.trim() !== text) return d; // typed again meanwhile
        const rest = { ...d };
        delete rest[field];
        return rest;
      });
    if (text === saved(field)) {
      setBad((b) => ({ ...b, [field]: false }));
      return clear();
    }
    const limit = column.max ? max[column.max] : null;
    const value = limit === null ? text || null : text === "" ? null : Number(text.replace(",", "."));
    if (limit !== null && typeof value === "number" && !(value >= 0 && value <= limit)) {
      setBad((b) => ({ ...b, [field]: true }));
      toast.error(`${column.title}: type a number from 0 to ${limit}`);
      return;
    }
    setBad((b) => ({ ...b, [field]: false }));
    queue.current = queue.current.then(() =>
      attendanceApi
        .saveGrade(classId, row.id, { [field]: value })
        .then((result) => {
          setRow((r) => ({ ...r, ...result }));
          clear();
        })
        .catch((e) => {
          setBad((b) => ({ ...b, [field]: true }));
          toast.error(`${row.name_en ?? row.student_code}: not saved`, { description: getErrorMessage(e) });
        }),
    );
  };

  const cell = "border-b border-border px-1 py-1 text-center tabular-nums";
  const input = (column: Column) => {
    const { field } = column;
    const wide = field === "remark";
    return (
      <input
        aria-label={`${column.title}, ${row.name_en ?? row.student_code}`}
        aria-invalid={bad[field] || undefined}
        inputMode={wide ? undefined : "decimal"}
        maxLength={wide ? 255 : 6}
        data-col={field}
        disabled={!canUpdate}
        placeholder={field === "attendance" && row.attendance_counted !== null ? scoreText(row.attendance_counted) : ""}
        value={draft[field] ?? saved(field)}
        onChange={(e) => setDraft((d) => ({ ...d, [field]: e.target.value }))}
        onFocus={(e) => e.target.select()}
        onBlur={() => save(column)}
        className={cn(
          "h-9 rounded-md border bg-surface px-1.5 text-sm outline-none transition-colors placeholder:text-fg focus-visible:shadow-[var(--focus-ring)] disabled:border-transparent disabled:bg-transparent",
          wide ? "w-full min-w-48 text-left" : "w-14 text-center tabular-nums",
          bad[field] ? "border-danger bg-danger-soft" : draft[field] !== undefined ? "border-primary" : "border-border",
        )}
      />
    );
  };

  return (
    // Hidden, not removed: the row holds the scores saved since the page was opened.
    <tr hidden={hidden}>
      <td className={cn(cell, "text-xs text-fg-muted")}>{index + 1}</td>
      <td className="sticky left-0 z-10 border-b border-r border-border bg-surface px-2 py-1.5">
        <p className="font-medium leading-tight">{row.name_en || row.name_kh}</p>
        <p className="text-xs text-fg-muted">{[row.major, row.degree].filter(Boolean).join(" · ")}</p>
        {row.alert && (
          <div className="mt-1">
            <AlertBadge alert={row.alert} />
          </div>
        )}
      </td>
      <td className={cn(cell, "text-left text-xs")}>{row.student_code}</td>
      {COLUMNS.flatMap((c) => [
        <td key={c.field} className={cell}>
          {input(c)}
          {c.field === "attendance" && row.attendance_sessions > 0 && (
            <span className="block text-[11px] leading-tight text-fg-muted" title="Points from the attendance marks">
              {scoreText(row.attendance_points)} of {row.attendance_sessions}
            </span>
          )}
        </td>,
        ...(c.field === "homework_3"
          ? [
              <td key="homework" className={cn(cell, "bg-surface-muted")}>
                {scoreText(row.homework)}
              </td>,
            ]
          : []),
      ])}
      <td className={cn(cell, "bg-surface-muted font-bold")}>{scoreText(row.total)}</td>
      <td className={cn(cell, "font-bold", !row.passed && "text-danger")}>{row.letter}</td>
      <td className={cell}>{row.grade_point.toFixed(1)}</td>
      <td className={cell}>
        <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", row.passed ? "bg-success-soft text-success-soft-fg" : "bg-danger-soft text-danger-soft-fg")}>{row.passed ? "Pass" : "Fail"}</span>
      </td>
      <td className={cn(cell, "text-left")}>{input({ field: "remark", label: "Lec. remark", title: "Lecturer's remark" })}</td>
    </tr>
  );
}
