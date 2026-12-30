"use client";

import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Pencil, Plus, Trash, Upload } from "@/components/icons";
import { Badge, Button, Card, Checkbox, ConfirmationDialog, EmptyState, ErrorState, Modal, RowActions, SearchInput, Skeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { studentsApi, type Course, type FoundationCourse, type FoundationItem, type FoundationList } from "./api";
import { CourseModal } from "./courses-setup";
import { SetupImportModal } from "./setup-import-modal";
import { ChoiceSelect, toOptions, useLookups } from "./shared";

const SEMESTERS = [1, 2] as const;
type Semester = (typeof SEMESTERS)[number];
/** Only the fields the server stores; every save sends these, so none is lost. */
const toItem = ({ course_id, semester_no, is_oriented }: FoundationItem): FoundationItem => ({ course_id, semester_no, is_oriented });
const semesterName = (s: Semester) => (s === 1 ? "Semester I" : "Semester II");

/** Academic Setup > Foundation courses: Foundation Certificate courses. They change between batches, so a list is per batch and major. Every change is saved at once. */
export function FoundationCoursesSetup() {
  const { can } = useAuth();
  const lookups = useLookups();
  const [importing, setImporting] = useState(false);
  // Bumped after an import, so the open list is read again.
  const [version, setVersion] = useState(0);
  /** The batch and major being looked at; null = the overview of the lists that have courses. */
  const [open, setOpen] = useState<{ batchId: number; majorId: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const batches = toOptions(lookups.data?.batches);
  const majors = toOptions(lookups.data?.majors, true);
  const nameOf = (options: { value: string; label: string }[], id: number) => options.find((o) => o.value === String(id))?.label ?? "";

  return (
    <Card
      flush
      title="Foundation courses"
      description="The courses printed on the Foundation Certificate, in Khmer and English."
      actions={
        <div className="flex gap-2">
          {can("academic-setup.create") && (
            <Button size="sm" variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
              Import
            </Button>
          )}
          {can("academic-setup.update") && (
            <Button size="sm" leftIcon={Plus} onClick={() => setAdding(true)}>
              Add
            </Button>
          )}
        </div>
      }
    >
      {open ? (
        <>
          <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
            <Button size="sm" variant="outline" leftIcon={ArrowLeft} onClick={() => setOpen(null)}>
              All lists
            </Button>
            <h3 className="text-sm font-semibold">
              {nameOf(batches, open.batchId)} · {nameOf(majors, open.majorId)}
            </h3>
          </div>
          <CourseList key={`${open.batchId}-${open.majorId}-${version}`} batchId={open.batchId} majorId={open.majorId} batches={batches} majors={majors} />
        </>
      ) : (
        <ListOverview key={version} onOpen={setOpen} />
      )}
      {adding && (
        <ChooseListModal
          batches={batches}
          majors={majors}
          onClose={() => setAdding(false)}
          onChosen={(chosen) => {
            setOpen(chosen);
            setAdding(false);
          }}
        />
      )}
      {importing && (
        <SetupImportModal
          list={{ id: "foundation-courses", label: "Foundation courses" }}
          columns="Batch, Major, Faculty (only if two faculties share the major name), Course code, Semester (1 or 2), Oriented (Yes / No), Sort order"
          onClose={() => setImporting(false)}
          onImported={() => setVersion((v) => v + 1)}
        />
      )}
    </Card>
  );
}

/** Every batch and major that has courses, grouped by batch. */
function ListOverview({ onOpen }: { onOpen: (list: { batchId: number; majorId: number }) => void }) {
  const { data, error, refetch } = useRequest((signal) => studentsApi.foundationLists(signal), "foundation-lists");

  if (error) return <ErrorState description={getErrorMessage(error)} onRetry={refetch} />;
  if (!data) return <div className="p-4"><Skeleton className="h-32 w-full" /></div>;
  if (data.length === 0) return <EmptyState compact icon={BookOpen} title="No foundation courses yet" description="Add a list for a batch and major, or import one." />;

  const byBatch = new Map<number, FoundationList[]>();
  data.forEach((list) => byBatch.set(list.batch_id, [...(byBatch.get(list.batch_id) ?? []), list]));

  return (
    <div className="flex flex-col gap-5 p-4">
      {[...byBatch.values()].map((lists) => (
        <section key={lists[0].batch_id} aria-label={lists[0].batch} className="overflow-hidden rounded-lg border border-border">
          <h3 className="border-b border-border bg-surface-muted px-3 py-2 text-sm font-semibold">{lists[0].batch}</h3>
          <ul>
            {lists.map((list) => (
              <li key={list.major_id} className="border-t border-border first:border-t-0">
                <button
                  type="button"
                  onClick={() => onOpen({ batchId: list.batch_id, majorId: list.major_id })}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-hover"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{list.major}</span>
                    {list.major_kh && <span lang="km" className="block text-xs text-fg-muted">{list.major_kh}</span>}
                  </span>
                  <span className="text-right text-xs tabular-nums text-fg-muted">
                    <span className="block">Semester I: {list.semester_1} · Semester II: {list.semester_2}</span>
                    <span className="block">{list.credits} credits</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-fg-subtle" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** "Add": picks the batch and major whose list to build. It appears in the overview once it has a course. */
function ChooseListModal({
  batches,
  majors,
  onClose,
  onChosen,
}: {
  batches: { value: string; label: string }[];
  majors: { value: string; label: string }[];
  onClose: () => void;
  onChosen: (list: { batchId: number; majorId: number }) => void;
}) {
  const [batchId, setBatchId] = useState("");
  const [majorId, setMajorId] = useState("");

  return (
    <Modal
      open
      title="Add foundation courses"
      description="Choose the batch and major, then add their courses."
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!batchId || !majorId} onClick={() => onChosen({ batchId: Number(batchId), majorId: Number(majorId) })}>
            Continue
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <ChoiceSelect label="Batch" value={batchId} onChange={setBatchId} options={batches} emptyLabel="Choose a batch…" />
        <ChoiceSelect label="Major" value={majorId} onChange={setMajorId} options={majors} emptyLabel="Choose a major…" />
      </div>
    </Modal>
  );
}

function CourseList({
  batchId,
  majorId,
  batches,
  majors,
}: {
  batchId: number;
  majorId: number;
  batches: { value: string; label: string }[];
  majors: { value: string; label: string }[];
}) {
  const { can } = useAuth();
  const toast = useToast();
  const canEdit = can("academic-setup.update");
  const { data, loading, error, refetch } = useRequest((signal) => studentsApi.foundationCourses(batchId, majorId, signal), `foundation-${batchId}-${majorId}`);
  const [editing, setEditing] = useState<FoundationCourse | null>(null);
  /** The semester a brand-new course goes to; null = the "new course" form is closed. */
  const [creatingIn, setCreatingIn] = useState<Semester | null>(null);
  // Where to copy from. Usually the previous batch of the same major, so the major starts as this one.
  const [fromBatch, setFromBatch] = useState("");
  const [fromMajor, setFromMajor] = useState(String(majorId));
  const [confirmingCopy, setConfirmingCopy] = useState(false);
  const canCopy = !!fromBatch && !!fromMajor && (fromBatch !== String(batchId) || fromMajor !== String(majorId));
  const fromLabel = `${batches.find((b) => b.value === fromBatch)?.label} · ${majors.find((m) => m.value === fromMajor)?.label}`;

  const save = useAsyncAction(
    async (items: FoundationItem[]) => {
      await studentsApi.saveFoundationCourses(batchId, majorId, items);
      refetch();
    },
    { onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }) },
  );

  if (error) return <ErrorState description={getErrorMessage(error)} onRetry={refetch} />;
  if (!data) return <div className="p-4"><Skeleton className="h-32 w-full" /></div>;

  const rows = data;
  const busy = save.pending || loading;
  const saveRows = (next: FoundationItem[]) => void save.run(next.map(toItem));
  const add = (course: Course, semester: Semester) => saveRows([...rows, { course_id: course.id, semester_no: semester, is_oriented: false }]);
  const move = (row: FoundationCourse, by: -1 | 1) => {
    const inSemester = rows.filter((r) => r.semester_no === row.semester_no);
    const other = inSemester[inSemester.indexOf(row) + by];
    if (!other) return;
    saveRows(rows.map((r) => (r === row ? other : r === other ? row : r)));
  };

  const copy = async () => {
    const source = await studentsApi.foundationCourses(fromBatch, fromMajor);
    if (source.length === 0) {
      toast.warning("Nothing to copy", { description: `${fromLabel} has no foundation courses yet.` });
      return;
    }
    await save.run(source.map(toItem));
  };

  return (
    <div className="flex flex-col gap-5 p-4">
      {canEdit && (
        <fieldset className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <legend className="px-1 text-[13px] font-semibold">Copy another list</legend>
          <ChoiceSelect label="From batch" value={fromBatch} onChange={setFromBatch} options={batches} emptyLabel="Choose a batch…" />
          <ChoiceSelect label="From major" value={fromMajor} onChange={setFromMajor} options={majors} emptyLabel="Choose a major…" />
          <Button variant="outline" onClick={() => setConfirmingCopy(true)} disabled={!canCopy || busy}>
            Copy
          </Button>
        </fieldset>
      )}

      {SEMESTERS.map((semester) => {
        const list = rows.filter((r) => r.semester_no === semester);
        return (
          <section key={semester} aria-label={semesterName(semester)} className="rounded-lg border border-border">
            <header className="flex items-center justify-between gap-2 border-b border-border bg-surface-muted px-3 py-2">
              <h3 className="text-sm font-semibold">{semesterName(semester)}</h3>
              <span className="text-xs tabular-nums text-fg-muted">
                {list.length} course{list.length === 1 ? "" : "s"} · {list.reduce((sum, r) => sum + r.credits, 0)} credits
              </span>
            </header>
            {list.length === 0 && <p className="px-3 py-3 text-sm text-fg-muted">No courses yet.</p>}
            <ol>
              {list.map((row, i) => (
                <li key={row.course_id} className="flex items-center gap-3 border-b border-border px-3 py-2">
                  <span className="w-24 shrink-0 font-mono text-[13px] font-medium">{row.code}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{row.title}</p>
                    {row.title_kh ? <p lang="km" className="text-xs text-fg-muted">{row.title_kh}</p> : <Badge tone="warning">No Khmer title</Badge>}
                  </div>
                  {canEdit ? (
                    <Checkbox
                      className="shrink-0 items-center text-xs"
                      label="Oriented Subject"
                      checked={row.is_oriented}
                      disabled={busy}
                      onCheckedChange={(on) => saveRows(rows.map((r) => (r === row ? { ...r, is_oriented: on } : r)))}
                    />
                  ) : (
                    row.is_oriented && <Badge tone="info">Oriented Subject</Badge>
                  )}
                  <span className="w-8 shrink-0 text-right text-sm tabular-nums text-fg-muted">{row.credits}</span>
                  {canEdit && (
                    <RowActions
                      subject={row.code}
                      actions={[
                        { id: "edit", label: "Edit course", icon: Pencil, onSelect: () => setEditing(row) },
                        { id: "up", label: "Move up", icon: ArrowUp, disabled: busy, hidden: i === 0, onSelect: () => move(row, -1) },
                        { id: "down", label: "Move down", icon: ArrowDown, disabled: busy, hidden: i === list.length - 1, onSelect: () => move(row, 1) },
                        {
                          id: "semester",
                          label: `Move to ${semesterName(semester === 1 ? 2 : 1)}`,
                          icon: ArrowRight,
                          disabled: busy,
                          onSelect: () => saveRows(rows.map((r) => (r === row ? { ...r, semester_no: semester === 1 ? 2 : 1 } : r))),
                        },
                        { id: "remove", label: "Remove from list", icon: Trash, disabled: busy, danger: true, onSelect: () => saveRows(rows.filter((r) => r !== row)) },
                      ]}
                    />
                  )}
                </li>
              ))}
            </ol>
            {canEdit && (
              <CoursePicker
                label={`Add to ${semesterName(semester)}`}
                taken={rows.map((r) => r.course_id)}
                disabled={busy}
                onPick={(course) => add(course, semester)}
                onNew={can("academic-setup.create") ? () => setCreatingIn(semester) : undefined}
              />
            )}
          </section>
        );
      })}

      {(editing || creatingIn) && (
        <CourseModal
          course={editing ? { ...editing, id: editing.course_id } : null}
          onClose={() => { setEditing(null); setCreatingIn(null); }}
          onSaved={(course) => {
            if (creatingIn) add(course, creatingIn);
            else refetch();
            setEditing(null);
            setCreatingIn(null);
          }}
        />
      )}
      <ConfirmationDialog
        open={confirmingCopy}
        onClose={() => setConfirmingCopy(false)}
        onConfirm={async () => {
          try {
            await copy();
          } catch (err) {
            toast.error("Not copied", { description: getErrorMessage(err) });
          }
        }}
        title={`Copy from ${fromLabel}?`}
        description={rows.length > 0 ? `The ${rows.length} courses in this list will be replaced.` : "Its courses will be added to this list."}
        confirmLabel="Copy"
      />
    </div>
  );
}

/** Searches the Courses catalogue; a click adds the course. */
function CoursePicker({
  label,
  taken,
  disabled,
  onPick,
  onNew,
}: {
  label: string;
  taken: number[];
  disabled: boolean;
  onPick: (course: Course) => void;
  onNew?: () => void;
}) {
  const [search, setSearch] = useState("");
  // Bumped after a pick: remounts the search box, which empties it.
  const [round, setRound] = useState(0);
  const q = search.trim();
  const { data, loading } = useRequest(
    (signal) => (q ? studentsApi.courses({ search: q, per_page: "8" }, signal) : Promise.resolve(null)),
    `pick-${q}`,
  );
  const found = q && !loading ? data?.data.filter((c) => !taken.includes(c.id)) : undefined;

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex gap-2">
        <SearchInput key={round} className="flex-1" aria-label={label} placeholder={`${label}: search code or title…`} onSearch={setSearch} debounceMs={250} />
        {onNew && (
          <Button size="sm" variant="outline" leftIcon={Plus} onClick={onNew} disabled={disabled}>
            New course
          </Button>
        )}
      </div>
      {found && (
        <ul className="max-h-60 overflow-auto rounded-lg border border-border">
          {found.length === 0 && <li className="px-3 py-2 text-sm text-fg-muted">No other course matches.</li>}
          {found.map((c) => (
            <li key={c.id} className="border-t border-border first:border-t-0">
              <button
                type="button"
                disabled={disabled}
                onClick={() => { onPick(c); setSearch(""); setRound((n) => n + 1); }}
                className="flex w-full gap-3 px-3 py-2 text-left text-sm hover:bg-surface-hover disabled:opacity-60"
              >
                <span className="w-24 shrink-0 font-mono text-[13px]">{c.code}</span>
                <span className="flex-1">{c.title}{c.title_kh && <span lang="km" className="block text-xs text-fg-muted">{c.title_kh}</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
