import assert from "node:assert/strict";
import { test } from "node:test";
import { cardLine } from "./card.ts";
import { apiName, searchLabel } from "./labels.ts";
import { landing, oldestRefresh, recordSystems, rowColors, spotOf, type CallRow, type System } from "./received.ts";
import type { RecordNode, State } from "../../lib/types.ts";

const record = (id: string, more: Partial<RecordNode> = {}): RecordNode => ({ id, kind: "test", title: "Iron", text: "Iron", date: "2021-03-04", author: "", source: "north", searches: ["Observation · laboratory"], resourceType: "Observation", ...more });
const state = (nodes: RecordNode[], more: object = {}) => ({ patient: "Ada Sample", demo: false, nodes, edges: [], sources: { north: { name: "north clinic", vendor: "Epic", platform: "epic", lastSync: "2024-05-06T12:00:00Z", coverage: { "Observation · laboratory": "1 retrieved" } } }, refreshedAt: { north: "2024-05-06T12:00:00Z" }, ...more }) as unknown as State;
const rowsOf = (systems: System[]) => systems.flatMap(({ groups }) => groups.flatMap(({ rows }) => rows));
const many = (n: number) => Array.from({ length: n }, (_, i) => record("r" + i));

test("every row has its own color, however many there are", () => {
  for (let total = 1; total < 90; total++) {
    const next = rowColors(total), seen = Array.from({ length: total }, next);
    assert.equal(new Set(seen.map(({ hue }) => hue)).size, total);
  }
  const next = rowColors(4);
  assert.deepEqual([next(), next(), next(), next()].map(({ depth, hue }) => [depth, hue]), [[0, "0.0"], [1, "270.0"], [2, "180.0"], [1, "90.0"]]);
});
test("a search reads in plain words, with the API that answered it", () => {
  assert.equal(searchLabel("Observation · laboratory"), "Lab Values");
  assert.equal(searchLabel("Condition · something-new"), "Conditions");
  assert.equal(apiName("epic", { name: "Observation · laboratory", type: "Observation" }), "Observation.Search (Labs)");
  assert.equal(apiName("athena", { name: "Observation · laboratory", type: "Observation" }), "Observation.Search (Laboratory)");
  assert.equal(apiName("epic", { name: "Referenced visits", type: "Encounter" }), "Encounter.Read");
});
test("a long list shows eight and keeps the rest, but never hides a single one", () => {
  const row = (n: number) => rowsOf(recordSystems(state(many(n)), "2024-06-01"))[0] as CallRow;
  assert.deepEqual([row(9).first.length, row(9).rest.length], [9, 0]);
  assert.deepEqual([row(10).first.length, row(10).rest.length, row(10).total, row(10).title], [8, 2, 10, "Lab Values\u00a0(10)"]);
});
test("a partial record comes first, so its gap is never folded away", () => {
  const gap = record("gap", { date: "2001-01-01", attachments: [{ title: "Letter", contentType: "application/pdf", available: false, reason: "HTTP 404" }] });
  const row = rowsOf(recordSystems(state([...many(12), gap]), "2024-06-01"))[0] as CallRow;
  assert.equal(row.first[0]!.id, "gap");
  assert.equal(row.line(gap), "Letter not received. The portal couldn’t find it.");
});
test("a refused search says why, and what a hospital keeps from patients is said once", () => {
  const source = (granted: string[], reason: string) => ({ sources: { north: { name: "North", vendor: "Epic", platform: "epic", lastSync: "2024-05-06", granted, coverage: { Goal: "0 retrieved · incomplete (403)" }, refusals: reason ? { Goal: reason } : {} } } });
  const only = (db: State) => rowsOf(recordSystems(db, "2024-06-01"))[0]!;
  const refused = only(state([], source(["Encounter"], ""))) as CallRow;
  assert.deepEqual([refused.note, refused.tag, refused.refused], ["Epic didn’t give Throughline access to Goal records when you signed in.", { state: "missing", label: "Not received" }, true]);
  assert.match((only(state([], source(["Goal"], "No"))) as CallRow).note, /but refused this search\. Epic’s answer: “No”$/);
  const kept = only(state([], source([], "Denied (code 4118)")));
  assert.ok("kept" in kept);
  assert.deepEqual([kept.title, kept.why, kept.kept], ["Refused by Epic\u00a0(1)", "Epic doesn’t release these to patients online.", [{ title: "Goals", detail: "All of it" }]]);
});
test("a health system says its dates, and what was added by hand comes last", () => {
  const systems = recordSystems(state([record("a", { date: "2019-01-02" }), record("b"), record("c", { source: "paper", kind: "scan" })]), "2024-06-01");
  assert.deepEqual(systems.map(({ key, title, about }) => [key, title, about]), [["north", "North Clinic", ["January 2019 – March 2021"]], ["files", "Imported Files", ["Open a file to choose where it is filed"]]]);
  assert.deepEqual(recordSystems(state([], { sources: {} }), "2024-06-01"), []);
  assert.deepEqual(recordSystems(state([], { sources: { typed: { name: "Typed", manual: true } } }), "2024-06-01"), []);
  // Only a health system signed in to at its portal has a date. One with records added by hand alone has none, on its card or in the oldest.
  const signed = (name: string) => ({ name, vendor: "Epic", lastSync: "2023-01-01T12:00:00Z" }), mixed = { sources: { a: signed("A"), b: signed("B"), c: signed("C"), paper: { name: "Paper", manual: true } }, refreshedAt: { a: "2024-05-06T12:00:00Z", b: "2023-02-03T12:00:00Z", c: null, paper: "2020-01-01T12:00:00Z" } };
  assert.equal(oldestRefresh(state([], mixed)), "Feb 3, 2023");
  assert.equal(oldestRefresh(state([], { sources: { paper: { name: "Paper", manual: true } }, refreshedAt: { paper: "2020-01-01T12:00:00Z" } })), "");
  const byHand = recordSystems(state([{ id: "p1", type: "note", source: "paper", label: "Letter", date: "2020-01-01" } as unknown as RecordNode], mixed), "2024-06-01");
  assert.deepEqual(byHand.filter(({ key }) => key === "paper").map(({ refreshed, year }) => [refreshed, year]), [["", "2020"]]);
});
test("a card says one short line", () => {
  const db = { sources: { south: { name: "South Imaging" } }, patient: "Ada Sample" };
  assert.equal(cardLine(record("a", { kind: "imaging", title: "X-Ray Left Knee", text: "X-ray · 2 sets · 1 image" }), undefined, db), "1 image in 2 sets");
  assert.equal(cardLine(record("a", { kind: "scan", mime: "application/octet-stream", ending: "stl", text: "The file kept with this visit." }), undefined, db), "STL file", "a file kept as it is says what kind it is");
  assert.equal(cardLine(record("a", { text: "Significance: Tier 1: Strong significance" }), undefined, db), "Tier 1: Strong significance");
  assert.equal(cardLine(record("a", { text: "40 ug/dL · " + "x".repeat(60) }), undefined, db), "40 ug/dL");
  assert.equal(cardLine(record("a", { resourceType: "ServiceRequest", requestedFor: "2022-01-09", encounterReferences: [{ id: "v", display: "Office Visit" }] }), undefined, db), "Office Visit · Requested for Jan 9, 2022");
  assert.equal(cardLine(record("a", { source: "south", parent: "north" }), undefined, db), "Done at South Imaging");
  assert.equal(cardLine(record("a", { author: "Sam Lee, RN" }), undefined, db), "Sam Lee, RN");
  assert.equal(cardLine(record("a"), [], db), "");
});
test("records just added open their list only when none of them shows", () => {
  const systems = recordSystems(state(many(12)), "2024-06-01"), row = rowsOf(systems)[0]!.id, shut = () => false;
  assert.deepEqual(landing(systems, ["r11"], shut), { unfold: [row], spots: [spotOf(row, "r11")] });
  assert.deepEqual(landing(systems, ["r11"], () => true), { unfold: [], spots: [spotOf(row, "r11")] });
  assert.deepEqual(landing(systems, ["r11", "r0"], shut), { unfold: [], spots: [spotOf(row, "r0")] });
  assert.deepEqual(landing(systems, ["gone"], shut), { unfold: [], spots: [] });
});
