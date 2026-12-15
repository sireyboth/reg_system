import type { RowFilters, ScheduleRow } from "./api";

export type PrintType = "student" | "batch" | "subject" | "lecturer" | "room" | "day" | "attendance" | "label" | "score" | "copies" | "all";

export type PrintTypeDef = {
  id: PrintType;
  label: string;
  description: string;
  /** Row filter the chosen value goes into. */
  filter?: keyof RowFilters;
  /** Label of the value picker. */
  pick?: string;
  /** Picker option meaning "every value, one page each". */
  allLabel?: string;
  requiresValue?: boolean;
  excel: boolean;
  /** Rows are split into pages by this key, with this page heading. */
  group?: (r: ScheduleRow) => { key: string; heading: string };
};

// ---- Columns the user can show or hide when printing ---------------------------------------------

export type PrintColumn = "student_code" | "full_name" | "batch" | "subject" | "lecturer" | "date" | "time" | "room" | "seat" | "signature" | "note";

export const COLUMN_LABELS: Record<PrintColumn, string> = {
  student_code: "Student ID",
  full_name: "Full name",
  batch: "Batch",
  subject: "Subject",
  lecturer: "Lecturer",
  date: "Date",
  time: "Time",
  room: "Room",
  seat: "Seat",
  signature: "Signature",
  note: "Note",
};

/** Columns each print type has, in printed order. Seat on the door list and attendance sheet always prints. */
export function printColumns(type: PrintType): PrintColumn[] {
  switch (type) {
    case "room":
      return ["student_code", "full_name", "batch", "subject", "lecturer", "signature", "note"];
    case "attendance":
      return ["student_code", "full_name", "batch", "signature", "note"];
    case "label":
    case "score":
    case "copies":
      return [];
    default: {
      const cols: PrintColumn[] = type === "student" ? [] : ["student_code", "full_name"];
      // On a student slip, Batch is the one in the slip heading.
      if (type !== "batch") cols.push("batch");
      cols.push("subject", "lecturer");
      if (type !== "day") cols.push("date");
      cols.push("time", "room", "seat");
      return cols;
    }
  }
}

/** Hidden until the user ticks them. */
export const DEFAULT_HIDDEN: PrintColumn[] = ["batch"];

const hiddenKey = (type: PrintType) => `exam-print-hidden:${type}`;

/** The columns this browser last chose to hide for a print type. */
export function loadHidden(type: PrintType): PrintColumn[] {
  if (typeof window === "undefined") return DEFAULT_HIDDEN;
  try {
    const saved = JSON.parse(window.localStorage.getItem(hiddenKey(type)) ?? "null");
    return Array.isArray(saved) ? saved : DEFAULT_HIDDEN;
  } catch {
    return DEFAULT_HIDDEN;
  }
}

export function saveHidden(type: PrintType, hidden: PrintColumn[]) {
  window.localStorage.setItem(hiddenKey(type), JSON.stringify(hidden));
}

const day = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00`));

export const PRINT_TYPES: PrintTypeDef[] = [
  {
    id: "student",
    label: "Individual student",
    description: "One student's exam slip.",
    filter: "candidate_id",
    pick: "Student",
    allLabel: "Every student, one slip each",
    excel: true,
    group: (r) => ({ key: String(r.candidate_id), heading: `${r.student_code} · ${r.full_name}${r.batch ? ` · Batch ${r.batch}` : ""}` }),
  },
  {
    id: "batch",
    label: "Class / batch",
    description: "Everyone in one batch.",
    filter: "batch",
    pick: "Batch",
    allLabel: "Every batch, one page each",
    excel: true,
    group: (r) => ({ key: r.batch ?? "", heading: r.batch ? `Batch ${r.batch}` : "No batch" }),
  },
  {
    id: "subject",
    label: "Subject",
    description: "Everyone sitting one subject.",
    filter: "subject_id",
    pick: "Subject",
    allLabel: "Every subject, one page each",
    excel: true,
    group: (r) => ({ key: String(r.subject_id), heading: r.subject }),
  },
  {
    id: "lecturer",
    label: "Lecturer",
    description: "Every exam of one lecturer.",
    filter: "lecturer_id",
    pick: "Lecturer",
    allLabel: "Every lecturer, one page each",
    excel: true,
    group: (r) => ({ key: String(r.lecturer_id ?? ""), heading: r.lecturer ?? "No lecturer" }),
  },
  {
    id: "room",
    label: "Room",
    description: "Door list: who sits where in one room.",
    filter: "room_id",
    pick: "Room",
    allLabel: "Every room, one page each",
    excel: true,
    group: (r) => ({ key: `${r.room_id}|${r.date}|${r.start_time}`, heading: `Room ${r.room} · ${day(r.date)} · ${r.time}` }),
  },
  {
    id: "day",
    label: "Exam day",
    description: "Everything on one day.",
    filter: "day_id",
    pick: "Day",
    allLabel: "Every day, one page each",
    excel: true,
    group: (r) => ({ key: String(r.day_id), heading: day(r.date) }),
  },
  {
    id: "attendance",
    label: "Attendance sheets",
    description: "One page per room and time, with a signature column.",
    filter: "room_id",
    pick: "Room",
    allLabel: "Every room",
    excel: true,
    group: (r) => ({ key: String(r.section_id), heading: `${r.subject} · ${r.lecturer ?? "No lecturer"} · Room ${r.room} · ${day(r.date)} · ${r.time}` }),
  },
  {
    id: "label",
    label: "Exam packet labels",
    description: "One label per room and time: exam details and the score hand-in notice.",
    filter: "room_id",
    pick: "Room",
    allLabel: "Every room",
    excel: false,
    group: (r) => ({ key: String(r.section_id), heading: `${r.subject} · Room ${r.room} · ${day(r.date)} · ${r.time}` }),
  },
  {
    id: "score",
    label: "Score list",
    description: "One page per subject, lecturer, room and time: names A–Z with a score column for the lecturer.",
    filter: "lecturer_id",
    pick: "Lecturer",
    allLabel: "Every lecturer",
    excel: true,
    group: (r) => ({ key: String(r.section_id), heading: `${r.subject} · ${r.lecturer ?? "No lecturer"} · Room ${r.room} · ${day(r.date)} · ${r.time}` }),
  },
  {
    id: "copies",
    label: "Exam paper count",
    description: "One A4: each subject and lecturer, its time, rooms and how many papers to copy.",
    excel: false,
  },
  {
    id: "all",
    label: "Full schedule",
    description: "Every seat in one list.",
    excel: true,
  },
];
