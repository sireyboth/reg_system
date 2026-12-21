// Pure helpers of the course autocomplete on the score form. No React, no imports, so `npm test` runs them with plain Node.

export const MIN_QUERY_LENGTH = 2;
export const SEARCH_DEBOUNCE_MS = 250;

/** The same rules as App\Models\Course on the server: " eng 102 " -> "ENG102". */
export const normalizeCode = (code: string) => code.replace(/\s+/g, "").toUpperCase();

/** Trimmed, runs of spaces collapsed. */
export const normalizeTitle = (title: string) => title.trim().replace(/\s+/g, " ");

/** Titles that differ only by case or extra spaces are the same title. */
export const sameTitle = (a: string, b: string) => normalizeTitle(a).toLowerCase() === normalizeTitle(b).toLowerCase();

/** The Code box is searched by its normalized text, the title box by its trimmed text. */
export function searchQuery(field: "code" | "title", value: string): string {
  return field === "code" ? normalizeCode(value) : normalizeTitle(value);
}

/** Suggestions start after 2 characters. */
export const shouldSearch = (field: "code" | "title", value: string) => searchQuery(field, value).length >= MIN_QUERY_LENGTH;

/** "3.0" -> "3", 2.5 -> "2.5": credits are shown as a bare number. */
export function formatCredits(credits: string | number): string {
  const n = Number(credits);
  return Number.isFinite(n) ? String(n) : String(credits);
}

// ---- keyboard -------------------------------------------------------------------------------------------

export type DropdownState = { open: boolean; count: number; active: number };
export type DropdownKey = { action: "none" | "move" | "select" | "close"; index: number; preventDefault: boolean };

/**
 * What a key does in the suggestion list. While the list is open, Enter is always swallowed (preventDefault) so it
 * can never submit the form: it selects the highlighted row, or does nothing when no row is highlighted.
 * With the list closed, every key is left to the browser.
 */
export function dropdownKey(key: string, { open, count, active }: DropdownState): DropdownKey {
  const none: DropdownKey = { action: "none", index: active, preventDefault: false };
  if (!open) return none;
  switch (key) {
    case "ArrowDown":
      return { action: "move", index: count === 0 ? -1 : (active + 1) % count, preventDefault: true };
    case "ArrowUp":
      return { action: "move", index: count === 0 ? -1 : active <= 0 ? count - 1 : active - 1, preventDefault: true };
    case "Enter":
      return active >= 0 && active < count ? { action: "select", index: active, preventDefault: true } : { action: "none", index: active, preventDefault: true };
    case "Escape":
      return { action: "close", index: -1, preventDefault: true };
    default:
      return none;
  }
}

// ---- out-of-order answers -------------------------------------------------------------------------------

/** begin() numbers each request; isCurrent(n) is false once a newer request started, so a late answer is ignored. */
export function createLatestGuard() {
  let latest = 0;
  return { begin: () => ++latest, isCurrent: (id: number) => id === latest, cancel: () => void ++latest };
}

// ---- what a chosen course fills -------------------------------------------------------------------------

export type CourseLike = { code: string; title: string; credits: string | number };

/**
 * Fields of the row that a saved course fills. Credits typed by hand are never overwritten; the default credits
 * the row started with are not "typed", so they are replaced.
 */
export function courseFill(course: CourseLike, row: { credits: string; creditsTyped: boolean }, opts: { title: boolean }): { code?: string; title?: string; credits?: string } {
  const fill: { code?: string; title?: string; credits?: string } = {};
  if (opts.title) {
    fill.code = course.code;
    fill.title = course.title;
  }
  if (!row.creditsTyped || row.credits.trim() === "") fill.credits = formatCredits(course.credits);
  return fill;
}

/** The "Saved as: ..." hint: shown only when the saved course of this code has a different title than the field. */
export function savedTitleHint(saved: { code: string; title: string } | undefined, code: string, title: string): string | null {
  if (!saved || normalizeCode(code) !== saved.code || title.trim() === "") return null;
  return sameTitle(saved.title, title) ? null : saved.title;
}
