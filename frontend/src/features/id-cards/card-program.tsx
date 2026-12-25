import type { CardDesign } from "./api";

/** Programs in the order of the tabs. `color` is the header colour of the printed card, the same in light and dark mode. */
export const PROGRAMS: { id: CardDesign; label: string; color: string }[] = [
  { id: "bachelor", label: "Bachelor", color: "#2b55a8" },
  { id: "master", label: "Master", color: "#15803d" },
  { id: "phd", label: "PhD", color: "#c9971c" },
];

/** "● Master": the program with the colour of its card. */
export function ProgramLabel({ program }: { program: CardDesign }) {
  const { label, color } = PROGRAMS.find((p) => p.id === program) ?? PROGRAMS[0];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="size-2 shrink-0 rounded-full ring-1 ring-white/40" style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  );
}
