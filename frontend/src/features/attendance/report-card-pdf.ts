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

type CellStyle = { align?: "left" | "center" | "right"; size?: number; bold?: boolean; italic?: boolean; fill?: RGB; ink?: RGB; border?: boolean; lines?: number };

const isKhmer = (text: string) => /[\u1780-\u17ff]/.test(text);

/** jsPDF's fonts have no Khmer, so Khmer text is drawn on a canvas by the browser and placed as a picture. */
function khmerImage(text: string, size: number, bold: boolean, ink: RGB) {
  const scale = 6;
  const px = size * 0.3528 * scale * 2; // point -> mm -> canvas pixels
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `${bold ? "700" : "400"} ${px}px ${getComputedStyle(document.body).fontFamily}`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 4;
  canvas.height = Math.ceil(px * 1.7);
  ctx.font = font;
  ctx.fillStyle = `rgb(${ink.join(",")})`;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 2, canvas.height / 2);
  return { data: canvas.toDataURL("image/png"), width: canvas.width / scale / 2, height: canvas.height / scale / 2 };
}

/** One box with its text, shrunk or wrapped to stay inside. */
function cell(pdf: jsPDF, text: string, x: number, y: number, w: number, h: number, style: CellStyle = {}) {
  const { align = "center", bold = false, italic = false, fill, ink = INK, border = true, lines = 1 } = style;
  let size = style.size ?? 9;
  if (fill) pdf.setFillColor(...fill);
  pdf.setDrawColor(60, 60, 60).setLineWidth(0.2);
  if (fill || border) pdf.rect(x, y, w, h, fill && border ? "FD" : fill ? "F" : "S");
  if (!text) return;
  const pad = 1.2;
  const room = w - 2 * pad;
  const at = align === "left" ? x + pad : align === "right" ? x + w - pad : x + w / 2;

  if (isKhmer(text)) {
    const image = khmerImage(text, size, bold, ink);
    const k = Math.min(1, room / image.width, h / image.height);
    const iw = image.width * k;
    pdf.addImage(image.data, "PNG", align === "left" ? at : align === "right" ? at - iw : at - iw / 2, y + (h - image.height * k) / 2, iw, image.height * k);
    return;
  }

  pdf.setFont("helvetica", bold ? (italic ? "bolditalic" : "bold") : italic ? "italic" : "normal").setTextColor(...ink);
  let rows: string[] = [text];
  for (; ; size -= 0.25) {
    pdf.setFontSize(size);
    rows = lines > 1 ? (pdf.splitTextToSize(text, room) as string[]) : [text];
    const fits = rows.length <= lines && rows.every((r) => pdf.getTextWidth(r) <= room);
    if (fits || size <= 5.5) break;
  }
  rows = rows.slice(0, lines);
  const lineHeight = size * 0.3528 * 1.15;
  rows.forEach((r, i) => pdf.text(r, at, y + h / 2 + (i - (rows.length - 1) / 2) * lineHeight, { align, baseline: "middle" }));
}

async function loadLogo(): Promise<{ data: string; ratio: number } | null> {
  try {
    const img = new Image();
    img.src = "/logo_wu.webp";
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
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

  // Many subjects: lower rows, so everything stays on one page with the signatures.
  const n = Math.max(1, card.subjects.length);
  const rowHeight = Math.min(8, (PAGE.height - 32 - y - 9 - 9 - 11) / (2 * n));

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
    const text = [s.alert && `${s.alert.key === "retake_course" ? "X  " : ""}${s.alert.en.toUpperCase()}`, s.attendance_remark, changedDaysText(s.changed_days).replace(" · ", "; ")].filter(Boolean).join("  -  ");
    at(text, 9, 15, { align: "left", lines: 2, ...(alert ? { fill: alert.fill, ink: alert.ink } : { bold: false }) });
    y += rowHeight;
  });

  y += 3;
  const signatures: [string, string, number][] = [["Approved by", "Dean / Associate Dean", 12], ["Checked by", "Registrar's Office", 116], ["Prepared by", "Lecturer", 218]];
  for (const [a, b, x] of signatures) {
    cell(pdf, a, x, y, 60, 4.5, { ...plain, bold: true, size: 9 });
    cell(pdf, b, x, y + 4.5, 60, 4.5, { ...plain, bold: true, size: 8.5 });
    pdf.setDrawColor(60, 60, 60).line(x + 15, PAGE.height - 9, x + 45, PAGE.height - 9);
  }
}

/** Load the PDF library before anything is counted, so a bad connection does not cost a student one download. */
export const preparePdf = () => import("jspdf");

/** One PDF with a page per student. */
export async function reportCardFile(cards: ReportCardData[], fileName: string): Promise<File> {
  const { jsPDF } = await preparePdf();
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const logo = await loadLogo();
  cards.forEach((card, i) => {
    if (i) pdf.addPage();
    page(pdf, card, logo);
  });
  return new File([pdf.output("blob")], fileName.replace(/[^\w.-]+/g, "-"), { type: "application/pdf" });
}

export async function saveReportCards(cards: ReportCardData[], fileName: string) {
  downloadToDevice(await reportCardFile(cards, fileName));
}
