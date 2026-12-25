import assert from "node:assert/strict";
import test from "node:test";
import type { Events, HealthEvent, RecordNode } from "../../lib/types.ts";
import { careId, careName, chartedAs, offered, sortedBy } from "./care.ts";

let n = 0;
const event = (kind: HealthEvent["kind"], start: string, rest: Partial<HealthEvent> = {}): HealthEvent => { const id = "e" + ++n;
  return { id, kind, title: "", start, end: start, precision: "day", shown: start, dated: "happened", people: [], places: [], evidence: [{ id: "c-" + id, record: "r", rule: "visit", quote: "", said: "", wrote: "" }], records: [], ...rest } as HealthEvent; };
const names = (list: { name: string; events: HealthEvent[] }[]) => list.map((one) => one.name + " " + one.events.length);

test("care is grouped by its kind, worked out from what the visit, the clinician's letters and the place say", () => {
  const visit = { id: "v1", kind: "visit", specialty: "Orthopaedic Surgery" } as RecordNode;
  const ortho = event("visit", "2024-03-01", { visits: ["v1"], people: ["Dr. Ada Park"] }), again = event("visit", "2024-05-01", { people: ["Dr. Ada Park"] });
  const xray = event("scan", "2024-03-02", { title: "X-Ray Knee", places: ["North Hospital"], from: [ortho.id] }), mri = event("scan", "2022-01-05", { title: "MRI Knee", places: ["The Imaging Center"] });
  const teeth = event("visit", "2026-06-01", { people: ["Sam Lee, DDS"], places: ["Lee Family Practice"] }), pt = event("treatment", "2025-02-01", { title: "Physical Therapy", places: ["My Notes"] });
  const thought = event("explanation", "2025-02-02", { title: "Heart-Shaped Bruise", places: ["Northside Physical Therapy"] }), fall = event("injury", "2024-02-28", { title: "Fall" }), mine = event("note", "2024-03-03", { title: "Dental Thoughts" });
  const who = event("visit", "2023-07-07", { people: ["Jo Reyes, PA"], places: ["North Hospital"] }), pill = event("treatment", "2023-07-08", { title: "Naproxen 500 mg", people: ["Jo Reyes, PA"] }), lone = event("visit", "2021-01-01", { title: "Clinic Visit", places: ["My Notes"] });
  const { groups, open, mine: tagged } = sortedBy([ortho, again, xray, mri, teeth, pt, thought, fall, mine, who, pill, lone], [visit]);
  // The latest first. A scan goes with the care that asked for it, and one nobody asked for is Radiology. An injury and the patient's own note are no specialty's.
  assert.deepEqual(names(groups), ["Dental 1", "Physical Therapy 2", "Orthopedics 3", "Radiology 1"]);
  assert.deepEqual(groups[2]!.events.map((e) => e.id), [ortho.id, again.id, xray.id]);
  assert.deepEqual([groups[2]!.first, groups[2]!.last], ["2024-03-01", "2024-05-01"]);
  // What names no kind of care waits to be named: once for each person, and once for a thing that names nobody.
  assert.deepEqual(open.map((row) => [row.name, row.events.length, row.places, row.what]), [["Jo Reyes, PA", 2, ["North Hospital"], ["Naproxen 500 mg"]], ["Clinic Visit", 1, [], []]]);
  assert.equal(open[0]!.evidence, "c-" + who.id);
  assert.deepEqual(tagged, []);
});

test("what the patient says of one visit holds for everyone seen at it, and can be taken back from where it was said", () => {
  const first = event("visit", "2024-01-01", { people: ["Kai Moss, PhD", "Lee Stone, MD"], specialty: "neuropsychology" }), next = event("visit", "2025-01-01", { people: ["Kai Moss, PhD"] });
  const pill = event("treatment", "2025-01-02", { title: "Sertraline 100 mg", people: ["Lee Stone, MD"] }), other = event("visit", "2025-03-03", { people: ["Sam Lee, DDS"], specialty: "Dental" });
  const { groups, open, mine } = sortedBy([first, next, pill, other], []);
  assert.deepEqual(names(groups), ["Dental 1", "Neuropsychology 3"]);
  assert.deepEqual(open, []);
  assert.deepEqual(mine.map((row) => [row.name, row.specialty, row.evidence, row.events.length]), [["Dr. Kai Moss", "Neuropsychology", "c-" + first.id, 2], ["Dr. Sam Lee", "Dental", "c-" + other.id, 1]]);
});

test("where nobody is named the place is the row, and what is said of it holds for the rest that names nobody there", () => {
  const found = event("explanation", "2020-05-05", { title: "Short Leg", places: ["Hill Clinic"] }), shot = event("treatment", "2021-06-06", { title: "Injection", places: ["Hill Clinic"] });
  const named = event("visit", "2022-07-07", { people: ["Jo Reyes, PA"], places: ["Hill Clinic"] });
  const before = sortedBy([found, shot, named], []);
  assert.deepEqual(before.open.map((row) => [row.name, row.what, row.events.length]), [["Jo Reyes, PA", [], 1], ["Hill Clinic", ["Short Leg", "Injection"], 2]]);
  const after = sortedBy([{ ...found, specialty: "Orthopedics" }, shot, named], []);
  assert.deepEqual(names(after.groups), ["Orthopedics 2"]);
  assert.deepEqual(after.open.map((row) => row.name), ["Jo Reyes, PA"]);
  assert.deepEqual(after.mine.map((row) => [row.name, row.specialty, row.evidence, row.events.length]), [["Hill Clinic", "Orthopedics", "c-" + found.id, 2]]);
});

test("a practice named for its one clinician is not written under that clinician again", () => {
  const { open } = sortedBy([event("visit", "2023-03-03", { people: ["Kai Moss, MD"], places: ["Kai Moss, MD", "Hill Clinic"] })], []);
  assert.deepEqual(open.map((row) => [row.name, row.places]), [["Dr. Kai Moss", ["Hill Clinic"]]]);
});

test("a kind of care has one name and an id that holds none of its words", () => {
  assert.equal(careName(" dental "), "Dental");
  assert.equal(careName("hand clinic"), "Hand Clinic");
  assert.match(careId("Hand Clinic"), /^c[0-9a-z]+$/);
  assert.equal(careId("Dental"), careId("dental"));
  assert.notEqual(careId("Dental"), careId("Eye Care"));
});

test("the picker offers what is in the records first, and a new one only when nothing matches", () => {
  const group = { id: "c1", name: "Hand Clinic", events: [], first: "", last: "" };
  assert.deepEqual(offered([group], "").slice(0, 2).map((one) => one.name), ["Hand Clinic", "Physical Therapy"]);
  assert.deepEqual(offered([group], "eye"), [{ name: "Eye Care", add: false }]);
  assert.deepEqual(offered([group], "sleep medicine"), [{ name: "Sleep Medicine", add: true }]);
});

test("one kind of care is charted as a problem is", () => {
  const a = event("visit", "2024-01-01"), built = { records: [], events: [a], problems: [{ id: "p1", title: "Knee" }], links: [], asks: [], left: [], charts: { p1: { events: [], suggested: [], asks: [], left: [] } } } as Events;
  const as = chartedAs(built, { id: "c9", name: "Dental", events: [a], first: "2024-01-01", last: "2024-01-01" });
  assert.deepEqual(as.charts.c9!.events, [a.id]);
  assert.deepEqual(as.problems.map((p) => p.title), ["Knee", "Dental"]);
  assert.deepEqual(Object.keys(built.charts), ["p1"]);
});
