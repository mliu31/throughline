import assert from "node:assert/strict";
import { test } from "node:test";
import { dayIn, eventName, inRows, legendOf, peopleOf, rows } from "./words.ts";
import type { HealthEvent } from "../../lib/types.ts";

const event = (kind: HealthEvent["kind"], title: string, people: string[] = []) => ({ kind, title, people, places: [] as string[] }) as unknown as HealthEvent;
test("a clinician reads the same on the chart and on the details, with no middle initial", () => {
  assert.equal(eventName(event("visit", "", ["Ana B Ruiz, MD"])), "Dr. Ana Ruiz");
  assert.deepEqual(peopleOf(event("visit", "", ["Ana B. Ruiz, MD", "Ana Ruiz, MD"])), ["Dr. Ana Ruiz"], "and only once");
  assert.deepEqual(peopleOf(event("treatment", "Exercises", ["Sam T. Lee"])), ["Sam Lee"]);
});
test("a single letter that is part of a title stays", () => {
  assert.equal(eventName(event("explanation", "Vitamin D Deficiency")), "Vitamin D Deficiency");
  assert.equal(eventName(event("treatment", "Hepatitis B Vaccine")), "Hepatitis B Vaccine");
});
test("a quote is cut to the rows there are, at a word or a line, and says that there is more", () => {
  assert.equal(inRows("Slept badly.", 3), "Slept badly.");
  assert.equal(inRows("One\nTwo\nThree", 3), "One\nTwo\nThree");
  assert.equal(inRows("One\nTwo,\nThree", 2), "One\nTwo…");
  const long = inRows("word ".repeat(80), 3);
  assert.ok(long.length <= 3 * 38 + 1 && long.endsWith("word…"));
  assert.equal(inRows("x".repeat(30) + " and more\nsecond\nthird", 2), "x".repeat(30) + " and more…", "a line that wraps counts for its rows");
  assert.equal(inRows("Is it better?\nSecond\nThird", 1), "Is it better?", "a whole sentence needs no dots");
});
test("a range over two years says both, and a date under its own year's heading says none", () => {
  const day = (start: string, shown: string, kind: HealthEvent["kind"] = "treatment", dated = "happened") => dayIn({ start, shown, kind, dated }).replace(/\u00a0/g, " ");
  assert.equal(day("2020-10-28", "Oct 28, 2020 to May 18, 2021"), "Oct 28, 2020 to May 18, 2021");
  assert.equal(day("2019-06-01", "Summer 2019 to Fall 2020"), "Summer 2019 to Fall 2020");
  assert.equal(day("2021-03-02", "Mar 2, 2021 to Mar 9, 2021"), "Mar 2 to 9");
  assert.equal(day("2021-03-02", "Mar 2, 2021 to Apr 9, 2021"), "Mar 2 to Apr 9");
  assert.equal(day("2021-03-02", "Mar 2, 2021", "scan", "written"), "By Mar 2");
});
test("notes have a row of their own, with the same name as in the legend", () => {
  assert.deepEqual(rows.filter(([, kinds]) => kinds.includes("note")), [["My Notes", ["note"]]]);
  assert.deepEqual(legendOf([event("visit", "A"), event("note", "B"), event("injury", "C")]), [["What Happened", "injury"], ["My Notes", "note"], ["Visits", "visit"]]);
});
test("a visit goes by its own name, and by who was seen only when it has none", () => {
  assert.equal(eventName(event("visit", "Neck Pain", ["Ana Ruiz, MD"])), "Neck Pain");
  assert.equal(eventName(event("visit", "", ["Ana Ruiz, MD"])), "Dr. Ana Ruiz");
});
