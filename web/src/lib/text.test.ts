import assert from "node:assert/strict";
import { test } from "node:test";
import { span, unmarked, countLabel, dayOf, piecesOf, shown } from "./text.ts";

test("a line shows its pieces apart, with no dots, and never breaks inside a short one", () => {
  assert.equal(shown("Jun 3, 2021 · UW Health"), "Jun\u00a03,\u00a02021\u2003 UW\u00a0Health");
  assert.equal(shown("Reports Mention (3)"), "Reports Mention\u00a0(3)");
  assert.deepEqual(piecesOf("· One · Two (2) ·"), ["One", "Two\u00a0(2)"]);
  assert.equal(shown(undefined), "");
});
test("a date is as exact as it was known", () => {
  assert.deepEqual([dayOf({ when: "Spring 2019", date: "2019-03-01" }), dayOf({ date: "2021-06-03" }), dayOf({})], ["Spring 2019", "Jun 3, 2021", ""]);
  assert.deepEqual([countLabel(1, "record"), countLabel(1200, "record")], ["1 record", "1,200 records"]);
});
test("a range of days is said once", () => {
  assert.deepEqual([span("Dec 7, 2026", "Dec 18, 2026"), span("Nov 30, 2026", "Dec 2, 2026"), span("Dec 30, 2025", "Jan 2, 2026"), span("2019", "Jan 2, 2020")],
    ["Dec 7–18, 2026", "Nov 30 – Dec 2, 2026", "Dec 2025 – Jan 2026", "2019 – Jan 2, 2020"]);
});
test("a preview leaves out a note's own marks, and nothing else", () => {
  assert.equal(unmarked("## Plan\n**Rest** it. See [the site](https://example.com/a) for 2 * 3 * 4 and snake_case"), "Plan\nRest it. See the site for 2 * 3 * 4 and snake_case");
});
test("no page address has room for what someone types in a search box", async () => {
  const { readFileSync } = await import("node:fs"), read = (file: string) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
  for (const keys of read("router.tsx").matchAll(/words\(raw, \[([^\]]*)\]\)/g)) assert.doesNotMatch(keys[1]!, /search|text|query/);
  const kept = [...read("nav.ts").matchAll(/interface \w+Search[^}]*}/g)];
  assert.ok(kept.length >= 3);
  for (const [one] of kept) assert.doesNotMatch(one, /\b(?:search|text|query|words)\??:/);
});
