"use client";

import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { ClipboardList, Download, Plus, Trash } from "@/components/icons";
import { Button, Card, Checkbox, ConfirmationDialog, IconButton, Input, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { getErrorMessage } from "@/lib/api/errors";
import { ChoiceSelect } from "@/features/students/shared";
import { certificatesApi, semesterLabel, type Calc, type CourseSuggestion, type SetupSource, type GradeScaleData, type ScoreRow } from "./api";
import { CourseInput } from "./course-input";
import { courseFill, normalizeCode, savedTitleHint } from "./course-helpers";
import { MiniInput } from "./mini-input";
import { gradePreview, parseCourseClipboard } from "./score-helpers";

/** A score row in the browser. score and credits stay text so "70." and "2.5" can be typed. */
export type Row = {
  key: string;
  id?: number;
  retake_of_id?: number | null;
  code: string;
  title: string;
  credits: string;
  score: string;
  special_code: string;
  is_special: boolean;
  /** True once someone typed in Credits: a saved course never overwrites it. Not sent to the server. */
  creditsTyped?: boolean;
  letter: string | null;
  history: NonNullable<ScoreRow["history"]>;
};

export type Semesters = Record<number, Row[]>;

const DEFAULT_CREDITS = "3";
const SPECIAL_SEMESTERS = [7, 8];

let nextKey = 0;
export const newKey = () => `r${++nextKey}`;

export function rowFromServer(r: ScoreRow): Row {
  return {
    key: newKey(),
    id: r.id,
    retake_of_id: r.retake_of_id ?? null,
    code: r.code ?? "",
    title: r.title,
    credits: String(r.credits ?? DEFAULT_CREDITS),
    score: r.score === null ? "" : String(r.score),
    special_code: r.special_code ?? "",
    is_special: r.is_special,
    letter: r.letter ?? null,
    history: r.history ?? [],
  };
}

const blankRow = (): Row => ({ key: newKey(), code: "", title: "", credits: DEFAULT_CREDITS, score: "", special_code: "", is_special: false, letter: null, history: [] });

/** What the server stores for a row (score or special code, never both). */
export function rowPayload(r: Row, previewing = false) {
  return {
    id: r.id,
    retake_of_id: r.retake_of_id ?? undefined,
    code: r.code.trim() || null,
    // A preview must not fail on a half-typed row, and the title of a retake is taken from the original.
    title: r.title.trim() || (previewing ? "—" : r.title),
    credits: r.credits.trim() === "" ? null : Number(r.credits),
    score: r.score.trim() === "" ? null : Number(r.score),
    special_code: r.special_code || null,
    is_special: r.is_special,
  };
}

export type SetupArgs = { major: string; degree: string; batch: string };

/**
 * Year 1..N, each with Semester I | Semester II side by side (stacked on narrow screens), like the printed
 * transcript. The order of the rows is the print order. Letter, grade point, GPA and credits are calculated by the
 * server and only shown here.
 */
export function ScoresSection({
  semesters,
  onChange,
  max,
  calc,
  gradeScale,
  transfers,
  onTransferChange,
  setup,
  errors,
}: {
  semesters: Semesters;
  /** Institution per transferred year. A transferred year has no scores here, so its inputs are disabled. */
  transfers: Record<string, string>;
  onTransferChange: (year: number, value: string) => void;
  onChange: (no: number, rows: Row[]) => void;
  /** 4 for Associate, 8 for Bachelor. */
  max: number;
  calc: Calc;
  gradeScale?: GradeScaleData;
  setup: SetupArgs;
  errors: Record<string, string>;
}) {
  const years = max / 2;
  const [chosenYear, setChosenYear] = useState(1);
  // A shorter degree (Associate) can leave the chosen year out of range: fall back to the last year.
  const year = Math.min(chosenYear, years);
  const transferred = (transfers[String(year)] ?? "").trim() !== "";

  // Only one year's two semesters are on screen, so the dropdown says which other years hold subjects or errors.
  const yearOptions = Array.from({ length: years }, (_, i) => i + 1).map((y) => {
    const nos = [(y - 1) * 2 + 1, (y - 1) * 2 + 2];
    const subjects = nos.reduce((sum, no) => sum + (semesters[no]?.length ?? 0), 0);
    const hasError = nos.some((no) => Object.keys(errors).some((k) => k.startsWith(`${no}.`)));
    return { value: String(y), label: `Year ${y}${subjects ? ` · ${subjects} subject${subjects === 1 ? "" : "s"}` : ""}${hasError ? " · has errors" : ""}` };
  });

  return (
    <section aria-labelledby="scores-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="scores-title" className="flex items-center gap-2 text-base font-semibold">
          <ClipboardList className="size-4 text-fg-muted" aria-hidden="true" /> Scores
          <span className="text-sm font-normal text-fg-muted">
            · Cumulative GPA {calc.cumulative.gpa === null ? "—" : calc.cumulative.gpa.toFixed(2)} · {calc.cumulative.credits_completed.toFixed(2)} credits completed
          </span>
        </h2>
        <ChoiceSelect id="scores-year" aria-label="Year" required options={yearOptions} value={String(year)} onChange={(v) => setChosenYear(Number(v))} containerClassName="w-full sm:w-64" />
      </div>
      <Input
        id={`transfer-${year}`}
        label={`Year ${year}: transferred from`}
        hint="Leave empty if the student studied this year here. When filled, the transcript prints “Transfer from …” and the scores below are disabled."
        maxLength={150}
        value={transfers[String(year)] ?? ""}
        onChange={(e) => onTransferChange(year, e.target.value)}
      />
      {/* disabled on a fieldset disables every input, button and select inside it. */}
      <fieldset disabled={transferred} className={cn("grid min-w-0 gap-4 lg:grid-cols-2", transferred && "opacity-50")}>
        {[1, 2].map((s) => {
          const no = (year - 1) * 2 + s;
          return <SemesterForm key={no} no={no} rows={semesters[no] ?? []} onChange={(rows) => onChange(no, rows)} calc={calc} gradeScale={gradeScale} setup={setup} errors={errors} />;
        })}
      </fieldset>
    </section>
  );
}

function SemesterForm({
  no,
  rows,
  onChange,
  calc,
  gradeScale,
  setup,
  errors,
}: {
  no: number;
  rows: Row[];
  onChange: (rows: Row[]) => void;
  calc: Calc;
  gradeScale?: GradeScaleData;
  setup: SetupArgs;
  errors: Record<string, string>;
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [pendingLoad, setPendingLoad] = useState<Row[] | null>(null);
  const totals = calc.semesters.find((t) => t.semester_no === no);
  const year = Math.ceil(no / 2);
  const canSpecial = SPECIAL_SEMESTERS.includes(no);

  // Row key of the card that was just filled by a paste: its Code and Course title flash for a moment.
  const [flashedKey, setFlashedKey] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  // "ENG102<tab>English II" pasted into Code or Course title fills both. Anything else pastes normally.
  const pasteCourse = (index: number, key: string) => (e: ClipboardEvent<HTMLInputElement>) => {
    const course = parseCourseClipboard(e.clipboardData.getData("text"));
    if (!course) return;
    e.preventDefault();
    patch(index, course);
    // Smart paste keeps the pasted title. If the code is saved, only Credits come from it and a hint shows the saved title.
    void findExact(course.code).then((saved) => {
      if (!saved) return;
      setSavedCourses((m) => ({ ...m, [key]: saved }));
      patchByKey(key, (r) => courseFill(saved, { credits: r.credits, creditsTyped: !!r.creditsTyped }, { title: false }));
    });
    setFlashedKey(key);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashedKey(null), 1200);
  };

  const patch = (index: number, change: Partial<Row>) => onChange(rows.map((r, i) => (i === index ? { ...r, ...change } : r)));

  // The saved course found for each card (by row key), for the "Saved as: ..." hint. Answers of a lookup arrive later,
  // so they patch the CURRENT rows (rowsRef) instead of the rows of the render that started the lookup.
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  });
  const patchByKey = (key: string, change: (row: Row) => Partial<Row>) => onChange(rowsRef.current.map((r) => (r.key === key ? { ...r, ...change(r) } : r)));
  const [savedCourses, setSavedCourses] = useState<Record<string, CourseSuggestion>>({});

  // The saved course whose code is exactly the typed one, or null. Best effort: a failed lookup means "no match".
  const findExact = async (code: string): Promise<CourseSuggestion | null> => {
    const wanted = normalizeCode(code);
    if (wanted.length < 2) return null;
    try {
      const found = await certificatesApi.searchCourses(wanted);
      return found.find((c) => c.code === wanted) ?? null;
    } catch {
      return null;
    }
  };

  /** A suggestion was chosen: fill Code, Title and Credits (credits typed by hand stay). */
  const pickCourse = (row: Row, course: CourseSuggestion) => {
    patchByKey(row.key, (r) => courseFill(course, { credits: r.credits, creditsTyped: !!r.creditsTyped }, { title: true }));
    setSavedCourses((m) => ({ ...m, [row.key]: course }));
  };

  /** Leaving Code: an exact saved code with an empty title fills Title and Credits. */
  const fillFromExactCode = async (row: Row) => {
    if (row.title.trim() !== "" || normalizeCode(row.code) === "") return;
    const course = await findExact(row.code);
    if (!course) return;
    const current = rowsRef.current.find((r) => r.key === row.key);
    if (!current || current.title.trim() !== "") return; // typed something meanwhile
    pickCourse(current, course);
  };

  // Year I is the foundation year: its courses come only from Foundation courses (per batch and major).
  // Year II and up come from Subjects.
  const source: SetupSource = year === 1 ? "foundation" : "subjects";
  const canLoad = setup.major.trim() !== "" && (year === 1 ? setup.batch.trim() !== "" : setup.degree !== "");

  const loadFromSetup = async () => {
    setLoading(true);
    try {
      const res = await certificatesApi.setupSubjects({ source, semester: no, ...setup });
      if (res.data.length === 0) {
        toast.info(res.message ?? "Subjects setup has nothing for this semester.");
        return;
      }
      const loaded = res.data.map<Row>((s) => ({ ...blankRow(), code: s.code ?? "", title: s.title, credits: String(s.credits), is_special: s.is_special && canSpecial }));
      if (rows.length === 0) onChange(loaded);
      else setPendingLoad(loaded);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  };


  return (
    <Card
      className="min-w-0"
      title={
        <span className="flex flex-wrap items-center gap-x-2">
          {semesterLabel(no)} · Year {year} Semester {no % 2 === 1 ? "I" : "II"}
        </span>
      }
      description={
        totals && totals.rows > 0
          ? `GPA ${totals.gpa === null ? "—" : totals.gpa.toFixed(2)} · ${totals.credits_completed.toFixed(2)} credits completed`
          : "No subjects yet"
      }
      actions={
        <Button
          type="button"
          size="sm"
          variant="outline"
          leftIcon={Download}
          onClick={loadFromSetup}
          loading={loading}
          loadingText="Loading…"
          disabled={!canLoad}
          title={
            year === 1
              ? canLoad ? "Fill this semester from Academic Setup > Foundation courses" : "Type the batch and major first"
              : canLoad ? "Fill this semester from Academic Setup > Subjects" : "Type the major and choose the degree first"
          }
        >
          Load from setup
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {rows.map((row, i) => {
          const err = (field: string) => errors[`${no}.${i}.${field}`];
          const scoreNumber = row.score.trim() === "" ? null : Number(row.score);
          const badScore = scoreNumber !== null && (Number.isNaN(scoreNumber) || scoreNumber < 0 || scoreNumber > 100);
          const isRetake = !!row.retake_of_id;
          const result = calc.letters?.[String(no)]?.[String(i)];
          // Live while typing, from the backend scale. Before the scale has loaded, the server preview answer is shown instead.
          const live = gradeScale ? gradePreview(row.score, gradeScale.scale, gradeScale.pass_score) : null;
          const grade = live ?? (scoreNumber === null ? { kind: "empty" as const } : null);
          const flash = flashedKey === row.key;
          const serverLetter = result?.letter ?? row.letter;
          return (
            <div key={row.key} className="rounded-lg border border-border p-2.5">
              {row.history.map((h, n) => (
                <p key={h.id} className="mb-1.5 text-xs text-fg-muted">
                  Attempt {n + 1}: <span className="line-through">{h.score ?? h.special_code ?? "—"}</span> {h.letter ? `(${h.letter})` : ""} · replaced by the latest
                </p>
              ))}
              <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
                <CourseInput
                  field="code"
                  label="Code"
                  value={row.code}
                  onChange={(v) => patch(i, { code: v })}
                  onPick={(c) => pickCourse(row, c)}
                  onExactBlur={() => void fillFromExactCode(row)}
                  onPaste={pasteCourse(i, row.key)}
                  focusAfterPick={`score-${row.key}`}
                  highlight={flash}
                  disabled={isRetake}
                  maxLength={30}
                />
                <CourseInput
                  field="title"
                  label="Course title"
                  value={row.title}
                  onChange={(v) => patch(i, { title: v })}
                  onPick={(c) => pickCourse(row, c)}
                  onPaste={pasteCourse(i, row.key)}
                  focusAfterPick={`score-${row.key}`}
                  highlight={flash}
                  disabled={isRetake}
                  error={err("title")}
                  hint={(() => {
                    const saved = savedTitleHint(savedCourses[row.key], row.code, row.title);
                    return saved ? `Saved as: ${saved}` : undefined;
                  })()}
                />
              </div>
              <div className="mt-2 grid grid-cols-[3.5rem_minmax(4.5rem,1fr)_3.25rem_4.5rem_auto] items-end gap-2">
                <MiniInput label="Credits" value={row.credits} onChange={(v) => patch(i, { credits: v, creditsTyped: true })} inputMode="decimal" error={err("credits")} />
                <MiniInput
                  id={`score-${row.key}`}
                  label="Score"
                  value={row.score}
                  onChange={(v) => patch(i, { score: v, special_code: v.trim() ? "" : row.special_code })}
                  inputMode="decimal"
                  error={badScore ? "0–100" : err("score")}
                />
                {/* Display only: the server calculates and stores the real letter and grade point when saving. */}
                <ReadOnlyField label="GRD" invalid={live?.kind === "invalid"} {...gradeCell(grade, serverLetter, "letter")} />
                <ReadOnlyField label="Grade Point" invalid={live?.kind === "invalid"} {...gradeCell(grade, serverLetter, "point")} />
                <IconButton type="button" size="sm" variant="ghost" icon={Trash} label="Remove subject" className="text-danger" onClick={() => onChange(rows.filter((_, n) => n !== i))} />
              </div>
              {canSpecial && !isRetake && (
                <div className="mt-2">
                  <Checkbox label={<span className="text-xs">Internship, thesis, report…</span>} checked={row.is_special} onCheckedChange={(on) => patch(i, { is_special: on })} />
                </div>
              )}
            </div>
          );
        })}
        <Button type="button" size="sm" variant="outline" leftIcon={Plus} className="self-start" onClick={() => onChange([...rows, blankRow()])}>
          Add subject
        </Button>
      </div>

      <ConfirmationDialog
        open={!!pendingLoad}
        onClose={() => setPendingLoad(null)}
        onConfirm={() => {
          if (pendingLoad) onChange(pendingLoad);
          setPendingLoad(null);
        }}
        title={`Replace the rows of ${semesterLabel(no)}?`}
        description={`${rows.length} subject${rows.length === 1 ? "" : "s"} typed here will be replaced by ${pendingLoad?.length ?? 0} from the setup. Scores typed in them are lost when you save.`}
        confirmLabel="Replace"
        pendingLabel="Replacing…"
      />
    </Card>
  );
}

/** What a read-only grade box shows. An empty score is "—"; a row that holds only a special code (IP, W...) keeps showing that code. */
function gradeCell(grade: ReturnType<typeof gradePreview> | null, serverLetter: string | null | undefined, field: "letter" | "point"): { value: string; tone?: "pass" | "fail" } {
  if (grade?.kind === "graded") {
    return { value: field === "letter" ? grade.letter : grade.gradePoint.toFixed(2), tone: grade.passing ? "pass" : "fail" };
  }
  if (grade?.kind === "invalid") return { value: "Invalid" };
  if (field === "letter" && serverLetter) return { value: serverLetter, tone: ["F", "R", "U", "WF"].includes(serverLetter) ? "fail" : undefined };
  return { value: "—" };
}

function ReadOnlyField({ label, value, tone, invalid }: { label: string; value: string; tone?: "pass" | "fail"; invalid?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="truncate text-xs font-medium text-fg-muted">{label}</span>
      <output
        aria-label={label}
        className={cn(
          "flex h-9 items-center rounded-md border border-border bg-surface-muted px-2.5 text-sm font-medium tabular-nums",
          tone === "pass" && "text-success",
          (tone === "fail" || invalid) && "text-danger",
          !tone && !invalid && "text-fg-muted",
        )}
      >
        {value}
      </output>
    </div>
  );
}
