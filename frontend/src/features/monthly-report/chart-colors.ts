import { createPersistedStore } from "@/lib/persisted-store";
import type { ChartColor, CountBand } from "./api";

/** Defaults used where an admin has not picked a colour. */
export const SHIFT_DEFAULTS = ["#24438f", "#b5651d", "#3f7d3a", "#3b2a85", "#0e7490", "#9a3412"];
export const FACULTY_DEFAULTS = ["#c0392b", "#c9a227", "#2f5d1f", "#2b5ed7", "#7a2e52", "#0e7490", "#9a3412", "#4b5563"];
// Mid-tone so the bars stay visible on both the light and the dark card.
export const MAJOR_DEFAULT = "#a8336a";

/** A faculty's colour where only its saved colour and place in the list are known (same result as makePalette). */
export const facultyColor = (faculty: { color: string | null; rank: number } | undefined) => faculty?.color ?? (faculty ? FACULTY_DEFAULTS[faculty.rank % FACULTY_DEFAULTS.length] : "#64748b");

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

/* Colour by student count ------------------------------------------------------------------------ */

/** Used until an admin saves their own ranges in Chart colours. */
export const DEFAULT_COUNT_BANDS: CountBand[] = [
  { min_students: 0, color: "#dc2626", label: "Too few: consider combining" },
  { min_students: 10, color: "#ea8a00", label: "Small class" },
  { min_students: 20, color: "#059669", label: "Good size" },
];

export const bandsOrDefault = (bands: CountBand[] | undefined) => (bands && bands.length > 0 ? sortBands(bands) : DEFAULT_COUNT_BANDS);

export const sortBands = (bands: CountBand[]) => [...bands].sort((a, b) => a.min_students - b.min_students);

/** The band a count falls in: the one with the highest minimum not above it (the lowest band if none). */
export function bandFor(bands: CountBand[], value: number): CountBand {
  let match = bands[0];
  for (const band of bands) if (value >= band.min_students) match = band;
  return match;
}

/** "0–9 students", "10–19 students", "20+ students". `bands` must be sorted. */
export function bandRange(bands: CountBand[], index: number) {
  const from = bands[index].min_students;
  const next = bands[index + 1]?.min_students;
  if (next === undefined) return `${from}+ students`;
  return next - 1 === from ? `${from} ${from === 1 ? "student" : "students"}` : `${from}–${next - 1} students`;
}

/** How the major charts colour their bars, remembered per browser. */
export type ChartColorMode = "group" | "count";
export const chartColorModeStore = createPersistedStore<ChartColorMode>("reg.chart-color-mode", "group", ["group", "count"]);
