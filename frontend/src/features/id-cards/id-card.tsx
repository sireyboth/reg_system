"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { GraduationCap, ImageOff } from "@/components/icons";
import { appConfig } from "@/config/app";
import { cn } from "@/lib/cn";
import type { IdCardData } from "./api";

/** DD/MM/YYYY, the way the card prints dates. */
export function formatCardDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function useQrDataUrl(value: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, { margin: 0, width: 240, errorCorrectionLevel: "M", color: { dark: C.navy, light: "#ffffff" } })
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
  navy: "#0b2a5b",
  navyDeep: "#071d40",
  gold: "#c9a227",
  goldSoft: "#f4e7b8",
  ink: "#0f172a",
  muted: "#64748b",
  line: "#e2e8f0",
  paper: "#ffffff",
  tint: "#f5f7fb",
};

/** Card size in millimetres (CR80, portrait). */
export const CARD_WIDTH_MM = 54;
export const CARD_HEIGHT_MM = 85.6;

/**
 * One student ID card, portrait CR80 (54 x 85.6 mm). Sizes are in millimetres so the printed card
 * is the real size; `scale` only enlarges it on screen.
 */
export function IdCard({ card, scale = 1, className }: { card: IdCardData; scale?: number; className?: string }) {
  const qr = useQrDataUrl(card.qr_value);
  const mm = (n: number) => `${n * scale}mm`;

  return (
    <div
      className={cn("id-card relative shrink-0 overflow-hidden shadow-lg", className)}
      style={{
        width: mm(CARD_WIDTH_MM),
        height: mm(CARD_HEIGHT_MM),
        borderRadius: mm(3.2),
        background: C.paper,
        color: C.ink,
        border: `0.2mm solid ${C.line}`,
      }}
    >
      {/* Header: crest + university name on navy, with a gold curve under it */}
      <div className="absolute inset-x-0 top-0" style={{ height: mm(27) }}>
        <svg viewBox="0 0 54 27" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="id-card-header" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={C.navy} />
              <stop offset="1" stopColor={C.navyDeep} />
            </linearGradient>
          </defs>
          <path d="M0 0H54V21.5Q27 28.5 0 21.5Z" fill={C.gold} />
          <path d="M0 0H54V20Q27 26.5 0 20Z" fill="url(#id-card-header)" />
          {/* faint rings for texture */}
          <circle cx="47" cy="3" r="9" fill="none" stroke="#ffffff" strokeOpacity="0.07" strokeWidth="0.6" />
          <circle cx="47" cy="3" r="13" fill="none" stroke="#ffffff" strokeOpacity="0.05" strokeWidth="0.6" />
        </svg>

        <div className="relative flex items-center" style={{ gap: mm(2), padding: `${mm(3)} ${mm(3.5)} 0` }}>
          <Crest size={mm(8)} scale={scale} />
          <div className="min-w-0" style={{ color: C.paper, lineHeight: 1.15 }}>
            <p className="truncate font-bold uppercase" style={{ fontSize: mm(2.9), letterSpacing: "0.04em" }}>
              {appConfig.name}
            </p>
            <p className="truncate" style={{ fontSize: mm(1.9), color: C.goldSoft, marginTop: mm(0.4) }}>
              ប័ណ្ណសម្គាល់និស្សិត · STUDENT ID CARD
            </p>
          </div>
        </div>
      </div>

      {/* Photo, overlapping the header */}
      <div
        className="absolute left-1/2 -translate-x-1/2 overflow-hidden"
        style={{
          top: mm(13),
          width: mm(25),
          height: mm(31),
          borderRadius: mm(2),
          background: C.tint,
          border: `${mm(0.9)} solid ${C.paper}`,
          boxShadow: `0 0 0 ${mm(0.35)} ${C.gold}, 0 ${mm(0.8)} ${mm(2)} rgba(15,23,42,0.18)`,
        }}
      >
        {card.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a plain <img> so printing waits for it and no optimizer is involved
          <img src={card.photo_url} alt={`Photo of ${card.name_en}`} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center" style={{ gap: mm(1), color: C.muted, fontSize: mm(2) }}>
            <ImageOff size={16 * scale} aria-hidden="true" />
            No photo
          </div>
        )}
      </div>

      {/* Name, ID and major: centred in the space between the photo and the footer, so short and
          long names (up to two lines each) both sit balanced. */}
      <div
        className="absolute inset-x-0 flex flex-col items-center justify-center text-center"
        style={{ top: mm(45.5), bottom: mm(15.5), padding: `0 ${mm(3.5)}`, gap: mm(1.6) }}
      >
        <p className="line-clamp-2 font-bold uppercase" style={{ fontSize: mm(3.7), color: C.navy, letterSpacing: "0.02em", lineHeight: 1.15 }}>
          {card.name_en}
        </p>
        <span
          className="inline-flex items-center font-mono font-bold"
          style={{
            padding: `${mm(0.6)} ${mm(2.8)}`,
            borderRadius: mm(5),
            background: C.navy,
            color: C.paper,
            fontSize: mm(2.9),
            letterSpacing: "0.12em",
            gap: mm(1.2),
          }}
        >
          <span style={{ color: C.gold, fontSize: mm(1.8), letterSpacing: "0.05em", fontFamily: "inherit" }}>ID</span>
          {card.student_code}
        </span>
        <div style={{ lineHeight: 1.2 }}>
          <p className="uppercase" style={{ fontSize: mm(1.7), color: C.muted, letterSpacing: "0.08em" }}>
            ជំនាញ · Major
          </p>
          <p className="line-clamp-2 font-semibold" style={{ fontSize: mm(2.7), color: C.ink, marginTop: mm(0.3) }}>
            {card.major?.name_en || "—"}
          </p>
        </div>
      </div>

      {/* Footer: issue date + QR */}
      <div
        className="absolute inset-x-0 flex items-end justify-between"
        style={{ bottom: mm(2.2), padding: `0 ${mm(3.5)}` }}
      >
        <div className="min-w-0" style={{ lineHeight: 1.2, maxWidth: mm(33) }}>
          {card.campus && (
            <div style={{ marginBottom: mm(1) }}>
              <p style={{ fontSize: mm(1.7), color: C.muted }}>សាខា · Campus</p>
              <p className="truncate font-semibold" style={{ fontSize: mm(2.3), color: C.navy }}>
                {card.campus.name_en}
              </p>
            </div>
          )}
          <p style={{ fontSize: mm(1.7), color: C.muted }}>ថ្ងៃចេញ · Issue date</p>
          <p className="font-semibold" style={{ fontSize: mm(2.5), color: C.navy }}>
            {formatCardDate(card.issue_date)}
          </p>
        </div>
        <div style={{ padding: mm(0.6), background: C.paper, border: `0.2mm solid ${C.line}`, borderRadius: mm(1) }}>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element -- data URL
            <img src={qr} alt={`QR code for ${card.student_code}`} style={{ width: mm(11), height: mm(11), display: "block" }} />
          ) : (
            <div style={{ width: mm(11), height: mm(11) }} />
          )}
        </div>
      </div>

      {/* Bottom strip */}
      <div className="absolute inset-x-0 bottom-0" style={{ height: mm(1.2), background: `linear-gradient(90deg, ${C.navy}, ${C.gold}, ${C.navy})` }} />
    </div>
  );
}

/** Round university crest: gold ring, navy centre, graduation cap. */
function Crest({ size, scale }: { size: string; scale: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: C.paper, boxShadow: `0 0 0 ${0.5 * scale}mm ${C.gold}` }}
    >
      <GraduationCap size={17 * scale} color={C.navy} strokeWidth={2} aria-hidden="true" />
    </div>
  );
}

/**
 * Renders the cards in a hidden sheet directly under <body>, waits for every image (photos, QR
 * codes) to load, then opens the browser's print dialog. The sheet is laid out three cards across on A4;
 * "Save as PDF" in the dialog gives a PDF.
 */
export function PrintSheet({ cards, onDone }: { cards: IdCardData[]; onDone: () => void }) {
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
      window.addEventListener("afterprint", onDone, { once: true });
      window.print();
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("afterprint", onDone);
    };
  }, [host, onDone]);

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
