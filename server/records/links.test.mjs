// Tests which hospital a record shows under, and how a doctor's name ties the rest to it.

import test from "node:test";
import assert from "node:assert/strict";
import { doctorKey, linkRecord, links, moveLinks } from "./links.mjs";
import { receivedFiles } from "../../shared/history.js";

test("a record shows under the hospital that ordered it, and the doctor carries the link to the rest", () => {
  assert.deepEqual(["Marcus Daniel Biggers", "Biggers, Marcus", "Marcus Biggers, MD", "Dr. Marcus D. Biggers"].map(doctorKey), Array(4).fill("marcus biggers"));
  assert.deepEqual(["Physician", "Nurse Practitioner", "M Biggers", "", undefined].map(doctorKey), ["", "", "", "", ""]);
  const scan = (id, orderedBy) => ({ id, kind: "imaging", source: "center", title: id, date: "2020-01-01", imaging: { orderedBy } });
  const db = { sources: { center: { manual: true }, clinic: {}, other: {} }, edges: [], nodes: [scan("a", "Ann Lee"), scan("b", "Ann B. Lee"), scan("c", "Sam Roe"),
    { id: "e/ServiceRequest/1", kind: "request", source: "other", raw: { resourceType: "ServiceRequest", requester: { display: "Lee, Ann" } } },
    { id: "e/DiagnosticReport/1", kind: "test", source: "other", raw: { resourceType: "DiagnosticReport", basedOn: [{ reference: "https://x.example/ServiceRequest/1" }] } }] };
  const linked = () => Object.fromEntries([...links(db)].flatMap(([id, { parent }]) => parent ? [[id, parent]] : []));
  assert.deepEqual(linked(), {});
  linkRecord(db, db.nodes[0], "clinic", true);
  assert.deepEqual(linked(), { a: "clinic", b: "clinic" }, "what a portal sent stays there");
  linkRecord(db, db.nodes[4], "clinic", true);
  assert.equal(linked()["e/DiagnosticReport/1"], "clinic", "unless the patient moves it");
  linkRecord(db, db.nodes[1], null, false);
  assert.equal(linked().b, undefined, "one record can be left out");
  moveLinks(db, "clinic", "other");
  assert.deepEqual(linked(), { a: "other" }, "a record is never linked to its own source");
  // Visits name the doctor at one hospital only. With two, nobody can tell which one.
  const visit = (id, source) => ({ id, kind: "visit", source, raw: { resourceType: "Encounter", participant: [{ individual: { display: "Roe, Sam" } }] } });
  db.nodes.push(visit("v1", "clinic"));
  assert.equal(linked().c, "clinic");
  db.nodes.push(visit("v2", "other"));
  assert.equal(linked().c, undefined);
  const { total, calls } = receivedFiles({ nodes: [{ ...scan("a"), parent: "clinic" }], edges: [], sources: { clinic: {} } }, "clinic");
  assert.deepEqual([total, calls.map(({ name, files }) => [name, files.length])], [1, [["DiagnosticReport · RAD", 1]]]);
  const mixed = receivedFiles({ nodes: [{ ...scan("a"), source: "clinic" }, { id: "p", kind: "scan", source: "clinic", title: "Letter" }, { id: "r", kind: "test", reportType: "imaging", source: "clinic", title: "MRI", text: "Normal.", searches: ["DiagnosticReport · RAD"] }],
    edges: [], sources: { clinic: { coverage: { "DiagnosticReport · RAD": "1 retrieved" } } } }, "clinic").calls;
  assert.deepEqual(mixed.map(({ name, files }) => [name, files.length]), [["DocumentReference · clinical-note", 1], ["DiagnosticReport · RAD", 2]], "a file added by hand shares the portal's row");
  assert.equal(receivedFiles({ nodes: [{ ...scan("a"), parent: "clinic" }], edges: [], sources: { center: {} } }, "center").total, 0, "a card shows in one place");
});
