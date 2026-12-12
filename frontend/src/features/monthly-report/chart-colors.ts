import type { ChartColor } from "./api";

/** Defaults used where an admin has not picked a colour. */
export const SHIFT_DEFAULTS = ["#24438f", "#b5651d", "#3f7d3a", "#3b2a85", "#0e7490", "#9a3412"];
export const FACULTY_DEFAULTS = ["#c0392b", "#c9a227", "#2f5d1f", "#2b5ed7", "#7a2e52", "#0e7490", "#9a3412", "#4b5563"];
export const MAJOR_DEFAULT = "#4a1530";

export const colorKey = (type: ChartColor["subject_type"], id: number, shiftId: number | null = null) => `${type}|${id}|${shiftId ?? ""}`;

/**
 * Picks the colour of each bar. A major's bar in one shift's chart uses, in order: the colour set for
 * that major in that shift, the shift's colour, the default shift colour.
 */
export function makePalette(colors: Map<string, string>, shiftIds: number[], facultyIds: number[]) {
  const shift = (id: number) => colors.get(colorKey("shift", id)) ?? SHIFT_DEFAULTS[Math.max(0, shiftIds.indexOf(id)) % SHIFT_DEFAULTS.length];
  const faculty = (id: number | null) =>
    (id !== null && colors.get(colorKey("faculty", id))) || FACULTY_DEFAULTS[Math.max(0, facultyIds.indexOf(id ?? -1)) % FACULTY_DEFAULTS.length];
  const major = (id: number) => colors.get(colorKey("major", id)) ?? MAJOR_DEFAULT;
  const majorInShift = (majorId: number, shiftId: number) => colors.get(colorKey("major", majorId, shiftId)) ?? shift(shiftId);
  return { shift, faculty, major, majorInShift };
}

export type Palette = ReturnType<typeof makePalette>;

export function toColorMap(colors: ChartColor[]) {
  return new Map(colors.map((c) => [colorKey(c.subject_type, c.subject_id, c.shift_id), c.color]));
}

export function fromColorMap(map: Map<string, string>): ChartColor[] {
  return [...map.entries()].map(([key, color]) => {
    const [type, id, shift] = key.split("|");
    return { subject_type: type as ChartColor["subject_type"], subject_id: Number(id), shift_id: shift ? Number(shift) : null, color };
  });
}

/** A light tint of a colour, for table rows (works on any background). */
export const tint = (hex: string, alpha = "26") => `linear-gradient(${hex}${alpha}, ${hex}${alpha}), #ffffff`;
