"use client";

import { useState } from "react";
import { CalendarDays, Lock, RefreshCw, Trash, TriangleExclamationPoint, Users } from "@/components/icons";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmationDialog,
  Drawer,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingSpinner,
  Modal,
  SearchInput,
  Select,
  useToast,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examsApi, type Board, type ExamPeriodDetail, type PlaceResult, type WaitingGroup } from "../api";
import { formatDay, matches } from "../shared";

type SectionRef = { id: number; subject: string; lecturer: string | null; room: string; time: string };

export function ScheduleStep({ period, onChanged }: { period: ExamPeriodDetail; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [dayId, setDayId] = useState<number | null>(null);
  const { data: board, loading, error, refetch } = useRequest((s) => examsApi.board(period.id, dayId, s), [period.id, dayId]);
  const [placing, setPlacing] = useState<WaitingGroup | null>(null);
  const [removing, setRemoving] = useState<SectionRef | null>(null);
  const [viewing, setViewing] = useState<SectionRef | null>(null);
  const [late, setLate] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [q, setQ] = useState("");
  const canEdit = can("exam-periods.update");

  const changed = () => {
    refetch();
    onChanged();
  };

  const auto = useAsyncAction(() => examsApi.autoSchedule(period.id), {
    onSuccess: (r) => {
      changed();
      if (r.placed === 0 && r.skipped.length === 0) {
        toast.info("Nothing to schedule", { description: "Every paid subject already has a seat." });
      } else if (r.skipped.length === 0) {
        toast.success(`${r.placed} students scheduled`);
      } else {
        const first = r.skipped[0];
        toast.warning(`${r.placed} scheduled, ${r.left} still waiting`, {
          description: `${first.subject}${first.lecturer ? ` (${first.lecturer})` : ""}: ${first.reason}`,
        });
      }
    },
    onError: (err) => toast.error("Not scheduled", { description: getErrorMessage(err) }),
  });

  if (!board) {
    return error ? <ErrorState error={error} onRetry={refetch} /> : <LoadingSpinner label="Loading the schedule…" />;
  }

  const draft = board.status === "draft";
  const problems = board.check.problems;
  const currentDay = board.days.find((d) => d.id === board.day_id);
  const waiting = board.waiting.filter((w) => matches(q, w.subject, w.lecturer));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <SearchInput className="sm:w-72" placeholder="Search subject, lecturer or room…" onSearch={setQ} />
          {draft ? <Badge tone="info" dot>Draft: you can change the board</Badge> : <Badge tone="primary" dot>Locked: nobody already placed will move</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" leftIcon={RefreshCw} onClick={refetch} loading={loading} loadingText="Checking…">
            Check conflicts
          </Button>
          {canEdit && draft && (
            <Button
              variant="outline"
              leftIcon={CalendarDays}
              onClick={() => void auto.run()}
              loading={auto.pending}
              loadingText="Scheduling…"
              disabled={board.waiting.length === 0}
            >
              Auto schedule
            </Button>
          )}
          {canEdit && draft && (
            <Button leftIcon={Lock} disabled={problems.length > 0} onClick={() => setConfirmLock(true)}>
              Confirm and lock schedule
            </Button>
          )}
          {canEdit && !draft && (
            <>
              <Button variant="outline" onClick={() => setConfirmUnlock(true)}>
                Unlock
              </Button>
              <Button leftIcon={Users} onClick={() => setLate(true)}>
                Add after lock
              </Button>
            </>
          )}
        </div>
      </div>

      {problems.length > 0 && (
        <section role="alert" className="flex flex-col gap-2 rounded-xl border border-danger/40 bg-danger-soft p-4">
          <p className="text-sm font-semibold text-danger-soft-fg">
            {problems.length} problem{problems.length === 1 ? "" : "s"} must be fixed before you can lock
          </p>
          {problems.map((p, i) => (
            <p key={i} className="text-sm">{p.message}</p>
          ))}
        </section>
      )}
      {board.check.warnings.length > 0 && (
        <section className="flex flex-col gap-1 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-warning-soft-fg">
          {board.check.warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2">
              <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0" />
              {w.message}
              {w.type === "waiting" && !draft && " Use Add after lock to place them."}
            </p>
          ))}
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        <Card title="Waiting to schedule" description="Paid subjects with no seat yet. Sorted Subject A–Z, then Lecturer A–Z.">
          {board.waiting.length === 0 ? (
            <p className="text-sm text-fg-muted">Nothing waiting. Every paid subject has a seat.</p>
          ) : waiting.length === 0 ? (
            <p className="text-sm text-fg-muted">No waiting subject matches &ldquo;{q}&rdquo;.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {waiting.map((w) => (
                <li key={`${w.subject_id}-${w.lecturer_id}`} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                  <div className="flex justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{w.subject}</p>
                      <p className="text-xs text-fg-muted">{w.lecturer ?? "No lecturer"}</p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{w.count}</span>
                  </div>
                  {canEdit && draft && (
                    <Button size="sm" variant="outline" onClick={() => setPlacing(w)} disabled={!currentDay}>
                      Place on {currentDay ? formatDay(currentDay.date) : "a day"}…
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card flush className="min-w-0">
          <div className="flex flex-wrap gap-1 border-b border-border p-3" role="tablist" aria-label="Exam day">
            {board.days.map((d) => (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={d.id === board.day_id}
                onClick={() => setDayId(d.id)}
                className={cn("min-h-9 rounded-lg px-3 text-sm", d.id === board.day_id ? "bg-surface-active font-semibold" : "text-fg-muted hover:bg-surface-hover")}
              >
                {formatDay(d.date)}
              </button>
            ))}
          </div>
          {board.rooms.length === 0 ? (
            <EmptyState compact icon={Users} title="No rooms yet" description="Add rooms in Rooms & time slots (Setup step) first." />
          ) : (
            <div className="overflow-x-auto">
              <div className="grid min-w-[760px]" style={{ gridTemplateColumns: `112px repeat(${board.rooms.length}, minmax(190px, 1fr))` }}>
                <div className="border-b border-border px-3 py-2 text-xs text-fg-muted">Time</div>
                {board.rooms.map((r) => (
                  <div key={r.id} className="border-b border-l border-border px-3 py-2 text-xs text-fg-muted">
                    Room <span className="font-semibold text-fg">{r.code}</span> · {r.capacity} seats
                    {!r.is_active && " · not used"}
                  </div>
                ))}
                {board.slots.map((slot) => (
                  <BoardRow key={slot.id} board={board} slot={slot} q={q} draft={draft && canEdit} onView={setViewing} onRemove={setRemoving} />
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {placing && currentDay && (
        <PlaceModal period={period} board={board} group={placing} dayLabel={formatDay(currentDay.date)} onClose={() => setPlacing(null)} onPlaced={changed} />
      )}
      {late && <LateAddModal period={period} onClose={() => setLate(false)} onAdded={changed} />}
      {viewing && <SectionDrawer period={period} section={viewing} editable={draft && canEdit} onClose={() => setViewing(null)} onChanged={changed} />}

      <ConfirmationDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await examsApi.removeSection(period.id, removing.id);
            toast.success("Removed from the schedule", { description: `${removing.subject}, room ${removing.room}` });
            changed();
          } catch (err) {
            toast.error("Not removed", { description: getErrorMessage(err) });
          }
        }}
        title={`Remove ${removing?.subject ?? ""} from room ${removing?.room ?? ""}?`}
        description="Its students go back to Waiting to schedule. Their payments are not changed."
        confirmLabel="Remove"
        tone="danger"
      />
      <ConfirmationDialog
        open={confirmLock}
        onClose={() => setConfirmLock(false)}
        onConfirm={async () => {
          try {
            await examsApi.lock(period.id);
            toast.success("Schedule locked");
            changed();
          } catch (err) {
            toast.error("Not locked", { description: getErrorMessage(err) });
          }
        }}
        title="Confirm and lock the schedule?"
        description="Seats will not change after this. Students who pay later are added with Add after lock, into rooms that still have free seats."
        confirmLabel="Lock schedule"
      />
      <ConfirmationDialog
        open={confirmUnlock}
        onClose={() => setConfirmUnlock(false)}
        onConfirm={async () => {
          try {
            await examsApi.unlock(period.id);
            toast.success("Schedule unlocked");
            changed();
          } catch (err) {
            toast.error("Not unlocked", { description: getErrorMessage(err) });
          }
        }}
        title="Unlock the schedule?"
        description="Seats can be changed again. Anything already printed may then differ from the system. Lock it again when you are done."
        confirmLabel="Unlock"
        tone="danger"
      />
    </div>
  );
}

function BoardRow({
  board,
  slot,
  q,
  draft,
  onView,
  onRemove,
}: {
  board: Board;
  slot: Board["slots"][number];
  q: string;
  draft: boolean;
  onView: (s: SectionRef) => void;
  onRemove: (s: SectionRef) => void;
}) {
  return (
    <>
      <div className="border-b border-border px-3 py-3 text-sm font-semibold tabular-nums">{slot.label}</div>
      {board.rooms.map((room) => {
        const cell = board.cells.find((c) => c.slot_id === slot.id && c.room_id === room.id);
        const used = cell?.used ?? 0;
        const pct = Math.min(100, Math.round((used / room.capacity) * 100));
        return (
          <div key={room.id} className="flex min-h-24 flex-col gap-1.5 border-b border-l border-border p-2">
            {cell?.sections.map((s) => {
              const ref = { id: s.id, subject: s.subject, lecturer: s.lecturer, room: room.code, time: slot.label };
              return (
                <div
                  key={s.id}
                  className={cn(
                    "flex items-start gap-1 rounded-lg border bg-surface-hover transition-opacity",
                    q && matches(q, s.subject, s.lecturer, room.code) ? "border-primary ring-1 ring-primary" : "border-border",
                    q && !matches(q, s.subject, s.lecturer, room.code) && "opacity-30",
                  )}
                >
                  <button type="button" onClick={() => onView(ref)} className="min-w-0 flex-1 px-2 py-1.5 text-left">
                    <span className="line-clamp-2 block text-xs font-medium">{s.subject}</span>
                    <span className="block text-[11px] text-fg-muted">{s.lecturer ?? "No lecturer"}</span>
                    <span className="block text-[11px] text-fg-muted tabular-nums">{s.count} students</span>
                  </button>
                  {draft && <IconButton icon={Trash} label={`Remove ${s.subject} from room ${room.code}`} variant="ghost" size="sm" onClick={() => onRemove(ref)} />}
                </div>
              );
            })}
            {used > 0 ? (
              <div className="mt-auto flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-active">
                  <div className={cn("h-full rounded-full", used >= room.capacity ? "bg-warning" : "bg-success")} style={{ width: `${pct}%` }} />
                </div>
                <span className="text-[11px] tabular-nums text-fg-muted">
                  {used}/{room.capacity}
                </span>
              </div>
            ) : (
              <span className="m-auto text-xs text-fg-subtle">Free</span>
            )}
          </div>
        );
      })}
    </>
  );
}

/** Place one waiting subject + lecturer at a time slot of the selected day, into rooms with free seats. */
function PlaceModal({
  period,
  board,
  group,
  dayLabel,
  onClose,
  onPlaced,
}: {
  period: ExamPeriodDetail;
  board: Board;
  group: WaitingGroup;
  dayLabel: string;
  onClose: () => void;
  onPlaced: () => void;
}) {
  const toast = useToast();
  const [slotId, setSlotId] = useState(String(board.slots[0]?.id ?? ""));
  const [rooms, setRooms] = useState<number[]>([]);
  const [result, setResult] = useState<PlaceResult | null>(null);
  const free = (roomId: number) => {
    const room = board.rooms.find((r) => r.id === roomId)!;
    const used = board.cells.find((c) => c.slot_id === Number(slotId) && c.room_id === roomId)?.used ?? 0;
    return room.capacity - used;
  };
  const chosenSeats = rooms.reduce((sum, id) => sum + Math.max(0, free(id)), 0);

  const place = useAsyncAction(
    () =>
      examsApi.place(period.id, {
        subject_id: group.subject_id,
        lecturer_id: group.lecturer_id,
        day_id: board.day_id!,
        time_slot_id: Number(slotId),
        room_ids: rooms,
      }),
    {
      onSuccess: (r) => {
        setResult(r);
        onPlaced();
        if (r.skipped.length === 0) {
          toast.success(`${r.placed} placed`, { description: group.subject });
          onClose();
        }
      },
    },
  );

  return (
    <Modal
      open
      size="lg"
      title={`Place ${group.subject}`}
      description={`${group.lecturer ?? "No lecturer"} · ${group.count} waiting · ${dayLabel}`}
      onClose={onClose}
      dismissible={!place.pending}
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={place.pending}>
              Cancel
            </Button>
            <Button onClick={() => void place.run()} loading={place.pending} loadingText="Placing…" disabled={!slotId}>
              Place {group.count} student{group.count === 1 ? "" : "s"}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="flex flex-col gap-3">
          <p className="rounded-md bg-success-soft px-3 py-2 text-sm text-success-soft-fg">{result.placed} placed.</p>
          {result.skipped.length > 0 && (
            <>
              <p className="text-sm font-semibold">{result.skipped.length} could not be placed:</p>
              <ul className="max-h-72 overflow-auto rounded-lg border border-border text-sm">
                {result.skipped.map((s) => (
                  <li key={s.registration_id} className="border-b border-border px-3 py-2 last:border-0">
                    <span className="font-medium">{s.student_code} {s.full_name}</span>
                    <span className="block text-xs text-danger">{s.reason}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-fg-muted">They stay in Waiting to schedule. Place them at another time slot.</p>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {!!place.error && (
            <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
              {getErrorMessage(place.error)}
            </p>
          )}
          <Select label="Time slot" required value={slotId} onValueChange={(v) => { setSlotId(v); setRooms([]); }} options={board.slots.map((s) => ({ value: String(s.id), label: s.label }))} />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] font-semibold">Rooms</legend>
            <p className="text-xs text-fg-muted">
              Tick rooms to fill them in that order. Leave all unticked to use rooms already holding this subject at that time first, then every
              active room.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {board.rooms.filter((r) => r.is_active).map((r) => (
                <Checkbox
                  key={r.id}
                  label={`Room ${r.code}`}
                  description={`${Math.max(0, free(r.id))} of ${r.capacity} seats free`}
                  checked={rooms.includes(r.id)}
                  disabled={free(r.id) <= 0}
                  onCheckedChange={(on) => setRooms((list) => (on ? [...list, r.id] : list.filter((x) => x !== r.id)))}
                />
              ))}
            </div>
            {rooms.length > 0 && (
              <p className={cn("text-xs", chosenSeats < group.count ? "text-warning" : "text-fg-muted")}>
                {chosenSeats} free seats in the ticked rooms for {group.count} students.
              </p>
            )}
          </fieldset>
          <p className="text-xs text-fg-muted">Students who already have an exam at this time are not placed; you get their names.</p>
        </div>
      )}
    </Modal>
  );
}

function SectionDrawer({
  period,
  section,
  editable,
  onClose,
  onChanged,
}: {
  period: ExamPeriodDetail;
  section: SectionRef;
  editable: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const { data, loading, refetch } = useRequest((s) => examsApi.rows(period.id, { section_id: String(section.id) }, s), section.id);
  const remove = useAsyncAction((assignmentId: number) => examsApi.unassign(period.id, assignmentId), {
    onSuccess: () => {
      toast.success("Removed from the schedule");
      refetch();
      onChanged();
    },
    onError: (err) => toast.error("Not removed", { description: getErrorMessage(err) }),
  });

  return (
    <Drawer open onClose={onClose} title={section.subject} description={`${section.lecturer ?? "No lecturer"} · Room ${section.room} · ${section.time}`}>
      {loading && !data ? (
        <LoadingSpinner label="Loading students…" />
      ) : (
        <ul className="flex flex-col gap-1">
          {(data ?? []).map((r) => (
            <li key={r.assignment_id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
              <span className="w-8 text-sm font-semibold tabular-nums">{r.seat}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{r.full_name}</p>
                <p className="text-xs text-fg-muted">
                  {r.student_code}
                  {r.batch && ` · Batch ${r.batch}`}
                  {r.added_after_lock && " · added after lock"}
                </p>
              </div>
              {editable && (
                <IconButton icon={Trash} label={`Remove ${r.full_name} from this room`} variant="ghost" size="sm" disabled={remove.pending}
                  onClick={() => void remove.run(r.assignment_id)} />
              )}
            </li>
          ))}
          {data?.length === 0 && <p className="text-sm text-fg-muted">No students left.</p>}
        </ul>
      )}
    </Drawer>
  );
}

function LateAddModal({ period, onClose, onAdded }: { period: ExamPeriodDetail; onClose: () => void; onAdded: () => void }) {
  const toast = useToast();
  const { data, loading, error, refetch } = useRequest((s) => examsApi.lateAdditions(period.id, s), period.id);
  const [unticked, setUnticked] = useState<number[]>([]);
  const chosen = (data ?? []).filter((r) => r.ok && !unticked.includes(r.registration_id));
  const [result, setResult] = useState<PlaceResult | null>(null);

  const add = useAsyncAction(() => examsApi.addLate(period.id, chosen.map((r) => r.registration_id)), {
    onSuccess: (r) => {
      setResult(r);
      onAdded();
      refetch();
      toast.success(`${r.placed} added after lock`);
    },
  });

  return (
    <Modal
      open
      size="xl"
      title="Add to locked schedule"
      description="Subjects marked Paid after the schedule was locked."
      onClose={onClose}
      dismissible={!add.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={add.pending}>
            {result ? "Close" : "Cancel"}
          </Button>
          {!result && (
            <Button onClick={() => void add.run()} loading={add.pending} loadingText="Adding…" disabled={chosen.length === 0}>
              Add {chosen.length} student{chosen.length === 1 ? "" : "s"}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning-soft-fg">
          <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0" />
          Nobody already scheduled will move. Each student is placed at the time their subject is already examined, in a room that still has free
          seats, with the next free seat number. These rows are marked &ldquo;Added after lock&rdquo; on every printout.
        </p>
        {!!(error ?? add.error) && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {getErrorMessage(error ?? add.error)}
          </p>
        )}
        {result && result.skipped.length > 0 && (
          <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {result.skipped.length} could not be added: {result.skipped.map((s) => `${s.student_code} (${s.reason})`).join("; ")}
          </p>
        )}
        {loading && !data && <LoadingSpinner label="Finding seats…" />}
        {data?.length === 0 && <p className="text-sm text-fg-muted">No paid subject is waiting for a seat.</p>}
        {data?.map((r) => (
          <div key={r.registration_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div className="flex min-w-60 items-start gap-3">
              {r.ok && (
                <Checkbox
                  label={<span className="sr-only">Add {r.full_name}</span>}
                  checked={!unticked.includes(r.registration_id)}
                  onCheckedChange={(on) => setUnticked((u) => (on ? u.filter((x) => x !== r.registration_id) : [...u, r.registration_id]))}
                />
              )}
              <div>
                <p className="text-sm font-medium">
                  {r.student_code} · {r.full_name}
                </p>
                <p className="text-xs text-fg-muted">
                  {r.subject} · {r.lecturer ?? "No lecturer"}
                </p>
              </div>
            </div>
            {r.ok && r.place ? (
              <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
                {formatDay(r.place.date)} · {r.place.time} · Room {r.place.room} · Seat {r.place.seat}
                <Badge tone="success">Seat found</Badge>
              </div>
            ) : (
              <div className="flex max-w-md flex-col items-end gap-1 text-right">
                <Badge tone="danger">Cannot place</Badge>
                <span className="text-xs text-danger">{r.reason}</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
