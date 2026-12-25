import assert from "node:assert/strict";
import { test } from "node:test";
import { namedIn, oneEach, placeOnMap } from "./records.ts";
import type { EventKind, Events, HealthEvent } from "../../lib/types.ts";

let count = 0;
const event = (kind: EventKind, start: string, title: string = kind): HealthEvent =>
  ({ id: "e" + ++count, kind, title, start, end: start, precision: "day", shown: start, dated: "happened", people: [], places: [], evidence: [{ id: "v" + count, record: "r", rule: "", quote: "", said: "", wrote: "" }], records: ["r"] });

test("a found problem opens the records that name it, else its visits", () => {
  const from = { records: [{ id: "r", nodes: ["a", "b"] }, { id: "s", nodes: ["b", "c"] }] } as unknown as Events;
  assert.deepEqual(namedIn(from, { records: ["r", "s"], visits: ["v"] }), ["a", "b", "c"]);
  assert.deepEqual(namedIn(from, { records: [], visits: ["v"] }), ["v"]);
});
test("a medicine from a visit about several problems never leads to a found one", () => {
  const e = event("treatment", "2020-01-01"), from = { records: [{ id: "r", nodes: ["n"], date: "" }], events: [e], problems: [{ id: "f", title: "F", found: true }], charts: { f: { events: [], suggested: [e.id], asks: [], left: [] } } } as unknown as Events;
  assert.equal(placeOnMap(from, "n"), null);
});
test("one file saved three times is one record to open, and it opens the file, not the visit made from it", () => {
  const kinds: Record<string, string> = { v1: "visit", v2: "visit", p1: "scan", p2: "scan", lab: "test", lone: "visit" }, from = { records: [{ id: "file", nodes: ["v1", "p1", "v2", "p2"] }, { id: "lab", nodes: ["lab"] }, { id: "lone", nodes: ["lone"] }] } as unknown as Parameters<typeof oneEach>[0];
  const nodeOf = (id: string) => kinds[id] ? { id, kind: kinds[id] } as unknown as ReturnType<Parameters<typeof oneEach>[2]> : undefined;
  assert.deepEqual(oneEach(from, ["v1", "v2", "lab", "lone", "gone"], nodeOf), ["p1", "lab", "lone"]);
});
test("a diagnosis listed again on one day is one line to open, and two notes of one day are two", () => {
  const nodes: Record<string, object> = Object.fromEntries([["d1", "condition"], ["d2", "condition"], ["n1", "document"], ["n2", "document"]].map(([id, kind]) => [id, { id, kind, title: kind, source: "s", date: "2021-05-18" }]));
  const from = { records: Object.keys(nodes).map((id) => ({ id, nodes: [id] })) } as unknown as Parameters<typeof oneEach>[0];
  assert.deepEqual(oneEach(from, ["d1", "d2", "n1", "n2"], (id) => nodes[id] as ReturnType<Parameters<typeof oneEach>[2]>), ["d1", "n1", "n2"]);
});
