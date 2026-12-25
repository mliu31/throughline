import assert from "node:assert/strict";
import { test } from "node:test";
import type { HealthEvent, RecordNode } from "../../lib/types.ts";
import { sortedBy } from "../specialty/care.ts";
import type { Tags } from "../timeline/about.ts";
import type { Entry, HeldVisit } from "../timeline/entries.ts";
import { firstsOf, placesOf, rowsOf, same, usable, waitingOf, yearOf, type Row } from "./confirm.ts";

// Made-up patients only.
const event = (id: string, start: string, rest: Partial<HealthEvent> = {}): HealthEvent => ({ id, kind: "visit", title: "", start, end: start, precision: "day", shown: start, dated: "happened", people: [], places: [], records: [], evidence: [{ id: "x-" + id, record: "r", rule: "visit", quote: "", said: "", wrote: "" }], ...rest });
const saved = (id: string): HeldVisit => ({ visit: { id, title: "Visit" }, records: [], source: { name: "Lakeside Clinic" }, system: "Lakeside Clinic", specialty: "", clinicians: [] });
const entry = (e: HealthEvent, visits: HeldVisit[] = []): Entry => ({ id: "row-" + e.id, kind: e.kind, event: e, visits, records: [], start: e.start, end: e.end });
const rows = (events: HealthEvent[], tags: Record<string, Tags> = {}, visits: Record<string, HeldVisit[]> = {}): Row[] => rowsOf(events.map((e) => entry(e, visits[e.id])), new Map(Object.entries(tags).map(([id, one]) => ["row-" + id, one])), sortedBy(events, []), false);
const ids = (list: Iterable<Row>) => [...list].map((row) => row.entry.event!.id);
const guess = (look: "mine" | "found" | "guess"): Tags => ({ tags: [], guesses: [{ id: "p-" + look, title: "Knee Pain", look }] });
const jo = { people: ["Jo Reyes, PA"], places: ["Lakeside Clinic"] };

test("rows are oldest first, and what has no date is last, under No Date", () => {
  const list = rows([event("none", ""), event("b", "2025-02-02"), event("a", "2019-02-02"), event("c", "2026-02-02")]);
  assert.deepEqual(ids(list), ["a", "b", "c", "none"]);
  assert.deepEqual(list.map(yearOf), ["2019", "2025", "2026", "No Date"]);
});

test("a kind of care nobody named is asked once for each person, on the first time they were seen", () => {
  const list = rows([event("late", "2025-01-01", jo), event("early", "2022-01-01", jo), event("other", "2023-01-01", { people: ["Lee Stone, MD"] }), event("teeth", "2024-01-01", { people: ["Sam Hill, DDS"] })]);
  assert.deepEqual(ids(list.filter((row) => row.seen)), ["early", "other", "late"]);
  assert.deepEqual(ids(firstsOf(list, (row) => row.seen)), ["early", "other"]);
  assert.deepEqual([ids(waitingOf(list).suggested), ids(waitingOf(list).unnamed)], [[], ["early", "other"]]);
  // Read the newest first, each person is asked on the first of their rows as it is read.
  assert.deepEqual(ids(waitingOf([...list].reverse()).unnamed), ["late", "other"]);
  assert.equal(list.find((row) => row.entry.event!.id === "teeth")!.care, "Dental");
});

test("a kind of care the patient named is changed on that person's first row, and waits for nothing", () => {
  const list = rows([event("a", "2022-01-01", jo), event("b", "2023-01-01", { ...jo, specialty: "Orthopedics" })]);
  assert.deepEqual(list.map((row) => [row.care, !!row.seen, row.told?.specialty]), [["Orthopedics", false, "Orthopedics"], ["Orthopedics", false, "Orthopedics"]]);
  assert.deepEqual(ids(firstsOf(list, (row) => row.told)), ["a"]);
  assert.deepEqual(waitingOf(list), { suggested: [], unnamed: [] });
});

test("a suggestion waits for its answer on every row that has one, and a row with a tag and a kind of care does not wait", () => {
  const dental = { specialty: "Dental" }, list = rows([event("a", "2022-01-01", dental), event("b", "2023-01-01", dental), event("c", "2024-01-01", dental)], { a: guess("found"), b: { tags: [{ id: "k", title: "Knee Pain" }], guesses: [] }, c: guess("mine") });
  assert.deepEqual([ids(waitingOf(list).suggested), ids(waitingOf(list).unnamed)], [["a", "c"], []]);
  assert.deepEqual(list[1]!.tags.tags.map((one) => one.title), ["Knee Pain"]);
});

test("a guess no hospital made can be answered only on a saved visit, so without one it is not shown and nothing waits", () => {
  const dental = { specialty: "Dental" }, events = [event("a", "2022-01-01", dental), event("b", "2023-01-01", dental)];
  const list = rows(events, { a: guess("guess"), b: guess("guess") }, { b: [saved("v")] });
  assert.deepEqual(list.map((row) => row.tags.guesses.length), [0, 1]);
  assert.deepEqual(ids(waitingOf(list).suggested), ["b"]);
  assert.deepEqual((["mine", "found", "guess"] as const).map((look) => usable({ visits: [] }, { look })), [true, true, false]);
});

test("the patient's own note, and a visit no event is behind, ask for no kind of care", () => {
  const note = event("n", "2024-01-01", { kind: "note", title: "My Knee Log" }), record = { id: "n1", kind: "note", title: "My Knee Log", text: "", author: "", source: "journal" } as RecordNode;
  const list = rowsOf([{ ...entry(note), records: [record] }, { id: "v", kind: "visit", event: null, visits: [saved("v")], records: [], start: "2023-01-01", end: "2023-01-01" }], new Map(), sortedBy([note], []), false);
  assert.deepEqual(list.map((row) => [row.entry.id, row.care, !!row.seen]), [["v", "", false], ["row-n", "", false]]);
  assert.deepEqual(waitingOf(list), { suggested: [], unnamed: [] });
  assert.deepEqual([list[1]!.card.title, placesOf(list[1]!)], ["My Knee Log", []]);
});

test("who and where are pieces of their own, who first, and the kind of care is not said among them", () => {
  const row = (meta: string, care: string) => placesOf({ card: { meta } as Row["card"], care });
  assert.deepEqual(row("Lakeside Clinic · orthopedics · Dr. Ada Park", "Orthopedics"), ["Lakeside Clinic", "Dr. Ada Park"]);
  // Only a whole piece is the kind of care: a place with the word in its name stays.
  assert.deepEqual(row("Hilltop Orthopedics", "Orthopedics"), ["Hilltop Orthopedics"]);
  assert.deepEqual(row("", ""), []);
  const [made] = rows([event("a", "2024-01-01", { title: "Check Up", ...jo })]);
  // Who was seen comes before the place, as on a stop.
  assert.deepEqual(placesOf(made!), ["Jo Reyes, PA", "Lakeside Clinic"]);
});

test("two names are the same whatever their case or the space around them", () => {
  assert.ok(same(" Knee pain", "Knee Pain "));
  assert.ok(!same("Knee Pain", "Knee"));
});
