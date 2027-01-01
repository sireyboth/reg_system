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
  Eye,
  FileText,
  Lock,
  MessageSquareWarning,
  Pencil,
  QrCode,
  RefreshCw,
  Smartphone,
  Trash,
  TriangleExclamationPoint,
  User,
  UserPlus,
  Users,
  Download,
} from "@/components/icons";
import { Badge, Button, ButtonLink, Card, ConfirmationDialog, Dropdown, EmptyState, ErrorState, Input, Modal, PageSkeleton, SearchInput, useToast, type DropdownItem } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { Callout, Chip, ExamHero, SegmentedTabs, StatCard } from "@/features/exams/ui";
import { attendanceApi, type ClassDetail, type ClassStudent } from "./api";
import { ClassDayModal } from "./class-day-modal";
import { ClassFormModal } from "./class-form";
import { DeleteClassDialog, canDeleteClass } from "./delete-class-dialog";
import { EGradePanel } from "./e-grade-panel";
import { ExportButton } from "./export-button";
import { saveAttendanceRecord } from "./attendance-record-pdf";
import { saveReportCards } from "./report-card-pdf";
import { AttendancePage } from "./shell";
import { StudentPicker } from "./student-picker";
import { UnlockModal } from "./unlock-modal";
import { AlertBadge, BlockedScan, DayKindBadge, MarkKey, MarkLetter, NoMatch, UnpaidBadge, classLine, dayText, localToday, matches, scoreText, timeRange, weekdayText, type ListedStudent } from "./ui";

const shortDate = (date: string) => {
  const [, m, d] = date.split("-");
  return `${d}/${m}`;
};

type ClassTab = "attendance" | "grades";

export function AttendanceClassView({ id, initialTab, initialPicking = false }: { id: number; initialTab: ClassTab; /** Open the student picker at once (after a new class). */ initialPicking?: boolean }) {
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
  const [unlocking, setUnlocking] = useState(false);
  const [taking, setTaking] = useState(false);
  const [picking, setPicking] = useState(initialPicking && can("attendance.create"));
  const [student, setStudent] = useState<ClassStudent | null>(null);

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

  if (request.error && !data) return <AttendancePage><ErrorState error={request.error} onRetry={request.refetch} /></AttendancePage>;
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
  if (isOffice) {
    more.push(
      { id: "cards", label: "Report cards (PDF)", icon: FileText, disabled: cards.pending, onSelect: () => void cards.run() },
      ...(data.auto_fill ? [{ id: "fill", label: "Update from main list", icon: RefreshCw, disabled: fill.pending, onSelect: () => void fill.run() }] : []),
      { id: "edit", label: "Edit class", icon: Pencil, onSelect: () => setEditing(true) },
      { id: "unlock", label: "Allow marking by hand", icon: Lock, onSelect: () => setUnlocking(true) },
    );
  }
  if (canDeleteClass(can)) {
    more.push({ type: "separator", id: "line" }, { id: "delete", label: "Delete class", icon: Trash, danger: true, onSelect: () => setDeleting(true) });
  }

  return (
    <AttendancePage>
      <ButtonLink href="/attendance" variant="outline" size="sm" leftIcon={ChevronLeft} className="mb-3 max-md:hidden">
        All classes
      </ButtonLink>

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
                <Button leftIcon={QrCode} onClick={() => setTaking(true)}>
                  Take attendance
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

      {!isOffice && data.unlocks.length > 0 && (
        <Callout tone="success" title="You can mark these days by hand" className="mb-5">
          {data.unlocks.map((u) => dayText(u.date)).join(", ")}. Press Take attendance and choose the date.
        </Callout>
      )}

      {/* Not on a phone: the list is what is needed there, and the Alerts button carries its count. */}
      <div className="mb-5 grid grid-cols-2 gap-3 max-sm:hidden lg:grid-cols-4">
        <StatCard icon={Users} tone="indigo" label="Students" value={data.students.length} />
        <StatCard icon={CalendarDays} tone="blue" label="Class days held" value={data.sessions.length} hint={`${data.periods_held} of ${data.sessions_max} sessions`} />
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
            description="Click a date to change its marks or the date itself; click a student for the remark."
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
                    ? `No Active student in the main list is in ${classLine(data)}. ${isOffice ? "If this is not the right class, change it with Edit class." : "Contact the Registrar's Office if this is not right."}`
                    : isOffice
                      ? "Pick the students of this class from the student list."
                      : "The Registrar's Office adds the students of this class."
                }
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {isOffice && (
                      <Button variant="outline" leftIcon={UserPlus} onClick={() => setPicking(true)}>
                        Add students
                      </Button>
                    )}
                    <Button variant="outline" leftIcon={Eye} onClick={() => showTab("grades")}>
                      See a sample score list
                    </Button>
                  </div>
                }
              />
            ) : (
              <RecordGrid data={data} shown={shown} onStudent={setStudent} />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
              <MarkKey />
              {!isOffice && <p className="text-xs text-fg-muted max-sm:hidden">A student is missing? Contact the Enrollment Office, 0968000113.</p>}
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

      {taking && <ClassDayModal item={data} held={data.sessions.map((s) => s.date)} onClose={() => setTaking(false)} onDone={(s) => {
        setTaking(false); // Next.js keeps this page alive: Back must not show the window again
        router.push(`/attendance/sessions/${s.id}`);
      }} />}

      {unlocking && <UnlockModal value={data} onClose={() => setUnlocking(false)} onSaved={setFresh} />}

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
            setFresh(saved);
          }}
        />
      )}

      {student && (
        <StudentModal
          item={data}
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

      {deleting && (
        <DeleteClassDialog
          item={{ ...data, students_count: data.students.length, sessions_count: data.sessions.length }}
          onClose={() => setDeleting(false)}
          onDeleted={() => router.push("/attendance")}
        />
      )}
    </AttendancePage>
  );
}

/** Names on the left stay put while the weeks scroll, like freezing panes in Excel. */
function RecordGrid({ data, shown, onStudent }: { data: ClassDetail; shown: (s: ListedStudent) => boolean; onStudent: (s: ClassStudent) => void }) {
  const office = useAuth().can("attendance.create");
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
            <th rowSpan={2} className={cn(th, sticky, "left-10 min-w-32 border-r text-left sm:min-w-48")}>Name</th>
            <th rowSpan={2} className={cn(th, "text-center")}>Sex</th>
            <th rowSpan={2} className={cn(th, "text-left")}>ID</th>
            <th rowSpan={2} className={cn(th, "text-left")}>Major</th>
            {data.sessions.map((s) => (
              <th key={s.id} colSpan={periods} className={cn(th, "border-l text-center")}>
                <Link href={`/attendance/sessions/${s.id}`} className="inline-flex flex-col items-center rounded px-1 hover:bg-surface-muted hover:text-fg">
                  <span className="text-[10px] uppercase">W{s.week}</span>
                  <span className={cn(s.is_open && "text-primary")}>{shortDate(s.date)}</span>
                  <DayKindBadge kind={s.kind} note={s.kind_note} className="mt-0.5 px-1.5 text-[10px]" />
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
            <tr key={st.id} onClick={() => onStudent(st)} className={cn("group cursor-pointer", st.removed_from_list && "opacity-50", office && st.see_office && ["[&>td]:!bg-[#ede9fe] dark:[&>td]:!bg-[#2e1065]"])}>
              <td className={cn(sticky, "left-0 border-b border-border px-2 py-1.5 text-right text-xs tabular-nums text-fg-muted group-hover:bg-surface-muted")}>{i + 1}</td>
              <td className={cn(sticky, "left-10 border-b border-r border-border px-2 py-1.5 group-hover:bg-surface-muted")}>
                <p className="font-medium leading-tight">{st.name_en || st.name_kh}</p>
                {st.name_kh && st.name_en && <p className="text-xs text-fg-muted">{st.name_kh}</p>}
                {st.joined_on && st.joined_on > data.starts_on && <p className="text-[11px] text-fg-muted">Joined {shortDate(st.joined_on)}</p>}
              </td>
              <td className="border-b border-border px-2 text-center text-xs group-hover:bg-surface-muted">{st.gender?.charAt(0).toUpperCase() ?? ""}</td>
              <td className="border-b border-border px-2 text-xs tabular-nums group-hover:bg-surface-muted">{st.student_code}</td>
              <td className="whitespace-nowrap border-b border-border px-2 text-xs group-hover:bg-surface-muted">{st.major ?? "—"}</td>
              {st.marks.map((day, d) =>
                day.map((mark, p) => (
                  <td key={`${d}-${p}`} className={cn("border-b border-border px-0.5 text-center group-hover:bg-surface-muted", p === 0 && "border-l")}>
                    {st.blocked?.includes(`${data.sessions[d].id}-${p + 1}`) ? <BlockedScan /> : <MarkLetter status={mark} />}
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
                  {st.see_office && <UnpaidBadge />}
                  {st.moved_from && <Badge tone="info">From {st.moved_from.campus}</Badge>}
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
  item,
  student,
  canUpdate,
  isOffice,
  onClose,
  onSaved,
}: {
  item: ClassDetail;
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
  const [enabling, setEnabling] = useState(false);
  // Read again first: a scan made after this page loaded must be in the record.
  const download = useAsyncAction(
    async () => {
      const fresh = await attendanceApi.class(item.id);
      await saveAttendanceRecord(fresh, fresh.students.find((x) => x.id === student.id) ?? student);
    },
    { onError: (e) => toast.error("Could not make the PDF", { description: getErrorMessage(e) }) },
  );
  const classId = item.id;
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
  // The lecturer can change nothing for an Unpaid student.
  const editable = canUpdate && (isOffice || !student.see_office);

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!save.pending}
      title={student.name_en || student.name_kh || student.student_code}
      description={`${student.student_code}${student.major ? ` · ${student.major}` : ""}${student.degree ? ` · ${student.degree}` : ""}`}
      footer={
        editable && (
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
          {student.absences_before > 0 && <span className="text-fg-muted">({student.absences_before} at the old campus)</span>}
          <AlertBadge alert={student.alert} />
        </div>
        <Input
          id="att-remark"
          label="Lecturer's remark"
          hint="Shown in the Lec. Remark column of the sheet, e.g. STOPPED."
          maxLength={100}
          value={remark}
          onChange={(e) => setRemark(e.target.value)}
          disabled={!editable}
        />
        {student.see_office && <UnpaidBadge />}
        {student.moved_from && (
          <div className="rounded-xl border border-border bg-surface-muted/50 p-3.5 text-sm">
            <p className="font-semibold">
              Moved from {student.moved_from.campus} on {dayText(student.moved_from.moved_on)}
            </p>
            {student.moved_from.attendance.length === 0 ? (
              <p className="mt-0.5 text-fg-muted">No attendance {isOffice ? "" : "of this subject "}at the old campus.</p>
            ) : (
              <ul className="mt-1.5 flex flex-col gap-1">
                {student.moved_from.attendance.map((c) => (
                  <li key={c.class_id} className="text-fg-muted">
                    <span className="font-medium text-fg">{c.subject}</span>: {c.totals.present} present, {c.totals.late} late, {c.absences} absent{isOffice && !c.counted && " (another subject, not counted here)"}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1.5 text-xs text-fg-muted">Absences of the same subject count in this class’s warnings. Marks and score are this class’s own.</p>
          </div>
        )}
        {/* The office can do this at any time; a lecturer uses "Enable scan" on the open session. */}
        {isOffice && (
          <Button variant="outline" leftIcon={Smartphone} onClick={() => setEnabling(true)}>
            Enable a new phone
          </Button>
        )}
        {isOffice && (
          <div>
            <Button variant="outline" leftIcon={Download} loading={download.pending} onClick={() => void download.run()}>
              Download attendance record
            </Button>
            {student.parent_telegram && <p className="mt-1 text-xs text-fg-muted">Parent&apos;s Telegram: {student.parent_telegram}</p>}
          </div>
        )}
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
        open={enabling}
        onClose={() => setEnabling(false)}
        title="Enable a new phone?"
        description="The phone now linked to this student ID stops working for it. The next phone that checks in with this ID becomes theirs."
        confirmLabel="Enable"
        onConfirm={async () => {
          await attendanceApi.unlinkDevice(student.student_code);
          toast.success("The student can now scan from a new phone");
        }}
      />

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
