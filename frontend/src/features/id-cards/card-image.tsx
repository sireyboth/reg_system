"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { IdCardData } from "./api";
import { IdCard } from "./id-card";
import { PhotoError } from "./shrink-photo";
import { shareOrDownload } from "@/lib/save-file";

/** Pixels per CSS pixel: about 1600 x 1000 px for the card, sharp on a phone screen. */
const PIXEL_RATIO = 5;

/** Captures per card; only the last is kept (see the comment where it is used). */
const CAPTURE_PASSES = 3;

const NOT_MADE = new PhotoError(
  "The card picture could not be made on this phone. Try again, or open this page in Chrome or Safari.",
  "មិនអាចបង្កើតរូបភាពកាតនៅលើទូរស័ព្ទនេះបានទេ។ សូមព្យាយាមម្តងទៀត ឬបើកទំព័រនេះក្នុង Chrome ឬ Safari។",
  false,
);

/**
 * Draws one card out of sight and captures it as a PNG. `card.photo_url` must be a data URL (or null),
 * because the browser may not read the pixels of a photo from /storage.
 */
export function CardImageRenderer({
  card,
  onReady,
  onError,
}: {
  card: IdCardData;
  onReady: (png: Blob) => void;
  onError: (error: unknown) => void;
}) {
  const [host] = useState(() => (typeof document === "undefined" ? null : document.body));
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const el = root.current;
      if (!el) return;
      await waitForImages(el, card.photo_url ? 3 : 2); // background and QR code, plus the photo
      // Never a card with an empty photo box: the student may download it only once.
      if (card.photo_url && !el.querySelector<HTMLImageElement>(".id-card-photo")?.naturalWidth) throw NOT_MADE;
      const { toBlob } = await import("html-to-image");
      const cardEl = el.querySelector<HTMLElement>(".id-card");
      const options = { pixelRatio: PIXEL_RATIO, cacheBust: false, style: { boxShadow: "none" } };
      // Phone browsers (Safari on iPhone above all) draw the card snapshot before the images inside
      // it are decoded, so the first capture comes out without the photo. Capturing once more lets
      // the browser decode them; the last capture is the complete card. PC browsers do not need it,
      // but the extra pass is cheap and keeps one code path.
      let png: Blob | null = null;
      for (let pass = 0; pass < CAPTURE_PASSES && cardEl && !cancelled; pass++) {
        png = await toBlob(cardEl, options);
      }
      if (cancelled) return;
      if (!png) throw NOT_MADE;
      onReady(png);
    })().catch((err) => {
      if (cancelled) return;
      if (!(err instanceof PhotoError)) console.error("The card image could not be made.", err);
      onError(err instanceof PhotoError ? err : NOT_MADE);
    });
    return () => {
      cancelled = true;
    };
  }, [card, onReady, onError]);

  if (!host) return null;
  return createPortal(
    <div ref={root} aria-hidden="true" style={{ position: "fixed", left: -10000, top: 0 }}>
      <IdCard card={card} />
    </div>,
    host,
  );
}

/** Saves or shares the image. False when the student closed the share sheet without saving. */
export async function saveImage(png: Blob, fileName: string): Promise<boolean> {
  return shareOrDownload(new File([png], fileName, { type: "image/png" }));
}

/** Waits until `expected` images exist and have loaded (or 15 s). */
export async function waitForImages(root: HTMLElement, expected: number) {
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
  // "Loaded" is not "decoded" on phones: decode every image now so the capture can draw it.
  await Promise.all(Array.from(root.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
}
