"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TriangleExclamationPoint, X } from "@/components/icons";
import { Button, Skeleton } from "@/components/ui";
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
  onPhotoError,
}: {
  card: IdCardData;
  maxScale?: number;
  fitHeight?: boolean;
  className?: string;
  /** Text of the stamp on an invalid card (public pages pass it in the student's language). */
  invalidLabel?: string;
  onPhotoError?: (url: string) => void;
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
          <IdCard card={card} scale={scale} onPhotoError={onPhotoError} />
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
export function FullScreenCard({ card, onClose }: { card: IdCardData; onClose: () => void }) {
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
export function MissingPhotoNotice({ canUpload }: { canUpload: boolean }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning-soft-fg">
      <TriangleExclamationPoint size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p>
        <span className="font-semibold">No photo yet.</span> This card can&apos;t be printed until the student has a photo
        {canUpload ? ": upload one above, or enable upload so the student can send it." : "."}
      </p>
    </div>
  );
}
