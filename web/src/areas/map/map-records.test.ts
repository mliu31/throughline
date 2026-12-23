import assert from "node:assert/strict";
import { test } from "node:test";
import { drawnOnMap, placeOnMap } from "./records.ts";
import type { Events, HealthEvent } from "../../lib/types.ts";

const event = (id: string, kind: HealthEvent["kind"], start: string, end = start, records = ["r"]): HealthEvent =>
  ({ id, kind, title: id, start, end, precision: "day", shown: start, dated: "happened", people: [], places: [], evidence: [{ id: "v-" + id, record: "r", rule: "", quote: "", said: "", wrote: "" }], records });
// Each list is one problem's chart.
const built = (date: string, ...charts: HealthEvent[][]): Events => ({ records: [{ id: "r", nodes: ["node"], source: "s", place: "North Clinic", arrived: "portal", type: "", title: "Visit Summary", date }], events: charts.flat(),
  problems: charts.map((_, i) => ({ id: "p" + i, title: "Problem " + i })), links: [], asks: [], left: [], charts: Object.fromEntries(charts.map((own, i) => ["p" + i, { events: own.map((e) => e.id), suggested: [], asks: [], left: [] }])) });

test("a record that is only the source for older injuries is not offered on the map", () => {
  const old = event("fall", "injury", "2015-01-01", "2015-12-31"), other = event("crash", "injury", "2018-06-01");
  assert.equal(drawnOnMap(built("2024-03-04", [old]), "node"), false);
  assert.equal(drawnOnMap(built("2024-03-04", [old], [other]), "node"), false, "on two problems' charts");
  assert.equal(drawnOnMap(built("2024-03-04", [old], [event("seen", "visit", "2024-03-04")]), "node"), true, "a visit on any chart is enough");
  assert.equal(drawnOnMap(built("2024-03-04", [old, event("joints", "explanation", "2010-01-01")]), "node"), true, "only injuries are left out");
});
test("an injury counts when it was not over before the record was written", () => {
  assert.equal(drawnOnMap(built("2024-03-04T10:00:00Z", [event("fall", "injury", "2024-03-04")]), "node"), true, "the same day");
  assert.equal(drawnOnMap(built("2024-03-04", [event("fall", "injury", "2024-01-01", "2024-12-31")]), "node"), true, "somewhere in that year");
  assert.equal(drawnOnMap(built("2024-03-04", [event("fall", "injury", "")]), "node"), true, "no date for the injury");
  assert.equal(drawnOnMap(built("", [event("fall", "injury", "2015-01-01")]), "node"), true, "no date for the record");
});
test("a record on no chart, or not known, is not offered", () => {
  assert.equal(drawnOnMap(built("2024-03-04", []), "node"), false);
  assert.equal(drawnOnMap(built("2024-03-04", [event("seen", "visit", "2024-03-04")]), "someone-else"), false);
  const waiting = built("2024-03-04", [event("fall", "injury", "")]);
  waiting.charts["p0"]!.asks.push({ kind: "date", evidence: "v-fall", place: "", wrote: "", title: "" });
  assert.equal(drawnOnMap(waiting, "node"), false, "still waiting for its date, so not drawn");
});
test("a record opens on what it was written for, before what it only mentions", () => {
  const at = built("2024-03-04", [event("fall", "injury", "2024-03-01")], [event("crash", "injury", "2018-06-01"), event("seen", "visit", "2024-03-04")]);
  assert.deepEqual(placeOnMap(at, "node"), { problem: "p0", pick: "fall", all: false, left: false });
  assert.deepEqual(placeOnMap(at, "p1"), { problem: "p1", pick: null, all: false, left: false }, "a problem opens as itself");
  at.charts["p0"]!.events = []; assert.equal(placeOnMap(at, "node")!.pick, "seen");
  at.charts["p1"]!.events = []; at.charts["p1"]!.left = [{ record: "r", why: "Other" }];
  assert.deepEqual(placeOnMap(at, "node"), { problem: "p1", pick: null, all: false, left: true });
  at.charts["p0"]!.suggested = ["fall"];
  assert.deepEqual(placeOnMap(at, "node"), { problem: "p0", pick: null, all: true, left: false });
  assert.equal(placeOnMap(at, "nobody"), null);
});
