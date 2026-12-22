// Two small pure helpers for the score form. No React, no imports, so `npm test` can run them with plain Node.

// ---- (A) Smart paste: "CODE<tab>Course title" copied from the school system -------------------------------

// 2-5 capital letters + 3 digits + an optional letter (ENG102, ENGL101, CSOA101A), then a tab or spaces, then the title.
// "." does not match a line break, so a multi-line paste is never taken as one course.
const CODE_AND_TITLE = /^([A-Z]{2,5}\d{3}[A-Z]?)\s+(.+)$/;

/**
 * Splits copied text into a course code and title. Returns null when the text is not "code + title"
 * (for example just "ENG102"), so the caller lets the normal paste happen.
 * Extra columns after a second tab (credits, grade...) are dropped.
 */
export function parseCourseClipboard(text: string): { code: string; title: string } | null {
  const match = CODE_AND_TITLE.exec(text.trim());
  if (!match) return null;

  const [, code, rest] = match;
  const firstColumn = rest.split("\t")[0];
  const title = firstColumn.replace(/\s+/g, " ").trim();
  return title ? { code, title } : null;
}

// ---- (B) Live letter grade and grade point -----------------------------------------------------------------

/** One row of the backend grade_scale table: scores from min_score up (to the next row) get this letter. */
export type GradeBand = { min_score: number; letter: string; grade_point: number };

export type GradePreview =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "graded"; letter: string; gradePoint: number; passing: boolean };

// A plain decimal only ("82", "82.5", "70.", ".5"): Number() would also accept "1e1", "0x10" or " ".
const PLAIN_DECIMAL = /^(\d+\.?\d*|\.\d+)$/;

/**
 * Same rule as GradingService::gradeFor: the score is rounded to 2 decimals, then takes the band with the
 * highest min_score <= score (so 80 is B+, and 79.99 is B). Passing is the backend pass mark, score >= passScore.
 */
export function gradePreview(scoreText: string, scale: GradeBand[], passScore: number): GradePreview {
  const text = scoreText.trim();
  if (text === "") return { kind: "empty" };
  if (!PLAIN_DECIMAL.test(text)) return { kind: "invalid" };

  const score = Math.round(Number(text) * 100) / 100;
  if (score < 0 || score > 100) return { kind: "invalid" };

  const highestFirst = [...scale].sort((a, b) => b.min_score - a.min_score);
  const band = highestFirst.find((b) => score >= b.min_score);
  if (!band) return { kind: "invalid" };

  return { kind: "graded", letter: band.letter, gradePoint: band.grade_point, passing: score >= passScore };
}
