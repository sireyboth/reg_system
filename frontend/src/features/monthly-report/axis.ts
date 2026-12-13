/**
 * Top of a chart axis with four equal, whole-number steps, so the gridlines at 0, ¼, ½, ¾ and the top
 * fall on round counts: 3 → 4, 5 → 8, 18 → 20, 23 → 24, 37 → 40, 148 → 160, 1069 → 1200.
 * (Rounding a top of 5 into quarters gave labels 0, 1, 3, 4, 5 with bars drawn between the wrong lines.)
 */
export function niceMax(max: number) {
  const raw = Math.max(1, max) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map((s) => s * pow).find((s) => s >= raw && Number.isInteger(s)) ?? Math.ceil(raw);
  return Math.max(1, step) * 4;
}
