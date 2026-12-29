"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, ClipboardList, Pencil, Plus, Trash, TriangleExclamationPoint, UserCheck, UserPlus, UserX, type IconComponent } from "@/components/icons";
import { Badge, Button, ButtonLink, Combobox, EmptyState, ErrorState, Modal, SearchInput, Select, Skeleton, useToast } from "@/components/ui";
import { SegmentedTabs, ToneIcon, subjectTone, toneStyle, type Tone } from "@/features/exams/ui";
import { toOptions, useLookups } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { WEEKDAYS, attendanceApi, clashesOf, type AttendanceSettings, type Clash, type TimetableClass } from "./api";
import { ClashCallout, ClassFormModal, type ClassPreset } from "./class-form";
import { DeleteClassDialog, canDeleteClass } from "./delete-class-dialog";
import { AttendanceShell } from "./shell";
import { StudentPicker } from "./student-picker";
import { classLine, classPath, timeRange, weekdayText } from "./ui";

const ALL = "all";
type Show = "all" | "unassigned" | "clashes";
type Lecturer = AttendanceSettings["lecturers"][number];
/** One line of the timetable: a lecturer, or (null) the classes nobody teaches yet. */
type Line = { lecturer: TimetableClass["lecturer"]; classes: TimetableClass[] };

/**
 * The office's page to set up the term: who teaches what, on which day and at what time. Lines are lecturers,
 * columns are days. A class opens to change its lecturer, its time or its students; an empty place makes a new class.
 */
export function ScheduleView() {
  const router = useRouter();
  const lookups = useLookups();
  const timetable = useRequest((signal) => attendanceApi.timetable(signal), "attendance-timetable");
  const settings = useRequest((signal) => attendanceApi.settings(signal), "attendance-settings");
  const [show, setShow] = useState<Show>("all");
  const [search, setSearch] = useState("");
  const [campus, setCampus] = useState("");
  const [shift, setShift] = useState("");
  const [creating, setCreating] = useState<ClassPreset | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<TimetableClass | null>(null);
  const [picking, setPicking] = useState<TimetableClass | null>(null);
  const [deleting, setDeleting] = useState<TimetableClass | null>(null);
  const { can } = useAuth();

  const classes = timetable.data;
  const unassigned = classes?.filter((c) => !c.lecturer).length ?? 0;
  const clashing = classes?.filter((c) => c.clashes.length).length ?? 0;
  const selected = classes?.find((c) => c.id === openId) ?? null;

  const lines = useMemo(() => {
    const q = search.trim().toLowerCase();
    const wanted = (classes ?? []).filter(
      (c) =>
        (!campus || String(c.campus?.id) === campus) &&
        (!shift || String(c.shift?.id) === shift) &&
        (show !== "unassigned" || !c.lecturer) &&
        (show !== "clashes" || c.clashes.length > 0) &&
        (!q || [c.subject, c.room, c.batch?.label, c.lecturer?.name, c.lecturer?.name_kh, c.lecturer?.code].some((v) => v?.toLowerCase().includes(q))),
    );
    const byLecturer = new Map<number, Line>();
    for (const c of wanted) {
      const key = c.lecturer?.id ?? 0;
      const line = byLecturer.get(key) ?? { lecturer: c.lecturer, classes: [] };
      line.classes.push(c);
      byLecturer.set(key, line);
    }
    // Classes without a lecturer first: that is the work left to do.
    return [...byLecturer.values()].sort((a, b) => (!a.lecturer ? -1 : !b.lecturer ? 1 : a.lecturer.name.localeCompare(b.lecturer.name)));
  }, [classes, search, campus, shift, show]);

  const pick = (setter: (v: string) => void) => (v: string) => setter(v === ALL ? "" : v);

  return (
    <AttendanceShell
      description="Set up the classes of the term: the lecturer, the days and time, and the students."
      actions={
        <Button leftIcon={Plus} onClick={() => setCreating({})}>
          New class
        </Button>
      }
    >
      <section aria-label="Schedule totals" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Total icon={ClipboardList} tone="blue" label="Classes" value={classes?.length} />
        <Total icon={UserCheck} tone="indigo" label="Lecturers teaching" value={classes && new Set(classes.flatMap((c) => c.lecturer?.id ?? [])).size} />
        <Total icon={UserX} tone={unassigned ? "orange" : "green"} label="No lecturer yet" value={classes && unassigned} />
        <Total icon={TriangleExclamationPoint} tone={clashing ? "rose" : "green"} label="Busy at the same time" value={classes && clashing} />
      </section>

      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="-mx-1 overflow-x-auto px-1">
          <SegmentedTabs<Show>
            value={show}
            onChange={setShow}
            items={[
              { id: "all", label: <span className="whitespace-nowrap">All</span> },
              { id: "unassigned", label: <span className="whitespace-nowrap">No lecturer ({unassigned})</span> },
              { id: "clashes", label: <span className="whitespace-nowrap">Same time ({clashing})</span> },
            ]}
          />
        </div>
        <SearchInput className="xl:ml-auto xl:w-72" placeholder="Lecturer, subject, batch or room…" debounceMs={120} onSearch={setSearch} />
        <div className="grid grid-cols-2 gap-2 xl:flex">
          <Select aria-label="Campus" className="xl:w-40" value={campus || ALL} onValueChange={pick(setCampus)} options={[{ value: ALL, label: "Any campus" }, ...toOptions(lookups.data?.campuses)]} />
          <Select aria-label="Shift" className="xl:w-36" value={shift || ALL} onValueChange={pick(setShift)} options={[{ value: ALL, label: "Any shift" }, ...toOptions(lookups.data?.shifts)]} />
        </div>
      </div>

      {timetable.error && !classes ? (
        <ErrorState title="Could not load the schedule" error={timetable.error} onRetry={timetable.refetch} />
      ) : !classes ? (
        <div role="status" aria-label="Loading the schedule" className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-[18px]" />
          ))}
        </div>
      ) : lines.length === 0 ? (
        <div className="idc-glass">
          <EmptyState
            icon={CalendarDays}
            title={classes.length ? "No matching classes" : "No classes yet"}
            description={classes.length ? "Try another search or filter." : "Make the first class, or import the lecturer list of the term under Lecturers."}
          />
        </div>
      ) : (
        <Week lines={lines} onOpen={(c) => setOpenId(c.id)} onNew={setCreating} />
      )}

      {selected && !editing && !picking && !deleting && (
        <ClassPanel
          key={selected.id}
          item={selected}
          classes={classes ?? []}
          lecturers={settings.data?.lecturers}
          onClose={() => setOpenId(null)}
          onChanged={timetable.refetch}
          onEdit={() => setEditing(selected)}
          onPick={() => setPicking(selected)}
          onDelete={canDeleteClass(can) ? () => setDeleting(selected) : undefined}
        />
      )}
      {deleting && (
        <DeleteClassDialog
          item={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setOpenId(null);
            timetable.refetch();
          }}
        />
      )}
      {(creating || editing) && (
        <ClassFormModal
          value={editing}
          preset={creating ?? undefined}
          onClose={() => {
            setCreating(null);
            setEditing(null);
          }}
          onSaved={(saved) => {
            // A new class with chosen students goes on to picking them.
            if (creating && !saved.auto_fill) {
              router.push(classPath(saved));
              return;
            }
            setCreating(null);
            setEditing(null);
            timetable.refetch();
          }}
        />
      )}
      {picking && (
        <StudentPicker
          item={picking}
          onClose={() => setPicking(null)}
          onAdded={() => {
            setPicking(null);
            timetable.refetch();
          }}
        />
      )}
    </AttendanceShell>
  );
}

/** A table of lecturers by day on a computer; on a phone one card per lecturer with its classes. */
function Week({ lines, onOpen, onNew }: { lines: Line[]; onOpen: (c: TimetableClass) => void; onNew: (preset: ClassPreset) => void }) {
  return (
    <>
      <div className="idc-glass overflow-x-auto max-lg:hidden">
        <table className="w-full min-w-[1080px] table-fixed border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-fg-muted">
              <th scope="col" className="w-44 px-4 py-3 text-left font-semibold">
                Lecturer
              </th>
              {WEEKDAYS.map((d) => (
                <th key={d.id} scope="col" className="px-1.5 py-3 text-left font-semibold">
                  {d.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(({ lecturer, classes }) => (
              <tr key={lecturer?.id ?? 0} className={cn("border-b border-border align-top last:border-0", !lecturer && "bg-warning-soft/50")}>
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  <LecturerName lecturer={lecturer} count={classes.length} />
                </th>
                {WEEKDAYS.map((d) => {
                  const here = classes.filter((c) => c.weekdays.includes(d.id));
                  return (
                    <td key={d.id} className="group h-20 space-y-1.5 px-1.5 py-2">
                      {here.map((c) => (
                        <ClassChip key={c.id} item={c} onOpen={() => onOpen(c)} />
                      ))}
                      <button
                        type="button"
                        aria-label={`New class on ${d.short}${lecturer ? ` for ${lecturer.name}` : ""}`}
                        onClick={() => onNew({ lecturer_id: lecturer?.id, weekday: d.id })}
                        className={cn(
                          "grid w-full place-items-center rounded-lg border border-dashed border-border text-fg-muted opacity-0 transition-opacity hover:border-primary hover:text-primary focus-visible:opacity-100 group-hover:opacity-100",
                          here.length ? "h-7" : "h-14",
                        )}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-3 lg:hidden">
        {lines.map(({ lecturer, classes }) => (
          <li key={lecturer?.id ?? 0} className="idc-glass p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <LecturerName lecturer={lecturer} count={classes.length} />
              {lecturer && (
                <Button size="sm" variant="outline" leftIcon={Plus} aria-label={`New class for ${lecturer.name}`} onClick={() => onNew({ lecturer_id: lecturer.id })}>
                  Class
                </Button>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {classes.map((c) => (
                <ClassChip key={c.id} item={c} days onOpen={() => onOpen(c)} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function LecturerName({ lecturer, count }: { lecturer: Line["lecturer"]; count: number }) {
  return (
    <div className="min-w-0">
      <p className={cn("break-words text-sm font-semibold", !lecturer && "text-warning-soft-fg")}>{lecturer?.name ?? "No lecturer yet"}</p>
      <p className="mt-0.5 text-xs text-fg-muted">{[lecturer?.code, `${count} class${count === 1 ? "" : "es"}`].filter(Boolean).join(" · ")}</p>
    </div>
  );
}

function ClassChip({ item: c, days, onOpen }: { item: TimetableClass; days?: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      style={toneStyle(subjectTone(c.subject))}
      className={cn(
        "block w-full rounded-lg border-l-[3px] border-(--tone) bg-[color-mix(in_srgb,var(--tone)_11%,var(--surface))] px-2.5 py-2 text-left text-xs transition-shadow hover:shadow-md",
        c.clashes.length > 0 && "ring-2 ring-danger",
      )}
    >
      <span className="flex items-start gap-1 text-[13px] font-semibold leading-snug text-fg">
        <span className="line-clamp-2 min-w-0 flex-1 break-words">{c.subject}</span>
        {c.clashes.length > 0 && <TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0 text-danger" aria-label="Busy at the same time" />}
      </span>
      <span className="mt-1 block font-medium tabular-nums text-fg">
        {days && `${weekdayText(c.weekdays)} · `}
        {timeRange(c.start_time, c.end_time)}
      </span>
      <span className="mt-0.5 block text-fg-muted">{[c.batch?.label, c.room && `Room ${c.room}`].filter(Boolean).join(" · ")}</span>
      <span className="block text-fg-muted">
        {c.students_count ?? 0} student{c.students_count === 1 ? "" : "s"}
      </span>
    </button>
  );
}

/** One class of the timetable: choose the lecturer here, go on to the students or the other details. */
function ClassPanel({
  item: c,
  classes,
  lecturers,
  onClose,
  onChanged,
  onEdit,
  onPick,
  onDelete,
}: {
  item: TimetableClass;
  classes: TimetableClass[];
  lecturers: Lecturer[] | undefined;
  onClose: () => void;
  onChanged: () => void;
  onEdit: () => void;
  onPick: () => void;
  onDelete?: () => void;
}) {
  const toast = useToast();
  const [lecturer, setLecturer] = useState(c.lecturer ? String(c.lecturer.id) : "");
  // The warning belongs to the lecturer it was asked for.
  const [warned, setWarned] = useState<{ lecturer: string; clashes: Clash[] } | null>(null);
  const clashes = warned?.lecturer === lecturer ? warned.clashes : [];
  const changed = lecturer !== (c.lecturer ? String(c.lecturer.id) : "");
  const chosen = lecturers?.find((l) => String(l.id) === lecturer);

  const save = useAsyncAction(() => attendanceApi.assignLecturer(c.id, lecturer ? Number(lecturer) : null, clashes.length > 0), {
    onSuccess: (saved) => {
      toast.success(saved.lecturer ? `${saved.lecturer.name} teaches this class` : "The class has no lecturer now", { description: c.subject });
      onChanged();
      onClose();
    },
    onError: (e) => {
      const list = clashesOf(e);
      if (list.length) setWarned({ lecturer, clashes: list });
      else toast.error("Could not save the lecturer", { description: getErrorMessage(e) });
    },
  });

  // Free lecturers first. Only a help while choosing: the server checks again, at every campus.
  const options = useMemo(() => {
    const busy = new Set(
      classes
        .filter((o) => o.id !== c.id && o.weekdays.some((d) => c.weekdays.includes(d)) && o.start_time < c.end_time && c.start_time < o.end_time && o.starts_on <= c.ends_on && c.starts_on <= o.ends_on)
        .map((o) => o.lecturer?.id),
    );
    return (lecturers ?? [])
      .map((l) => ({ value: String(l.id), busy: busy.has(l.id), label: `${l.name}${l.code ? ` (${l.code})` : ""}${busy.has(l.id) ? " · busy" : ""}` }))
      .sort((a, b) => Number(a.busy) - Number(b.busy));
  }, [classes, lecturers, c]);

  return (
    <Modal
      open
      title={c.subject}
      description={classLine(c)}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          {onDelete && (
            <Button variant="ghost" leftIcon={Trash} className="mr-auto text-danger" onClick={onDelete} disabled={save.pending}>
              Delete class
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Close
          </Button>
          <Button loading={save.pending} disabled={!changed} onClick={() => void save.run()}>
            {clashes.length ? "Save anyway" : "Save lecturer"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Badge tone="primary">{weekdayText(c.weekdays)}</Badge>
          <Badge tone="neutral">{timeRange(c.start_time, c.end_time)}</Badge>
          <Badge tone="neutral">{[c.campus?.label, c.room && `Room ${c.room}`].filter(Boolean).join(" · ")}</Badge>
          <Badge tone="neutral">
            {c.starts_on} → {c.ends_on}
          </Badge>
        </div>
        {!changed && c.clashes.length > 0 && <ClashCallout clashes={c.clashes} />}

        <div>
          <Combobox label="Lecturer" placeholder={lecturers ? "Type a name or ID" : "Loading…"} disabled={!lecturers || save.pending} value={lecturer} onValueChange={setLecturer} options={options} />
          {chosen && !chosen.user_id && (
            <p className="mt-1.5 text-xs text-warning-soft-fg">
              This lecturer cannot sign in yet. Make their password under{" "}
              <Link href="/attendance/lecturers" className="font-semibold underline underline-offset-2">
                Lecturers
              </Link>
              .
            </p>
          )}
          {lecturer && (
            <button type="button" className="mt-1.5 text-xs font-medium text-fg-muted underline underline-offset-2 hover:text-fg" onClick={() => setLecturer("")}>
              Leave without a lecturer
            </button>
          )}
        </div>
        {clashes.length > 0 && <ClashCallout clashes={clashes} />}

        <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-3">
          <Button variant="outline" leftIcon={UserPlus} onClick={onPick}>
            Students ({c.students_count ?? 0})
          </Button>
          <Button variant="outline" leftIcon={Pencil} onClick={onEdit}>
            Edit class
          </Button>
          <ButtonLink variant="outline" href={`/attendance/classes/${c.id}`} leftIcon={ArrowRight}>
            Open class
          </ButtonLink>
        </div>
      </div>
    </Modal>
  );
}

function Total({ icon, tone, label, value }: { icon: IconComponent; tone: Tone; label: string; value: number | undefined }) {
  return (
    <div className="idc-glass flex items-start justify-between gap-2 p-4">
      <div className="min-w-0">
        <p className="text-[13px] text-fg-muted">{label}</p>
        {value === undefined ? <Skeleton className="mt-1.5 h-6 w-10" /> : <p className="mt-1.5 text-2xl font-bold leading-none tabular-nums">{value.toLocaleString()}</p>}
      </div>
      <ToneIcon icon={icon} tone={tone} className="hidden sm:inline-grid" />
    </div>
  );
}
