import QRCode from "qrcode";
import type { IdCardData } from "./api";
import { formatCardId, formatIssueDate } from "./id-card";

/**
 * One card for the print house, drawn exactly like their own file (B21-MGT-E.pdf): every position,
 * font size, colour and the photo crop below were measured from it. Their page is US Letter
 * landscape with 4 cards, so one card fills a quarter of the page (CELL). Coordinates are in mm from
 * the top-left corner of that quarter. No background: it is pre-printed on their card stock.
 */
export const CELL = { width: 139.7, height: 107.95 };

/** Text colour of the sample. */
const INK = "#20409a";
/** Font sizes of the sample, in points: 9.52 pt for everything except the issue date lines. */
const TEXT_PT = 9.52;
const SMALL_PT = 8.25;
/**
 * The sample uses Metropolis Regular with browser-made italic and bold (the app loads only that face,
 * see app/layout.tsx), a little letter spacing and no kerning.
 */
const FONT = "Metropolis";
const LETTER_SPACING_EM = 0.025;

/** Photo: full width, top aligned, cut off at this height (a shorter photo leaves white below). */
const PHOTO = { left: 11.64, top: 26.6, width: 27.98, maxHeight: 35.59 };
/** Label and value columns, and the baseline of each row. */
const LABEL_X = 41.6;
const VALUE_X = 73.45;
const ROW_BASELINES = [29.06, 35.11, 41.15, 47.2, 53.24, 59.51];
/** Long values shrink to fit before the next card's column. */
const VALUE_MAX_WIDTH = CELL.width - VALUE_X - 3;
/** "ID: 0015102", "Issued Date" and the date, centred under the photo. */
const ID_LINE = { centre: 25.61, baseline: 67.35 };
const ISSUED = { centre: 25.58, label: 73.61, date: 78.09 };
const QR = { left: 48.36, top: 65.55, size: 17.69 };
const PRESIDENT = { centre: 102.565, baseline: 67.79 };

/** Drawing resolution: 400 dpi, sharp in print. */
const PX_PER_MM = 400 / 25.4;
const px = (mm: number) => mm * PX_PER_MM;
const ptToPx = (pt: number) => px((pt * 25.4) / 72);

/** Waits for the card font, so the canvas never draws with a fallback. */
export async function loadPrintCardFont(): Promise<void> {
  await Promise.all([
    document.fonts.load(`italic 400 12px ${FONT}`),
    document.fonts.load(`italic 700 12px ${FONT}`),
    document.fonts.load(`normal 700 12px ${FONT}`),
  ]);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("A student photo could not be loaded."));
    img.src = src;
  });
}

function setFont(ctx: CanvasRenderingContext2D, style: "italic" | "normal", weight: 400 | 700, pt: number) {
  const size = ptToPx(pt);
  ctx.font = `${style} ${weight} ${size}px ${FONT}`;
  // Not every browser has these canvas settings; without them the text is only marginally tighter.
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string; fontKerning?: string };
  c.letterSpacing = `${size * LETTER_SPACING_EM}px`;
  c.fontKerning = "none";
}

/** Shrinks the font (down to 70 %) until `text` fits `maxWidth` mm, then draws it. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number) {
  let pt = TEXT_PT;
  setFont(ctx, "italic", 700, pt);
  while (ctx.measureText(text).width > px(maxWidth) && pt > TEXT_PT * 0.7) {
    pt -= 0.1;
    setFont(ctx, "italic", 700, pt);
  }
  ctx.fillText(text, px(x), px(y), px(maxWidth));
}

function drawQr(ctx: CanvasRenderingContext2D, value: string) {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
  const cell = px(QR.size) / modules.size;
  const left = px(QR.left);
  const top = px(QR.top);
  ctx.fillStyle = "#000000";
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (!modules.get(row, col)) continue;
      // Snap to whole pixels so neighbouring modules join without hairline gaps.
      const x = Math.round(left + col * cell);
      const y = Math.round(top + row * cell);
      ctx.fillRect(x, y, Math.round(left + (col + 1) * cell) - x, Math.round(top + (row + 1) * cell) - y);
    }
  }
}

/**
 * Draws one card as a PNG data URL, CELL-sized. `card.photo_url` must be a data URL, because the
 * browser may not read the pixels of a photo from /storage. Call loadPrintCardFont() first.
 */
export async function drawPrintCard(card: IdCardData): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(px(CELL.width));
  canvas.height = Math.round(px(CELL.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The card could not be drawn.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Photo: full width, top aligned, cut off at the maximum height, as in the sample.
  if (card.photo_url) {
    const photo = await loadImage(card.photo_url);
    const height = (PHOTO.width * photo.naturalHeight) / photo.naturalWidth;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px(PHOTO.left), px(PHOTO.top), px(PHOTO.width), px(PHOTO.maxHeight));
    ctx.clip();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(photo, px(PHOTO.left), px(PHOTO.top), px(PHOTO.width), px(height));
    ctx.restore();
  }

  ctx.fillStyle = INK;
  ctx.textBaseline = "alphabetic";

  // Label / value rows.
  const rows: [string, string][] = [
    ["Full Name:", card.name_en],
    ["Major:", card.major?.name_en ?? "—"],
    ["Faculty:", card.faculty?.name_en ?? "—"],
    ["Campus:", card.campus?.name_en ?? "—"],
    ["Shift:", card.shift?.name_en ?? "—"],
    ["Batch:", card.batch?.code ?? card.batch?.name_en ?? "—"],
  ];
  ctx.textAlign = "left";
  rows.forEach(([label, value], i) => {
    setFont(ctx, "italic", 400, TEXT_PT);
    ctx.fillText(label, px(LABEL_X), px(ROW_BASELINES[i]));
    fitText(ctx, value, VALUE_X, ROW_BASELINES[i], VALUE_MAX_WIDTH);
  });

  // "ID: " in italic, the number upright and bold, the two centred together.
  const idLabel = "ID: ";
  const idNumber = formatCardId(card.student_code);
  setFont(ctx, "italic", 400, TEXT_PT);
  const labelWidth = ctx.measureText(idLabel).width;
  setFont(ctx, "normal", 700, TEXT_PT);
  const numberWidth = ctx.measureText(idNumber).width;
  const idStart = px(ID_LINE.centre) - (labelWidth + numberWidth) / 2;
  setFont(ctx, "italic", 400, TEXT_PT);
  ctx.fillText(idLabel, idStart, px(ID_LINE.baseline));
  setFont(ctx, "normal", 700, TEXT_PT);
  ctx.fillText(idNumber, idStart + labelWidth, px(ID_LINE.baseline));

  // Issue date.
  ctx.textAlign = "center";
  setFont(ctx, "italic", 400, SMALL_PT);
  ctx.fillText("Issued Date", px(ISSUED.centre), px(ISSUED.label));
  ctx.fillText(formatIssueDate(card.issue_date), px(ISSUED.centre), px(ISSUED.date));

  // Signature line.
  setFont(ctx, "italic", 400, TEXT_PT);
  ctx.fillText("President", px(PRESIDENT.centre), px(PRESIDENT.baseline));

  drawQr(ctx, card.qr_value);

  return canvas.toDataURL("image/png");
}
