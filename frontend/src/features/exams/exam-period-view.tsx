"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Clock, Pencil, Plus, RefreshCw, Trash, Users, Wallet } from "@/components/icons";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ErrorState,
  IconButton,
  Input,
  LoadingSpinner,
  Modal,
  PageContainer,
  PageHeader,
  useToast,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examsApi, type ExamPeriodDetail, type ExamRoom } from "./api";
import { PeriodFormModal } from "./period-form-modal";
import { datesBetween, formatDay, formatRange, StatusBadge } from "./shared";
import { AttendanceStep } from "./steps/attendance-step";
import { ImportStep } from "./steps/import-step";
import { PaymentStep } from "./steps/payment-step";
import { PrintStep } from "./steps/print-step";
import { RosterStep } from "./steps/roster-step";
import { ScheduleStep } from "./steps/schedule-step";

const STEPS = [
  { id: "setup", label: "Setup" },
  { id: "import", label: "Import" },
  { id: "payment", label: "Payment" },
  { id: "schedule", label: "Schedule" },
  { id: "print", label: "Print" },
  { id: "attendance", label: "Attendance" },
  { id: "roster", label: "Roster" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

export function ExamPeriodView({ id }: { id: number }) {
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get("step");
  const step: StepId = STEPS.some((s) => s.id === requested) ? (requested as StepId) : "setup";
  const [editing, setEditing] = useState(false);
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

  return (
    <PageContainer>
      <PageHeader
        eyebrow={<StatusBadge status={current.status} />}
        title={current.title}
        description={[current.campus?.name_en, current.term_title, formatRange(current.start_date, current.end_date)].filter(Boolean).join(" · ")}
        actions={
          <>
            <ButtonLink href="/exams" variant="outline">
              All exams
            </ButtonLink>
            {can("exam-periods.update") && (
              <Button variant="outline" leftIcon={Pencil} onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )}
            <Button variant="outline" leftIcon={Clock} onClick={() => setTimetableOpen(true)}>
              Rooms &amp; time slots
            </Button>
          </>
        }
      />

      <nav aria-label="Exam steps" className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1">
        {STEPS.map((s, i) => {
          const active = s.id === step;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => goTo(s.id)}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm transition-colors",
                active ? "bg-surface-active font-semibold text-fg" : "text-fg-muted hover:bg-surface-hover",
              )}
            >
              <span
                className={cn(
                  "grid size-5 place-items-center rounded-full text-[11px]",
                  active ? "bg-primary text-primary-fg" : "border border-border-strong",
                )}
              >
                {i}
              </span>
              {s.label}
            </button>
          );
        })}
      </nav>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat icon={Users} label="Students imported" value={current.candidates_count} />
        <Stat icon={CalendarDays} label="Subjects" value={current.subjects_count} />
        <Stat icon={Wallet} label="Paid, can be scheduled" value={current.paid_count} tone="success" />
        <Stat icon={Clock} label="Placed in a seat" value={current.assignments_count} />
      </div>

      {step === "import" && <ImportStep period={current} onImported={reload} onNext={() => goTo("payment")} />}
      {step === "payment" && <PaymentStep period={current} onChanged={reload} />}
      {step === "schedule" && <ScheduleStep period={current} onChanged={reload} />}
      {step === "print" && <PrintStep period={current} />}
      {step === "attendance" && <AttendanceStep period={current} />}
      {step === "roster" && <RosterStep period={current} />}

      {step === "setup" && (
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ExamDaysCard period={current} editable={editable} onSaved={saved} />
        <Card title="Time slots" description="Every exam day uses these times.">
          <ul className="flex flex-col gap-2">
            {current.time_slots.map((s, i) => (
              <li key={s.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
                <span className="text-fg-muted">Slot {i + 1}</span>
                <span className="font-medium tabular-nums">
                  {s.start_time} – {s.end_time}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      )}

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
      {timetableOpen && <RoomsAndSlotsModal period={current} editable={editable} onClose={() => setTimetableOpen(false)} onSaved={saved} />}
    </PageContainer>
  );
}

function Stat({ icon: IconGlyph, label, value, tone }: { icon: typeof Users; label: string; value: number; tone?: "success" }) {
  return (
    <Card>
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-active text-fg-muted">
          <IconGlyph className="size-5" aria-hidden="true" />
        </span>
        <div>
          <p className="text-[13px] text-fg-muted">{label}</p>
          <p className={cn("text-2xl font-bold tabular-nums", tone === "success" && "text-success")}>{value}</p>
        </div>
      </div>
    </Card>
  );
}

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
      title="Exam days"
      description={editable ? "Turn off dates with no exams (a Sunday, a holiday)." : "Exam days of this period."}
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
      <div className="flex flex-wrap gap-2">
        {all.map((date) => {
          const on = chosen.has(date);
          const locked = used.has(date);
          return (
            <button
              key={date}
              type="button"
              aria-pressed={on}
              disabled={!editable || locked}
              title={locked ? "Exams are scheduled on this day" : undefined}
              onClick={() => toggle(date)}
              className={cn(
                "min-h-11 rounded-lg border px-3 py-2 text-sm transition-colors disabled:cursor-not-allowed",
                on ? "border-transparent bg-surface-active font-medium text-fg" : "border-dashed border-border-strong text-fg-muted line-through",
                editable && !locked && "hover:bg-surface-hover",
              )}
            >
              {formatDay(date)}
              {locked && <span className="ml-2 text-xs text-fg-muted">in use</span>}
            </button>
          );
        })}
      </div>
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
  const rooms = useRequest((signal) => examsApi.setupList<ExamRoom>("rooms", signal), "rooms");
  const [capacity, setCapacity] = useState<Record<number, string>>({});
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
        const value = capacity[room.id];
        if (value !== undefined && Number(value) !== room.capacity) {
          await examsApi.setupSave("rooms", { code: room.code, building: room.building, capacity: Number(value), is_active: room.is_active }, room.id);
        }
      }
      for (const room of newRooms) {
        if (room.code.trim()) {
          await examsApi.setupSave("rooms", { code: room.code.trim(), building: room.building.trim() || null, capacity: Number(room.capacity) || 0 });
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
      ? (error.fieldError("slots") ?? error.fieldError("capacity") ?? error.fieldError("code") ?? (slots.some((_, i) => slotError(i, "start_time") || slotError(i, "end_time")) ? null : error.message))
      : error
        ? getErrorMessage(error)
        : null;

  return (
    <Modal
      open
      size="xl"
      title="Rooms and time slots"
      description="Seat limits decide how many students each room can take. Seats are numbered 1 to the limit."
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
              <table className="w-full min-w-[420px] text-sm">
                <thead className="text-left text-xs text-fg-muted">
                  <tr className="border-b border-border">
                    <th className="px-3 py-2 font-medium">Room</th>
                    <th className="px-3 py-2 font-medium">Building</th>
                    <th className="px-3 py-2 font-medium">Seat limit</th>
                    <th className="px-3 py-2 font-medium">Status</th>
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
                  {rooms.data?.map((room) => (
                    <tr key={room.id} className="border-b border-border last:border-0">
                      <td className="px-3 py-2 font-semibold">{room.code}</td>
                      <td className="px-3 py-2 text-fg-muted">{room.building ?? "—"}</td>
                      <td className="px-3 py-2">
                        <Input
                          aria-label={`Seat limit for ${room.code}`}
                          type="number"
                          min={1}
                          inputMode="numeric"
                          disabled={!canEditRooms}
                          value={capacity[room.id] ?? String(room.capacity)}
                          onChange={(e) => setCapacity((c) => ({ ...c, [room.id]: e.target.value }))}
                          containerClassName="w-24"
                        />
                      </td>
                      <td className="px-3 py-2">{room.is_active ? <Badge tone="success">Active</Badge> : <Badge>Not used</Badge>}</td>
                    </tr>
                  ))}
                  {newRooms.map((room) => (
                    <tr key={room.key} className="border-b border-border last:border-0">
                      <td className="px-3 py-2">
                        <Input aria-label="New room number" placeholder="A101" value={room.code}
                          onChange={(e) => setNewRooms((r) => r.map((x) => (x.key === room.key ? { ...x, code: e.target.value } : x)))} containerClassName="w-24" />
                      </td>
                      <td className="px-3 py-2">
                        <Input aria-label="Building" placeholder="Building A" value={room.building}
                          onChange={(e) => setNewRooms((r) => r.map((x) => (x.key === room.key ? { ...x, building: e.target.value } : x)))} />
                      </td>
                      <td className="px-3 py-2">
                        <Input aria-label="Seat limit" type="number" min={1} inputMode="numeric" value={room.capacity}
                          onChange={(e) => setNewRooms((r) => r.map((x) => (x.key === room.key ? { ...x, capacity: e.target.value } : x)))} containerClassName="w-24" />
                      </td>
                      <td className="px-3 py-2">
                        <IconButton icon={Trash} label="Remove new room" variant="ghost" size="sm" onClick={() => setNewRooms((r) => r.filter((x) => x.key !== room.key))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-fg-muted">
              A seat limit cannot go below a seat already given to a student. Rename or retire rooms in Exam Setup.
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
