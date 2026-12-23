// The record popup's page logic, checked against what the server makes of a record.
import test from "node:test";
import assert from "node:assert/strict";

test("a record popup shows what the hospital sent and what is missing", async () => {
  const { facts } = await import("../server/records/facts.mjs");
  const { missingFrom } = await import("../web/src/areas/record/record.ts");
  // The same questions in the same order. One left blank stays, so the gap shows.
  assert.deepEqual(facts({ resourceType: "Procedure", status: "completed", performer: [{ actor: { display: "Robin Sample, MD" }, function: { text: "Surgeon" } }],
    reasonReference: [{ reference: "Condition/1" }], performedPeriod: { start: "2026-05-20T13:00:00Z" } }, () => "Torn meniscus"),
  [["When", ["2026-05-20T13:00:00Z"]], ["Who", ["Robin Sample, MD (surgeon)"]], ["Where", []], ["Why", ["Torn meniscus"]], ["Status", ["completed"]]]);
  // Zero is a result, every range the lab sent is shown, and a test has no field for where or why.
  assert.deepEqual(facts({ resourceType: "Observation", valueQuantity: { value: 0, unit: "g/dL" }, referenceRange: [{ low: { value: 12 }, high: { value: 16, unit: "g/dL" } }, { text: "Under 5" }] }),
    [["Result", ["0 g/dL"]], ["Usual range", ["12 to 16 g/dL", "Under 5"]], ["When", []], ["Who", []], ["Status", []]]);
  assert.deepEqual(facts({ resourceType: "Observation", status: "final", component: [{ code: { text: "Systolic" }, valueQuantity: { value: 128, unit: "mm[Hg]" } }] })[0], ["Systolic", ["128 mm[Hg]"]]);
  assert.equal(facts({ resourceType: "Unknown" }), undefined);
  const report = (id, extra) => ({ id, source: "x", kind: "test", resourceType: "DiagnosticReport", reportType: "report", title: "MRI", text: "MRI", ...extra });
  const nodes = [report("empty"), report("full", { text: "Clear." }), report("moved", { parent: "y", attachments: [{ title: "Page", available: false, reason: "Access denied (403)" }] })];
  const db = { nodes, sources: { x: {}, y: {} } };
  assert.deepEqual(missingFrom(db, nodes[0]), []);
  assert.equal(missingFrom(db, nodes[1]), undefined);
  assert.deepEqual(missingFrom(db, nodes[2]), [{ title: "Page", reason: "Access denied (403)" }]);
});

test("a record lists what it is linked to by visit ID, not by date", async () => {
  const { linkedTo } = await import("../web/src/areas/record/record.ts");
  const at = (id, visit, extra) => ({ id, source: "x", kind: "document", title: id, date: "2026-05-20", encounterReferences: visit ? [{ id: visit }] : [], ...extra });
  const nodes = [at("surgery", "v", { kind: "treatment" }), at("pulse", "v", { kind: "test", resourceType: "Observation" }), at("note", "v", { date: "2026-05-29" }),
    at("sameday", "other"), at("lone", ""), at("v", "", { kind: "visit" }), at("report", "gone", { resultReferences: [{ id: "value" }, { id: "absent" }] }), at("value", "")];
  const db = { nodes, edges: [], sources: { x: {} } }, of = (id) => linkedTo(db, nodes.find((n) => n.id === id));
  const ids = (id) => of(id).records.map((n) => n.id);
  // Another visit on the same day stays out, and measurements taken at the visit are listed by the visit, not by the surgery.
  assert.deepEqual(ids("surgery"), ["v", "note"]);
  assert.deepEqual(of("surgery").visits, ["v"]);
  assert.deepEqual(ids("v").sort(), ["note", "pulse", "surgery"]);
  assert.deepEqual(ids("lone"), []);
  // A visit the hospital never sent still has an ID to open, and a named result works in both directions.
  assert.deepEqual(of("report").visits, ["gone"]);
  assert.deepEqual(ids("report"), ["value"]);
  assert.deepEqual(ids("value"), ["report"]);
});

test("records the patient added answer the same questions as the hospital's", async () => {
  const { addedFacts } = await import("../web/src/areas/record/record.ts");
  const scan = { kind: "imaging", date: "2026-03-17", author: "North Imaging", text: "MRI · 1 set · 33 images", imaging: { images: 33, series: [{ name: "T1", images: 33 }], accession: "", folder: "2026-03-17 MRI", orderedBy: "" } };
  assert.deepEqual(addedFacts(scan), [["Type", ["MRI"]], ["Images", ["33 in 1 set"]], ["When", ["2026-03-17"]], ["Ordered by", []], ["Where", ["North Imaging"]]]);
  // A scan names who ordered it, so the name is not read as the person scanned.
  assert.deepEqual(addedFacts({ ...scan, imaging: { ...scan.imaging, orderedBy: "Robin Sample" } })[3], ["Ordered by", ["Robin Sample"]]);
  // With no clinician typed in, the place is not repeated as a person.
  const paper = { kind: "scan", date: "2026-01-02", mime: "application/pdf", author: "North Clinic" };
  assert.deepEqual(addedFacts(paper, "North Clinic"), [["File", ["PDF"]], ["When", ["2026-01-02"]], ["Who", []], ["Where", ["North Clinic"]]]);
  assert.deepEqual(addedFacts({ ...paper, author: "Robin Sample" }, "North Clinic")[2], ["Who", ["Robin Sample"]]);
  // A paper filed under no hospital has no place.
  assert.deepEqual(addedFacts({ ...paper, source: "paper", author: "Imported files" }, "Imported files").slice(2), [["Who", []], ["Where", []]]);
});

test("a record popup does not repeat its header", async () => {
  const { addsToHeader } = await import("../web/src/areas/record/record.ts");
  const n = { date: "2026-05-20" }, rows = (list) => addsToHeader(list, n, ["Surgery", "Visit", "North Clinic"]);
  assert.deepEqual(rows([["Type", ["Surgery"]], ["When", ["2026-05-20T13:00:00Z"]], ["Where", ["NORTH CLINIC", "Room 2"]], ["Why", []]]), [["Where", ["Room 2"]], ["Why", []]]);
  // A stay of several days says more than the header's one date.
  assert.equal(rows([["When", ["2026-05-20", "2026-05-23"]]]).length, 1);
  // A longer name is not the same name.
  assert.equal(rows([["Type", ["Surgery follow-up"]]]).length, 1);
});
