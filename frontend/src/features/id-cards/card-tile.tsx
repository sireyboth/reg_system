"use client";

import { Camera, Pencil, Printer, RotateCcw } from "@/components/icons";
import { Badge, Checkbox, IconButton, Skeleton, Switch } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { IdCardData } from "./api";
import { canOutput, isDone, OutputBadges, OutputRibbon, useAllowAgain } from "./card-output";
import { CardPreview } from "./card-preview";
import { ProgramLabel } from "./card-program";
import { formatCardId } from "./id-card";
import { defaultPassDay, passDayLabel, signInBlocked, useUploadPass } from "./upload-pass";

/** The card grid: tiles keep the shape of a real card, as many across as fit. */
export const CARD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4 sm:gap-5";

/**
 * One student in the card grid: their real ID card, then the ID, the status and the quick actions.
 * A click anywhere outside the quick actions opens the card (CardManageModal).
 */
export function CardTile({
  card,
  statusName,
  selected,
  onSelect,
  canGrantUpload,
  canEditStudent,
  canPrint,
  onOpen,
  onEdit,
  onPrint,
  onChanged,
  onAllowed,
}: {
  card: IdCardData;
  /** Name of the semester status, e.g. "Dropout"; undefined when the student has no semester. */
  statusName?: string;
  selected: boolean;
  /** Left out when the user may not export: ticking is only for print, PDF and Excel. */
  onSelect?: (on: boolean) => void;
  canGrantUpload: boolean;
  canEditStudent: boolean;
  canPrint: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onPrint: () => void;
  onChanged: (card: IdCardData) => void;
  /** After a printed or exported card was allowed again. */
  onAllowed: () => void;
}) {
  const allow = useAllowAgain(onAllowed);
  const pass = useUploadPass(onChanged);
  const passOn = !!card.upload_pass_until;

  return (
    <article className={cn("idc-tile relative flex flex-col p-3", selected && "idc-tile--selected")}>
      <div className="relative">
        <CardPreview card={card} maxScale={1.6} />
        <OutputRibbon card={card} />
      </div>

      <div className="mt-3 flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          {/* The ID is the button; its ::after covers the whole tile, so the card itself is clickable too. */}
          <button
            type="button"
            onClick={onOpen}
            aria-label={`Open the ID card of ${card.name_en}, ${formatCardId(card.student_code)}`}
            className="text-base font-bold tabular-nums tracking-wide outline-none after:absolute after:inset-0 after:rounded-[20px] focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {formatCardId(card.student_code)}
          </button>
          <p className="truncate text-sm font-medium">{card.name_en}</p>
          <p className="truncate text-xs text-fg-muted">{card.name_kh || "\u00a0"}</p>
          <p className="mt-1 text-xs font-medium">
            <ProgramLabel program={card.design} />
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <CardStatusBadge card={card} statusName={statusName} />
          {signInBlocked(card) && (
            <Badge tone="danger" dot>
              Sign-in blocked
            </Badge>
          )}
        </div>
      </div>

      {/* Above the tile's click area (z-10), so these never open the card. */}
      <div className="mt-auto pt-3">
        <div className="flex min-h-12 items-center justify-between gap-2 border-t border-border/70 px-1 pt-2.5">
          <div className="relative z-10 flex min-w-0 items-center gap-3">
            {onSelect && <Checkbox label={<span className="sr-only">Select {card.name_en}</span>} checked={selected} onCheckedChange={onSelect} />}
            {canGrantUpload && (
              <Switch
                size="sm"
                className="flex-row-reverse items-center gap-2"
                label={
                  <span className="text-xs">
                    <span className="sr-only">{card.name_en}: </span>
                    {passOn ? `Upload on until ${passDayLabel(card.upload_pass_until!)}` : "Enable upload"}
                  </span>
                }
                checked={passOn}
                loading={pass.pending}
                onChange={(on) => void pass.run({ card, day: on ? defaultPassDay() : null })}
              />
            )}
          </div>
          <div className="relative z-10 flex shrink-0 items-center">
            {canGrantUpload && <IconButton icon={Camera} label={card.photo_url ? "Change photo" : "Upload photo"} size="sm" tooltip onClick={onOpen} />}
            {canEditStudent && <IconButton icon={Pencil} label="Edit student" size="sm" tooltip onClick={onEdit} />}
            {isDone(card)
              ? canGrantUpload && <IconButton icon={RotateCcw} label="Allow print and export again" size="sm" tooltip loading={allow.pending} className="text-success" onClick={() => void allow.run([card.id])} />
              : canPrint && <IconButton icon={Printer} label="Print card" size="sm" tooltip disabled={!canOutput(card)} onClick={onPrint} />}
          </div>
        </div>
      </div>
    </article>
  );
}

/** One answer to "can this card be printed?": not valid, already printed or exported, no photo, or ready. */
export function CardStatusBadge({ card, statusName }: { card: IdCardData; statusName?: string }) {
  if (!card.card_valid) {
    return (
      <Badge tone="danger" dot>
        {statusName ?? "No semester"}
      </Badge>
    );
  }
  if (isDone(card)) return <OutputBadges card={card} />;
  return (
    <Badge tone={card.photo_url ? "success" : "warning"} dot>
      {card.photo_url ? "Ready to print" : "No photo"}
    </Badge>
  );
}

export function CardTileSkeleton() {
  return (
    <div className="idc-tile p-3">
      <Skeleton className="aspect-[85.6/54] w-full rounded-xl" />
      <Skeleton className="mt-4 h-4 w-24" />
      <Skeleton className="mt-2 h-3.5 w-40" />
      <Skeleton className="mt-6 h-6 w-full" />
    </div>
  );
}
