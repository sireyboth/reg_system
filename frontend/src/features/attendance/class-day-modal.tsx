"use client";

import { useState } from "react";
import { ClipboardCheck, QrCode } from "@/components/icons";
import { Button, Input, Modal } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { DAY_KINDS, attendanceApi, type AttendanceClass, type DayKind, type SessionDetail } from "./api";
import { dayText, localToday, weekdayText } from "./ui";

type Choice = DayKind | "normal";

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/**
 * Choose the date of a class: to take attendance (QR code today, by hand for any day), or to correct a saved day.
 * A date outside the schedule must be a make-up or a substitute class; the backend checks the same rule.
 */
export function ClassDayModal({
  item,
  held,
  editing,
  onClose,
  onDone,
}: {
  item: AttendanceClass;
  /** Dates that already have attendance, when known: offers the forgotten days. */
  held?: string[];
  /** The saved class day to correct. */
  editing?: SessionDetail;
  onClose: () => void;
  onDone: (session: SessionDetail) => void;
}) {
  const today = localToday();
  const [date, setDate] = useState(editing?.date ?? today);
  const [picked, setPicked] = useState<Choice | null>(editing ? (editing.kind ?? "normal") : null);
  const [note, setNote] = useState(editing?.kind_note ?? "");

  const scheduled = !!date && item.weekdays.includes(weekday(date)) && date >= item.starts_on && date <= item.ends_on;
  const makeupWeeks = !!item.makeup_starts_on && !!item.makeup_ends_on && date >= item.makeup_starts_on && date <= item.makeup_ends_on;
  const choice: Choice | null = (picked === "normal" && !scheduled ? null : picked) ?? (scheduled ? "normal" : makeupWeeks ? "makeup" : null);
  const exists = !editing && !!held?.includes(date);
  const valid = !!date && date >= item.starts_on && date <= today;

  const save = useAsyncAction(
    (how: "qr" | "hand") => {
      const kind = choice === "normal" ? null : choice;
      const day = { kind, kind_note: kind ? note.trim() || null : null };
      if (editing) return attendanceApi.changeDay(editing.id, { date, ...day });
      return how === "qr" ? attendanceApi.openToday(item.id, day) : attendanceApi.addByHand(item.id, { date, ...day });
    },
    { onSuccess: onDone },
  );
  const blocked = !valid || (!exists && !choice);
  const change = (next: string) => {
    setDate(next);
    setPicked(null);
  };

  // Class days of the last weeks nobody marked, newest first.
  const missing: string[] = [];
  if (held && !editing) {
    const last = today < item.ends_on ? today : item.ends_on;
    for (const d = new Date(`${last}T00:00:00Z`); missing.length < 4 && d.toISOString().slice(0, 10) >= item.starts_on; d.setUTCDate(d.getUTCDate() - 1)) {
      const day = d.toISOString().slice(0, 10);
      if (item.weekdays.includes(weekday(day)) && !held.includes(day) && day !== today) missing.push(day);
    }
  }

  return (
    <Modal
      open
      title={editing ? "Change the class date" : "Take attendance"}
      description={`${item.subject} · ${weekdayText(item.weekdays)}`}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        editing ? (
          <>
            <Button variant="outline" onClick={onClose} disabled={save.pending}>
              Cancel
            </Button>
            <Button loading={save.pending} disabled={blocked} onClick={() => void save.run("hand")}>
              Save
            </Button>
          </>
        ) : (
          <>
            <Button variant={date === today ? "outline" : "primary"} leftIcon={ClipboardCheck} loading={save.pending} disabled={blocked} onClick={() => void save.run("hand")}>
              Mark by hand
            </Button>
            {date === today && (
              <Button leftIcon={QrCode} loading={save.pending} disabled={blocked} onClick={() => void save.run("qr")}>
                Show QR code
              </Button>
            )}
          </>
        )
      }
    >
      <div className="space-y-5">
        {!!save.error && <Callout tone="danger">{getErrorMessage(save.error)}</Callout>}
        <Input id="class-day" type="date" label="Class date" min={item.starts_on} max={today} value={date} onChange={(e) => change(e.target.value)} hint={date ? dayText(date) : undefined} />

        {missing.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-medium">Class days without attendance</p>
            <div className="grid grid-cols-2 gap-2">
              {missing.map((d) => (
                <ChoiceButton key={d} on={date === d} onPick={() => change(d)}>
                  {dayText(d)}
                </ChoiceButton>
              ))}
            </div>
          </div>
        )}

        {exists ? (
          <Callout tone="info">This day already has attendance. It opens again.</Callout>
        ) : (
          valid && (
            <div role="group" aria-label="What kind of class day" className="space-y-3">
              <div>
                <p className="text-sm font-medium">What kind of class?</p>
                {!scheduled && <p className="mt-0.5 text-xs text-fg-muted">This date is not in the schedule, so choose one. It is shown as a remark on every report.</p>}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <ChoiceButton on={choice === "normal"} disabled={!scheduled} onPick={() => setPicked("normal")}>
                  Normal
                </ChoiceButton>
                {(Object.keys(DAY_KINDS) as DayKind[]).map((k) => (
                  <ChoiceButton key={k} on={choice === k} onPick={() => setPicked(k)}>
                    {DAY_KINDS[k].en}
                  </ChoiceButton>
                ))}
              </div>
              {choice && choice !== "normal" && (
                <Input
                  id="class-day-note"
                  label="Note (optional)"
                  placeholder={choice === "makeup" ? "For the class of 24 Dec" : "Who taught, or which class"}
                  maxLength={150}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </div>
          )
        )}
      </div>
    </Modal>
  );
}

function ChoiceButton({ on, disabled, onPick, children }: { on: boolean; disabled?: boolean; onPick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onPick}
      className={cn(
        "min-h-11 rounded-xl border px-2 text-sm transition-colors disabled:opacity-40",
        on ? "border-primary bg-primary font-semibold text-primary-fg" : "border-border bg-surface enabled:hover:bg-surface-muted",
      )}
    >
      {children}
    </button>
  );
}
