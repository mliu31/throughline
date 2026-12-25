import assert from "node:assert/strict";
import { test } from "node:test";
import { backAt, backBy, endOf, monthOf, rangeOf, stripOf, windowOf, backOfYear, blocksOf, monthAt } from "./strip.ts";

// Made-up days only.
const today = "2026-12-22";

test("there is a strip only when something is before the last twelve months", () => {
  assert.equal(stripOf([], today, 800), null);
  assert.equal(stripOf(["2026-01-05", "2026-11-02"], today, 800), null);
  assert.ok(stripOf(["2025-12-31", "2026-11-02"], today, 800));
});
test("it runs from January of the first year to this month, every year the same width", () => {
  const strip = stripOf(["2023-06-16", "2026-11-02"], today, 800)!;
  assert.deepEqual([strip.months, strip.most], [48, 36]);
  assert.deepEqual(strip.years.map((y) => [y.year, y.at, y.wide]), [[2023, 0, .25], [2024, .25, .25], [2025, .5, .25], [2026, .75, .25]]);
  assert.ok(Math.abs(strip.ticks[0]! - (5 + 15 / 31) / 48) < 1e-9);
  assert.ok(strip.ticks.every((at) => at >= 0 && at < 1));
});
test("the window is the twelve months in view, and at the right end to begin with", () => {
  const strip = stripOf(["2023-06-16"], today, 800)!;
  assert.deepEqual(windowOf(strip, 0), { at: .75, wide: .25 });
  assert.deepEqual(windowOf(strip, 36), { at: 0, wide: .25 });
});
test("pressing the strip starts the window at the month pressed, and it never leaves the strip", () => {
  const strip = stripOf(["2023-06-16"], today, 800)!;
  assert.deepEqual([backAt(strip, 0), backAt(strip, .5), backAt(strip, .51), backAt(strip, .53), backAt(strip, 1)], [36, 12, 12, 11, 0]);
  assert.deepEqual([backBy(strip, 0, -.25), backBy(strip, 12, .125), backBy(strip, 0, .5), backBy(strip, 30, -1)], [12, 6, 0, 36]);
});
test("a year in part is as wide as its months, and the first year and a few after it at even steps say their number", () => {
  const strip = stripOf(["2024-03-01"], "2026-01-10", 300)!;
  assert.deepEqual([strip.months, strip.years.at(-1)!.wide, strip.years.at(-1)!.label, strip.years[0]!.label], [25, 1 / 25, false, true]);
  const long = stripOf(["1990-03-01"], today, 340)!;
  assert.deepEqual(long.years.filter((y) => y.label).map((y) => y.year), [1990, 2010]);
  // None stands where it would touch "Today".
  assert.deepEqual(stripOf(["2017-03-01"], today, 1000)!.years.filter((y) => y.label).map((y) => y.year).at(-1), 2025);
  assert.deepEqual([monthAt(long, 0), monthAt(long, 1), monthAt(long, .5).slice(0, 4)], ["1990-01", today.slice(0, 7), "2008"]);
});
test("the months in view are named, and end on the last day of their last month", () => {
  assert.deepEqual([monthOf(today, 0), monthOf(today, 11), monthOf(today, 12)], ["2026-12", "2026-01", "2025-12"]);
  assert.deepEqual([endOf(today, 0), endOf(today, 1), endOf(today, 10), endOf(today, 12)], [today, "2026-11-30", "2026-02-28", "2025-12-31"]);
  assert.deepEqual([rangeOf(today, 0), rangeOf(today, 9), rangeOf(today, 24)], ["2026", "Apr 2025 to Mar 2026", "2024"]);
});
test("days whose lines touch or overlap are drawn as one block, and the rest stand alone", () => {
  assert.deepEqual(blocksOf([40, 10, 12, 11, 20, 23]), [{ at: 10, wide: 4 }, { at: 20, wide: 2 }, { at: 23, wide: 2 }, { at: 40, wide: 2 }]);
  assert.deepEqual(blocksOf([5, 5]), [{ at: 5, wide: 2 }]);
});
test("pressing a year shows it from January to December, and this year is the newest twelve months", () => {
  const strip = stripOf(["2023-06-16"], today, 800)!;
  assert.deepEqual([2023, 2024, 2025, 2026].map((year) => backOfYear(strip, today, year)), [36, 24, 12, 0]);
  assert.deepEqual([rangeOf(today, backOfYear(strip, today, 2024)), rangeOf("2026-03-10", backOfYear(stripOf(["2023-06-16"], "2026-03-10", 800)!, "2026-03-10", 2025))], ["2024", "2025"]);
});
