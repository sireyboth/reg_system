"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { idCardsApi, type IdCardData } from "./api";
import { waitForImages } from "./card-image";
import { CARD_BACKGROUND, CARD_HEIGHT_MM, CARD_WIDTH_MM, IdCard } from "./id-card";

/** A4 portrait, in millimetres. */
const PAGE = { width: 210, height: 297 };
const MARGIN = 14;
const CONTENT_WIDTH = PAGE.width - 2 * MARGIN;
const FOOTER_TOP = PAGE.height - 14;

type RGB = [number, number, number];
/** The card's navy, plus a soft tint and rule colour for the table. */
const NAVY: RGB = [31, 53, 144];
const TINT: RGB = [240, 243, 250];
const RULE: RGB = [208, 214, 230];
const INK: RGB = [17, 24, 39];
const MUTED: RGB = [100, 116, 139];

/** Table columns, filling the page width. */
const TABLE = { header: 9, row: 8 };
const COLS = [
  { title: "Nº", width: 10, align: "center" as const },
  { title: "ID", width: 17, align: "center" as const },
  { title: "Name in English", width: 52, align: "left" as const },
  { title: "Major", width: 36, align: "left" as const },
  { title: "Campus", width: 26, align: "left" as const },
  { title: "Shift", width: 17, align: "left" as const },
  { title: "Batch", width: 11, align: "center" as const },
  // Empty box per student, ticked by hand once the card is printed.
  { title: "Printed", width: 13, align: "center" as const },
];

/**
 * Card pages for the print house, measured from the layout they already use (B21-MKT-E.pdf): US
 * Letter landscape, 4 cards (2 x 2), without the background (it is pre-printed on their stock).
 * The card content is printed 1.606 times real size, with each card's photo top-left at
 * 11.6 / 26.6 mm and the next card 139.7 mm across and 108 mm down.
 */
const CARD_PAGE = {
  format: "letter" as const,
  scale: 1.606,
  /** Top-left of the first card's photo, in mm from the page corner. */
  photoLeft: 11.6,
  photoTop: 26.6,
  stepX: 139.7,
  stepY: 108,
  cols: 2,
  rows: 2,
};
/** Where the photo sits inside the card at real size (IdCard). */
const CARD_PHOTO = { left: 6.55, top: 9.75 };
/**
 * Pixels per CSS pixel when capturing a card: about 300 dpi at the print size. Cards are drawn at
 * print size (scale) before capture, so small text keeps its true proportions.
 */
const PIXEL_RATIO = 3.2;

/** Students in list order: by English name. The list and the card pages share this order. */
function byName(cards: IdCardData[]): IdCardData[] {
  return [...cards].sort((a, b) => a.name_en.localeCompare(b.name_en));
}

/** Distinct values, in first-seen order. */
function distinct(values: (string | number | null | undefined)[]): string[] {
  return [...new Set(values.filter((v) => v !== null && v !== undefined && v !== "").map(String))];
}

/**
 * What the list is for, from the students on it: "Batch 21, Year 4, Semester 1" and
 * "Major: MGT + MKT". Mixed batches, years or majors are listed together.
 */
export function studentListHeading(cards: IdCardData[]) {
  const batches = distinct(cards.map((c) => c.batch?.code ?? c.batch?.name_en));
  const years = distinct(cards.map((c) => c.year_level));
  const semesters = distinct(cards.map((c) => c.semester));
  const majors = distinct(cards.map((c) => c.major?.code ?? c.major?.name_en));

  const subtitle = [
    batches.length ? `Batch ${batches.join(", ")}` : null,
    years.length ? `Year ${years.join(", ")}` : null,
    semesters.length ? `Semester ${semesters.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return {
    subtitle,
    major: majors.join(" + "),
    /** "MGT+MKT B21.pdf", like the file sent to the print shop. */
    fileName: majors.length ? `${majors.join("+")}${batches.length ? ` B${batches.join("-")}` : ""}.pdf` : `student-list-${new Date().toISOString().slice(0, 10)}.pdf`,
  };
}

/** "11-Dec-2026 16:45", for the export stamp. */
function stamp(date: Date): string {
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getMonth()];
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}-${month}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * The university banner (blue band with the Khmer and English name) cut from the top of the card
 * background, as a PNG data URL, with its height-to-width ratio. Khmer cannot be typed into the PDF
 * directly, so the banner is an image. Null if it cannot be loaded.
 */
async function loadBanner(): Promise<{ data: string; ratio: number } | null> {
  try {
    const img = new Image();
    img.src = CARD_BACKGROUND;
    await img.decode();
    const band = Math.round(img.naturalHeight * 0.148); // the header band of the card artwork
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = band;
    canvas.getContext("2d")?.drawImage(img, 0, 0, img.naturalWidth, band, 0, 0, img.naturalWidth, band);
    return { data: canvas.toDataURL("image/png"), ratio: band / img.naturalWidth };
  } catch {
    return null;
  }
}

/** Shrinks the current font until `text` fits `width` (down to `min` pt), then truncates with "…". */
function fit(pdf: import("jspdf").jsPDF, text: string, width: number, size: number, min = 6.5): string {
  pdf.setFontSize(size);
  while (pdf.getTextWidth(text) > width && size > min) pdf.setFontSize((size -= 0.25));
  if (pdf.getTextWidth(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && pdf.getTextWidth(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/**
 * Builds the printing list as a PDF: university banner and title, the students in a full-width
 * table that repeats its header on every page, a printing report (cards by major, campus, shift
 * and batch, and the total), and signature lines. The export date is in every page's footer. Students are sorted by English name.
 */
export async function buildStudentListPdf(cards: IdCardData[]) {
  const { jsPDF } = await import("jspdf");
  const students = byName(cards);
  const heading = studentListHeading(students);
  const exported = stamp(new Date());
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  // Banner, full width.
  let y = 0;
  const banner = await loadBanner();
  if (banner) {
    const height = PAGE.width * banner.ratio;
    pdf.addImage(banner.data, "PNG", 0, 0, PAGE.width, height, undefined, "FAST");
    y = height;
  } else {
    pdf.setFillColor(...NAVY);
    pdf.rect(0, 0, PAGE.width, 20, "F");
    pdf.setTextColor(255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    pdf.text("WESTERN UNIVERSITY", PAGE.width / 2, 12.5, { align: "center" });
    y = 20;
  }

  // Title.
  y += 12;
  pdf.setTextColor(...NAVY);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(18);
  pdf.text("STUDENT LIST FOR ID CARD PRINTING", PAGE.width / 2, y, { align: "center" });
  y += 3.5;
  pdf.setDrawColor(...NAVY);
  pdf.setLineWidth(0.6);
  pdf.line(PAGE.width / 2 - 20, y, PAGE.width / 2 + 20, y);
  y += 8;

  // Table.
  const headerRow = (top: number) => {
    pdf.setFillColor(...NAVY);
    pdf.rect(MARGIN, top, CONTENT_WIDTH, TABLE.header, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(255);
    let x = MARGIN;
    for (const col of COLS) {
      pdf.setFontSize(col.title === "Printed" ? 8 : 9);
      const tx = col.align === "center" ? x + col.width / 2 : x + 2.5;
      pdf.text(col.title, tx, top + TABLE.header / 2, { align: col.align, baseline: "middle" });
      x += col.width;
    }
    return top + TABLE.header;
  };

  y = headerRow(y);
  students.forEach((s, i) => {
    if (y + TABLE.row > FOOTER_TOP - 4) {
      pdf.addPage();
      y = headerRow(MARGIN);
    }
    if (i % 2 === 1) {
      pdf.setFillColor(...TINT);
      pdf.rect(MARGIN, y, CONTENT_WIDTH, TABLE.row, "F");
    }
    const values = [String(i + 1), s.student_code, s.name_en, s.major?.name_en ?? "—", s.campus?.name_en ?? "—", s.shift?.name_en ?? "—", s.batch?.code ?? s.batch?.name_en ?? "—"];
    let x = MARGIN;
    COLS.forEach((col, c) => {
      if (c === COLS.length - 1) {
        // Tick box.
        const box = 4.2;
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(...NAVY);
        pdf.setLineWidth(0.3);
        pdf.roundedRect(x + (col.width - box) / 2, y + (TABLE.row - box) / 2, box, box, 0.6, 0.6, "FD");
        x += col.width;
        return;
      }
      pdf.setFont("helvetica", c === 2 ? "bold" : "normal");
      pdf.setTextColor(...(c === 0 ? MUTED : INK));
      const text = fit(pdf, values[c], col.width - 5, 9);
      const tx = col.align === "center" ? x + col.width / 2 : x + 2.5;
      pdf.text(text, tx, y + TABLE.row / 2, { align: col.align, baseline: "middle" });
      x += col.width;
    });
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.15);
    pdf.line(MARGIN, y + TABLE.row, MARGIN + CONTENT_WIDTH, y + TABLE.row);
    y += TABLE.row;
  });
  // Closing rule under the table.
  pdf.setDrawColor(...NAVY);
  pdf.setLineWidth(0.5);
  pdf.line(MARGIN, y, MARGIN + CONTENT_WIDTH, y);

  // Printing report: how many cards, in total and by major, campus and shift.
  const groups: [string, (c: IdCardData) => string][] = [
    ["By major", (c) => c.major?.name_en ?? "—"],
    ["By campus", (c) => c.campus?.name_en ?? "—"],
    ["By shift", (c) => c.shift?.name_en ?? "—"],
    ["By batch", (c) => (c.batch?.code ?? c.batch?.name_en ? `Batch ${c.batch?.code ?? c.batch?.name_en}` : "—")],
  ];
  const tallies = groups.map(([title, key]) => {
    const counts = new Map<string, number>();
    for (const c of students) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
    return { title, rows: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) };
  });
  const tallyRow = 6.2;
  const reportHeight = 10 + 7 + Math.max(...tallies.map((t) => t.rows.length)) * tallyRow + 4 + 12;
  if (y + 10 + reportHeight > FOOTER_TOP - 4) {
    pdf.addPage();
    y = MARGIN;
  } else {
    y += 10;
  }
  pdf.setTextColor(...NAVY);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.text("PRINTING REPORT", MARGIN, y + 4);
  y += 9;

  const gap = 4;
  const boxWidth = (CONTENT_WIDTH - gap * (tallies.length - 1)) / tallies.length;
  const boxHeight = 7 + Math.max(...tallies.map((t) => t.rows.length)) * tallyRow + 2;
  tallies.forEach((tally, t) => {
    const x = MARGIN + t * (boxWidth + gap);
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.2);
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(x, y, boxWidth, boxHeight, 1.5, 1.5, "FD");
    pdf.setFillColor(...TINT);
    pdf.rect(x + 0.1, y + 0.1, boxWidth - 0.2, 7, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(...NAVY);
    pdf.setFontSize(9);
    pdf.text(tally.title, x + 3, y + 4.6);
    pdf.text("Cards", x + boxWidth - 3, y + 4.6, { align: "right" });
    tally.rows.forEach(([name, count], i) => {
      const rowY = y + 7 + i * tallyRow + tallyRow / 2 + 0.5;
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor(...INK);
      pdf.text(fit(pdf, name, boxWidth - 20, 9), x + 3, rowY, { baseline: "middle" });
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.text(String(count), x + boxWidth - 3, rowY, { align: "right", baseline: "middle" });
    });
  });
  y += boxHeight + 4;

  // Grand total bar.
  pdf.setFillColor(...NAVY);
  pdf.roundedRect(MARGIN, y, CONTENT_WIDTH, 11, 1.5, 1.5, "F");
  pdf.setTextColor(255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("TOTAL CARDS TO PRINT", MARGIN + 5, y + 5.5, { baseline: "middle" });
  pdf.setFontSize(15);
  pdf.text(`${students.length}`, MARGIN + CONTENT_WIDTH - 5, y + 5.5, { align: "right", baseline: "middle" });
  y += 11;

  // Signatures, on a new page if there is no room.
  if (y + 32 > FOOTER_TOP - 4) {
    pdf.addPage();
    y = MARGIN;
  }
  y += 14;
  pdf.setTextColor(...INK);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  const sign = (label: string, x: number) => {
    pdf.text(label, x + 25, y, { align: "center" });
    pdf.setDrawColor(...MUTED);
    pdf.setLineWidth(0.2);
    pdf.line(x, y + 16, x + 50, y + 16);
    pdf.setTextColor(...MUTED);
    pdf.setFontSize(8);
    pdf.text("Name / Signature / Date", x + 25, y + 20.5, { align: "center" });
    pdf.setTextColor(...INK);
    pdf.setFontSize(9);
  };
  sign("Prepared by", MARGIN);
  sign("Received by (print house)", PAGE.width - MARGIN - 50);

  // Footer on every list page: export stamp and page number.
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.2);
    pdf.line(MARGIN, FOOTER_TOP, PAGE.width - MARGIN, FOOTER_TOP);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...MUTED);
    pdf.text(`Western University · ID card printing list · Exported ${exported}`, MARGIN, FOOTER_TOP + 5);
    pdf.text(`Page ${p} of ${pages}`, PAGE.width - MARGIN, FOOTER_TOP + 5, { align: "right" });
  }
  pdf.setPage(pages);
  pdf.setTextColor(0);

  return { pdf, fileName: heading.fileName, students, heading };
}

/**
 * The PDF sent to the print house: the student list (as above), then every card at real size,
 * without the background, 4 per US Letter landscape page at the print house's size, in list order. Cards are drawn out of sight and
 * captured as images, so the text prints exactly as on screen. Cards without a photo must be left out by
 * the caller.
 */
export function PdfExport({
  cards,
  onDone,
  onError,
}: {
  cards: IdCardData[];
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
      const sorted = byName(cards);
      const withPhotos: IdCardData[] = [];
      for (let i = 0; i < sorted.length; i += 6) {
        const batch = await Promise.all(
          sorted.slice(i, i + 6).map(async (card) => ({ ...card, photo_url: await idCardsApi.photoDataUrl(card.id) })),
        );
        withPhotos.push(...batch);
      }
      if (!cancelled) setReady(withPhotos);
    })().catch((err) => !cancelled && onError(err));
    return () => {
      cancelled = true;
    };
  }, [cards, onError]);

  // 2. Once drawn, write the list, then capture each card onto the card pages.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      const root = sheet.current;
      if (!root) return;
      // A QR code per card, plus a photo where one could be loaded.
      await waitForImages(root, ready.length + ready.filter((c) => c.photo_url).length);
      const [{ toPng }, { pdf, fileName }] = await Promise.all([import("html-to-image"), buildStudentListPdf(ready)]);

      const perPage = CARD_PAGE.cols * CARD_PAGE.rows;
      const width = CARD_WIDTH_MM * CARD_PAGE.scale;
      const height = CARD_HEIGHT_MM * CARD_PAGE.scale;
      const originX = CARD_PAGE.photoLeft - CARD_PHOTO.left * CARD_PAGE.scale;
      const originY = CARD_PAGE.photoTop - CARD_PHOTO.top * CARD_PAGE.scale;

      const elements = Array.from(root.querySelectorAll<HTMLElement>(".id-card"));
      for (let i = 0; i < elements.length; i++) {
        if (cancelled) return;
        const slot = i % perPage;
        if (slot === 0) pdf.addPage(CARD_PAGE.format, "landscape");
        const png = await toPng(elements[i], { pixelRatio: PIXEL_RATIO, cacheBust: false, style: { boxShadow: "none" } });
        const x = originX + (slot % CARD_PAGE.cols) * CARD_PAGE.stepX;
        const y = originY + Math.floor(slot / CARD_PAGE.cols) * CARD_PAGE.stepY;
        pdf.addImage(png, "PNG", x, y, width, height, undefined, "FAST");
      }

      if (cancelled) return;
      pdf.save(fileName);
      onDone(elements.length);
    })().catch((err) => !cancelled && onError(err));
    return () => {
      cancelled = true;
    };
  }, [ready, onDone, onError]);

  if (!host || !ready) return null;
  return createPortal(
    // Drawn off screen at real size; never visible.
    <div ref={sheet} aria-hidden="true" style={{ position: "fixed", left: -10000, top: 0, display: "flex", flexWrap: "wrap", gap: 8, width: 2000 }}>
      {ready.map((card) => (
        <IdCard key={card.id} card={card} background={false} print scale={CARD_PAGE.scale} className="!shadow-none" />
      ))}
    </div>,
    host,
  );
}
