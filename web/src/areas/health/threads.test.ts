import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventProblem, Events, HealthEvent } from "../../lib/types.ts";
import { standingOf, type Loop } from "../overview/standing.ts";
import { careId } from "../specialty/care.ts";
import { agoOf, everyOf, monthAt, partOf, threadsOf, yearsOf, type Threads } from "./threads.ts";

// Made-up patients only.
const today = "2026-12-01";
type Given = Partial<HealthEvent> & { id: string; kind: HealthEvent["kind"]; start: string; about?: string; wrote?: string };
const event = ({ wrote = "", about: _about, ...e }: Given): HealthEvent => ({ title: "", end: e.start, precision: "day", shown: e.start, dated: "happened", people: [], places: [], records: [], evidence: [{ id: "x-" + e.id, record: "r-" + e.id, rule: "visit", quote: "", said: "", wrote }], ...e });
// `about` is the problem an event is charted under.
function threads(problems: EventProblem[], given: Given[], loops: Loop[] = []): Threads {
  const built: Events = { events: given.map(event), records: [], problems, links: [], asks: [], left: [], charts: Object.fromEntries(problems.map((p) => [p.id, { events: given.filter((e) => e.about === p.id).map((e) => e.id), suggested: [], asks: [], left: [] }])) };
  return threadsOf(built, [], problems.map((p) => standingOf(built, p.id, today)), loops, today);
}
const park = { people: ["Ada Park, MD"], places: ["Lakeside Clinic"] };
const now = { title: "Yoga", wrote: "2026-Pres" };

test("a problem someone looks after now is first, then the last twelve months, then the quiet ones, and a resolved one is last", () => {
  const { mine } = threads([{ id: "a", title: "Ankle Sprain" }, { id: "b", title: "Back Ache" }, { id: "c", title: "Cough" }, { id: "d", title: "Dry Eyes" }, { id: "e", title: "Ear Ringing", resolvedOn: "2026-11-01" }], [
    { id: "1", kind: "visit", start: "2019-01-01", about: "a", ...park }, { id: "2", kind: "visit", start: "2026-02-01", about: "b", ...park }, { id: "3", kind: "treatment", start: "2024-01-01", about: "c", ...now }, { id: "4", kind: "visit", start: "2026-09-01", about: "d", ...park }, { id: "5", kind: "treatment", start: "2026-10-01", about: "e", ...now }]);
  assert.deepEqual(mine.map((one) => [one.name, one.state]), [["Cough", "now"], ["Dry Eyes", "year"], ["Back Ache", "year"], ["Ankle Sprain", "quiet"], ["Ear Ringing", "year"]]);
  assert.deepEqual(mine.map((one) => one.resolved), ["", "", "", "", "2026-11-01"]);
});

test("a problem the records name is kept apart from the patient's own, and each is picked by its own id", () => {
  const all = threads([{ id: "a", title: "knee pain" }, { id: "f", title: "flat feet", found: true }], [{ id: "1", kind: "visit", start: "2024-01-01", about: "a" }, { id: "2", kind: "visit", start: "2024-02-01", about: "f" }]);
  assert.deepEqual([all.mine, all.found].map((list) => list.map((one) => [one.key, one.kind, one.name])), [[["a", "mine", "Knee Pain"]], [["f", "found", "Flat Feet"]]]);
});

test("a kind of care is every time it was seen, whatever it was for, under a key no problem can have", () => {
  const all = threads([{ id: "a", title: "Knee Pain" }], [{ id: "1", kind: "visit", start: "2024-01-01", about: "a", specialty: "Dental" }, { id: "2", kind: "visit", start: "2025-01-01", specialty: "Dental" }], [{ id: "l", problem: "a" } as Loop]);
  const [dental] = all.care;
  assert.deepEqual([dental!.key, dental!.id, dental!.name, dental!.events.map((e) => e.id)], ["care:" + careId("Dental"), careId("Dental"), "Dental", ["1", "2"]]);
  // What is still to do is on the problem, and a kind of care says none and is never over.
  assert.deepEqual([all.mine[0]!.next.length, dental!.next, dental!.resolved], [1, [], ""]);
  assert.deepEqual(everyOf(all).map((one) => one.kind), ["mine", "care"]);
});

test("what is on no line is counted: about none of the patient's problems, and of no kind of care with a name", () => {
  const all = threads([{ id: "a", title: "Knee Pain" }, { id: "f", title: "Flat Feet", found: true }], [{ id: "1", kind: "visit", start: "2024-01-01", about: "a" }, { id: "2", kind: "visit", start: "2024-02-01", specialty: "Dental" }, { id: "3", kind: "visit", start: "2024-03-01", about: "f" }, { id: "4", kind: "note", start: "2024-04-01" }, { id: "5", kind: "note", start: "2027-04-01" }]);
  assert.equal(all.loose, 2);
});

test("a line holds each day once, the first to the last, and nothing undated or still to come", () => {
  const { mine: [one], from } = threads([{ id: "a", title: "Knee Pain" }], [{ id: "2", kind: "visit", start: "2024-05-01", about: "a" }, { id: "1", kind: "injury", start: "2022-05-01", about: "a" }, { id: "3", kind: "note", start: "2024-05-01", about: "a" }, { id: "4", kind: "note", start: "", about: "a" }, { id: "5", kind: "visit", start: "2027-05-01", about: "a" }]);
  assert.deepEqual([one!.days, one!.first, one!.last, from], [["2022-05-01", "2024-05-01"], "2022-05-01", "2024-05-01", 2022]);
});

test("a problem with no events is quiet, with no days and no words for when", () => {
  const { mine: [one], from } = threads([{ id: "a", title: "Knee Pain" }], []);
  assert.deepEqual([one!.state, one!.days, one!.first, one!.last, agoOf(one!, today)], ["quiet", [], "", "", ""]);
  assert.equal(from, 2026);
});

test("how long ago a problem was last looked at counts from the last day of anything", () => {
  const ago = (given: Given[]) => agoOf(threads([{ id: "a", title: "Knee Pain" }], given.map((e) => ({ about: "a", ...e }))).mine[0]!, today), visit = (start: string): Given => ({ id: "v" + start, kind: "visit", start, ...park });
  assert.equal(ago([visit("2024-01-01"), visit("2026-11-24")]), "7 Days Ago");
  assert.equal(ago([{ id: "i", kind: "injury", title: "Fell", start: today }]), "Today");
});

test("a problem that is over is looked after by nobody now, whatever care was left open", () => {
  const { mine: [one] } = threads([{ id: "a", title: "Knee Pain", resolvedOn: "2026-08-15" }], [{ id: "3", kind: "treatment", start: "2026-03-01", about: "a", ...now }]);
  assert.equal(one!.state, "year");
});

test("every year is the same width on the line, and a day outside it stays on the line", () => {
  const span = { from: 2024, today: "2026-01-01" };
  assert.deepEqual(["2023-05-05", "2024-01-01", "2025-01-01", "2026-01-01", "2026-05-05"].map((day) => partOf(day, span)), [0, 0, 0.5, 1, 1]);
  // Records that all begin on New Year's Day of this year have no length to divide by.
  assert.equal(partOf("2026-01-01", { from: 2026, today: "2026-01-01" }), 0);
});

test("the first year always says its number, and a few between say theirs at even steps, never touching Today", () => {
  const said = (wide: number, from = 2017) => yearsOf(wide, { from, today }).filter((one) => one.said).map((one) => one.year);
  assert.equal(yearsOf(100, { from: 2017, today }).length, 10);
  // Counted from the first year, as far apart as their numbers need. The last that would touch "Today" is left out.
  assert.deepEqual(said(1000), [2017, 2019, 2021, 2023, 2025]);
  // Never more than seven, however much room there is, and this year is Today's.
  assert.deepEqual(said(2000, 2021), [2021, 2022, 2023, 2024, 2025]);
  assert.deepEqual(said(600), [2017, 2019, 2021, 2023, 2025]);
  assert.deepEqual(said(300), [2017, 2021]);
  assert.deepEqual(said(100), [2017]);
  assert.deepEqual(said(600, 1952), [1952, 1972, 1992, 2012]);
  // Every year is as wide as every other, and each number stands where its year begins.
  const parts = yearsOf(600, { from: 2017, today }).map((one) => one.part), steps = parts.slice(1).map((part, n) => +(part - parts[n]!).toFixed(6));
  assert.equal(new Set(steps).size, 1);
  assert.equal(parts[0], 0);
});

test("the years with no number are marked at even steps, every one of them or none", () => {
  const marks = (wide: number, from = 2017) => yearsOf(wide, { from, today }).filter((one) => one.mark).map((one) => one.year);
  assert.deepEqual(marks(600), [2018, 2020, 2022, 2024, 2026]);
  // Where a mark would touch the number before it, the marks are further apart, so counting them is never wrong.
  assert.deepEqual(marks(300), [2019, 2023, 2025]);
  // The year that would touch "Today" keeps its mark and loses its number.
  assert.deepEqual(marks(1000), [2018, 2020, 2022, 2024, 2026]);
  // Seventy-five narrow years are marked every five.
  assert.ok(marks(600, 1952).every((year) => (year - 1952) % 5 === 0));
});

test("a place on the line is named by its month", () => {
  const span = { from: 2017, today };
  assert.deepEqual([monthAt(0, span), monthAt(partOf("2021-03-20", span), span), monthAt(1, span), monthAt(1.2, span), monthAt(-1, span)], ["2017-01", "2021-03", "2026-12", "2026-12", "2017-01"]);
});
