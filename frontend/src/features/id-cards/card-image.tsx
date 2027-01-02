"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { IdCardData } from "./api";
import { IdCard } from "./id-card";
import { PhotoError } from "./shrink-photo";
import { shareOrDownload } from "@/lib/save-file";

/** Pixels per CSS pixel: about 1600 x 1000 px for the card, sharp on a phone screen. */
const PIXEL_RATIO = 5;

/** Captures of the text per card; only the last is kept (see drawCard). */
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
      const expected = card.photo_url ? 3 : 2; // background and QR code, plus the photo
      await waitForImages(el, expected);
      // Never an incomplete card: the student may download it only once.
      const images = Array.from(el.querySelectorAll("img"));
      if (images.length < expected || images.some((img) => !img.naturalWidth)) throw NOT_MADE;
      const cardEl = el.querySelector<HTMLElement>(".id-card");
      const png = cardEl && !cancelled ? await drawCard(cardEl, images) : null;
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

/**
 * The card as a PNG. Phone browsers may draw a page snapshot before the images inside it are decoded,
 * and cards were saved without their background. So only the text comes from a snapshot; the
 * background, photo and QR code are drawn straight onto the canvas from the loaded images.
 */
async function drawCard(cardEl: HTMLElement, images: HTMLImageElement[]): Promise<Blob | null> {
  const { toCanvas } = await import("html-to-image");
  const options = {
    pixelRatio: PIXEL_RATIO,
    style: { boxShadow: "none", background: "transparent" },
    filter: (node: HTMLElement) => node.tagName !== "IMG",
  };
  let text = await toCanvas(cardEl, options);
  // The first snapshot on a phone can also miss the card font; the later ones have it.
  for (let pass = 1; pass < CAPTURE_PASSES; pass++) text = await toCanvas(cardEl, options);

  const canvas = document.createElement("canvas");
  canvas.width = text.width;
  canvas.height = text.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";

  const cardBox = cardEl.getBoundingClientRect();
  clipRounded(ctx, parseFloat(getComputedStyle(cardEl).borderTopLeftRadius) * PIXEL_RATIO);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const isBackground = (img: HTMLImageElement) => img.classList.contains("id-card-background");
  for (const img of images.filter(isBackground)) ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  ctx.drawImage(text, 0, 0);
  // After the text layer, which holds the tinted box behind the photo.
  for (const img of images.filter((i) => !isBackground(i))) drawCover(ctx, img, cardBox);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** Keeps the card's rounded corners. Drawn by hand: older phones have no ctx.roundRect. */
function clipRounded(ctx: CanvasRenderingContext2D, radius: number) {
  const { width, height } = ctx.canvas;
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.arcTo(width, 0, width, height, radius);
  ctx.arcTo(width, height, 0, height, radius);
  ctx.arcTo(0, height, 0, 0, radius);
  ctx.arcTo(0, 0, width, 0, radius);
  ctx.closePath();
  ctx.clip();
}

/** Draws an image where it sits on the card, filling its box and cropping the rest (CSS object-fit: cover). */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, cardBox: DOMRect) {
  const box = img.getBoundingClientRect();
  const scale = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
  const w = box.width / scale;
  const h = box.height / scale;
  ctx.drawImage(
    img,
    (img.naturalWidth - w) / 2,
    (img.naturalHeight - h) / 2,
    w,
    h,
    (box.left - cardBox.left) * PIXEL_RATIO,
    (box.top - cardBox.top) * PIXEL_RATIO,
    box.width * PIXEL_RATIO,
    box.height * PIXEL_RATIO,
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
