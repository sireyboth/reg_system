"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { idCardsApi, type IdCardData } from "./api";
import { CARD_HEIGHT_MM, CARD_WIDTH_MM, IdCard } from "./id-card";

/** A4 portrait, three cards across and three down, like the print sheet. */
const PAGE = { width: 210, height: 297 };
const GAP_MM = 6;
const COLS = 3;
const ROWS = 3;
/** Pixels per CSS pixel when capturing a card: about 340 dpi at real size, sharp enough to print. */
const PIXEL_RATIO = 3.6;

/**
 * Builds a PDF of the given cards and downloads it. Draws the cards out of sight, captures each as
 * an image (so Khmer text renders exactly as on screen) and lays them out on A4. Cards without a
 * photo must be left out by the caller.
 */
export function PdfExport({
  cards,
  fileName,
  onDone,
  onError,
}: {
  cards: IdCardData[];
  fileName: string;
  onDone: (count: number) => void;
  onError: (error: unknown) => void;
}) {
  const [host] = useState(() => (typeof document === "undefined" ? null : document.body));
  const [ready, setReady] = useState<IdCardData[] | null>(null);
  const sheet = useRef<HTMLDivElement>(null);

  // 1. Swap each photo URL for a data URL the browser is allowed to draw.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const withPhotos: IdCardData[] = [];
      for (let i = 0; i < cards.length; i += 6) {
        const batch = await Promise.all(
          cards.slice(i, i + 6).map(async (card) => ({ ...card, photo_url: await idCardsApi.photoDataUrl(card.id) })),
        );
        withPhotos.push(...batch);
      }
      if (!cancelled) setReady(withPhotos);
    })().catch((err) => !cancelled && onError(err));
    return () => {
      cancelled = true;
    };
  }, [cards, onError]);

  // 2. Once drawn, capture each card and write the PDF.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      const root = sheet.current;
      if (!root) return;
      // A QR code per card, plus a photo where one could be loaded.
      await waitForImages(root, ready.length + ready.filter((c) => c.photo_url).length);
      const [{ toPng }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);

      const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
      const gridWidth = COLS * CARD_WIDTH_MM + (COLS - 1) * GAP_MM;
      const gridHeight = ROWS * CARD_HEIGHT_MM + (ROWS - 1) * GAP_MM;
      const left = (PAGE.width - gridWidth) / 2;
      const top = (PAGE.height - gridHeight) / 2;

      const elements = Array.from(root.querySelectorAll<HTMLElement>(".id-card"));
      for (let i = 0; i < elements.length; i++) {
        if (cancelled) return;
        const slot = i % (COLS * ROWS);
        if (i > 0 && slot === 0) pdf.addPage();
        const png = await toPng(elements[i], { pixelRatio: PIXEL_RATIO, cacheBust: false, style: { boxShadow: "none" } });
        const x = left + (slot % COLS) * (CARD_WIDTH_MM + GAP_MM);
        const y = top + Math.floor(slot / COLS) * (CARD_HEIGHT_MM + GAP_MM);
        pdf.addImage(png, "PNG", x, y, CARD_WIDTH_MM, CARD_HEIGHT_MM, undefined, "FAST");
      }

      if (cancelled) return;
      pdf.save(fileName);
      onDone(elements.length);
    })().catch((err) => !cancelled && onError(err));
    return () => {
      cancelled = true;
    };
  }, [ready, fileName, onDone, onError]);

  if (!host || !ready) return null;
  return createPortal(
    // Drawn off screen at real size; never visible.
    <div ref={sheet} aria-hidden="true" style={{ position: "fixed", left: -10000, top: 0, display: "flex", flexWrap: "wrap", gap: 8, width: 2000 }}>
      {ready.map((card) => (
        <IdCard key={card.id} card={card} />
      ))}
    </div>,
    host,
  );
}

/** Waits until `expected` images exist and have loaded (or 15 s). */
async function waitForImages(root: HTMLElement, expected: number) {
  const deadline = Date.now() + 15_000;
  // The QR codes are generated after mount, so wait for their <img> elements to appear first.
  while (root.querySelectorAll("img").length < expected && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
  }
  await Promise.all(
    Array.from(root.querySelectorAll("img")).map((img) =>
      img.complete
        ? undefined
        : new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }),
    ),
  );
}
