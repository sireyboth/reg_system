"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Building,
  CalendarDays,
  ChevronLeft,
  Clock,
  Ellipsis,
  FileText,
  MessageSquareWarning,
  Pencil,
  QrCode,
  RefreshCw,
  Trash,
  TriangleExclamationPoint,
  User,
  UserPlus,
  Users,
} from "@/components/icons";
import { Badge, Button, ButtonLink, Card, ConfirmationDialog, Dropdown, EmptyState, ErrorState, Input, Modal, PageContainer, PageSkeleton, SearchInput, useToast, type DropdownItem } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { Callout, Chip, ExamHero, SegmentedTabs, StatCard, useExamAccent } from "@/features/exams/ui";
import { attendanceApi, type ClassDetail, type ClassStudent } from "./api";
import { ClassFormModal } from "./class-form";
import { EGradePanel } from "./e-grade-panel";
import { ExportButton } from "./export-button";
import { saveReportCards } from "./report-card-pdf";
import { ScheduleModal } from "./schedule-fields";
import { StudentPicker } from "./student-picker";
import { AlertBadge, MarkKey, MarkLetter, NoMatch, classLine, dayText, localToday, matches, scoreText, timeRange, weekdayText, type ListedStudent } from "./ui";

const shortDate = (date: string) => {
  const [, m, d] = date.split("-");
  return `${d}/${m}`;
};

type ClassTab = "attendance" | "grades";

export function AttendanceClassView({ id, initialTab, initialPicking = false }: { id: number; initialTab: ClassTab; /** Open the student picker at once (after a new class). */ initialPicking?: boolean }) {
  useExamAccent();
  const router = useRouter();
  const toast = useToast();
  const { can } = useAuth();
  const request = useRequest((signal) => attendanceApi.class(id, signal), ["attendance-class", id]);
  // Answers of the roster actions replace the loaded class, so the grid never needs a second request.
  const [fresh, setFresh] = useState<ClassDetail | null>(null);
  const data = fresh && fresh.id === id ? fresh : request.data;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tab, setTab] = useState<ClassTab>(initialTab);
  const [search, setSearch] = useState("");
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(initialPicking && can("attendance.create"));
  const [student, setStudent] = useState<ClassStudent | null>(null);

  const open = useAsyncAction(() => attendanceApi.openToday(id), {
    onSuccess: (session) => router.push(`/attendance/sessions/${session.id}`),
    onError: (e) => toast.error("Could not open today's session", { description: getErrorMessage(e) }),
  });
  const fill = useAsyncAction(() => attendanceApi.fill(id), {
    onSuccess: (r) => {
      setFresh(r.data);
      toast.success(r.added || r.removed ? `${r.added} added, ${r.removed} left` : "The list is already up to date");
    },
    onError: (e) => toast.error("Could not update the list", { description: getErrorMessage(e) }),
  });
  const cards = useAsyncAction(
    async () => {
      const { data: list } = await attendanceApi.reportCards({ class_id: id });
      if (!list.length) throw new Error("There are no students in this class yet.");
      await saveReportCards(list, `report-cards-${list[0].student.batch ?? "class"}-${id}.pdf`);
    },
    { onError: (e) => toast.error("Could not make the report cards", { description: getErrorMessage(e) }) },
  );

  if (request.error && !data) return <PageContainer><ErrorState error={request.error} onRetry={request.refetch} /></PageContainer>;
  if (!data) return <PageSkeleton />;

  const canUpdate = can("attendance.update");
  const isOffice = can("attendance.create");
  const withAlert = data.students.filter((s) => s.alert);
  const atRisk = data.students.filter((s) => s.alert && s.alert.from >= 13).length;
  const today = localToday();
  const todaySession = data.sessions.find((s) => s.date === today);

  const showTab = (next: ClassTab) => {
    setTab(next);
    // Kept in the address, so a refresh or the Back button returns to the same tab.
    window.history.replaceState(null, "", next === "grades" ? "?tab=grades" : window.location.pathname);
  };
  const closePicker = () => {
    setPicking(false);
    // Without "?add=1", so a refresh does not open it again.
    if (initialPicking) window.history.replaceState(null, "", window.location.pathname);
  };
  const shown = (s: ListedStudent) => matches(s, search) && (!alertsOnly || !!s.alert);

  // The main actions are buttons; what is needed now and then is in "More".
  const more: DropdownItem[] = [];
  if (canUpdate && data.starts_on <= today) more.push({ id: "past", label: "Add a past class day", icon: CalendarDays, onSelect: () => setAdding(true) });
  if (isOffice) {
    more.push(
      { id: "cards", label: "Report cards (PDF)", icon: FileText, disabled: cards.pending, onSelect: () => void cards.run() },
      ...(data.auto_fill ? [{ id: "fill", label: "Update from main list", icon: RefreshCw, disabled: fill.pending, onSelect: () => void fill.run() }] : []),
      { id: "edit", label: "Edit class", icon: Pencil, onSelect: () => setEditing(true) },
    );
  } else if (canUpdate) {
    more.push({ id: "schedule", label: "Change days and time", icon: Pencil, onSelect: () => setScheduling(true) });
  }
  if (can("attendance.delete") && data.sessions.length === 0) {
    more.push({ type: "separator", id: "line" }, { id: "delete", label: "Delete class", icon: Trash, danger: true, onSelect: () => setDeleting(true) });
  }

  return (
    <PageContainer>
      <Link href="/attendance" className="mb-3 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
        <ChevronLeft className="size-4" />
        All classes
      </Link>

      <ExamHero
        eyebrow={
          <>
            <Badge tone="primary">{classLine(data)}</Badge>
            {data.major && <Badge tone="neutral">{data.major.label}</Badge>}
          </>
        }
        title={data.subject}
        chips={
          <>
            <Chip icon={User}>{data.lecturer?.name ?? "No lecturer"}</Chip>
            <Chip icon={Building}>
              {data.campus?.label}
              {data.room ? ` · Room ${data.room}` : ""}
            </Chip>
            <Chip icon={Clock}>
              {weekdayText(data.weekdays)} · {timeRange(data.start_time, data.end_time)}
              {data.periods_per_meeting > 1 ? ` · ${data.periods_per_meeting} sessions` : ""}
            </Chip>
            <Chip icon={CalendarDays}>
              {data.starts_on} → {data.ends_on}
            </Chip>
          </>
        }
        actions={
          <>
            {canUpdate &&
              (todaySession?.is_open ? (
                <ButtonLink href={`/attendance/sessions/${todaySession.id}`} leftIcon={QrCode}>
                  Show today&apos;s QR
                </ButtonLink>
              ) : (
                <Button leftIcon={QrCode} loading={open.pending} onClick={() => open.run()}>
                  {todaySession ? "Reopen today's session" : "Open today's session"}
                </Button>
              ))}
            <ExportButton classId={id} />
            {more.length > 0 && (
              <Dropdown
                align="end"
                items={more}
                trigger={(props) => (
                  <Button {...props} variant="outline" leftIcon={Ellipsis} loading={cards.pending || fill.pending}>
                    More
                  </Button>
                )}
              />
            )}
          </>
        }
      />

      {data.admin_note && (
        <Callout tone="info" icon={MessageSquareWarning} title="Note from the Registrar's Office" className="mb-5">
          <span className="whitespace-pre-line">{data.admin_note}</span>
        </Callout>
      )}

      {/* Not on a phone: the list is what is needed there, and the Alerts button carries its count. */}
      <div className="mb-5 grid grid-cols-2 gap-3 max-sm:hidden lg:grid-cols-4">
        <StatCard icon={Users} tone="indigo" label="Students" value={data.students.length} />
        <StatCard icon={CalendarDays} tone="blue" label="Class days held" value={data.sessions.length} hint={`${data.periods_held} session${data.periods_held === 1 ? "" : "s"}`} />
        <StatCard icon={TriangleExclamationPoint} tone="orange" label="With an absence alert" value={withAlert.length} hint="6 or more E + U" />
        <StatCard icon={BookOpen} tone="rose" label="Exam or course at risk" value={atRisk} hint="13+ supplementary exam, 16+ retake" />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs<ClassTab>
          value={tab}
          onChange={showTab}
          items={[
            { id: "attendance", label: "Attendance" },
            { id: "grades", label: "E-Grade" },
          ]}
        />
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <SearchInput className="sm:w-64" label="Find a student" placeholder="Find a name or ID…" debounceMs={120} onSearch={setSearch} />
          {withAlert.length > 0 && (
            <Button variant={alertsOnly ? "primary" : "outline"} leftIcon={TriangleExclamationPoint} aria-pressed={alertsOnly} className="shrink-0" onClick={() => setAlertsOnly((v) => !v)}>
              Alerts ({withAlert.length})
            </Button>
          )}
        </div>
      </div>

      {tab === "grades" ? (
        <EGradePanel classId={id} canUpdate={canUpdate} shown={shown} />
      ) : (
        <>
          <Card
            flush
            title="Attendance record"
            description="Click a date to change marks for that day; click a student for the remark."
            actions={
              isOffice && (
                <Button size="sm" leftIcon={UserPlus} onClick={() => setPicking(true)}>
                  Add students
                </Button>
              )
            }
          >
            {data.students.length === 0 ? (
              <EmptyState compact icon={Users} title="No students on the list" description={
                  data.auto_fill
                    ? "Active students of this class in the main student list appear here by themselves."
                    : isOffice
                      ? "Pick the students of this class from the student list."
                      : "The Registrar's Office adds the students of this class."
                }
                action={
                  isOffice && (
                    <Button variant="outline" leftIcon={UserPlus} onClick={() => setPicking(true)}>
                      Add students
                    </Button>
                  )
                }
              />
            ) : (
              <RecordGrid data={data} shown={shown} onStudent={setStudent} />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
              <MarkKey />
              {!isOffice && <p className="text-xs text-fg-muted">A student is missing? Contact the Enrollment Office, 0968000113.</p>}
            </div>
          </Card>

          {data.left.length > 0 && (
            <Card flush className="mt-5" title={`No longer in this class (${data.left.length})`} description="Changed shift, major or class, or stopped studying. Their marks are kept.">
              <ul className="divide-y divide-border">
                {data.left.map((st) => (
                  <li key={st.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{st.name_en || st.name_kh}</span>
                      <span className="ml-2 text-xs tabular-nums text-fg-muted">{st.student_code}</span>
                    </span>
                    <span className="shrink-0 text-xs text-fg-muted">Left {dayText(st.left_on)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {adding && <PastDayModal data={data} onClose={() => setAdding(false)} onAdded={(sessionId) => router.push(`/attendance/sessions/${sessionId}`)} />}

      {scheduling && (
        <ScheduleModal
          value={data}
          onClose={() => setScheduling(false)}
          onSaved={(saved) => {
            setScheduling(false);
            setFresh(saved);
          }}
        />
      )}

      {editing && (
        <ClassFormModal
          value={data}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false);
            setFresh(saved);
          }}
        />
      )}

      {picking && (
        <StudentPicker
          item={data}
          onClose={closePicker}
          onAdded={(saved) => {
            closePicker();
            setFresh(saved ?? null);
            if (!saved) request.refetch();
          }}
        />
      )}

      {student && (
        <StudentModal
          classId={id}
          student={student}
          canUpdate={canUpdate}
          isOffice={isOffice}
          onClose={() => setStudent(null)}
          onSaved={(next) => {
            setFresh(next);
            setStudent(null);
          }}
        />
      )}

      <ConfirmationDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        tone="danger"
        title="Delete this class?"
        description="The class and its list are removed. Students stay in the main list."
        confirmLabel="Delete class"
        onConfirm={async () => {
          await attendanceApi.deleteClass(id);
          toast.success("Class deleted");
          router.push("/attendance");
        }}
      />
    </PageContainer>
  );
}

/** Names on the left stay put while the weeks scroll, like freezing panes in Excel. */
function RecordGrid({ data, shown, onStudent }: { data: ClassDetail; shown: (s: ListedStudent) => boolean; onStudent: (s: ClassStudent) => void }) {
  const periods = Math.max(1, data.periods_per_meeting);
  const sticky = "sticky z-10 bg-surface";
  const th = "border-b border-border px-2 py-2 text-xs font-semibold text-fg-muted whitespace-nowrap";
  // Numbered before filtering: a student keeps the number they have on the printed sheet.
  const rows = data.students.map((st, i) => ({ st, i })).filter(({ st }) => shown(st));
  if (!rows.length) return <NoMatch />;

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th rowSpan={2} className={cn(th, sticky, "left-0 w-10 min-w-10 text-right")}>Nº</th>
            <th rowSpan={2} className={cn(th, sticky, "left-10 min-w-48 border-r text-left")}>Name</th>
            <th rowSpan={2} className={cn(th, "text-center")}>Sex</th>
            <th rowSpan={2} className={cn(th, "text-left")}>ID</th>
            {data.sessions.map((s) => (
              <th key={s.id} colSpan={periods} className={cn(th, "border-l text-center")}>
                <Link href={`/attendance/sessions/${s.id}`} className="inline-flex flex-col items-center rounded px-1 hover:bg-surface-muted hover:text-fg">
                  <span className="text-[10px] uppercase">W{s.week}</span>
                  <span className={cn(s.is_open && "text-primary")}>{shortDate(s.date)}</span>
                </Link>
              </th>
            ))}
            {(["P", "L", "E", "U"] as const).map((l) => (
              <th key={l} rowSpan={2} className={cn(th, "w-9 text-center", l === "P" && "border-l")}>{l}</th>
            ))}
            <th rowSpan={2} className={cn(th, "text-center")}>Score /10</th>
            <th rowSpan={2} className={cn(th, "min-w-40 text-left")}>Remark</th>
          </tr>
          <tr>
            {data.sessions.map((s) =>
              Array.from({ length: periods }, (_, p) => (
                <th key={`${s.id}-${p}`} className={cn(th, "py-1 text-center text-[10px] font-normal", p === 0 && "border-l")}>
                  {periods > 1 ? p + 1 : ""}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ st, i }) => (
            <tr key={st.id} onClick={() => onStudent(st)} className={cn("group cursor-pointer", st.removed_from_list && "opacity-50")}>
              <td className={cn(sticky, "left-0 border-b border-border px-2 py-1.5 text-right text-xs tabular-nums text-fg-muted group-hover:bg-surface-muted")}>{i + 1}</td>
              <td className={cn(sticky, "left-10 border-b border-r border-border px-2 py-1.5 group-hover:bg-surface-muted")}>
                <p className="font-medium leading-tight">{st.name_en || st.name_kh}</p>
                {st.name_kh && st.name_en && <p className="text-xs text-fg-muted">{st.name_kh}</p>}
                {st.joined_on && st.joined_on > data.starts_on && <p className="text-[11px] text-fg-muted">Joined {shortDate(st.joined_on)}</p>}
              </td>
              <td className="border-b border-border px-2 text-center text-xs group-hover:bg-surface-muted">{st.gender?.charAt(0).toUpperCase() ?? ""}</td>
              <td className="border-b border-border px-2 text-xs tabular-nums group-hover:bg-surface-muted">{st.student_code}</td>
              {st.marks.map((day, d) =>
                day.map((mark, p) => (
                  <td key={`${d}-${p}`} className={cn("border-b border-border px-0.5 text-center group-hover:bg-surface-muted", p === 0 && "border-l")}>
                    <MarkLetter status={mark} />
                  </td>
                )),
              )}
              <td className="border-b border-l border-border text-center tabular-nums group-hover:bg-surface-muted">{st.totals.present}</td>
              <td className="border-b border-border text-center tabular-nums group-hover:bg-surface-muted">{st.totals.late}</td>
              <td className="border-b border-border text-center tabular-nums group-hover:bg-surface-muted">{st.totals.excused}</td>
              <td className="border-b border-border text-center tabular-nums group-hover:bg-surface-muted">{st.totals.unexcused}</td>
              <td className="border-b border-border text-center font-semibold tabular-nums group-hover:bg-surface-muted">{data.periods_held ? scoreText(st.score) : "—"}</td>
              <td className="border-b border-border px-2 py-1.5 group-hover:bg-surface-muted">
                <div className="flex flex-wrap items-center gap-1.5">
                  <AlertBadge alert={st.alert} />
                  {st.admin_note && <span className="text-xs text-info">Office: {st.admin_note}</span>}
                  {st.remark && <span className="text-xs font-medium">{st.remark}</span>}
                  {st.removed_from_list && <Badge tone="neutral">Removed from main list</Badge>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StudentModal({
  classId,
  student,
  canUpdate,
  isOffice,
  onClose,
  onSaved,
}: {
  classId: number;
  student: ClassStudent;
  canUpdate: boolean;
  isOffice: boolean;
  onClose: () => void;
  onSaved: (d: ClassDetail) => void;
}) {
  const toast = useToast();
  const [remark, setRemark] = useState(student.remark ?? "");
  const [note, setNote] = useState(student.admin_note ?? "");
  const [removing, setRemoving] = useState(false);
  const save = useAsyncAction(async () => {
    // The office writes the note, the lecturer the remark; only what changed is sent.
    const noteChanged = isOffice && note.trim() !== (student.admin_note ?? "");
    const saved = noteChanged ? await attendanceApi.studentNote(classId, student.id, note.trim()) : null;
    return saved && remark.trim() === (student.remark ?? "") ? saved : attendanceApi.remark(classId, student.id, remark.trim());
  }, {
    onSuccess: (d) => {
      toast.success("Saved");
      onSaved(d);
    },
    onError: (e) => toast.error("Could not save", { description: getErrorMessage(e) }),
  });
  const t = student.totals;

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!save.pending}
      title={student.name_en || student.name_kh || student.student_code}
      description={`${student.student_code}${student.major ? ` · ${student.major}` : ""}${student.degree ? ` · ${student.degree}` : ""}`}
      footer={
        canUpdate && (
          <>
            {isOffice && (
              <Button variant="ghost" leftIcon={Trash} onClick={() => setRemoving(true)} className="mr-auto">
                Remove from class
              </Button>
            )}
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run()}>
              Save
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-5 gap-2 text-center">
          {(
            [
              ["present", "P"],
              ["late", "L"],
              ["excused", "E"],
              ["unexcused", "U"],
            ] as const
          ).map(([k, letter]) => (
            <div key={k} className="rounded-lg border border-border p-2">
              <MarkLetter status={k} className="mx-auto" />
              <p className="mt-1 text-lg font-bold tabular-nums">{t[k]}</p>
              <span className="sr-only">{letter}</span>
            </div>
          ))}
          <div className="rounded-lg border border-border p-2">
            <p className="text-xs text-fg-muted">Score</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{scoreText(student.score)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-fg-muted">E + U:</span>
          <span className="font-semibold tabular-nums">{student.absences}</span>
          <AlertBadge alert={student.alert} />
        </div>
        <Input
          id="att-remark"
          label="Lecturer's remark"
          hint="Shown in the Lec. Remark column of the sheet, e.g. STOPPED."
          maxLength={100}
          value={remark}
          onChange={(e) => setRemark(e.target.value)}
          disabled={!canUpdate}
        />
        {isOffice ? (
          <Input id="att-admin-note" label="Note from the office" hint="The lecturer sees it on the class list." maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
        ) : (
          student.admin_note && (
            <Callout tone="info" title="Note from the Registrar's Office">
              {student.admin_note}
            </Callout>
          )
        )}
        <p className="flex items-center gap-1 text-xs text-fg-muted">
          To change a mark, click the date in the record <ArrowRight className="size-3" /> pick P, L, E or U.
        </p>
      </div>

      <ConfirmationDialog
        open={removing}
        onClose={() => setRemoving(false)}
        tone="danger"
        title="Remove from this class?"
        description="The student leaves this class list only and is not added back automatically. Their marks are kept and come back if you add them again."
        confirmLabel="Remove"
        onConfirm={async () => {
          const d = await attendanceApi.removeStudent(classId, student.id);
          toast.success("Removed from the class");
          onSaved(d);
        }}
      />
    </Modal>
  );
}

/** Class days of the last weeks that have no attendance yet are offered; any other day of the term can be picked too. */
function PastDayModal({ data, onClose, onAdded }: { data: ClassDetail; onClose: () => void; onAdded: (sessionId: number) => void }) {
  const today = localToday();
  const held = new Set(data.sessions.map((s) => s.date));
  const last = [today, data.makeup_ends_on ?? data.ends_on].sort()[0];
  const missing: string[] = [];
  for (const d = new Date(`${last}T00:00:00Z`); missing.length < 8 && d.toISOString().slice(0, 10) >= data.starts_on; d.setUTCDate(d.getUTCDate() - 1)) {
    const date = d.toISOString().slice(0, 10);
    if (data.weekdays.includes(d.getUTCDay() || 7) && !held.has(date)) missing.push(date);
  }
  const [date, setDate] = useState(missing[0] ?? "");
  const add = useAsyncAction(() => attendanceApi.addByHand(data.id, date), { onSuccess: (s) => onAdded(s.id) });

  return (
    <Modal
      open
      title="Add a past class day"
      description="For a day when the QR code was not shown. You mark the students on the next screen, from anywhere."
      onClose={onClose}
      dismissible={!add.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={add.pending}>
            Cancel
          </Button>
          <Button loading={add.pending} disabled={!date} onClick={() => void add.run()}>
            Mark this day
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!!add.error && <Callout tone="danger">{getErrorMessage(add.error)}</Callout>}
        {missing.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-medium">Class days without attendance</p>
            <div className="grid grid-cols-2 gap-2">
              {missing.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={date === d}
                  onClick={() => setDate(d)}
                  className={cn("min-h-10 rounded-lg border px-3 text-sm transition-colors", date === d ? "border-primary bg-primary font-semibold text-primary-fg" : "border-border hover:bg-surface-muted")}
                >
                  {dayText(d)}
                </button>
              ))}
            </div>
          </div>
        )}
        <Input id="past-day" type="date" label="Another day" hint="For example a make-up class." min={data.starts_on} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
    </Modal>
  );
}
