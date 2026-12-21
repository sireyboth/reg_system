import assert from "node:assert/strict";
import { test } from "node:test";
import { courseFill, createLatestGuard, dropdownKey, formatCredits, normalizeCode, normalizeTitle, savedTitleHint, shouldSearch } from "./course-helpers.ts";

test("code and title are normalized like the server", () => {
  assert.equal(normalizeCode(" eng 102 "), "ENG102");
  assert.equal(normalizeTitle("  English   II "), "English II");
});

test("suggestions start after 2 characters", () => {
  assert.equal(shouldSearch("code", "E"), false);
  assert.equal(shouldSearch("code", " e "), false);
  assert.equal(shouldSearch("code", "EN"), true);
  assert.equal(shouldSearch("title", "  En "), true);
});

test("Enter in an open list never submits the form", () => {
  const withRow = dropdownKey("Enter", { open: true, count: 3, active: 1 });
  assert.deepEqual(withRow, { action: "select", index: 1, preventDefault: true });

  // Nothing highlighted: still swallowed, nothing is selected.
  const noRow = dropdownKey("Enter", { open: true, count: 3, active: -1 });
  assert.equal(noRow.preventDefault, true);
  assert.equal(noRow.action, "none");

  // Closed list: Enter belongs to the form again.
  assert.equal(dropdownKey("Enter", { open: false, count: 3, active: 1 }).preventDefault, false);
});

test("arrow keys wrap and Escape closes", () => {
  assert.equal(dropdownKey("ArrowDown", { open: true, count: 3, active: 2 }).index, 0);
  assert.equal(dropdownKey("ArrowDown", { open: true, count: 3, active: -1 }).index, 0);
  assert.equal(dropdownKey("ArrowUp", { open: true, count: 3, active: 0 }).index, 2);
  assert.equal(dropdownKey("Escape", { open: true, count: 3, active: 1 }).action, "close");
  assert.equal(dropdownKey("a", { open: true, count: 3, active: 1 }).preventDefault, false);
});

test("an answer that arrives late is ignored", () => {
  const guard = createLatestGuard();
  const first = guard.begin();
  const second = guard.begin();
  assert.equal(guard.isCurrent(first), false);
  assert.equal(guard.isCurrent(second), true);
  guard.cancel();
  assert.equal(guard.isCurrent(second), false);
});

test("credits are shown as a bare number", () => {
  assert.equal(formatCredits("3.0"), "3");
  assert.equal(formatCredits(2.5), "2.5");
});

test("a picked course never overwrites credits typed by hand", () => {
  const course = { code: "ENG102", title: "English II", credits: "3.0" };
  assert.deepEqual(courseFill(course, { credits: "3", creditsTyped: false }, { title: true }), { code: "ENG102", title: "English II", credits: "3" });
  assert.deepEqual(courseFill(course, { credits: "4", creditsTyped: true }, { title: true }), { code: "ENG102", title: "English II" });
  assert.deepEqual(courseFill(course, { credits: "", creditsTyped: true }, { title: false }), { credits: "3" });
});

test("the Saved as hint appears only for a different title of the same code", () => {
  const saved = { code: "ENG102", title: "English 2" };
  assert.equal(savedTitleHint(saved, "eng 102", "English II"), "English 2");
  assert.equal(savedTitleHint(saved, "ENG102", " english  2 "), null);
  assert.equal(savedTitleHint(saved, "ENG103", "English II"), null);
  assert.equal(savedTitleHint(undefined, "ENG102", "English II"), null);
});
