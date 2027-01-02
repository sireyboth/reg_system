import { slotKey, type ClassReport } from "./api";

/* How one campus and batch is laid out, shared by the screen and the printed sheet. */

/** Colours that mark which rows share a class (the sheet's merged blocks). */
const CLASS_TINTS = ["#2563eb", "#d97706", "#16a34a", "#c026d3", "#ea580c", "#0891b2", "#7c3aed", "#a16207"];

export type Row = { majorId: number; groupId: number | null; facultyId: number | null };
export type Cell = { active: number; unpaid: number; female_active: number; female_unpaid: number };
/** One class in one shift: its rows (indexes into the block's rows), room and total. */
export type ClassInfo = { room: string | null; rows: number[]; total: number; female: number; tint: string | null; contiguous: boolean };

const NONE: Cell = { active: 0, unpaid: 0, female_active: 0, female_unpaid: 0 };

/** The majors (and student groups) of one campus and batch: faculties in their order, majors in theirs, then group. */
export function blockRows(data: ClassReport, campusId: number | null, batchId: number | null) {
  const cells = new Map<string, Cell>();
  const present = new Set<string>();
  for (const c of data.cells) {
    if (c.campus_id !== campusId || c.batch_id !== batchId || c.major_id === null) continue;
    present.add(`${c.major_id}|${c.class_group_id ?? ""}`);
    if (c.shift_id === null) continue;
    cells.set(`${c.major_id}|${c.class_group_id ?? ""}|${c.shift_id}`, { active: c.active, unpaid: c.unpaid, female_active: c.female_active, female_unpaid: c.female_unpaid });
  }
  const facultyRank = new Map(data.faculties.map((f, i) => [f.id, i]));
  const majorRank = new Map(data.majors.map((m, i) => [m.id, i]));
  const majorOf = new Map(data.majors.map((m) => [m.id, m]));
  const rows: Row[] = [...present].map((key) => {
    const [m, g] = key.split("|");
    return { majorId: Number(m), groupId: g ? Number(g) : null, facultyId: majorOf.get(Number(m))?.faculty_id ?? null };
  });
  rows.sort(
    (a, b) =>
      (facultyRank.get(a.facultyId ?? -1) ?? 999) - (facultyRank.get(b.facultyId ?? -1) ?? 999) ||
      (majorRank.get(a.majorId) ?? 999) - (majorRank.get(b.majorId) ?? 999) ||
      (data.class_groups[String(a.groupId)] ?? "").localeCompare(data.class_groups[String(b.groupId)] ?? ""),
  );
  const cellOf = (row: Row, shiftId: number): Cell => cells.get(`${row.majorId}|${row.groupId ?? ""}|${shiftId}`) ?? NONE;

  return { rows, cellOf };
}

/** The rooms the server sent, for one campus and batch. */
export function serverRoomOf(data: ClassReport, campusId: number | null, batchId: number | null) {
  const rooms = new Map(data.rooms.map((r) => [slotKey(r), r.room]));
  return (row: Row, shiftId: number) => rooms.get(slotKey({ campus_id: campusId, batch_id: batchId, shift_id: shiftId, major_id: row.majorId, class_group_id: row.groupId })) || null;
}

/** Classes per shift: rows with the same room form one class; a row without a room is its own class. */
export function groupClasses(
  shifts: ClassReport["shifts"],
  rows: Row[],
  roomOf: (row: Row, shiftId: number) => string | null,
  cellOf: (row: Row, shiftId: number) => Cell,
) {
  const classes = new Map<number, ClassInfo[]>();
  const classOfRow = new Map<string, ClassInfo>();
  for (const s of shifts) {
    const byRoom = new Map<string, ClassInfo>();
    const list: ClassInfo[] = [];
    rows.forEach((row, i) => {
      const room = roomOf(row, s.id);
      const { active, female_active } = cellOf(row, s.id);
      if (room) {
        const k = room.toLowerCase();
        let info = byRoom.get(k);
        if (!info) {
          info = { room, rows: [], total: 0, female: 0, tint: null, contiguous: true };
          byRoom.set(k, info);
          list.push(info);
        }
        info.rows.push(i);
        info.total += active;
        info.female += female_active;
      } else {
        list.push({ room: null, rows: [i], total: active, female: female_active, tint: null, contiguous: true });
      }
    });
    let tintIndex = 0;
    for (const info of list) {
      info.contiguous = info.rows.every((r, j) => j === 0 || r === info.rows[j - 1] + 1);
      if (info.room) info.tint = CLASS_TINTS[tintIndex++ % CLASS_TINTS.length];
      for (const r of info.rows) classOfRow.set(`${r}|${s.id}`, info);
    }
    classes.set(s.id, list);
  }
  return { classes, classOfRow };
}
