/** shadcn/ui's conventional path for the class helper. The implementation lives in ./cn. */
export { cn } from "./cn";

/** "2026-12-19" (a local day) → the ISO instant it starts at; `next` gives the start of the day after. */
export function dayStart(day: string, next = false): string {
  const date = new Date(`${day}T00:00:00`);
  if (next) date.setDate(date.getDate() + 1);
  return date.toISOString();
}
