"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { ImageOff } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { CardDesign, IdCardData } from "./api";

/** "19-Feb-2025", the way the card prints the issue date. */
export function formatIssueDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1] ?? m;
  return `${d}-${month}-${y}`;
}

/** Numeric IDs print with leading zeros to 7 digits ("19264" -> "0019264"); others as they are. */
export function formatCardId(code: string): string {
  return /^\d+$/.test(code) ? code.padStart(7, "0") : code;
}

function useQrDataUrl(value: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, { margin: 0, width: 300, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } })
      .then((data) => !cancelled && setUrl(data))
      .catch(() => !cancelled && setUrl(null));
    return () => {
      cancelled = true;
    };
  }, [value]);
  return url;
}

/**
 * Card colours. Fixed hex values, not theme tokens: the app theme clears Tailwind's palette, and a
 * printed card must look the same in light and dark mode.
 */
const C = {
  label: "#2b3f8f",
  value: "#1f3590",
  muted: "#64748b",
  tint: "#eef1f8",
};

/**
 * The printed backgrounds: header, crest watermark and wave pattern. Same layout for every degree, only
 * the header colour differs: blue for Bachelor, green for Master, gold for PhD.
 */
export const CARD_BACKGROUNDS: Record<CardDesign, string> = {
  bachelor: "/id-card-bg.png",
  master: "/id-card-bg-master.png",
  phd: "/id-card-bg-phd.png",
};

/** Text size multipliers, row height and ID line position (mm). The print house prints slightly larger text than the card image (measured from B21-MKT-E.pdf). */
const SCREEN_TEXT = { label: 1, value: 1, id: 1, small: 1, row: 3.78, idTop: 33.18 };
const PRINT_TEXT = { label: 1.06, value: 1.115, id: 1.087, small: 1.1, row: 3.82, idTop: 33.25 };

/** Card size in millimetres (CR80, landscape). */
export const CARD_WIDTH_MM = 85.6;
export const CARD_HEIGHT_MM = 54;

/** Label / value rows, top to bottom. */
function rows(card: IdCardData): [string, string][] {
  return [
    ["Full Name:", card.name_en],
    ["Major:", card.major?.name_en ?? "—"],
    ["Faculty:", card.faculty?.name_en ?? "—"],
    ["Campus:", card.campus?.name_en ?? "—"],
    ["Shift:", card.shift?.name_en ?? "—"],
    ["Batch:", card.batch?.code ?? card.batch?.name_en ?? "—"],
  ];
}

/**
 * A one-line value that shrinks its type just enough to fit the space (down to 70 %), so a long
 * name or faculty is never cut off. Measured after the card font has loaded.
 */
function FitValue({ text, size, style }: { text: string; size: number; style: React.CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [ratio, setRatio] = useState(1);

  useLayoutEffect(() => {
    let cancelled = false;
    const fit = () => {
      const el = ref.current;
      if (!el || cancelled) return;
      const current = el.style.fontSize;
      el.style.fontSize = `${size}mm`; // measure at full size
      const r = el.scrollWidth > el.clientWidth ? Math.max(0.7, (el.clientWidth / el.scrollWidth) * 0.98) : 1;
      el.style.fontSize = current;
      setRatio(r);
    };
    fit();
    void document.fonts?.ready.then(fit);
    return () => {
      cancelled = true;
    };
  }, [text, size]);

  return (
    <span ref={ref} className="min-w-0 overflow-hidden whitespace-nowrap" style={{ ...style, fontSize: `${size * ratio}mm` }}>
      {text}
    </span>
  );
}

/**
 * One student ID card, landscape CR80 (85.6 x 54 mm), drawn over the university background. Sizes
 * are in millimetres so the printed card is the real size; `scale` only enlarges it on screen.
 *
 * `background={false}` leaves out the background, for the print house: their card stock already
 * carries it, so only the photo, text and QR code are printed, in the same places.
 */
export function IdCard({
  card,
  scale = 1,
  className,
  background = true,
  print = false,
  onPhotoError,
}: {
  card: IdCardData;
  scale?: number;
  className?: string;
  background?: boolean;
  /** Print-house text sizes (slightly larger), measured from the cards they already print. */
  print?: boolean;
  /** The photo did not load (link expired, file missing, no connection); the card then says so in its place. */
  onPhotoError?: (url: string) => void;
}) {
  // Remembered by address, so a new photo gets its own chance.
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const photo = card.photo_url === failedPhoto ? null : card.photo_url;
  const qr = useQrDataUrl(card.qr_value);
  const mm = (n: number) => `${n * scale}mm`;
  const t = print ? PRINT_TEXT : SCREEN_TEXT;

  return (
    <div
      className={cn("id-card relative shrink-0 overflow-hidden shadow-lg", className)}
      style={{
        width: mm(CARD_WIDTH_MM),
        height: mm(CARD_HEIGHT_MM),
        borderRadius: background ? mm(3) : 0,
        background: "#ffffff",
        fontFamily: "Metropolis, var(--font-kantumruy), sans-serif",
        fontStyle: "italic",
        lineHeight: 1.2,
      }}
    >
      {/* An <img>, not a CSS background, so printing and image capture wait for it. */}
      {background && (
        // eslint-disable-next-line @next/next/no-img-element -- plain <img> so printing waits for it
        <img src={CARD_BACKGROUNDS[card.design] ?? CARD_BACKGROUNDS.bachelor} alt="" className="id-card-background absolute inset-0 h-full w-full" style={{ objectFit: "fill" }} />
      )}

      {/* Photo */}
      <div
        className="absolute overflow-hidden"
        style={{ left: mm(6.55), top: mm(9.75), width: mm(17.5), height: mm(22.1), background: C.tint }}
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a plain <img> so printing waits for it and no optimizer is involved
          <img
            src={photo}
            alt={`Photo of ${card.name_en}`}
            className="id-card-photo h-full w-full object-cover"
            onError={() => {
              setFailedPhoto(photo);
              onPhotoError?.(photo);
            }}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center text-center" style={{ gap: mm(1), color: C.muted, fontSize: mm(1.8) }}>
            <ImageOff size={14 * scale} aria-hidden="true" />
            {card.photo_url ? "Photo did not load" : "No photo"}
          </div>
        )}
      </div>

      {/* Details */}
      <div className="absolute" style={{ left: mm(25.3), top: mm(8.85), right: mm(1.5) }}>
        {rows(card).map(([label, value]) => (
          <div key={label} className="flex items-center" style={{ height: mm(t.row) }}>
            <span className="shrink-0" style={{ width: mm(19.8), fontSize: mm(1.95 * t.label), color: C.label, letterSpacing: "0.05em" }}>
              {label}
            </span>
            <FitValue text={value} size={2 * t.value * scale} style={{ flex: 1, color: C.value, fontWeight: 700, letterSpacing: "0.04em" }} />
          </div>
        ))}
      </div>

      {/* ID number and issue date, under the photo */}
      <div className="absolute text-center" style={{ left: mm(2.5), width: mm(25.5), top: mm(t.idTop), color: C.value, letterSpacing: "0.03em" }}>
        <p className="whitespace-nowrap" style={{ fontSize: mm(2.05 * t.id) }}>
          <span>ID: </span>
          <span style={{ fontStyle: "normal", fontWeight: 700 }}>{formatCardId(card.student_code)}</span>
        </p>
        <p style={{ fontSize: mm(1.7 * t.small), marginTop: mm(1.67), letterSpacing: "0.06em" }}>Issued Date</p>
        <p style={{ fontSize: mm(1.7 * t.small), marginTop: mm(0.75), letterSpacing: "0.06em" }}>{formatIssueDate(card.issue_date)}</p>
      </div>

      {/* QR code */}
      <div className="absolute" style={{ left: mm(29.35), top: mm(33.8), width: mm(11.2), height: mm(11.2) }}>
        {qr && (
          // eslint-disable-next-line @next/next/no-img-element -- data URL
          <img src={qr} alt={`QR code for ${card.student_code}`} className="block h-full w-full" />
        )}
      </div>

      {/* Signature line */}
      <p className="absolute text-center" style={{ left: mm(55), width: mm(16.5), top: mm(33.58), fontSize: mm(1.95 * t.label), color: C.label, letterSpacing: "0.06em" }}>
        President
      </p>
    </div>
  );
}

/**
 * Renders the cards in a hidden sheet directly under <body>, waits for every image (photos, QR
 * codes) to load, then opens the browser's print dialog. The sheet is laid out two cards across on A4;
 * "Save as PDF" in the dialog gives a PDF. When a photo does not load nothing is printed (`onError`): a card
 * without its photo would be wasted, and then marked as printed.
 */
export function PrintSheet({ cards, onDone, onError }: { cards: IdCardData[]; onDone: () => void; onError: (error: unknown) => void }) {
  const [host] = useState(() => (typeof document === "undefined" ? null : document.body));

  useEffect(() => {
    if (!host) return;
    let cancelled = false;
    const sheet = host.querySelector<HTMLElement>(".id-print-sheet");

    const imagesReady = () =>
      Promise.all(
        Array.from(sheet?.querySelectorAll("img") ?? []).map((img) =>
          img.complete ? undefined : new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }),
        ),
      );

    // Let the QR codes render first, then wait for the images they produce.
    const timer = setTimeout(async () => {
      await imagesReady();
      if (cancelled) return;
      const loaded = Array.from(sheet?.querySelectorAll<HTMLImageElement>(".id-card-photo") ?? []).filter((img) => img.naturalWidth > 0).length;
      if (loaded < cards.length) {
        const missing = cards.length - loaded;
        onError(new Error(`${missing} photo${missing === 1 ? "" : "s"} did not load, so nothing was printed. Reload the page and try again.`));
        return;
      }
      window.addEventListener("afterprint", onDone, { once: true });
      window.print();
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("afterprint", onDone);
    };
  }, [host, cards, onDone, onError]);

  if (!host) return null;
  return createPortal(
    <div className="id-print-sheet">
      {cards.map((card) => (
        <IdCard key={card.id} card={card} />
      ))}
    </div>,
    host,
  );
}
