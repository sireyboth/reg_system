import type { jsPDF } from "jspdf";
import type { AbsenceAlert, ReportCardData } from "./api";
import { changedDaysText, scoreText } from "./ui";
import { downloadToDevice } from "@/lib/save-file";

/** The "Academic Report Card" in the registrar's layout: A4 landscape, one student per page. Millimetres. */
const PAGE = { width: 297, height: 210, margin: 10 };

/** Nº, lecturer, subject, ATT, 3 homework + average, ASS, MT, FE, TO, grade, GPA, result, remarks: the sheet's proportions. */
const WIDTHS = [9, 48, 43, 12.5, 9, 9, 9, 14.5, 13.5, 10, 10, 13.5, 14, 11.5, 15, 35.5];
const X = WIDTHS.reduce<number[]>((xs, w) => [...xs, xs[xs.length - 1] + w], [PAGE.margin]);

type RGB = [number, number, number];
const INK: RGB = [17, 24, 39];
const WHITE: RGB = [255, 255, 255];
const PEACH: RGB = [250, 230, 210];
const GREY: RGB = [217, 217, 217];
const SOFT: RGB = [243, 243, 243];
const BROWN: RGB = [116, 66, 22];
const RED: RGB = [200, 30, 30];
const GREEN: RGB = [46, 92, 30];
const BLUE: RGB = [36, 84, 148];
const PURPLE: RGB = [54, 28, 118];
const DARK_RED: RGB = [140, 26, 16];

const ALERTS: Record<NonNullable<AbsenceAlert>["key"], { fill: RGB; ink: RGB }> = {
  warning: { fill: [253, 224, 71], ink: INK },
  second_warning: { fill: [251, 146, 60], ink: INK },
  supplementary_exam: { fill: [220, 38, 38], ink: WHITE },
  retake_course: { fill: [127, 29, 29], ink: WHITE },
};

type CellStyle = { align?: "left" | "center" | "right"; size?: number; bold?: boolean; italic?: boolean; fill?: RGB; ink?: RGB; border?: boolean; lines?: number; font?: string };

/**
 * Every text is drawn by the browser on a canvas and placed as a picture, in the site's own fonts (Poppins for
 * English, Google Sans for Khmer): jsPDF's built-in fonts have neither.
 */
const DOTS = 9; // canvas pixels per millimetre, about 230 dpi: sharp in print, and a report card stays under the 2 MB the server accepts
const MM_PER_POINT = 0.3528;

const appFont = () => getComputedStyle(document.body).fontFamily;
/** The stamp's lettering, like the office's other stamps: Moul for Khmer (loaded in app/layout.tsx), a serif for English. */
const stampFont = () => `${getComputedStyle(document.documentElement).getPropertyValue("--font-moul") || "Moul"}, serif`;
const SERIF = "Georgia, 'Times New Roman', serif";

/** A canvas draws only with fonts that are already loaded, so ask for both scripts before drawing. */
export async function loadFonts() {
  const app = ["400", "700"].map((weight) => document.fonts.load(`${weight} 16px ${appFont()}`, "Aa0 កខគ"));
  await Promise.all([...app, document.fonts.load(`400 16px ${stampFont()}`, "កខគ")]).catch(() => undefined);
}

type TextStyle = { size: number; bold?: boolean; italic?: boolean; ink?: RGB; font?: string };

function textImage(text: string, { size, bold = false, italic = false, ink = INK, font: family = appFont() }: TextStyle) {
  const px = size * MM_PER_POINT * DOTS;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `${italic ? "italic " : ""}${bold ? "700" : "400"} ${px}px ${family}`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 4;
  canvas.height = Math.ceil(px * 1.6);
  ctx.font = font;
  ctx.fillStyle = `rgb(${ink.join(",")})`;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 2, canvas.height / 2);
  return { data: canvas.toDataURL("image/png"), width: canvas.width / DOTS, height: canvas.height / DOTS };
}

/** Words split over at most `lines` rows that each fit `room` millimetres; the last row takes what is left. */
function wrap(text: string, style: TextStyle, room: number, lines: number): string[] {
  if (lines < 2) return [text];
  const rows: string[] = [];
  for (const word of text.split(/\s+/)) {
    const joined = rows.length ? `${rows[rows.length - 1]} ${word}` : word;
    if (rows.length && (textImage(joined, style).width <= room || rows.length === lines)) rows[rows.length - 1] = joined;
    else rows.push(word);
  }
  return rows;
}

/** One box with its text, shrunk or wrapped to stay inside. */
export function cell(pdf: jsPDF, text: string, x: number, y: number, w: number, h: number, style: CellStyle = {}) {
  const { align = "center", fill, border = true, lines = 1 } = style;
  if (fill) pdf.setFillColor(...fill);
  pdf.setDrawColor(60, 60, 60).setLineWidth(0.2);
  if (fill || border) pdf.rect(x, y, w, h, fill && border ? "FD" : fill ? "F" : "S");
  if (!text) return;
  const pad = 1.2;
  const room = w - 2 * pad;
  const textStyle = { size: style.size ?? 9, bold: style.bold, italic: style.italic, ink: style.ink, font: style.font };
  const images = wrap(text, textStyle, room, lines).map((row) => textImage(row, textStyle));
  const k = Math.min(1, ...images.map((i) => room / i.width), h / images.reduce((sum, i) => sum + i.height * 0.85, 0));
  const step = images[0].height * k * 0.85;
  images.forEach((image, i) => {
    const iw = image.width * k;
    const ih = image.height * k;
    const left = align === "left" ? x + pad : align === "right" ? x + w - pad - iw : x + (w - iw) / 2;
    pdf.addImage(image.data, "PNG", left, y + h / 2 + (i - (images.length - 1) / 2) * step - ih / 2, iw, ih, undefined, "FAST");
  });
}

/** The Registrar's Office stamp: the design of the exam office's stamp (public/stamp-exam.png) with this office's name. */
export function stamp(pdf: jsPDF, centerX: number, y: number, w = 46, h = 17) {
  const red: RGB = [185, 28, 28];
  const x = centerX - w / 2;
  pdf.setDrawColor(...red).setLineWidth(0.5).rect(x, y, w, h);
  pdf.setLineWidth(0.2).rect(x + 1.2, y + 1.2, w - 2.4, h - 2.4);
  const plain = { border: false, ink: red } as const;
  cell(pdf, "ការិយាល័យសិក្សា", x + 1, y + 1.5, w - 2, h * 0.52, { ...plain, size: 12, font: stampFont() });
  cell(pdf, "REGISTRAR OFFICE", x + 1, y + h * 0.6, w - 2, h * 0.3, { ...plain, bold: true, size: 9, font: SERIF });
}

export async function loadLogo(): Promise<{ data: string; ratio: number } | null> {
  try {
    const img = new Image();
    img.src = "/logo_wu.webp";
    await img.decode();
    const canvas = document.createElement("canvas");
    // Printed about 24 mm high: the file's full size would only make the PDF heavy.
    canvas.height = Math.min(320, img.naturalHeight);
    canvas.width = Math.round((canvas.height * img.naturalWidth) / img.naturalHeight);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL("image/png"), ratio: img.naturalWidth / img.naturalHeight };
  } catch {
    return null; // a missing logo must not stop the report
  }
}

const batchText = (batch: string | null) => (batch ? `Batch: Batch ${batch.replace(/^(batch|b)\s*/i, "")}` : "");
const dateText = (date: string) => {
  const [y, m, d] = date.split("-");
  return `${d}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]}-${y}`;
};
const num = (v: number | null) => (v === null ? "" : scoreText(v));
const fixed = (v: number | null) => (v === null ? "-" : v.toFixed(2));

/**
 * The guide printed on the report card and the attendance record, in the registrar's wording. The counts match `absence_rules` in config/attendance.php;
 * each limit is highlighted in a stronger colour, so a parent notices it.
 */
export const GUIDE: { mark: string; meaning: string; count: number; action: string; fill: [number, number, number]; ink?: [number, number, number] }[] = [
  { mark: "P", meaning: "វត្តមាន", count: 6, action: "ព្រមានលើកទី១", fill: [253, 224, 71] },
  { mark: "U", meaning: "អវត្តមានឥតច្បាប់", count: 10, action: "ព្រមានលើកទី២", fill: [251, 146, 60] },
  { mark: "E", meaning: "អវត្តមានមានច្បាប់", count: 13, action: "ប្រឡងសងលើកទី២", fill: [220, 38, 38], ink: [255, 255, 255] },
  { mark: "L", meaning: "យឺត", count: 16, action: "រៀនសងមុខវិជ្ជា", fill: [127, 29, 29], ink: [255, 255, 255] },
];

const GUIDE_HEIGHT = 17;
const SIGNATURES_TOP = PAGE.height - 36;
/** The line about the old campus, only for a student who moved campus this semester. */
const BEFORE_HEIGHT = 10.5;
const MIN_ROWS = 5;

/** "Before moving from SMC on 15-Dec-2026 ...: Accounting P 5, L 0, E 1, U 2; ...", or "" for a student who did not move. */
function beforeTransferText({ before_transfer }: ReportCardData): string {
  const [first] = before_transfer;
  if (!first) return "";
  const classes = before_transfer.map((c) => `${c.subject}: P ${c.totals.present}, L ${c.totals.late}, E ${c.totals.excused}, U ${c.totals.unexcused}`);
  return `មុនពេលប្តូរសាខា / Before moving from ${first.campus?.name_en ?? "the old campus"} on ${dateText(first.left_on)} (absences in the same subject count in the remarks above): ${classes.join("; ")}`;
}

function page(pdf: jsPDF, card: ReportCardData, logo: Awaited<ReturnType<typeof loadLogo>>) {
  const { margin } = PAGE;
  const full = PAGE.width - 2 * margin;
  const plain = { border: false } as const;
  // Column a up to and including column b.
  const box = (a: number, b: number): [number, number] => [X[a], X[b + 1] - X[a]];
  const put = (text: string, a: number, b: number, y: number, h: number, style?: CellStyle) => {
    const [x, w] = box(a, b);
    cell(pdf, text, x, y, w, h, style);
  };

  if (logo) {
    const h = Math.min(24, 34 / logo.ratio);
    pdf.addImage(logo.data, "PNG", margin + 4, 8, h * logo.ratio, h);
  }
  cell(pdf, "KINGDOM OF CAMBODIA", 215, 8, 72, 5, { ...plain, bold: true, size: 10 });
  cell(pdf, "NATION RELIGION KING", 215, 13, 72, 5, { ...plain, bold: true, size: 10 });
  cell(pdf, "ACADEMIC REPORT CARD", 70, 22, 157, 10, { ...plain, bold: true, size: 22 });
  cell(pdf, [batchText(card.student.batch), `Year: ${card.year_level}`, `Semester: ${card.semester}`].filter(Boolean).join(", "), 70, 32, 157, 7, { ...plain, bold: true, size: 13 });

  let y = 41;
  const head: CellStyle = { fill: PEACH, bold: true, size: 9.5 };
  const name = card.student.name_en || card.student.name_kh || "";
  for (const row of [
    [card.student.faculty ? (/^faculty/i.test(card.student.faculty) ? card.student.faculty : `Faculty of ${card.student.faculty}`) : "", "Student's Name", name.toUpperCase(), `Room: ${card.room ?? ""}`, `Academic Year: ${card.academic_year ?? ""}`],
    [`Major: ${card.student.major ?? ""}`, "Student's ID", card.student.student_code, card.time, ""],
  ]) {
    put(row[0], 0, 1, y, 8, { ...head, align: "left" });
    put(row[1], 2, 3, y, 8, { ...head, align: "right" });
    put(row[2], 4, 7, y, 8, head);
    put(row[3], 8, 11, y, 8, head);
    put(row[4], 12, 15, y, 8, head);
    y += 8;
  }

  // The two tables fill the page: empty rows when there are few subjects, lower rows when there are many.
  const rows = Math.max(MIN_ROWS, card.subjects.length);
  const before = beforeTransferText(card);
  const rowHeight = (SIGNATURES_TOP - y - 9 - 9 - 11 - GUIDE_HEIGHT - (before ? BEFORE_HEIGHT : 0)) / (2 * rows);
  const blankRows = (columns: [number, number][]) => {
    for (let i = card.subjects.length; i < rows; i++) {
      columns.forEach(([a, b]) => put("", a, b, y, rowHeight));
      y += rowHeight;
    }
  };

  const title: CellStyle = { fill: GREY, bold: true, size: 8.5, lines: 2 };
  (
    [
      ["Nº", 0, 0], ["LECTURER'S NAME", 1, 1], ["SUBJECTS", 2, 2], ["ATT", 3, 3], ["HOMEWORK-TEST-QUIZ", 4, 7], ["ASS", 8, 8], ["MT", 9, 9], ["FE", 10, 10],
      ["TO", 11, 11], ["GRADE", 12, 12], ["GPA", 13, 13], ["RESULT", 14, 14], ["REMARKS", 15, 15],
    ] as [string, number, number][]
  ).forEach(([text, a, b]) => put(text, a, b, y, 9, title));
  y += 9;
  card.subjects.forEach((s, i) => {
    const at = (text: string, col: number, style?: CellStyle) => put(text, col, col, y, rowHeight, { size: 8.5, ...style });
    at(String(i + 1), 0);
    at(s.lecturer ?? "", 1, { align: "left" });
    at(s.subject, 2, { align: "left", lines: 2 });
    at(fixed(s.attendance), 3, { bold: true });
    at(num(s.homework_1), 4);
    at(num(s.homework_2), 5);
    at(num(s.homework_3), 6);
    at(fixed(s.homework), 7, { fill: SOFT, bold: true });
    at(num(s.assignment), 8);
    at(num(s.midterm), 9);
    at(num(s.final), 10);
    at(fixed(s.total), 11, { fill: SOFT, bold: true });
    at(s.letter, 12, { bold: true, ink: s.passed ? INK : RED });
    at(s.grade_point ? s.grade_point.toFixed(1) : "-", 13);
    at(s.passed ? "Pass" : "Fail", 14, { bold: true, italic: true, ink: s.passed ? GREEN : RED });
    at(s.remark ?? "", 15, { align: "left", size: 7.5, lines: 2 });
    y += rowHeight;
  });
  blankRows(WIDTHS.map((_, i) => [i, i]));

  cell(pdf, "", margin, y, full, 9, { fill: BROWN });
  put("ATTENDANCE REPORT", 0, 7, y, 9, { ...plain, bold: true, size: 11, ink: WHITE });
  put(`Date: ${dateText(card.date)}`, 9, 15, y, 9, { ...plain, bold: true, size: 9, ink: WHITE });
  y += 9;

  (
    [
      ["Nº", 0, 0], ["LECTURER'S NAME", 1, 1], ["SUBJECTS", 2, 2], ["P", 3, 3, GREEN], ["L", 4, 4, BLUE], ["E", 5, 5, PURPLE], ["U", 6, 6, DARK_RED],
      ["TOTAL SCORE", 7, 7], ["TODAY", 8, 8, GREEN], ["REMARKS", 9, 15],
    ] as [string, number, number, RGB?][]
  ).forEach(([text, a, b, fill]) => put(text, a, b, y, 11, fill ? { ...title, fill, ink: WHITE } : title));
  y += 11;
  card.subjects.forEach((s, i) => {
    const at = (text: string, a: number, b: number, style?: CellStyle) => put(text, a, b, y, rowHeight, { size: 8.5, bold: true, ...style });
    at(String(i + 1), 0, 0, { bold: false });
    at(s.lecturer ?? "", 1, 1, { align: "left", bold: false });
    at(s.subject, 2, 2, { align: "left", bold: false, lines: 2 });
    at(String(s.totals.present), 3, 3);
    at(String(s.totals.late), 4, 4);
    at(String(s.totals.excused), 5, 5);
    at(String(s.totals.unexcused), 6, 6);
    at(fixed(s.attendance_score), 7, 7, { fill: SOFT });
    at(s.today ?? "No class", 8, 8, s.today ? undefined : { bold: false, italic: true, size: 7.5, ink: [130, 130, 130] });
    const alert = s.alert && ALERTS[s.alert.key];
    const text = [s.alert && `${s.alert.key === "retake_course" ? "X  " : ""}${s.alert.en.toUpperCase()}`, s.absences_before > 0 && `U + E = ${s.absences} with ${s.absences_before} at the old campus`, s.attendance_remark, changedDaysText(s.changed_days).replace(" · ", "; ")].filter(Boolean).join("  -  ");
    at(text, 9, 15, { align: "left", lines: 2, ...(alert ? { fill: alert.fill, ink: alert.ink } : { bold: false }) });
    y += rowHeight;
  });
  blankRows([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 15]]);

  if (before) {
    cell(pdf, before, margin, y + 1.5, full, BEFORE_HEIGHT - 1.5, { align: "left", size: 8, lines: 2, fill: SOFT });
    y += BEFORE_HEIGHT;
  }

  // The guide for parents: a highlighted note, the letters in one row and the absence limits under them.
  y += 2;
  const small = { size: 8 } as const;
  cell(pdf, "សូមមាតាបិតាកត់សម្គាល់ / Parents, please note", margin, y, full, 5, { ...small, bold: true, fill: [253, 224, 71] });
  y += 5;
  const quarter = full / GUIDE.length;
  GUIDE.forEach((g, i) => {
    cell(pdf, `${g.mark} = ${g.meaning}`, margin + i * quarter, y, quarter, 5, { ...small, bold: true });
    cell(pdf, `U + E = ${g.count}  ${g.action}`, margin + i * quarter, y + 5, quarter, 5, { ...small, bold: true, fill: g.fill, ink: g.ink });
  });
  y = SIGNATURES_TOP + 2;
  const signatures: [string, string, number][] = [["Approved by", "Dean / Associate Dean", 12], ["Checked by", "Registrar's Office", 116], ["Prepared by", "Lecturer", 218]];
  for (const [a, b, x] of signatures) {
    cell(pdf, a, x, y, 60, 4.5, { ...plain, bold: true, size: 9 });
    cell(pdf, b, x, y + 4.5, 60, 4.5, { ...plain, bold: true, size: 8.5 });
    pdf.setDrawColor(60, 60, 60).setLineWidth(0.2).line(x + 12, PAGE.height - 7, x + 48, PAGE.height - 7);
  }
  stamp(pdf, 146, y + 9.5, 44, 15);
}

/** Load the PDF library before anything is counted, so a bad connection does not cost a student one download. */
export const preparePdf = () => import("jspdf");

/** One PDF with a page per student. */
export async function reportCardFile(cards: ReportCardData[], fileName: string): Promise<File> {
  const { jsPDF } = await preparePdf();
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const logo = await loadLogo();
  await loadFonts();
  cards.forEach((card, i) => {
    if (i) pdf.addPage();
    page(pdf, card, logo);
  });
  return new File([pdf.output("blob")], fileName.replace(/[\\/:*?"<>|]+/g, "-"), { type: "application/pdf" });
}

/** "SOK DARA 0022909.pdf": the student's name and ID, so the office picks the right file to send. */
export const reportFileName = ({ student }: ReportCardData) => `${student.name_en || student.name_kh || ""} ${student.student_code}`.trim() + ".pdf";

export async function saveReportCards(cards: ReportCardData[], fileName: string) {
  downloadToDevice(await reportCardFile(cards, fileName));
}
