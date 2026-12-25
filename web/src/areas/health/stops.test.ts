import assert from "node:assert/strict";
import { test } from "node:test";
import type { Events, HealthEvent } from "../../lib/types.ts";
import type { Row } from "../report/sheet.ts";
import { and, caredOf, cut, fits, fitted, fullName, holds, isTried, seenOf, stopAt, timesWords, triedOf, triedWhen, unbroken, wholeOf, type Parts, type Stop } from "./stops.ts";
import { threadsOf, type Thread } from "./threads.ts";
import { standingOf } from "../overview/standing.ts";
import { once } from "../map/words.ts";

// Made-up patients only.
const today = "2026-12-01";
type Given = Partial<HealthEvent> & { id: string; kind: HealthEvent["kind"]; start: string; said?: string; rule?: string; wrote?: string };
const event = ({ said = "", rule = "note-heading", wrote = "", ...e }: Given): HealthEvent => ({ title: "", end: e.start, precision: "day", shown: e.start, dated: "happened", people: [], places: [], records: ["r-" + e.id], evidence: [{ id: "x-" + e.id, record: "r-" + e.id, rule, quote: said, said, wrote }], ...e });
const park = { people: ["Ada Park, MD"], places: ["Lakeside Clinic"] };
// The patient's own words on something they still do.
const ownWords = { rule: "my-history", places: ["My Notes"], wrote: "2026-Pres" };
function problem(given: Given[], resolvedOn = "", day = today): Thread {
  const events = given.map(event), built: Events = { events, records: [], problems: [{ id: "knee", title: "Knee Pain", resolvedOn }], links: [], asks: [], left: [], charts: { knee: { events: events.map((e) => e.id), suggested: [], asks: [], left: [] } } };
  return threadsOf(built, [], [standingOf(built, "knee", day)], [], day).mine[0]!;
}
function care(name: string, given: Given[]): Thread {
  const events = given.map((e) => event({ specialty: name, ...e })), built: Events = { events, records: [], problems: [], links: [], asks: [], left: [], charts: {} };
  return threadsOf(built, [], [], [], today).care.find((one) => one.name === name)!;
}
const row = (id: string, start: string, name: string, words = "", by = ""): Row => ({ id, start, when: start, name, words, by, went: "", records: [], count: 1, rank: 0, need: 1 });
const newest = <T extends { start: string }>(list: T[]) => [...list].sort((a, b) => b.start.localeCompare(a.start));
const parts = (thread: Thread, more: Partial<Parts> = {}): Parts => ({ day: today, called: [], results: [], events: newest(thread.events.filter((e) => e.kind !== "explanation")), asking: [], asked: null, ...more });
const named = (stops: Stop[]) => stops.map((one) => one.what);

test("the Whole Story reads the oldest first", () => {
  const thread = problem([{ id: "fall", kind: "injury", title: "Fell Off a Ladder", start: "2023-02-01" }, { id: "old", kind: "visit", title: "First Look", start: "2023-02-10", ...park },
    { id: "gym", kind: "treatment", title: "Pool Class", start: "2024-05-01", places: ["Hilltop Gym"] }, { id: "new", kind: "visit", title: "Check Up", start: "2026-06-01", ...park }]);
  assert.deepEqual(wholeOf(thread, parts(thread)).map((one) => [one.key, one.what]), [["fall", "Fell Off a Ladder"], ["old", "Dr. Ada Park"], ["gym", "Pool Class"], ["new", "Dr. Ada Park"]]);
});

test("on a problem that is over nothing is still going on: care left open ends the day it was resolved", () => {
  const given: Given[] = [{ id: "yoga", kind: "treatment", title: "Yoga", start: "2026-01-10", ...ownWords, shown: "Jan 10, 2026", helped: "yes" }], thread = problem(given, "2026-08-15");
  const [told] = wholeOf(thread, parts(thread));
  assert.deepEqual([!!told!.on, told!.when], [false, "Jan 10, 2026 to Aug 15, 2026"]);
  // It leaves what is being tried now for what helped.
  const names = (one: Thread) => { const { trying, helped, not } = triedOf(one); return [trying, helped, not].map((list) => list.map((ep) => ep.id)); };
  assert.deepEqual([names(problem(given)), names(thread)], [[["yoga"], [], []], [[], ["yoga"], []]]);
  const ep = thread.s.episodes[0]!;
  assert.deepEqual([triedWhen(ep, thread.resolved), triedWhen(ep, "")], ["Jan 10 to Aug 15, 2026", "Since Jan 10, 2026"]);
});

test("what was tried is sorted by the patient's answer, newest first, and a visit nothing was done at is not something tried", () => {
  const thread = problem([{ id: "a", kind: "treatment", title: "Ice", start: "2021-01-01", helped: "yes" }, { id: "b", kind: "treatment", title: "Tape", start: "2022-01-01", helped: "little" }, { id: "c", kind: "treatment", title: "Brace", start: "2023-01-01", helped: "no" },
    { id: "d", kind: "treatment", title: "Heat", start: "2024-01-01" }, { id: "e", kind: "visit", title: "Check Up", start: "2025-01-01", helped: "yes", ...park }]);
  const { trying, helped, not } = triedOf(thread);
  assert.deepEqual([trying, helped, not].map((list) => list.map((ep) => ep.id)), [[], ["b", "a"], ["c"]]);
  assert.deepEqual(thread.s.episodes.filter(isTried).map((ep) => ep.id), ["d", "c", "b", "a"]);
});

test("the answer to whether care helped is kept on its last visit or treatment that has evidence, never on a scan", () => {
  const thread = problem([{ id: "v", kind: "visit", start: "2024-03-01", ...park }, { id: "t", kind: "treatment", title: "Pool Class", start: "2024-03-10", ...park }, { id: "bare", kind: "visit", start: "2024-03-15", ...park, evidence: [] }, { id: "s", kind: "scan", title: "MRI KNEE", start: "2024-03-20", places: park.places }]);
  const [ep] = thread.s.episodes;
  assert.deepEqual(ep!.events.map((e) => e.id), ["v", "t", "bare", "s"]);
  assert.equal(caredOf(ep!)!.id, "t");
  assert.equal(caredOf({ ...ep!, events: ep!.events.slice(2) }), undefined);
});

test("a diagnosis held over a span stands where it starts, and says where it was made", () => {
  const thread = problem([{ id: "d", kind: "explanation", title: "runner's knee", start: "2020-01-01", end: "2023-01-01" }, { id: "v", kind: "visit", start: "2021-06-01", ...park }]);
  const p = parts(thread, { called: [row("d", "2020-01-01", "Runner’s Knee", "", "Diagnosis listed at Lakeside Clinic")] });
  assert.deepEqual(wholeOf(thread, p).map((one) => [one.what, one.start, one.who]), [["Runner’s Knee", "2020-01-01", ["Lakeside Clinic"]], ["Dr. Ada Park", "2021-06-01", ["Lakeside Clinic"]]]);
  assert.deepEqual(named(wholeOf(thread, p)), ["Runner’s Knee", "Dr. Ada Park"]);
});

test("a finding is shown only whole: its first sentence when that fits, and else nothing", () => {
  assert.equal(fits("“No break is seen. The joint is smooth.”"), "No break is seen.");
  assert.equal(fits("“Nothing is torn.”"), "Nothing is torn.");
  assert.equal(fits("Nothing is torn. … It was mild."), "Nothing is torn.");
  assert.equal(fits("The knee " + "really ".repeat(40) + "hurts."), "");
  assert.equal(fits("Mild swelling near the"), "");
  assert.equal(fits(""), "");
});

test("long words stop at the end of a sentence when one ends in time, and else at the end of a word", () => {
  const whole = "The knee was sore after the long walk by the lake, and then it eased.";
  assert.equal(cut(whole), whole);
  assert.equal(cut(whole + " " + "Then more was said of it. ".repeat(6), 80), whole);
  assert.equal(cut("The knee was sore, and it stayed so.", 20), "The knee was sore…");
  // A sentence that ends right at the start would leave next to nothing.
  assert.equal(cut("It hurt. The knee was sore for days after that", 30), "It hurt. The knee was sore…");
});

test("lists and dates read plainly", () => {
  assert.deepEqual([and([]), and(["MRI Knee"]), and(["A", "B"]), and(["A", "B", "C"])], ["", "MRI Knee", "A and B", "A, B and C"]);
  assert.deepEqual([once("Apr 10, 2024 to Jul 17, 2024"), once("Dec 1, 2023 to Jan 5, 2024"), once("Summer 2020")], ["Apr 10 to Jul 17, 2024", "Dec 1, 2023 to Jan 5, 2024", "Summer 2020"]);
});

test("a finding stands only under its own scan", () => {
  const given: Given[] = [{ id: "mri", kind: "scan", title: "Knee MRI", start: "2015-03-01", places: ["Lakeside Clinic"] }, { id: "xray", kind: "scan", title: "Knee X-Ray", start: "2025-03-01", places: ["Lakeside Clinic"] }, { id: "v", kind: "visit", title: "Check Up", start: "2026-06-01", ...park }];
  const thread = problem(given), p = parts(thread, { results: [row("mri", "2015-03-01", "Knee MRI", "The cartilage is torn.")] }), words = (stops: Stop[]) => Object.fromEntries(stops.filter((one) => one.kind === "scan").map((one) => [one.what, one.words]));
  assert.deepEqual(words(wholeOf(thread, p)), { "Knee MRI": "The cartilage is torn.", "Knee X-Ray": "" });
});

test("scans read together with one finding are one stop, and with a finding each are a stop each", () => {
  const given: Given[] = [{ id: "knee", kind: "scan", title: "Knee MRI", start: "2024-03-01", places: ["Lakeside Clinic"] }, { id: "hip", kind: "scan", title: "Hip X-Ray", start: "2024-03-01", places: ["Lakeside Clinic"] }], thread = problem(given);
  const told = (results: Row[]) => wholeOf(thread, parts(thread, { results })).map((one) => [one.what, one.words]);
  assert.deepEqual(told([row("knee", "2024-03-01", "Knee MRI", "Both are normal.")]), [["Knee MRI and Hip X-Ray", "Both are normal."]]);
  assert.deepEqual(told([row("hip", "2024-03-01", "Hip X-Ray", "The hip is normal."), row("knee", "2024-03-01", "Knee MRI", "The cartilage is torn.")]), [["Knee MRI", "The cartilage is torn."], ["Hip X-Ray", "The hip is normal."]]);
});

test("a scan made during a stretch of care is still a stop of the Whole Story, with what it found", () => {
  const thread = problem([{ id: "v1", kind: "visit", title: "Check Up", start: "2026-01-01", ...park }, { id: "mri", kind: "scan", title: "Knee MRI", start: "2026-01-10", ...park }, { id: "v2", kind: "visit", title: "Check Up", start: "2026-01-20", ...park }]);
  const scans = wholeOf(thread, parts(thread, { results: [row("mri", "2026-01-10", "Knee MRI", "The cartilage is torn.")] })).filter((one) => one.kind === "scan");
  assert.deepEqual(scans.map((one) => [one.what, one.words]), [["Knee MRI", "The cartilage is torn."]]);
});

test("care that began after the day a problem was resolved is told by the day it began, never backwards", () => {
  const thread = problem([{ id: "yoga", kind: "treatment", title: "Yoga", start: "2026-09-01", shown: "Sep 1, 2026", ...ownWords }], "2026-08-15"), [told] = wholeOf(thread, parts(thread));
  assert.deepEqual([told!.when, triedWhen(thread.s.episodes[0]!, thread.resolved)], ["Sep 1, 2026", "Sep 1, 2026"]);
});

test("in a kind of care every diagnosis of a day is said", () => {
  const thread = care("Orthopedics", [{ id: "v", kind: "visit", title: "Office Visit", start: "2025-04-01", ...park }, { id: "d1", kind: "explanation", title: "Runner’s Knee", start: "2025-04-01", ...park }, { id: "d2", kind: "explanation", title: "Flat Feet", start: "2025-04-01", ...park }]);
  assert.deepEqual(wholeOf(thread, parts(thread)).filter((one) => one.kind === "explanation").map((one) => one.what).sort(), ["Flat Feet", "Runner’s Knee"]);
});

test("“Dr.” ends no sentence, and a sentence that ends right at the limit is kept whole", () => {
  assert.equal(fits("Read by Dr. Ada Park. No fracture."), "Read by Dr. Ada Park.");
  const long = "The knee was looked at by Dr. Ada Park at the clinic by the lake on a cold day in the spring. " + "More was said after that about many other things that do not fit here at all. ".repeat(3);
  assert.equal(cut(long, 40), "The knee was looked at by Dr. Ada Park…");
  const exact = "A".repeat(99) + ". More words follow here.";
  assert.equal(cut(exact, 100), "A".repeat(99) + ".");
});

test("something that happened is found on its own stop of its problem's Whole Story, by its own id or its visit's", () => {
  const thread = problem([{ id: "v1", kind: "visit", start: "2024-01-01", visits: ["visit-9"], ...park }, { id: "v2", kind: "visit", start: "2024-02-01", ...park }, { id: "s1", kind: "scan", title: "Knee X-Ray", start: "2025-05-05", ...park }]);
  const stops = wholeOf(thread, parts(thread));
  assert.deepEqual([holds(thread, "visit-9"), holds(thread, "s1"), holds(thread, "elsewhere")], [true, true, false]);
  // A visit inside a stretch of care is on that stretch's stop, and a scan is on its own.
  assert.ok(stopAt(stops, "visit-9")?.ep?.events.some((e) => e.id === "v1"));
  assert.equal(stopAt(stops, "v2")?.ep?.id, stopAt(stops, "visit-9")?.ep?.id);
  assert.equal(stopAt(stops, "s1")?.what, "Knee X-Ray");
  assert.equal(stopAt(stops, "elsewhere"), undefined);
});

test("a thread with no events has no stops and nothing tried", () => {
  const thread = problem([]);
  assert.deepEqual([wholeOf(thread, parts(thread)), triedOf(thread)], [[], { trying: [], helped: [], not: [] }]);
});

test("something with no name of its own is still a stop, called by its kind", () => {
  const thread = problem([{ id: "n", kind: "note", title: "", start: "2026-02-01" }]);
  assert.deepEqual(wholeOf(thread, parts(thread)).map((one) => [one.key, one.what]), [["n", "My Note"]]);
});

test("who was seen is each person once, the one seen last first, with where, on how many days, and the event that was", () => {
  const e = (id: string, start: string, people: string[], places: string[], rest: Partial<HealthEvent> = {}): HealthEvent => ({ id, kind: "visit", title: "", start, end: start, precision: "day", shown: start, dated: "happened", people, places, evidence: [], records: [], ...rest });
  const seen = seenOf([e("a", "2024-03-02", ["Sam Lee, MD"], ["Lakeside Clinic"]), e("b", "2026-03-02", ["Sam Lee, MD"], ["Harbor Clinic"]), e("b2", "2026-03-02", ["Sam Lee, MD"], []), e("c", "2025", ["Jo Park, PT"], ["Harbor Therapy"], { precision: "year", shown: "2025" }), e("d", "2023-01-05", [], ["Lakeside Clinic"])]);
  assert.deepEqual(seen.map((one) => [one.name, one.place, one.times, one.when, one.at]), [["Dr. Sam Lee", "Harbor Clinic", 2, "Mar 2026", "b2"], ["Jo Park, PT", "Harbor Therapy", 1, "2025", "c"]]);
  assert.deepEqual(seen.map(timesWords), ["2 Times, Last Mar 2026", "2025"]);
  assert.deepEqual(seenOf([]), []);
});

test("a diagnosis whose name was cut for a card is said in full on a line of stops, when its record says it in one line", () => {
  const said = (title: string, ...quotes: string[]) => ({ title, evidence: quotes.map((quote, i) => ({ id: "x" + i, record: "r", rule: "found-at-visit", quote, said: "", wrote: "" })) });
  assert.equal(fullName(said("sprain of the left ankle due to…", "Sprain of the left ankle due to a fall on the stairs.")), "Sprain of the left ankle due to a fall on the stairs");
  assert.equal(fullName(said("sprain of the left ankle", "Sprain of the left ankle")), "", "a whole name is left as it is");
  assert.equal(fullName(said("sprain of the left ankle due to…", "Seen today for something else")), "", "only the words it was cut from");
  assert.equal(fullName(said("sprain of the left ankle due to…", "Sprain of the left ankle due to " + "a fall ".repeat(30))), "", "a long one is read where the stop opens");
});
test("a date stays on one line: a range breaks after to, and since before its date", () => {
  assert.equal(unbroken("Mar 3 to Apr 12, 2024"), "Mar\u00a03 to Apr\u00a012,\u00a02024");
  assert.equal(unbroken("Since Sep 22, 2024"), "Since Sep\u00a022,\u00a02024");
  assert.equal(unbroken("Mar 2026"), "Mar\u00a02026");
  assert.equal(unbroken("2025"), "2025");
});

test("a height holds as many stops as it can, and what room is left gives words back from the top", () => {
  assert.deepEqual(fitted([100, 100, 100], [0, 0, 0], 10, 250), { fits: 2, bare: [], height: 210 });
  assert.deepEqual(fitted([200, 150, 60], [140, 90, 0], 10, 200), { fits: 3, bare: [0, 1], height: 200 }, "three fit without words, where one long quote would have left room for one");
  assert.deepEqual(fitted([100, 150, 60], [40, 90, 0], 10, 240), { fits: 3, bare: [1], height: 240 }, "the first gets its words back, and the second has no room for its own");
  assert.deepEqual(fitted([150, 100, 60], [90, 40, 0], 10, 250), { fits: 3, bare: [0], height: 240 }, "words that do not fit are passed over for ones that do");
  assert.deepEqual(fitted([100, 150, 60], [40, 90, 0], 10, 400), { fits: 3, bare: [], height: 330 });
  assert.deepEqual(fitted([300], [100], 10, 150), { fits: 1, bare: [0], height: 200 }, "one always shows");
  assert.deepEqual(fitted([], [], 10, 150), { fits: 0, bare: [], height: 0 });
});
