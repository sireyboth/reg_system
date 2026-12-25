"use client";

import { CircleCheck, RotateCcw } from "@/components/icons";
import { Badge, Button, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { idCardsApi, type CardOutputAction, type IdCardData } from "./api";
import { isPrintable } from "./card-preview";

/*
 * Printed and exported cards (backend CardOutput). Either mark locks the card for both, so it is not made
 * twice by accident, until staff allow it again or the student gets a new photo.
 */

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const NAMES: Record<CardOutputAction, string> = { printed: "Printed", exported: "Exported" };

/** Whether the card was already printed or exported. */
export const isDone = (card: IdCardData) => !!card.printed_at || !!card.exported_at;

/** Whether the card may be printed or exported now: valid, has a photo, and not done before. */
export const canOutput = (card: IdCardData) => isPrintable(card) && !isDone(card);

/** What was done and when, e.g. [["printed", "2026-12-25T..."]]. */
function marks(card: IdCardData): [CardOutputAction, string][] {
  const all: [CardOutputAction, string | null | undefined][] = [["printed", card.printed_at], ["exported", card.exported_at]];
  return all.filter((mark): mark is [CardOutputAction, string] => !!mark[1]);
}

/** "Printed" / "Exported" badges; nothing for a card not made yet. */
export function OutputBadges({ card }: { card: IdCardData }) {
  return marks(card).map(([action]) => (
    <Badge key={action} tone="info" dot>
      {NAMES[action]}
    </Badge>
  ));
}

/** The sign over a finished card: "Printed · Dec 25, 2026". */
export function OutputRibbon({ card }: { card: IdCardData }) {
  if (!isDone(card)) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap justify-end gap-1.5 p-2">
      {marks(card).map(([action, at]) => (
        <span key={action} className="inline-flex items-center gap-1.5 rounded-full bg-info px-2.5 py-1 text-xs font-semibold text-white shadow-md">
          <CircleCheck size={13} aria-hidden="true" />
          {NAMES[action]} · {dayFormat.format(new Date(at))}
        </span>
      ))}
    </div>
  );
}

/** Lets cards be printed and exported again, with a toast. */
export function useAllowAgain(onSaved: () => void) {
  const toast = useToast();
  return useAsyncAction((ids: number[]) => idCardsApi.allowOutputAgain(ids), {
    onSuccess: ({ count }) => {
      toast.success("Allowed again", { description: `${count} card${count === 1 ? "" : "s"} can be printed or exported again.` });
      onSaved();
    },
    onError: (err) => toast.error("Could not allow it again", { description: getErrorMessage(err) }),
  });
}

/** In the open card: whether it was printed or exported, and the button that allows it again. */
export function OutputPanel({ card, canAllow, onSaved }: { card: IdCardData; canAllow: boolean; onSaved: () => void }) {
  const allow = useAllowAgain(onSaved);
  const done = isDone(card);
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border px-4 py-3", done ? "border-info/30 bg-info-soft/60" : "border-border bg-surface-muted/40")}>
      <div>
        <p className="text-sm font-semibold">Print and export</p>
        {done ? (
          <ul className="mt-1 space-y-0.5 text-sm">
            {marks(card).map(([action, at]) => (
              <li key={action} className="flex items-center gap-1.5">
                <CircleCheck size={14} className="shrink-0 text-info" aria-hidden="true" />
                {NAMES[action]} {timeFormat.format(new Date(at))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-fg-muted">Not printed or exported yet.</p>
        )}
        {done && <p className="mt-1 text-xs text-fg-muted">Locked so it is not made twice. A new photo also unlocks it.</p>}
      </div>
      {done && canAllow && (
        <Button leftIcon={RotateCcw} loading={allow.pending} onClick={() => void allow.run([card.id])} className="shrink-0 bg-success text-white hover:bg-success/90">
          Allow print and export again
        </Button>
      )}
    </div>
  );
}
