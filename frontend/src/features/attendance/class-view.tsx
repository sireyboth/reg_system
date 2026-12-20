"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Building,
  CalendarDays,
  ChevronLeft,
  Clock,
  FileSpreadsheet,
  Pencil,
  QrCode,
  RefreshCw,
  Trash,
  TriangleExclamationPoint,
  User,
  UserPlus,
  Users,
} from "@/components/icons";
import { Badge, Button, ButtonLink, Card, ConfirmationDialog, EmptyState, ErrorState, Input, Modal, PageContainer, PageSkeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { Chip, ExamHero, StatCard } from "@/features/exams/ui";
import { attendanceApi, type ClassDetail, type ClassStudent } from "./api";
import { ClassFormModal } from "./class-form";
import { AlertBadge, MarkKey, MarkLetter, classLine, scoreText, weekdayText } from "./ui";

const shortDate = (date: string) => {
  const [, m, d] = date.split("-");
  return `${d}/${m}`;
};

export function AttendanceClassView({ id }: { id: number }) {
  const router = useRouter();
  const toast = useToast();
  const { can } = useAuth();
  const request = useRequest((signal) => attendanceApi.class(id, signal), ["attendance-class", id]);
  // Answers of the roster actions replace the loaded class, so the grid never needs a second request.
  const [fresh, setFresh] = useState<ClassDetail | null>(null);
  const data = fresh && fresh.id === id ? fresh : request.data;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [student, setStudent] = useState<ClassStudent | null>(null);

  const open = useAsyncAction(() => attendanceApi.openToday(id), {
    onSuccess: (session) => router.push(`/attendance/sessions/${session.id}`),
    onError: (e) => toast.error("Could not open today's session", { description: getErrorMessage(e) }),
  });
  const fill = useAsyncAction(() => attendanceApi.fill(id), {
    onSuccess: (r) => {
      setFresh(r.data);
      toast.success(r.added ? `${r.added} student${r.added === 1 ? "" : "s"} added from the main list` : "The list is already up to date");
    },
    onError: (e) => toast.error("Could not update the list", { description: getErrorMessage(e) }),
  });
  const exporting = useAsyncAction(() => attendanceApi.export(id), {
    onError: (e) => toast.error("Export failed", { description: getErrorMessage(e) }),
  });

  if (request.error && !data) return <PageContainer><ErrorState error={request.error} onRetry={request.refetch} /></PageContainer>;
  if (!data) return <PageSkeleton />;

  const canUpdate = can("attendance.update");
  const withAlert = data.students.filter((s) => s.alert);
  const atRisk = data.students.filter((s) => s.alert && s.alert.key !== "warning").length;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh" }).format(new Date());
  const todaySession = data.sessions.find((s) => s.date === today);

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
              {weekdayText(data.weekdays)} · {data.start_time}–{data.end_time}
              {data.periods_per_meeting > 1 ? ` · ${data.periods_per_meeting} periods` : ""}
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
            {can("attendance.export") && (
              <Button variant="outline" leftIcon={FileSpreadsheet} loading={exporting.pending} onClick={() => exporting.run()}>
                Export Excel
              </Button>
            )}
            {can("attendance.create") && (
              <Button variant="outline" leftIcon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {can("attendance.delete") && data.sessions.length === 0 && (
              <Button variant="ghost" leftIcon={Trash} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            )}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Users} tone="indigo" label="Students" value={data.students.length} />
        <StatCard icon={CalendarDays} tone="blue" label="Meetings held" value={data.sessions.length} hint={`${data.periods_held} period${data.periods_held === 1 ? "" : "s"}`} />
        <StatCard icon={TriangleExclamationPoint} tone="orange" label="With an absence alert" value={withAlert.length} hint="6 or more E + U" />
        <StatCard icon={BookOpen} tone="rose" label="Must retake" value={atRisk} hint="13+ supplementary exam, 16+ course" />
      </div>

      <Card
        flush
        title="Attendance record"
        description="Same layout as the registrar's sheet. Click a date to change marks for that day; click a student for the remark."
        actions={
          canUpdate && (
            <>
              <AddStudent classId={id} onAdded={setFresh} />
              <Button variant="outline" size="sm" leftIcon={RefreshCw} loading={fill.pending} onClick={() => fill.run()}>
                Update from main list
              </Button>
            </>
          )
        }
      >
        {data.students.length === 0 ? (
          <EmptyState compact icon={Users} title="No students on the list" description="Use “Update from main list” or add a student by ID." />
        ) : (
          <RecordGrid data={data} onStudent={setStudent} />
        )}
        <div className="border-t border-border px-4 py-3">
          <MarkKey />
        </div>
      </Card>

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

      {student && (
        <StudentModal
          classId={id}
          student={student}
          canUpdate={canUpdate}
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
function RecordGrid({ data, onStudent }: { data: ClassDetail; onStudent: (s: ClassStudent) => void }) {
  const periods = Math.max(1, data.periods_per_meeting);
  const sticky = "sticky z-10 bg-surface";
  const th = "border-b border-border px-2 py-2 text-xs font-semibold text-fg-muted whitespace-nowrap";

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th rowSpan={2} className={cn(th, sticky, "left-0 w-10 text-right")}>Nº</th>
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
          {data.students.map((st, i) => (
            <tr key={st.id} onClick={() => onStudent(st)} className={cn("group cursor-pointer", st.removed_from_list && "opacity-50")}>
              <td className={cn(sticky, "left-0 border-b border-border px-2 py-1.5 text-right text-xs tabular-nums text-fg-muted group-hover:bg-surface-muted")}>{i + 1}</td>
              <td className={cn(sticky, "left-10 border-b border-r border-border px-2 py-1.5 group-hover:bg-surface-muted")}>
                <p className="font-medium leading-tight">{st.name_en || st.name_kh}</p>
                {st.name_kh && st.name_en && <p className="text-xs text-fg-muted">{st.name_kh}</p>}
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

function AddStudent({ classId, onAdded }: { classId: number; onAdded: (d: ClassDetail) => void }) {
  const toast = useToast();
  const [code, setCode] = useState("");
  const add = useAsyncAction((c: string) => attendanceApi.addStudent(classId, c), {
    onSuccess: (d) => {
      onAdded(d);
      toast.success("Student added", { description: code });
      setCode("");
    },
    onError: (e) => toast.error("Could not add the student", { description: getErrorMessage(e) }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) add.run(code.trim());
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-1.5">
      <Input id="att-add-student" aria-label="Student ID" placeholder="Student ID" value={code} onChange={(e) => setCode(e.target.value)} className="h-8 w-32" />
      <Button type="submit" size="sm" variant="outline" leftIcon={UserPlus} loading={add.pending} disabled={!code.trim()}>
        Add
      </Button>
    </form>
  );
}

function StudentModal({
  classId,
  student,
  canUpdate,
  onClose,
  onSaved,
}: {
  classId: number;
  student: ClassStudent;
  canUpdate: boolean;
  onClose: () => void;
  onSaved: (d: ClassDetail) => void;
}) {
  const toast = useToast();
  const [remark, setRemark] = useState(student.remark ?? "");
  const [removing, setRemoving] = useState(false);
  const save = useAsyncAction(() => attendanceApi.remark(classId, student.id, remark.trim()), {
    onSuccess: (d) => {
      toast.success("Remark saved");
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
            <Button variant="ghost" leftIcon={Trash} onClick={() => setRemoving(true)} className="mr-auto">
              Remove from class
            </Button>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run()}>
              Save remark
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
        <p className="flex items-center gap-1 text-xs text-fg-muted">
          To change a mark, click the date in the record <ArrowRight className="size-3" /> pick P, L, E or U.
        </p>
      </div>

      <ConfirmationDialog
        open={removing}
        onClose={() => setRemoving(false)}
        tone="danger"
        title="Remove from this class?"
        description="The student leaves this class list only. Their marks are kept and come back if they are added again."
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
