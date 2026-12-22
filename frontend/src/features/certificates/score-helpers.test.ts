// Run with `npm test` (Node's built-in test runner, no extra library).
import assert from "node:assert/strict";
import { test } from "node:test";
import { gradePreview, parseCourseClipboard, type GradeBand } from "./score-helpers.ts";

// ---- parseCourseClipboard ---------------------------------------------------------------------------------

test("code and title separated by a tab", () => {
  assert.deepEqual(parseCourseClipboard("ENG102\tEnglish II"), { code: "ENG102", title: "English II" });
});

test("code and title separated by several spaces, with outer whitespace", () => {
  assert.deepEqual(parseCourseClipboard("  ENGL101   Academic   Writing \n"), { code: "ENGL101", title: "Academic Writing" });
});

test("longer codes and a trailing letter", () => {
  assert.deepEqual(parseCourseClipboard("CSOA101\tOffice Automation"), { code: "CSOA101", title: "Office Automation" });
  assert.deepEqual(parseCourseClipboard("MATH101A\tCalculus"), { code: "MATH101A", title: "Calculus" });
});

test("code only is not a match, so the normal paste happens", () => {
  assert.equal(parseCourseClipboard("ENG102"), null);
  assert.equal(parseCourseClipboard("ENG102\t"), null);
});

test("extra columns after the title are ignored", () => {
  assert.deepEqual(parseCourseClipboard("ENG102\tEnglish II\t3\tA"), { code: "ENG102", title: "English II" });
});

test("text that is not a code is not a match", () => {
  assert.equal(parseCourseClipboard("English II"), null);
  assert.equal(parseCourseClipboard("eng102 English II"), null);
  assert.equal(parseCourseClipboard("E102 English II"), null);
  assert.equal(parseCourseClipboard("ENG10 English II"), null);
  assert.equal(parseCourseClipboard(""), null);
});

test("several lines are not one course", () => {
  assert.equal(parseCourseClipboard("ENG102\tEnglish II\nENG103\tEnglish III"), null);
});

// ---- gradePreview -----------------------------------------------------------------------------------------

// The scale seeded by the grade_scale migration (the browser gets the real one from /certificate-records/grade-scale).
const SCALE: GradeBand[] = [
  { min_score: 96, letter: "A+", grade_point: 4 },
  { min_score: 90, letter: "A", grade_point: 3.75 },
  { min_score: 85, letter: "A-", grade_point: 3.5 },
  { min_score: 80, letter: "B+", grade_point: 3.25 },
  { min_score: 75, letter: "B", grade_point: 3 },
  { min_score: 70, letter: "B-", grade_point: 2.75 },
  { min_score: 65, letter: "C+", grade_point: 2.5 },
  { min_score: 60, letter: "C", grade_point: 2.25 },
  { min_score: 55, letter: "C-", grade_point: 2 },
  { min_score: 50, letter: "D", grade_point: 1.75 },
  { min_score: 0, letter: "F", grade_point: 0 },
];
const PASS = 50;

const grade = (text: string) => gradePreview(text, SCALE, PASS);
const letterOf = (text: string) => {
  const g = grade(text);
  return g.kind === "graded" ? g.letter : g.kind;
};

test("the acceptance examples", () => {
  assert.deepEqual(grade("82"), { kind: "graded", letter: "B+", gradePoint: 3.25, passing: true });
  assert.deepEqual(grade("92"), { kind: "graded", letter: "A", gradePoint: 3.75, passing: true });
});

test("every boundary: min_score gets the band, just below gets the band under it", () => {
  SCALE.forEach((band, i) => {
    const at = grade(String(band.min_score));
    assert.deepEqual(at, { kind: "graded", letter: band.letter, gradePoint: band.grade_point, passing: band.min_score >= PASS }, `at ${band.min_score}`);

    const below = SCALE[i + 1];
    if (below) {
      const justBelow = grade(String(band.min_score - 0.01));
      assert.equal(justBelow.kind === "graded" && justBelow.letter, below.letter, `just below ${band.min_score}`);
    }
  });
});

test("the extremes and the pass mark", () => {
  assert.equal(letterOf("100"), "A+");
  assert.equal(letterOf("0"), "F");
  const justFailing = grade("49.99");
  assert.equal(justFailing.kind === "graded" && justFailing.passing, false);
  const justPassing = grade("50");
  assert.equal(justPassing.kind === "graded" && justPassing.passing, true);
});

test("scores are rounded to 2 decimals like the backend", () => {
  assert.equal(letterOf("79.999"), "B+"); // rounds to 80.00
  assert.equal(letterOf("79.994"), "B"); // rounds to 79.99
});

test("half-typed decimals are valid", () => {
  assert.equal(letterOf("70."), "B-");
  assert.equal(letterOf(".5"), "F");
});

test("empty score", () => {
  assert.deepEqual(grade(""), { kind: "empty" });
  assert.deepEqual(grade("   "), { kind: "empty" });
});

test("invalid scores", () => {
  for (const text of ["abc", "-1", "100.01", "101", "1e1", "0x10", "8 2", "."]) {
    assert.deepEqual(grade(text), { kind: "invalid" }, text);
  }
});
