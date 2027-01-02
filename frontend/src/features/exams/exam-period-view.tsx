"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Building,
  CalendarDays,
  DollarSign,
  Check,
  ChevronLeft,
  ClipboardList,
  Clock,
  FileUp,
  GraduationCap,
  Lock,
  Pencil,
  PenLine,
  Plus,
  Printer,
  RefreshCw,
  Settings,
  Timer,
  Trash,
  UserCheck,
  Users,
  Wallet,
  type IconComponent,
} from "@/components/icons";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmationDialog,
  ErrorState,
  IconButton,
  Input,
  LoadingSpinner,
  Modal,
  PageContainer,
  useToast,
} from "@/components/ui";
import { PublicLinkQr, SharePublicLink } from "@/components/public";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useActiveInView } from "@/hooks/use-active-in-view";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examsApi, publicExamSchedulePath, type ExamPeriodDetail, type ExamRoom } from "./api";
import { PeriodFormModal } from "./period-form-modal";
import { datesBetween, formatRange, StatusBadge } from "./shared";
import { AttendanceStep } from "./steps/attendance-step";
import { ImportStep } from "./steps/import-step";
import { LecturerPayStep } from "./steps/lecturer-pay-step";
import { PaymentStep } from "./steps/payment-step";
import { PrintStep } from "./steps/print-step";
import { RosterStep } from "./steps/roster-step";
import { ScheduleStep } from "./steps/schedule-step";
import { ScoreStep } from "./steps/score-step";
import { campusTone, CardHeading, Chip, ExamHero, ProgressRing, StatCard, toneColor, toneStyle, useExamAccent, type Tone } from "./ui";

type StepId = "setup" | "import" | "payment" | "schedule" | "print" | "attendance" | "roster" | "scores" | "lecturer-pay";
type StepState = "done" | "partial" | "idle";

const STEPS: { id: StepId; label: string; icon: IconComponent; tone: Tone }[] = [
  { id: "setup", label: "Setup", icon: Settings, tone: "indigo" },
  { id: "import", label: "Import", icon: FileUp, tone: "blue" },
  { id: "payment", label: "Payment", icon: Wallet, tone: "green" },
  { id: "schedule", label: "Schedule", icon: CalendarDays, tone: "orange" },
  { id: "print", label: "Print", icon: Printer, tone: "purple" },
  { id: "attendance", label: "Attendance", icon: UserCheck, tone: "rose" },
  { id: "roster", label: "Roster", icon: ClipboardList, tone: "cyan" },
  { id: "scores", label: "Scores", icon: PenLine, tone: "indigo" },
  { id: "lecturer-pay", label: "Lecturer pay", icon: DollarSign, tone: "green" },
];

const MILESTONES = ["setup", "import", "payment", "schedule"] as const;

/** What the stepper shows under each label, and whether the step looks finished. */
function stepInfo(p: ExamPeriodDetail): Record<StepId, { state: StepState; note: string }> {
  // Some students never pay, so "all paid" rarely happens; locking the schedule is what closes payment.
  const paymentClosed = p.status !== "draft";
  // Print, Attendance and Roster are finished together, when every room's attendance is saved (Finalize saves the rest).
  const rooms = p.sections_count;
  const saved = p.attendance_saved_count;
  const attendanceDone = rooms > 0 && saved === rooms;
  return {
    setup: { state: p.days.length > 0 && p.time_slots.length > 0 ? "done" : "idle", note: `${p.days.length} days · ${p.time_slots.length} slots` },
    import: { state: p.candidates_count > 0 ? "done" : "idle", note: p.candidates_count > 0 ? `${p.candidates_count} students` : "Not yet" },
    payment: {
      state: paymentClosed ? "done" : p.paid_count > 0 ? "partial" : "idle",
      note: p.registrations_count > 0 ? `${p.paid_count}/${p.registrations_count} paid` : "—",
    },
    schedule: {
      state: p.status !== "draft" ? "done" : p.assignments_count > 0 ? "partial" : "idle",
      note: p.status !== "draft" ? "Locked" : p.assignments_count > 0 ? `${p.assignments_count} seated` : "Not yet",
    },
    print: { state: attendanceDone ? "done" : "idle", note: "Lists & labels" },
    attendance: {
      state: attendanceDone ? "done" : saved > 0 ? "partial" : "idle",
      note: rooms > 0 ? `${saved}/${rooms} rooms saved` : "Per room",
    },
    // The roster's Sheets numbers come from attendance, so it is ready exactly when every room is saved.
    roster: { state: attendanceDone ? "done" : "idle", note: attendanceDone ? "Ready" : rooms > 0 ? "Waiting for attendance" : "Graders" },
    scores: {
      state: rooms > 0 && p.scores_saved_count === rooms ? "done" : p.scores_saved_count > 0 ? "partial" : "idle",
      note: rooms > 0 ? `${p.scores_saved_count}/${rooms} rooms saved` : "Paid, present only",
    },
    // Totals are final once every room's attendance is saved (papers known) and a price per paper is set.
    "lecturer-pay": {
      state: attendanceDone && p.lecturer_pay_price !== null ? "done" : p.lecturer_pay_price !== null ? "partial" : "idle",
      note: p.lecturer_pay_price !== null ? `$${p.lecturer_pay_price.toFixed(2)} / paper` : "Set a price",
    },
  };
}

/** "Starts in 5 days", "Day 2 of 6", "Finished". */
function countdown(start: string, end: string): string {
  const day = 86_400_000;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const s = new Date(`${start}T00:00:00`).getTime();
  const e = new Date(`${end}T00:00:00`).getTime();
  const t = today.getTime();
  if (t < s) {
    const n = Math.round((s - t) / day);
    return n === 1 ? "Starts tomorrow" : `Starts in ${n} days`;
  }
  if (t > e) return "Finished";
  return `Day ${Math.round((t - s) / day) + 1} of ${Math.round((e - s) / day) + 1}`;
}

export function ExamPeriodView({ id }: { id: number }) {
  useExamAccent();
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get("step");
  const step: StepId = STEPS.find((s) => s.id === requested)?.id ?? "setup";
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [timetableOpen, setTimetableOpen] = useState(false);
  const { data, loading, error, refetch } = useRequest((signal) => examsApi.period(id, signal), id);
  // A save returns the updated period; show that copy until the next reload.
  const [period, setPeriod] = useState<ExamPeriodDetail | null>(null);
  const current = period ?? data;
  const reload = () => {
    setPeriod(null);
    refetch();
  };
  const goTo = (next: StepId) => router.replace(`/exams/${id}${next === "setup" ? "" : `?step=${next}`}`, { scroll: false });

  if (!current) {
    return (
      <PageContainer>
        {error ? <ErrorState error={error} onRetry={refetch} /> : loading && <LoadingSpinner label="Loading exam period…" />}
      </PageContainer>
    );
  }

  const editable = can("exam-periods.update") && current.status === "draft";
  const saved = (next: ExamPeriodDetail) => setPeriod(next);
  const info = stepInfo(current);
  const milestones = MILESTONES.filter((s) => info[s].state === "done").length;

  return (
    <PageContainer>
      <ExamHero
        eyebrow={
          <>
            <ButtonLink href="/exams" variant="ghost" size="sm" leftIcon={ChevronLeft} className="-ml-2 max-md:hidden">
              All exams
            </ButtonLink>
            <StatusBadge status={current.status} />
          </>
        }
        title={current.title}
        chips={
          <>
            {current.campus && (
              <Chip icon={Building} tone={campusTone(current.campus.id)}>
                {current.campus.name_en}
              </Chip>
            )}
            {current.term_title && <Chip icon={GraduationCap}>{current.term_title}</Chip>}
            <Chip icon={CalendarDays}>{formatRange(current.start_date, current.end_date)}</Chip>
            <Chip icon={Timer}>{countdown(current.start_date, current.end_date)}</Chip>
          </>
        }
        actions={
          <>
            {/* Filled buttons (not outlines) so they read as clickable next to the plain info line above. */}
            {/* This period's own link. Students only see it once locked; while it is a draft the toast says so. */}
            <SharePublicLink
              path={publicExamSchedulePath(current.public_code)}
              copyVariant="primary"
              openVariant="secondary"
              copyLabel="Copy student link"
              openLabel="Open student page"
              copiedDescription={
                current.status === "draft"
                  ? "Students will see this exam only after you lock the schedule."
                  : "This link shows only this exam. Students type their ID to see their day, time, room and seat."
              }
            />
            {/* Same link as a QR, to post on notice boards or send as a picture. */}
            <PublicLinkQr
              path={publicExamSchedulePath(current.public_code)}
              title={current.title}
              subtitle={[current.term_title, current.campus?.name_en].filter(Boolean).join(" · ")}
              fileName={`exam-qr-${current.public_code}`}
              scanText={{ km: "ស្កេនដើម្បីមើលកាលវិភាគប្រឡងរបស់អ្នក", en: "Scan to see your exam day, time, room and seat" }}
              note={current.status === "draft" ? "Students will see this exam only after you lock the schedule." : undefined}
            />
            <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-border sm:block" />
            <Button variant="secondary" leftIcon={Clock} onClick={() => setTimetableOpen(true)}>
              Rooms &amp; time slots
            </Button>
            {can("exam-periods.update") && (
              <Button variant="secondary" leftIcon={Pencil} onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )}
            {/* Only a draft can be deleted (the server checks too); a locked schedule is unlocked first. */}
            {can("exam-periods.delete") && current.status === "draft" && (
              <Button variant="danger-soft" leftIcon={Trash} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            )}
          </>
        }
        aside={
          <div className="flex items-center gap-5">
            <ProgressRing value={milestones} max={MILESTONES.length} label={`${milestones}/${MILESTONES.length}`} sublabel="steps ready" />
            <ul className="flex flex-col gap-2 text-xs">
              {MILESTONES.map((s) => (
                <li key={s} className="flex items-center gap-2">
                  <span
                    className={cn(
                      "grid size-4 place-items-center rounded-full",
                      info[s].state === "done" ? "bg-success text-white" : info[s].state === "partial" ? "bg-warning text-white" : "border border-border-strong",
                    )}
                  >
                    {info[s].state === "done" && <Check className="size-2.5" strokeWidth={3} />}
                  </span>
                  <span className={info[s].state === "idle" ? "text-fg-muted" : "font-medium text-fg"}>{STEPS.find((x) => x.id === s)!.label}</span>
                </li>
              ))}
            </ul>
          </div>
        }
      />

      <Stepper step={step} info={info} onSelect={goTo} />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-5">
        <StatCard icon={Users} tone="blue" label="Students imported" value={current.candidates_count} hint={`${current.registrations_count} subject registrations`} />
        <StatCard icon={GraduationCap} tone="purple" label="Subjects" value={current.subjects_count} hint="Distinct subjects in this exam" delay={60} />
        {/* Counts people, not subjects: a student who paid for 1 or 5 subjects is 1 paid student. */}
        <StatCard
          icon={UserCheck}
          tone="cyan"
          label="Paid students"
          value={current.paid_students_count}
          hint={`of ${current.candidates_count} students · 1 per student, any number of subjects`}
          delay={90}
        />
        <StatCard icon={Wallet} tone="green" label="Paid subjects, can be scheduled" value={current.paid_count} of={current.registrations_count} delay={120} />
        <StatCard icon={Lock} tone="orange" label="Placed in a seat" value={current.assignments_count} of={current.paid_count} delay={180} />
      </div>

      <div key={step} className="exam-rise">
        {step === "import" && <ImportStep period={current} onImported={reload} onNext={() => goTo("payment")} />}
        {step === "payment" && <PaymentStep period={current} onChanged={reload} />}
        {step === "schedule" && <ScheduleStep period={current} onChanged={reload} />}
        {step === "print" && <PrintStep period={current} />}
        {step === "attendance" && <AttendanceStep period={current} onChanged={reload} />}
        {step === "roster" && <RosterStep period={current} />}
        {step === "scores" && <ScoreStep period={current} onChanged={reload} />}
        {step === "lecturer-pay" && <LecturerPayStep period={current} onChanged={reload} />}

        {step === "setup" && (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
            <ExamDaysCard period={current} editable={editable} onSaved={saved} />
            <Card
              title={<CardHeading icon={Clock} tone="orange">Time slots</CardHeading>}
              description="Every exam day uses these times."
              actions={
                <Button size="sm" variant="ghost" rightIcon={ArrowRight} onClick={() => setTimetableOpen(true)}>
                  Edit
                </Button>
              }
            >
              <ol className="relative flex flex-col gap-2.5 before:absolute before:top-4 before:bottom-4 before:left-[15px] before:w-px before:bg-border">
                {current.time_slots.map((s, i) => (
                  <li key={s.id} className="relative flex items-center gap-3">
                    <span className="exam-active z-10 grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold">{i + 1}</span>
                    <div className="flex flex-1 items-center justify-between rounded-xl border border-border bg-surface-muted px-3 py-2">
                      <span className="text-base font-semibold tabular-nums">
                        {s.start_time} <span className="text-fg-subtle">→</span> {s.end_time}
                      </span>
                      {s.in_use && <Badge tone="primary">In use</Badge>}
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
        )}
      </div>

      {editing && (
        <PeriodFormModal
          period={current}
          onClose={() => setEditing(false)}
          onSaved={(next) => {
            setEditing(false);
            toast.success("Saved");
            saved(next);
          }}
        />
      )}
      <ConfirmationDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          try {
            await examsApi.deletePeriod(current.id);
            toast.success("Deleted", { description: current.title });
            router.push("/exams");
          } catch (err) {
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${current.title}?`}
        description="Its imported students, payments and schedule are deleted too. This cannot be undone."
        confirmLabel="Delete"
        tone="danger"
      />
      {timetableOpen && <RoomsAndSlotsModal period={current} editable={editable} onClose={() => setTimetableOpen(false)} onSaved={saved} />}
    </PageContainer>
  );
}

/** Icon stepper: each step has its own colour; finished steps get a green check. */
function Stepper({ step, info, onSelect }: { step: StepId; info: Record<StepId, { state: StepState; note: string }>; onSelect: (s: StepId) => void }) {
  const strip = useActiveInView<HTMLElement>(step);
  return (
    <nav ref={strip} aria-label="Exam steps" className="tab-strip mb-5 overflow-x-auto rounded-2xl border border-border bg-surface p-2">
      <ol className="flex min-w-max items-center">
        {STEPS.map((s, i) => {
          const active = s.id === step;
          const { state, note } = info[s.id];
          return (
            <li key={s.id} className="flex items-center">
              {i > 0 && (
                <span aria-hidden="true" className={cn("mx-1 h-0.5 w-4 rounded-full lg:w-6", info[STEPS[i - 1].id].state === "done" ? "bg-success" : "bg-border")} />
              )}
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                aria-current={active ? "step" : undefined}
                style={toneStyle(s.tone)}
                className={cn(
                  "group flex min-h-14 items-center gap-2.5 rounded-xl py-2 pr-4 pl-2 text-left transition-all",
                  active ? "bg-[color-mix(in_srgb,var(--tone)_12%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--tone)_35%,transparent)]" : "hover:bg-surface-hover",
                )}
              >
                <span
                  className={cn(
                    "relative grid size-9 place-items-center rounded-xl transition-all",
                    active
                      ? "bg-(--tone) text-white shadow-[0_6px_16px_-6px_var(--tone)]"
                      : "bg-[color-mix(in_srgb,var(--tone)_12%,transparent)] text-(--tone)",
                  )}
                >
                  <s.icon className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
                  {state !== "idle" && (
                    <span
                      className={cn(
                        "absolute -top-1 -right-1 grid size-4 place-items-center rounded-full ring-2 ring-surface",
                        state === "done" ? "bg-success text-white" : "bg-warning text-white",
                      )}
                    >
                      {state === "done" ? <Check className="size-2.5" strokeWidth={3.5} /> : <span className="size-1 rounded-full bg-white" />}
                      <span className="sr-only">{state === "done" ? "done" : "in progress"}</span>
                    </span>
                  )}
                </span>
                <span className="flex flex-col">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <span className="text-[11px] font-medium text-fg-subtle tabular-nums">{String(i).padStart(2, "0")}</span>
                    <span className={active ? "text-fg" : "text-fg-muted group-hover:text-fg"}>{s.label}</span>
                  </span>
                  <span className="text-[11px] text-fg-muted tabular-nums" style={active ? { color: toneColor[s.tone] } : undefined}>
                    {note}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

const weekdayShort = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const monthShort = new Intl.DateTimeFormat("en-GB", { month: "short" });

/** Pick which dates of the period are exam days. Days with exams cannot be turned off. */
function ExamDaysCard({ period, editable, onSaved }: { period: ExamPeriodDetail; editable: boolean; onSaved: (p: ExamPeriodDetail) => void }) {
  const toast = useToast();
  const all = useMemo(() => datesBetween(period.start_date, period.end_date), [period.start_date, period.end_date]);
  const serverDates = period.days.map((d) => d.date);
  const used = new Set(period.days.filter((d) => d.in_use).map((d) => d.date));
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const chosen = selected ?? new Set(serverDates);
  const dirty = selected !== null && (selected.size !== serverDates.length || serverDates.some((d) => !selected.has(d)));

  const save = useAsyncAction(() => examsApi.saveDays(period.id, [...chosen].sort()), {
    onSuccess: (p) => {
      setSelected(null);
      toast.success("Exam days saved");
      onSaved(p);
    },
    onError: (err) => toast.error("Could not save", { description: getErrorMessage(err) }),
  });

  const toggle = (date: string) => {
    const next = new Set(chosen);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    setSelected(next);
  };

  return (
    <Card
      title={<CardHeading icon={CalendarDays} tone="indigo">Exam days</CardHeading>}
      description={
        editable
          ? `${chosen.size} of ${all.length} dates are exam days. Turn off dates with no exams (a Sunday, a holiday).`
          : `${chosen.size} exam days in this period.`
      }
      actions={
        dirty && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setSelected(null)} disabled={save.pending}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void save.run()} loading={save.pending} loadingText="Saving…" disabled={chosen.size === 0}>
              Save days
            </Button>
          </div>
        )
      }
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2.5">
        {all.map((date) => {
          const on = chosen.has(date);
          const locked = used.has(date);
          const d = new Date(`${date}T00:00:00`);
          return (
            <button
              key={date}
              type="button"
              aria-pressed={on}
              aria-label={`${d.toDateString()}${locked ? ", has exams" : ""}`}
              disabled={!editable || locked}
              title={locked ? "Exams are scheduled on this day" : undefined}
              onClick={() => toggle(date)}
              className={cn(
                "relative flex flex-col items-center rounded-2xl py-2.5 transition-all disabled:cursor-not-allowed",
                on ? "exam-active" : "border border-dashed border-border-strong text-fg-subtle",
                editable && !locked && !on && "hover:border-primary hover:text-fg",
                editable && !locked && on && "hover:brightness-110",
              )}
            >
              <span className={cn("text-[11px] font-medium uppercase tracking-wide", on && "text-white/80")}>{weekdayShort.format(d)}</span>
              <span className={cn("text-2xl font-bold leading-tight tabular-nums", !on && "line-through decoration-2")}>{d.getDate()}</span>
              <span className={cn("text-[11px]", on && "text-white/80")}>{monthShort.format(d)}</span>
              {locked && (
                <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-surface text-primary shadow-sm ring-1 ring-border">
                  <Lock className="size-3" aria-hidden="true" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-fg-muted">
        <Lock className="size-3" aria-hidden="true" /> Days with scheduled exams stay on.
      </p>
    </Card>
  );
}

type SlotDraft = { key: string; id?: number; start_time: string; end_time: string; in_use: boolean };

/** Rooms (seat limits) and this period's time slots, in one modal as in the approved mockup. */
function RoomsAndSlotsModal({
  period,
  editable,
  onClose,
  onSaved,
}: {
  period: ExamPeriodDetail;
  editable: boolean;
  onClose: () => void;
  onSaved: (p: ExamPeriodDetail) => void;
}) {
  const { can } = useAuth();
  const toast = useToast();
  const allRooms = useRequest((signal) => examsApi.setupList<ExamRoom>("rooms", signal), "rooms");
  // Only this period's campus rooms, plus rooms nobody has given a campus yet (they can be added to this campus).
  const rooms = {
    ...allRooms,
    data: allRooms.data?.filter((r) => r.campus_id === period.campus_id || r.campus_id === null),
  };
  const [edits, setEdits] = useState<Record<number, Partial<Record<"code" | "building" | "capacity", string>>>>({});
  const [claimed, setClaimed] = useState<number[]>([]);
  const editRoom = (id: number, patch: Partial<Record<"code" | "building" | "capacity", string>>) =>
    setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  const [newRooms, setNewRooms] = useState<{ key: string; code: string; building: string; capacity: string }[]>([]);
  const [slots, setSlots] = useState<SlotDraft[]>(() =>
    period.time_slots.map((s) => ({ key: String(s.id), id: s.id, start_time: s.start_time, end_time: s.end_time, in_use: s.in_use })),
  );
  const [slotsChanged, setSlotsChanged] = useState(false);
  const canEditRooms = can("exam-setup.update");
  const canAddRooms = can("exam-setup.create");

  const editSlot = (key: string, patch: Partial<SlotDraft>) => {
    setSlots((all) => all.map((s) => (s.key === key ? { ...s, ...patch } : s)));
    setSlotsChanged(true);
  };

  const save = useAsyncAction(
    async () => {
      const list = rooms.data ?? [];
      for (const room of list) {
        const e = edits[room.id] ?? {};
        const code = (e.code ?? room.code).trim();
        const building = (e.building ?? room.building ?? "").trim() || null;
        const cap = Number(e.capacity ?? room.capacity);
        const changed = code !== room.code || building !== room.building || cap !== room.capacity;
        if (changed || claimed.includes(room.id)) {
          await examsApi.setupSave(
            "rooms",
            // Rooms without a campus that are kept unclaimed stay without one.
            { campus_id: room.campus_id ?? (claimed.includes(room.id) ? period.campus_id : null), code, building, capacity: cap, is_active: room.is_active },
            room.id,
          );
        }
      }
      for (const room of newRooms) {
        if (room.code.trim()) {
          await examsApi.setupSave("rooms", {
            campus_id: period.campus_id,
            code: room.code.trim(),
            building: room.building.trim() || null,
            capacity: Number(room.capacity) || 0,
          });
        }
      }
      if (slotsChanged) {
        return examsApi.saveTimeSlots(period.id, slots.map((s) => ({ id: s.id, start_time: s.start_time, end_time: s.end_time })));
      }
      return null;
    },
    {
      onSuccess: (p) => {
        toast.success("Saved");
        if (p) onSaved(p);
        onClose();
      },
    },
  );

  const error = save.error;
  const slotError = (i: number, field: string) => (error instanceof ApiError ? error.fieldError(`slots.${i}.${field}`) : undefined);
  const generalError =
    error instanceof ApiError && error.isValidation
      ? (error.fieldError("slots") ?? error.fieldError("campus_id") ?? error.fieldError("capacity") ?? error.fieldError("code") ?? (slots.some((_, i) => slotError(i, "start_time") || slotError(i, "end_time")) ? null : error.message))
      : error
        ? getErrorMessage(error)
        : null;

  return (
    <Modal
      open
      size="xl"
      title="Rooms and time slots"
      description="Students each room can take."
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button onClick={() => void save.run()} loading={save.pending} loadingText="Saving…">
            Save changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {generalError}
          </p>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold">Rooms</h3>
              {canAddRooms && (
                <Button size="sm" variant="outline" leftIcon={Plus}
                  onClick={() => setNewRooms((r) => [...r, { key: crypto.randomUUID(), code: "", building: "", capacity: "30" }])}>
                  Add room
                </Button>
              )}
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[400px] text-sm">
                <thead className="text-left text-xs text-fg-muted">
                  <tr className="border-b border-border">
                    <th className="px-2 py-2 font-medium">Room</th>
                    <th className="px-2 py-2 font-medium">Building</th>
                    <th className="px-2 py-2 font-medium">Seat limit</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.loading && !rooms.data && (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-fg-muted">Loading rooms…</td>
                    </tr>
                  )}
                  {rooms.data?.length === 0 && newRooms.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-fg-muted">No rooms yet. Add the rooms used for exams.</td>
                    </tr>
                  )}
                  {rooms.data?.map((room) => {
                    const e = edits[room.id] ?? {};
                    const unassigned = room.campus_id === null && !claimed.includes(room.id);
                    // A room without a campus is only edited once it is added to this campus.
                    const locked = !canEditRooms || unassigned;
                    return (
                      <tr key={room.id} className="border-b border-border last:border-0">
                        <td className="px-2 py-2">
                          <Input aria-label={`Room number for ${room.code}`} disabled={locked} value={e.code ?? room.code} title="Room number"
                            onChange={(ev) => editRoom(room.id, { code: ev.target.value })} containerClassName="w-[4.5rem]" />
                        </td>
                        <td className="px-2 py-2">
                          <Input aria-label={`Building for ${room.code}`} disabled={locked} placeholder="—" value={e.building ?? room.building ?? ""}
                            onChange={(ev) => editRoom(room.id, { building: ev.target.value })} containerClassName="min-w-24" />
                        </td>
                        <td className="px-2 py-2">
                          <Input
                            aria-label={`Seat limit for ${room.code}`}
                            type="number"
                            min={1}
                            inputMode="numeric"
                            disabled={locked}
                            value={e.capacity ?? String(room.capacity)}
                            onChange={(ev) => editRoom(room.id, { capacity: ev.target.value })}
                            containerClassName="w-[4.5rem]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          {unassigned ? (
                            canEditRooms ? (
                              <Button size="sm" variant="outline" className="whitespace-nowrap" onClick={() => setClaimed((c) => [...c, room.id])}>
                                Use here
                              </Button>
                            ) : (
                              <Badge tone="warning">No campus</Badge>
                            )
                          ) : room.campus_id === null ? (
                            <Badge tone="info">Joins on save</Badge>
                          ) : room.is_active ? (
                            <Badge tone="success">Active</Badge>
                          ) : (
                            <Badge>Not used</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {newRooms.map((room) => (
                    <tr key={room.key} className="border-b border-border last:border-0">
                      <td className="px-2 py-2">
                        <Input aria-label="New room number" placeholder="A101" value={room.code}
                          onChange={(e) => setNewRooms((r) => r.map((x) => (x.key === room.key ? { ...x, code: e.target.value } : x)))} containerClassName="w-[4.5rem]" />
                      </td>
                      <td className="px-2 py-2">
                        <Input aria-label="Building" placeholder="Building A" value={room.building}
                          onChange={(e) => setNewRooms((r) => r.map((x) => (x.key === room.key ? { ...x, building: e.target.value } : x)))} />
                      </td>
                      <td className="px-2 py-2">
                        <Input aria-label="Seat limit" type="number" min={1} inputMode="numeric" value={room.capacity}
                          onChange={(e) => setNewRooms((r) => r.map((x) => (x.key === room.key ? { ...x, capacity: e.target.value } : x)))} containerClassName="w-[4.5rem]" />
                      </td>
                      <td className="px-2 py-2">
                        <IconButton icon={Trash} label="Remove new room" variant="ghost" size="sm" onClick={() => setNewRooms((r) => r.filter((x) => x.key !== room.key))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-fg-muted">
              {period.campus ? `Only ${period.campus.name_en}'s rooms are shown. ` : ""}A seat limit cannot go below a seat already given to a
              student. Retire a room (Not used) in Exam Setup.
            </p>
          </section>

          <section className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold">Time slots for this exam</h3>
              {editable && (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={RefreshCw}
                  onClick={() => {
                    // Keep slots that already have exams; replace the rest with the defaults.
                    const kept = slots.filter((s) => s.in_use);
                    const defaults = period.default_time_slots
                      .filter((d) => !kept.some((k) => k.start_time === d.start_time))
                      .map((d) => ({ key: crypto.randomUUID(), ...d, in_use: false }));
                    setSlots([...kept, ...defaults].sort((a, b) => a.start_time.localeCompare(b.start_time)));
                    setSlotsChanged(true);
                  }}
                >
                  Reset to default
                </Button>
              )}
            </div>
            {slots.map((s, i) => (
              <div key={s.key} className="flex flex-col gap-1.5 rounded-lg border border-border p-2.5">
                <span className="text-xs text-fg-muted">
                  Slot {i + 1}
                  {s.in_use && " · has exams"}
                </span>
                <div className="flex items-start gap-2">
                <Input aria-label={`Slot ${i + 1} start`} type="time" disabled={!editable} value={s.start_time}
                  onChange={(e) => editSlot(s.key, { start_time: e.target.value })} error={slotError(i, "start_time")} containerClassName="min-w-0 flex-1" />
                <span className="pt-2.5 text-sm text-fg-muted">to</span>
                <Input aria-label={`Slot ${i + 1} end`} type="time" disabled={!editable} value={s.end_time}
                  onChange={(e) => editSlot(s.key, { end_time: e.target.value })} error={slotError(i, "end_time")} containerClassName="min-w-0 flex-1" />
                {editable && (
                  <IconButton
                    icon={Trash}
                    label={s.in_use ? "Has exams, cannot remove" : `Remove slot ${i + 1}`}
                    variant="ghost"
                    size="sm"
                    disabled={s.in_use || slots.length === 1}
                    onClick={() => {
                      setSlots((all) => all.filter((x) => x.key !== s.key));
                      setSlotsChanged(true);
                    }}
                    className="mt-0.5 shrink-0"
                  />
                )}
                </div>
              </div>
            ))}
            {editable && (
              <Button
                variant="outline"
                leftIcon={Plus}
                className="border-dashed"
                onClick={() => {
                  setSlots((all) => [...all, { key: crypto.randomUUID(), start_time: "", end_time: "", in_use: false }]);
                  setSlotsChanged(true);
                }}
              >
                Add time slot
              </Button>
            )}
            <p className="text-xs text-fg-muted">
              {editable
                ? "Slots may not overlap. This is what guarantees one student can never be in two exams at once."
                : "The schedule is locked, so time slots cannot change."}
            </p>
          </section>
        </div>
      </div>
    </Modal>
  );
}
