"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ClipboardList, Download, Plus, RotateCcw, Trash } from "@/components/icons";
import { Badge, Button, Card, Checkbox, ConfirmationDialog, IconButton, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { getErrorMessage } from "@/lib/api/errors";
import { ChoiceSelect } from "@/features/students/shared";
import { certificatesApi, semesterLabel, SPECIAL_CODES, type Calc, type ScoreRow } from "./api";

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
  letter: string | null;
  history: NonNullable<ScoreRow["history"]>;
};

export type Semesters = Record<number, Row[]>;

const DEFAULT_CREDITS = "3";
const SPECIAL_OPTIONS = SPECIAL_CODES.map((c) => ({ value: c, label: c }));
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
  setup,
  errors,
}: {
  semesters: Semesters;
  onChange: (no: number, rows: Row[]) => void;
  /** 4 for Associate, 8 for Bachelor. */
  max: number;
  calc: Calc;
  setup: SetupArgs;
  errors: Record<string, string>;
}) {
  return (
    <section aria-labelledby="scores-title" className="flex flex-col gap-4">
      <h2 id="scores-title" className="flex items-center gap-2 text-base font-semibold">
        <ClipboardList className="size-4 text-fg-muted" aria-hidden="true" /> Scores
        <span className="text-sm font-normal text-fg-muted">
          · Cumulative GPA {calc.cumulative.gpa === null ? "—" : calc.cumulative.gpa.toFixed(2)} · {calc.cumulative.credits_completed.toFixed(2)} credits completed
        </span>
      </h2>
      {Array.from({ length: max / 2 }, (_, i) => i + 1).map((year) => (
        <div key={year} className="grid gap-4 lg:grid-cols-2">
          {[1, 2].map((s) => {
            const no = (year - 1) * 2 + s;
            return (
              <SemesterForm
                key={no}
                no={no}
                rows={semesters[no] ?? []}
                onChange={(rows) => onChange(no, rows)}
                calc={calc}
                setup={setup}
                errors={errors}
              />
            );
          })}
        </div>
      ))}
    </section>
  );
}

function SemesterForm({
  no,
  rows,
  onChange,
  calc,
  setup,
  errors,
}: {
  no: number;
  rows: Row[];
  onChange: (rows: Row[]) => void;
  calc: Calc;
  setup: SetupArgs;
  errors: Record<string, string>;
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [pendingLoad, setPendingLoad] = useState<Row[] | null>(null);
  const totals = calc.semesters.find((t) => t.semester_no === no);
  const year = Math.ceil(no / 2);
  const canSpecial = SPECIAL_SEMESTERS.includes(no);

  const patch = (index: number, change: Partial<Row>) => onChange(rows.map((r, i) => (i === index ? { ...r, ...change } : r)));
  const move = (index: number, by: -1 | 1) => {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };

  // A retake is a new attempt in the same slot: the saved attempt moves into history and a fresh row takes its place.
  const retake = (index: number) => {
    const row = rows[index];
    if (!row.id) return;
    const old = { id: row.id, credits: Number(row.credits), score: row.score === "" ? null : Number(row.score), special_code: row.special_code || null, letter: row.letter };
    patch(index, { id: undefined, retake_of_id: row.id, score: "", special_code: "", letter: null, history: [...row.history, old] });
  };
  // Undoing a retake brings the previous attempt back as the row (the server then removes the retake).
  const undoRetake = (index: number) => {
    const row = rows[index];
    const last = row.history[row.history.length - 1];
    if (!last) return;
    patch(index, {
      id: last.id,
      retake_of_id: undefined,
      credits: String(last.credits),
      score: last.score === null ? "" : String(last.score),
      special_code: last.special_code ?? "",
      letter: last.letter,
      history: row.history.slice(0, -1),
    });
  };

  const loadFromSetup = async () => {
    setLoading(true);
    try {
      const res = await certificatesApi.setupSubjects({ semester: no, ...setup });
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

  const hasSetup = setup.major.trim() !== "" && setup.degree !== "";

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
          disabled={!hasSetup}
          title={hasSetup ? "Fill this semester from Academic Setup > Subjects" : "Type the major and choose the degree first"}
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
          const letter = calc.letters?.[String(no)]?.[String(i)]?.letter ?? row.letter;
          return (
            <div key={row.key} className="rounded-lg border border-border p-2.5">
              {row.history.map((h, n) => (
                <p key={h.id} className="mb-1.5 text-xs text-fg-muted">
                  Attempt {n + 1}: <span className="line-through">{h.score ?? h.special_code ?? "—"}</span> {h.letter ? `(${h.letter})` : ""} · replaced by the latest
                </p>
              ))}
              <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
                <MiniInput label="Code" value={row.code} onChange={(v) => patch(i, { code: v })} disabled={isRetake} maxLength={30} />
                <MiniInput label="Course title" value={row.title} onChange={(v) => patch(i, { title: v })} disabled={isRetake} error={err("title")} />
              </div>
              <div className="mt-2 grid grid-cols-[4rem_5rem_6rem_minmax(0,1fr)] items-end gap-2">
                <MiniInput label="Credits" value={row.credits} onChange={(v) => patch(i, { credits: v })} inputMode="decimal" error={err("credits")} />
                <MiniInput
                  label="Score"
                  value={row.score}
                  onChange={(v) => patch(i, { score: v, special_code: v.trim() ? "" : row.special_code })}
                  inputMode="decimal"
                  error={badScore ? "0–100" : err("score")}
                />
                <ChoiceSelect
                  aria-label="Special code"
                  label={<span className="text-xs">Or code</span>}
                  emptyLabel="—"
                  value={row.special_code}
                  onChange={(v) => patch(i, { special_code: v, score: v ? "" : row.score })}
                  options={SPECIAL_OPTIONS}
                  error={err("special_code")}
                />
                <div className="flex min-h-9 items-center justify-end gap-1" aria-label="Grade">
                  {letter ? <Badge tone={letter === "F" || ["R", "U", "WF"].includes(letter) ? "danger" : "primary"}>{letter}</Badge> : <span className="text-xs text-fg-subtle">Grade</span>}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  {canSpecial && !isRetake && <Checkbox label={<span className="text-xs">Internship, thesis, report…</span>} checked={row.is_special} onCheckedChange={(on) => patch(i, { is_special: on })} />}
                  {isRetake ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => undoRetake(i)}>
                      Undo retake
                    </Button>
                  ) : (
                    <Button type="button" size="sm" variant="ghost" leftIcon={RotateCcw} disabled={!row.id} title={row.id ? "Enter a new attempt; the old one stays in history" : "Save first, then mark a retake"} onClick={() => retake(i)}>
                      Retake
                    </Button>
                  )}
                </div>
                <div className="flex items-center">
                  <IconButton type="button" size="sm" variant="ghost" icon={ArrowUp} label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                  <IconButton type="button" size="sm" variant="ghost" icon={ArrowDown} label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)} />
                  <IconButton type="button" size="sm" variant="ghost" icon={Trash} label="Remove subject" className="text-danger" onClick={() => onChange(rows.filter((_, n) => n !== i))} />
                </div>
              </div>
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

function MiniInput({ label, value, onChange, error, disabled, inputMode, maxLength }: { label: string; value: string; onChange: (v: string) => void; error?: string; disabled?: boolean; inputMode?: "decimal"; maxLength?: number }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-medium text-fg-muted">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        inputMode={inputMode}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        className={cn(
          "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70",
          error && "border-danger",
        )}
      />
      {error && <span className="text-xs text-danger">{error}</span>}
    </label>
  );
}
