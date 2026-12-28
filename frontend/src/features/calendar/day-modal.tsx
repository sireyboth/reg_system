"use client";

import { Pencil, Plus, Trash } from "@/components/icons";
import { Button, IconButton, Modal } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AcademicEvent } from "./api";
import { dateText, daysBetween, eventName, KINDS, semesters, studyText, whenText } from "./events";

type Props = {
  date: string;
  today: string;
  /** The dates on screen, after the batch and colour filters. */
  events: AcademicEvent[];
  /** Every date of the batches on screen, to say which term and week this day is in. */
  all: AcademicEvent[];
  label: (e: AcademicEvent) => string;
  batchCode: (id: number) => string;
  onClose: () => void;
  /** Absent for a lecturer, who only reads. */
  onAdd?: () => void;
  onEdit?: (e: AcademicEvent) => void;
  onDelete?: (e: AcademicEvent) => void;
};

/** One day, large: everything on it, and the semesters running that week. */
export function DayModal({ date, today, events, all, label, batchCode, onClose, onAdd, onEdit, onDelete }: Props) {
  const list = events.filter((e) => e.date === date);
  const running = semesters(all).flatMap((s) => {
    const part = [
      { name: "Term", from: s.start, to: s.end },
      { name: "Make-up weeks", from: s.makeupStart, to: s.makeupEnd },
    ].find((p) => p.from && p.to && date >= p.from && date <= p.to);
    return part ? [{ ...s, ...part, week: Math.floor(daysBetween(part.from!, date) / 7) + 1, weeks: Math.floor(daysBetween(part.from!, part.to!) / 7) + 1 }] : [];
  });

  return (
    <Modal
      open
      size="lg"
      title={dateText(date, "en", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
      description={whenText(today, date)}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {onAdd && <Button leftIcon={Plus} onClick={onAdd}>Add date on this day</Button>}
        </>
      }
    >
      <div className="space-y-4">
        {list.length === 0 && <p className="text-fg-muted">Nothing starts or ends on this day.</p>}
        <ul className="space-y-3">
          {list.map((e) => (
            <li key={e.id} className={cn("rounded-2xl p-4", KINDS[e.kind].className)}>
              <div className="flex items-start gap-3">
                <span className={cn("mt-1.5 size-3 shrink-0 rounded-full", KINDS[e.kind].dot)} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{KINDS[e.kind].en} · {KINDS[e.kind].km}</p>
                  <p className="text-xl font-bold leading-snug">{eventName(e)}</p>
                  {e.kind === "holiday" ? (
                    <p className="text-base">{e.name_km}</p>
                  ) : (
                    <>
                      <p className="font-semibold">{label(e)}</p>
                      <p className="text-sm text-fg-muted">
                        {e.study === "weekend" ? "Weekend students" : e.study === "weekday" ? "Weekday students" : "All students"}
                        {e.intake ? ` · Intake ${e.intake}` : ""} · In the registrar&apos;s calendar: {e.title}
                      </p>
                    </>
                  )}
                </div>
                {onEdit && <IconButton icon={Pencil} label={`Edit ${e.title}`} onClick={() => onEdit(e)} />}
                {onDelete && <IconButton icon={Trash} label={`Remove ${e.title}`} onClick={() => onDelete(e)} />}
              </div>
            </li>
          ))}
        </ul>
        {running.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-fg-muted">Running on this day</h3>
            <ul className="space-y-2">
              {running.map((r) => (
                <li key={r.key} className="rounded-xl border border-border px-3 py-2 text-sm">
                  <p className="font-semibold">
                    {batchCode(r.batch_id)} · Year {r.year_level} Semester {r.semester}
                    {studyText(r) && ` · ${studyText(r)}`}
                  </p>
                  <p className="text-fg-muted">{r.name}, week {r.week} of {r.weeks} · {dateText(r.from!)} – {dateText(r.to!)}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
