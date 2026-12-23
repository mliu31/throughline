// Tests the record model: how what a source sends is read, and how a saved workspace opens.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { edge, ids, includeBodyAreas, loadWorkspace, normalize, related, reportType, seed } from "./model.mjs";
import { openStore } from "../adapters/store.mjs";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

// A workspace saved by the first layout of the file, then opened by this version, which upgrades it.
async function upgraded(t, value) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-upgrade-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  inStore(dir, (store) => store.save("personal", value), { steps: [] });
  return loadWorkspace(inStore(dir, (store) => store.load("personal")));
}
// Opens a store another program has open too, does one thing and closes it.
const inStore = (dir, work, options) => { const store = openStore(dir, options); try { return work(store); } finally { store.close(); } };

test("only diagnostic reports with imaging evidence are shown as imaging reports", () => {
  const report = (code) => ({ resourceType: "DiagnosticReport", category: [{ coding: [{ code }] }] });
  assert.equal(reportType(report("RAD")), "imaging");
  assert.equal(reportType(report("Echo")), "imaging");
  assert.equal(reportType(report("LAB")), "report");
  assert.equal(reportType({ ...report("RAD"), resourceType: "Observation" }), undefined);
});

test("the rest of the chart keeps readable titles, dates and kinds", () => {
  assert.equal(normalize({ resourceType: "Observation", id: "v", code: { text: "Variant" }, component: [{ code: { text: "gene-studied" }, valueCodeableConcept: { text: "A1CF" } }] }, "epic").text, "gene-studied A1CF");
  assert.equal(normalize({ resourceType: "Appointment", id: "a", serviceType: [{ text: "X-Ray Exam" }], appointmentType: { text: "Ambulatory" } }, "epic").title, "X-Ray Exam");
  const read = r => { const n = normalize({ id: "x", ...r }, "epic"); return [n.kind, n.title, n.date, n.text]; };
  const surgery = [{ coding: [{ code: "387713003" }] }];
  assert.deepEqual(read({ resourceType: "Immunization", vaccineCode: { text: "Tetanus" }, occurrenceDateTime: "2020-04-08T05:00:00Z" }), ["treatment", "Tetanus", "2020-04-08", "Tetanus"]);
  assert.deepEqual(read({ resourceType: "Procedure", category: surgery[0], code: { text: "Hip arthroscopy" }, status: "completed", performedPeriod: { start: "2024-04-30" } }),
    ["treatment", "Hip arthroscopy", "2024-04-30", "Hip arthroscopy"]);
  assert.equal(read({ resourceType: "Procedure", code: { text: "Blood draw" } })[0], "background");
  assert.deepEqual(read({ resourceType: "Goal", description: { text: "Better balance" }, startDate: "2019-01-16", lifecycleStatus: "active" }), ["background", "Better balance", "2019-01-16", "active"]);
  assert.deepEqual(read({ resourceType: "FamilyMemberHistory", relationship: { text: "Mother" }, condition: [{ code: { text: "Arthritis" } }], date: "2021-07-05" }), ["background", "Family history · Mother", "2021-07-05", "Arthritis"]);
  assert.deepEqual(read({ resourceType: "CarePlan", category: surgery.map(() => ({ text: "Longitudinal" })), text: { div: "<div><h1>Goals</h1><ul><li>Weight &amp;lt; 200 lb</li></ul></div>" } }),
    ["background", "Care plan · Longitudinal", "", "Goals\nWeight &lt; 200 lb"]);
  assert.deepEqual(read({ resourceType: "QuestionnaireResponse", authored: "2021-08-30T21:08:11Z", item: [{ text: "Pain today", answer: [{ valueInteger: 0 }] }, { text: "Can you run?", answer: [{ valueBoolean: false }] }] }),
    ["background", "Questionnaire answers", "2021-08-30", "Pain today: 0\nCan you run?: false"]);
  assert.equal(read({ resourceType: "Observation", category: [{ coding: [{ code: "social-history" }] }], code: { text: "Smoking" } })[0], "background");
  assert.equal(read({ resourceType: "Observation", category: [{ coding: [{ code: "vital-signs" }] }], code: { text: "Pulse" } })[0], "test");
});

test("older Epic sandbox profiles display the test hospital without changing source identity", async (t) => {
  const old = seed(true, true);
  const issuer = "https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4";
  Object.assign(old.sources.epic, { name: "Epic sandbox", issuer, patientId: "test-chart" });
  Object.assign(old.sources.athena, { name: "athenahealth sandbox" });
  const db = await upgraded(t, old);
  assert.equal(db.sources.epic.name, "Epic Hospital System");
  assert.equal(db.sources.epic.sandbox, true);
  assert.equal(db.sources.epic.vendor, "Epic");
  assert.equal(db.sources.epic.issuer, issuer);
  assert.equal(db.sources.epic.patientId, "test-chart");
  assert.equal(db.sources.athena.name, "Test health system");
});

test("a saved workspace keeps its links", () => {
  const db = seed();
  assert.ok(related(db, ids.review).some(n => n.id === ids.dose));
  assert.equal(new Set(db.nodes.map((n) => n.id)).size, db.nodes.length);
  const ev = db.nodes.find((n) => n.id === db.edges.find((e) => e.label === "investigated").evidence);
  assert.match(Buffer.from(ev.attachments[0].data, "base64").toString(), /Cause remains open/);
  assert.equal(related(db, "dizzy").filter((n) => n.id === ids.bp).length, 1);
  const old = structuredClone(db);
  old.edges.push(edge("dizzy", ids.rx, "effect considered", "athena/DocumentReference/assessment"));
  const personal = structuredClone(old);
  personal.demo = false;
  assert.deepEqual(loadWorkspace(personal).edges, old.edges);
  assert.deepEqual(loadWorkspace(loadWorkspace(old)).edges, db.edges);
});

test("the body areas are added once", () => {
  const old = { nodes: [{ id: "heart", kind: "system", title: "Cardiovascular" }], edges: [] };
  includeBodyAreas(old);
  includeBodyAreas(old);
  assert.equal(old.nodes.length, 18);
  assert.equal(old.nodes.find((n) => n.id === "heart").text, "Cardiology");
  assert.equal(old.edges.length, 0);
  assert.ok(seed(true).nodes.every((n) => n.kind === "system"));
});

// Epic sends IDs longer than the 64 characters FHIR allows.
