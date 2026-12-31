import type { ClassDetail, ClassStudent } from "./api";
import { GUIDE, cell, loadFonts, loadLogo, preparePdf, stamp } from "./report-card-pdf";
import { localToday, scoreText } from "./ui";
import { downloadToDevice } from "@/lib/save-file";

const MARKS = {
  present: "វត្តមាន / Present",
  late: "យឺត / Late",
  excused: "អវត្តមានមានច្បាប់ / Excused",
  unexcused: "អវត្តមានឥតច្បាប់ / Unexcused",
};

/**
 * Whether the student came today, one line per session, so a parent sees it right away. While the class is still
 * open a session without a mark is "not scanned yet", never an absence.
 */
function todayLines(item: ClassDetail, student: ClassStudent): string[] {
  const today = localToday();
  const i = item.sessions.findIndex((session) => session.date === today);
  if (i < 0) return ["គ្មានកំណត់ត្រាថ្នាក់ថ្ងៃនេះ / No class recorded today"];
  const empty = item.sessions[i].is_open ? "មិនទាន់ស្កេន / Not scanned yet" : "គ្មានកំណត់ត្រា / Not recorded";

  return student.marks[i].map((mark, p) => `${student.marks[i].length > 1 ? `Session ${p + 1}: ` : ""}${mark ? MARKS[mark] : empty}`);
}

const HEIGHT = 297;
/** The guide and the stamp sit at the bottom of the last page. */
const FOOT_TOP = HEIGHT - 8 - 74;
const MIN_ROWS = 15;

/**
 * One student's attendance in one class, for the office to send to a parent: a full A4 portrait page, millimetres.
 * Payment status is never part of it.
 */
export async function saveAttendanceRecord(item: ClassDetail, student: ClassStudent) {
  const { jsPDF } = await preparePdf();
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const logo = await loadLogo();
  await loadFonts();
  const plain = { border: false } as const;
  const left = 12;
  const full = 186;
  const grey: [number, number, number] = [217, 217, 217];

  if (logo) {
    const h = Math.min(24, 34 / logo.ratio);
    pdf.addImage(logo.data, "PNG", left, 8, h * logo.ratio, h);
  }
  cell(pdf, "ATTENDANCE RECORD", left, 12, full, 10, { ...plain, bold: true, size: 20 });
  cell(pdf, "កំណត់ត្រាវត្តមាន", left, 22, full, 9, { ...plain, bold: true, size: 14 });

  let y = 36;
  const info: [string, string][] = [
    ["Student", [student.name_kh, student.name_en].filter(Boolean).join(" / ")],
    ["Student ID", student.student_code],
    ["Subject", item.subject],
    ["Year / Semester", `Year ${item.year_level}, Semester ${item.semester}`],
    ["As of", localToday()],
  ];
  for (const [label, value] of info) {
    cell(pdf, label, left, y, 46, 8, { align: "left", bold: true, size: 10.5 });
    cell(pdf, value, left + 46, y, full - 46, 8, { align: "left", size: 10.5 });
    y += 8;
  }

  y += 4;
  cell(pdf, `Today / ថ្ងៃនេះ (${localToday()})`, left, y, full, 9, { bold: true, size: 11, fill: [250, 230, 210] });
  y += 9;
  for (const line of todayLines(item, student)) {
    cell(pdf, line, left, y, full, 8, { bold: true, size: 10.5 });
    y += 8;
  }

  y += 4;
  const { present, late, excused, unexcused } = student.totals;
  const totals: [string, string][] = [["Present (P)", `${present}`], ["Late (L)", `${late}`], ["Excused (E)", `${excused}`], ["Unexcused (U)", `${unexcused}`], ...(student.absences_before ? [["Old campus (E + U)", `${student.absences_before}`] as [string, string]] : []), ["Score", scoreText(student.score)]];
  totals.forEach(([label, value], i) => {
    cell(pdf, label, left + (i * full) / totals.length, y, full / totals.length, 8, { bold: true, size: 9.5, fill: grey });
    cell(pdf, value, left + (i * full) / totals.length, y + 8, full / totals.length, 11, { bold: true, size: 15 });
  });
  y += 23;

  const periods = Math.max(1, item.periods_per_meeting);
  const dateWidth = 62;
  const each = (full - dateWidth) / periods;
  const heading = () => {
    cell(pdf, "Date", left, y, dateWidth, 7, { bold: true, fill: grey });
    for (let p = 0; p < periods; p++) cell(pdf, `Session ${p + 1}`, left + dateWidth + p * each, y, each, 7, { bold: true, fill: grey });
    y += 7;
  };
  heading();
  // The table fills the space down to the foot; a longer record goes on to more pages.
  const rows = Math.max(MIN_ROWS, item.sessions.length);
  const rowHeight = Math.max(5.2, Math.min(9, (FOOT_TOP - y) / rows));
  for (let i = 0; i < rows; i++) {
    if (y + rowHeight > FOOT_TOP + 0.1) {
      if (i >= item.sessions.length) break;
      pdf.addPage();
      y = 12;
      heading();
    }
    const session = item.sessions[i];
    cell(pdf, session?.date ?? "", left, y, dateWidth, rowHeight);
    for (let p = 0; p < periods; p++) cell(pdf, session ? (student.marks[i]?.[p]?.[0].toUpperCase() ?? "-") : "", left + dateWidth + p * each, y, each, rowHeight, { bold: true });
    y += rowHeight;
  }

  y = FOOT_TOP + 4;
  cell(pdf, "សូមមាតាបិតាកត់សម្គាល់ / Parents, please note", left, y, full, 7, { bold: true, size: 10, fill: [253, 224, 71] });
  y += 7;
  const columns = [18, 74, 30, 64];
  const row = (texts: string[], styles: Parameters<typeof cell>[6][]) => {
    let x = left;
    texts.forEach((text, i) => {
      cell(pdf, text, x, y, columns[i], 6, { size: 9, ...styles[i] });
      x += columns[i];
    });
    y += 6;
  };
  const head = { bold: true, fill: grey };
  row(["សញ្ញា", "អត្ថន័យ", "U + E", "វិធានការ"], [head, head, head, head]);
  for (const g of GUIDE) {
    const marked = { bold: true, fill: g.fill, ink: g.ink };
    row([g.mark, g.meaning, `= ${g.count}`, g.action], [{ bold: true }, { align: "left" }, marked, marked]);
  }

  const center = left + full - 30;
  cell(pdf, "Registrar's Office", center - 30, y + 4, 60, 5, { ...plain, bold: true, size: 10 });
  stamp(pdf, center, y + 11);
  pdf.setDrawColor(60, 60, 60).setLineWidth(0.2).line(center - 20, HEIGHT - 8, center + 20, HEIGHT - 8);

  const name = `${student.name_en || student.name_kh || ""} ${student.student_code} attendance.pdf`.trim();
  downloadToDevice(new File([pdf.output("blob")], name.replace(/[\\/:*?"<>|]+/g, "-"), { type: "application/pdf" }));
}
