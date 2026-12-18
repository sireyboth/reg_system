"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FileText, Maximize2, Pencil, Printer, TriangleExclamationPoint, X } from "@/components/icons";
import { Badge, Button, IconButton, Modal, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { IdCardData } from "./api";
import { CARD_HEIGHT_MM, CARD_WIDTH_MM, formatCardId, IdCard } from "./id-card";

/** A card is printed only when it is valid and has a photo. */
export function isPrintable(card: IdCardData): boolean {
  return card.card_valid && !!card.photo_url;
}

/** Card size in CSS pixels at scale 1 (96 px per inch). */
const CARD_PX = { width: (CARD_WIDTH_MM * 96) / 25.4, height: (CARD_HEIGHT_MM * 96) / 25.4 };

/**
 * The card scaled to fill its container: wide on a desktop, the full width of a phone. With
 * `fitHeight` it also stays within the container's height (full-screen view). Never above `maxScale`,
 * where the card artwork would start to look soft.
 */
export function CardPreview({
  card,
  maxScale = 2.6,
  fitHeight = false,
  className,
  invalidLabel = "Not valid",
}: {
  card: IdCardData;
  maxScale?: number;
  fitHeight?: boolean;
  className?: string;
  /** Text of the stamp on an invalid card (public pages pass it in the student's language). */
  invalidLabel?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const byWidth = el.clientWidth / CARD_PX.width;
      const byHeight = fitHeight ? el.clientHeight / CARD_PX.height : Infinity;
      // Rounded so tiny resize steps don't redraw the card.
      setScale(Math.max(0.5, Math.floor(Math.min(maxScale, byWidth, byHeight) * 100) / 100));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [maxScale, fitHeight]);

  return (
    <div ref={box} className={cn("flex w-full items-center justify-center", fitHeight && "h-full", className)}>
      {scale === null ? (
        <Skeleton className="aspect-[85.6/54] w-full rounded-xl" />
      ) : (
        <div className="relative">
          <IdCard card={card} scale={scale} />
          {/* An invalid card is stamped so it is never mistaken for one to print. */}
          {!card.card_valid && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden" aria-hidden="true">
              <span
                className="-rotate-12 rounded-lg border-4 border-danger bg-surface/85 px-[0.6em] py-[0.15em] font-black uppercase tracking-widest text-danger"
                style={{ fontSize: `${Math.max(14, 20 * scale)}px` }}
              >
                {invalidLabel}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The card filling the whole screen, for a close look (on a phone, turn it sideways). */
function FullScreenCard({ card, onClose }: { card: IdCardData; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation(); // close only the full-screen view, not the dialog under it
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`ID card of ${card.name_en}, full screen`}
      className="pointer-events-auto fixed inset-0 z-[100] flex flex-col bg-black/90 p-4 backdrop-blur-sm sm:p-8"
      onClick={onClose}
    >
      <div className="flex items-center justify-between gap-3 text-white">
        <p className="min-w-0 truncate text-sm font-medium">
          {formatCardId(card.student_code)} · {card.name_en}
        </p>
        <Button variant="secondary" size="sm" leftIcon={X} onClick={onClose} autoFocus>
          Close
        </Button>
      </div>
      <div className="min-h-0 flex-1 py-4" onClick={(e) => e.stopPropagation()}>
        <CardPreview card={card} fitHeight maxScale={4} />
      </div>
    </div>,
    document.body,
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface px-3 py-2.5">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium">{children}</dd>
    </div>
  );
}

/**
 * Shown when the card is not valid: the student dropped out, deferred, moved out or graduated, or
 * has no current semester. Such a card is not printed and its QR code scans as expired.
 */
export function InvalidCardNotice({ statusName }: { statusName?: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-danger-soft-fg">
      <TriangleExclamationPoint size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p>
        <span className="font-semibold">Card not valid.</span>{" "}
        {statusName ? (
          <>
            This semester the student is <span className="font-semibold">{statusName}</span>.
          </>
        ) : (
          "The student has no current semester in the student list."
        )}{" "}
        Only students who are Active, Re-enrolled, Unpaid or Campus Move In get a card, so it can&apos;t be printed and its QR code shows as expired.
      </p>
    </div>
  );
}

/** Warning shown when a card cannot be printed yet. */
export function MissingPhotoNotice({ canEdit }: { canEdit: boolean }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning-soft-fg">
      <TriangleExclamationPoint size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p>
        <span className="font-semibold">No photo yet.</span> This card can&apos;t be printed until the student has a photo
        {canEdit ? ": add one with Edit student." : "."}
      </p>
    </div>
  );
}

/**
 * Large view of one card: the card as wide as the dialog allows, the main details underneath, and
 * the print / PDF / edit actions. The card can also be opened full screen.
 */
export function CardReviewModal({
  card,
  onClose,
  canPrint,
  canEdit,
  pdfBusy,
  onPrint,
  onPdf,
  onEdit,
  statusName,
}: {
  card: IdCardData | null;
  /** Name of the card's semester status (card.term_status), e.g. "Dropout". */
  statusName?: (code: string | null) => string;
  onClose: () => void;
  canPrint: boolean;
  canEdit: boolean;
  pdfBusy: boolean;
  onPrint: (card: IdCardData) => void;
  onPdf: (card: IdCardData) => void;
  onEdit: (card: IdCardData) => void;
}) {
  const [fullScreen, setFullScreen] = useState(false);
  const close = () => {
    setFullScreen(false);
    onClose();
  };

  return (
    <Modal
      open={!!card}
      onClose={close}
      title={card?.name_en ?? "ID card"}
      description={card ? `Student ID ${formatCardId(card.student_code)}${card.name_kh ? ` · ${card.name_kh}` : ""}` : undefined}
      size="xl"
      footer={
        card && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
            {canEdit && (
              <Button variant="outline" leftIcon={Pencil} onClick={() => onEdit(card)} className="col-span-2 sm:col-span-1">
                Edit student
              </Button>
            )}
            {canPrint && (
              <>
                <Button variant="outline" leftIcon={FileText} disabled={!isPrintable(card)} loading={pdfBusy} loadingText="Making PDF…" onClick={() => onPdf(card)}>
                  PDF
                </Button>
                <Button leftIcon={Printer} disabled={!isPrintable(card)} onClick={() => onPrint(card)}>
                  Print card
                </Button>
              </>
            )}
          </div>
        )
      }
    >
      {card && (
        <div className="space-y-4">
          <div className="relative rounded-2xl bg-surface-muted p-3 sm:p-6">
            <CardPreview card={card} />
            <IconButton
              icon={Maximize2}
              label="View full screen"
              size="sm"
              onClick={() => setFullScreen(true)}
              className="absolute right-2 top-2 bg-surface/90 shadow-sm"
            />
          </div>

          {!card.card_valid && <InvalidCardNotice statusName={card.term_status ? statusName?.(card.term_status) : undefined} />}
          {card.card_valid && !card.photo_url && <MissingPhotoNotice canEdit={canEdit} />}

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Detail label="Card">
              <Badge tone={card.card_valid ? "success" : "danger"} dot>
                {card.card_valid ? "Valid" : "Not valid"}
              </Badge>
            </Detail>
            <Detail label="Semester status">{card.term_status ? (statusName?.(card.term_status) ?? card.term_status) : "None"}</Detail>
            <Detail label="Major">{card.major?.name_en ?? "—"}</Detail>
            <Detail label="Campus · Shift">
              {card.campus?.name_en ?? "—"} · {card.shift?.name_en ?? "—"}
            </Detail>
            <Detail label="Photo">
              <Badge tone={card.photo_url ? "success" : "warning"} dot>
                {card.photo_url ? "Uploaded" : "Missing"}
              </Badge>
            </Detail>
          </dl>

          {fullScreen && <FullScreenCard card={card} onClose={() => setFullScreen(false)} />}
        </div>
      )}
    </Modal>
  );
}
