import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { existsSync, readdirSync } from "node:fs";
import { Readable } from "node:stream";
import { crc32, deflateRawSync } from "node:zlib";
import dcmjs from "dcmjs";
import { once } from "node:events";
import { normalize, edge, generateBrief, ids, includeBodyAreas, loadWorkspace, placeScans, related, reportType, seed, vendors } from "./model.mjs";
import { filteredMap, focusBranch, inCareWindow, problemBranches, renderMap } from "./public/map.js";
import { noteSections, problemRecords, recordSourceOrder, recordSpan, resolvedAt, snapshot, sourceVisits, receivedFiles, visitEntries, visitGroups, visitHighlights } from "./public/history.js";
import * as directory from "./directory.mjs";
import * as imaging from "./imaging.mjs";
import { scanPurpose } from "./scan-purpose.mjs";
import * as gather from "./gather.mjs";
import { doctorKey, linkRecord, links, moveLinks } from "./links.mjs";
import { faxNumber, pageCount } from "./fax.mjs";
import { listDrafts, removeDraft, writeDraft } from "./drafts.mjs";
import { belongsTo, contactsOn, findContacts, inPlace, parsePage, readPage } from "./finder.mjs";
import { officeFor } from "./offices.mjs";
import { combine, csvRows, websitesFor } from "./websites.mjs";
import { findDetails, readDate, readName, readPaper } from "./paper.mjs";
import * as requests from "./requests.mjs";
import { requestStatus } from "./public/requests.js";
import * as smart from "./smart.mjs";

test("visit history follows source links and keeps same-day visits separate", () => {
  const record = (id, kind, source = "epic") => ({ id, kind, source, date: "2026-05-14" });
  const a = record("first", "visit"), b = record("second", "visit"),
    bp = record("blood-pressure", "test"), note = record("note", "document"),
    unlinked = record("same-day-result", "test"), foreign = record("other-source", "test", "athena");
  const report = { ...record("report", "report"), encounterReferences: [{ id: "missing", display: "Hospital Encounter" }] };
  const otherReport = { ...record("other-report", "report"), encounterReferences: [{ id: "different", display: "Hospital Encounter" }] };
  const db = {
    nodes: [a, b, bp, note, unlinked, foreign, report, otherReport],
    edges: [edge(bp.id, b.id, "recorded at", bp.id), edge(note.id, a.id, "recorded at", note.id),
      edge(note.id, b.id, "recorded at", note.id), edge(note.id, b.id, "measured at", note.id),
      edge(unlinked.id, a.id, "my related record", unlinked.id), edge(foreign.id, a.id, "recorded at", foreign.id)],
  };
  assert.deepEqual(sourceVisits(db, "epic"), {
    visits: [{ visit: a, records: [note] }, { visit: b, records: [bp, note] }],
    referenced: [{ id: "missing", display: "Hospital Encounter", records: [report] },
      { id: "different", display: "Hospital Encounter", records: [otherReport] }],
    unlinked: [unlinked],
  });
});

test("both source histories carry linked orders and later results into the visit that referenced the order", () => {
  for (const source of ["epic", "athena"]) {
    const record = (id, kind, date, extra = {}) => ({ id, title: id, source, kind, date, ...extra });
    const first = record("ordering", "visit", "2026-05-14", { encounterStart: "2026-05-14T08:00:00Z" });
    const second = record("discussion", "visit", "2026-05-14", { encounterStart: "2026-05-14T09:00:00Z" });
    const later = record("follow-up", "visit", "2026-06-14", { requestReferences: ["order"] });
    const order = record("order", "request", "2026-05-14", { resourceType: "ServiceRequest" });
    const note = record("note", "document", "2026-05-14", {
      encounterReferences: [{ id: second.id }], requestReferences: [order.id],
    });
    const result = record("result", "test", "2026-06-14", {
      encounterReferences: [{ id: later.id }], requestReferences: [order.id],
    });
    const unrelated = record("other", "test", "2026-06-14");
    const db = {
      nodes: [first, second, later, order, note, result, unrelated],
      edges: [edge(order.id, first.id, "recorded at", order.id)],
    };
    const { visits, unlinked } = sourceVisits(db, source);
    assert.deepEqual(visits.map(({ visit }) => visit.id), [later.id, second.id, first.id]);
    assert.deepEqual(visits[0].records, [result]);
    assert.deepEqual(visits[1].records, [{ ...later, viaRequest: order.title },
      { ...result, viaRequest: order.title }, note, { ...order, viaNote: note.title }]);
    assert.deepEqual(visits[2].records, [{ ...later, viaRequest: order.title }, { ...result, viaRequest: order.title }, order]);
    assert.deepEqual(unlinked, [unrelated]);
    db.edges = [];
    assert.deepEqual(sourceVisits(db, source).unlinked, [unrelated]);
  }
});

test("only diagnostic reports with imaging evidence are shown as imaging reports", () => {
  const report = (code) => ({ resourceType: "DiagnosticReport", category: [{ coding: [{ code }] }] });
  assert.equal(reportType(report("RAD")), "imaging");
  assert.equal(reportType(report("Echo")), "imaging");
  assert.equal(reportType(report("LAB")), "report");
  assert.equal(reportType({ ...report("RAD"), resourceType: "Observation" }), undefined);
});

test("an opened visit separates notes, results, plans and readings without choosing between readings", () => {
  const record = (id, kind, title, text = title, extra = {}) => ({ id, kind, title, text, date: "2023-06-02", ...extra });
  const bp = (id, high, low) => record(id, "test", "Blood Pressure",
    `Systolic blood pressure ${high} mm[Hg] · Diastolic blood pressure ${low} mm[Hg]`);
  const echo = record("echo", "test", "Transthoracic Echo (TTE) Complete", undefined, { reportType: "imaging", requestReferences: ["order-a"] });
  const lab = record("a1c", "test", "Hemoglobin A1c", "5.4 %");
  const emptyLab = record("a1c-report", "test", "Hemoglobin A1C", undefined, { reportType: "report" });
  const order = (id, title) => record(id, "request", title, undefined, { resourceType: "ServiceRequest" });
  const records = [bp("bp1", 118, 76), bp("bp2", 128, 82), bp("bp3", 128, 82), lab, emptyLab, echo,
    record("pulse", "test", "Pulse", "75 /min · Patient-reported"), record("oxygen", "test", "SpO2", "97 %"),
    record("empty-weight", "test", "Weight"), record("standing", "test", "Standing blood pressure", "108/72 at 3 minutes"),
    order("order-a", "Echo request"), order("order-b", "TRANSTHORACIC ECHO (TTE) COMPLETE"),
    order("pt-1", "Physical therapy"), order("pt-2", "PHYSICAL THERAPY"),
    record("rx-5", "treatment", "Lisinopril", "5 mg"), record("rx-10", "treatment", "Lisinopril", "10 mg"),
    record("note", "document", "Progress Notes"), record("pain", "condition", "Chest pain"), record("pain-2", "condition", "Chest pain"),
    record("reason", "condition", "Tightness on stairs", undefined, { visitReason: true })];
  const { notes, results, plans, readings, complaints, diagnoses } = visitHighlights(records);
  const ids = list => list.map(({ id }) => id);
  assert.deepEqual(ids(notes), ["note"]);
  assert.deepEqual(ids(results), ["echo", "a1c", "empty-weight", "standing"]);
  assert.deepEqual(ids(plans), ["rx-5", "rx-10", "pt-1"]);
  assert.deepEqual(readings.map(({ label, values, noted }) => [label, values, noted]),
    [["Blood pressure", ["118/76", "128/82"], false], ["Pulse", ["75/min"], true], ["Oxygen", ["97%"], false]]);
  assert.deepEqual(ids(diagnoses), ["pain"]);
  assert.deepEqual(ids(complaints), ["reason"]);
});

test("note sections quote only what the author labelled and never shorten a plan", () => {
  const { complaint, diagnosis, treatment } = noteSections("Subjective\nChief Complaint: Knee pain\nHPI\nWorse on stairs.\n" +
    "Assessment:\nPossible meniscus tear. Not certain.\nPlan\nMedications: stop ibuprofen.\nDo not run.\nReturn in 6 weeks.\nAllergies: none");
  assert.equal(complaint, "Knee pain");
  assert.equal(diagnosis, "Possible meniscus tear. Not certain.");
  assert.equal(treatment, "Medications: stop ibuprofen.\nDo not run.\nReturn in 6 weeks.");
  assert.deepEqual(noteSections("Chief Complaint:\nNo chief complaint on file.\nAssessment/Plan\nThere are no diagnoses linked to this encounter."), {});
  assert.deepEqual(noteSections("Assessment and Plan:\nRest."), { both: "Rest." });
  assert.deepEqual(noteSections("We discussed the plan: rest. Diagnosis is unclear."), {});
});

test("visits keep encounter order, and groups never invent a specialty or clinician", () => {
  const entries = [
    { visit: { id: "undated", clinicians: ["Physician"] }, source: { name: "Epic" }, records: [] },
    { visit: { id: "first", date: "2026-04-12", encounterStart: "2026-04-12T10:00:00Z",
      department: "Imaging suite", clinicians: ["NP"] }, source: { name: "Epic" }, records: [{ id: "scan" }] },
    { visit: { id: "second", date: "2026-04-12", encounterStart: "2026-04-12T14:00:00Z",
      department: "West Clinic", organization: "Hospital", clinicians: ["Dr. Ellis"] },
      source: { name: "athenahealth" }, records: [{ id: "bp", practiceSetting: "Cardiology" }] },
  ];
  const visits = visitEntries(entries);
  assert.deepEqual(visits.map(({ visit }) => visit.id), ["second", "first", "undated"]);
  assert.equal(visits[0].system, "Hospital");
  assert.equal(visits[1].specialty, "");
  const groups = by => visitGroups(visits, by).map(([label, items]) => [label, items.map(({ visit }) => visit.id)]);
  assert.deepEqual(groups("specialty"), [["Cardiology", ["second"]], ["Imaging suite", ["first"]], ["", ["undated"]]]);
  assert.deepEqual(groups("clinician"), [["Dr. Ellis", ["second"]], ["", ["first", "undated"]]]);
});

test("a problem gathers its linked history, and a diagnosis gathers the records that name it", () => {
  const db = {
    nodes: [
      { id: "back", kind: "problem", title: "Back pain", source: "journal" }, { id: "knee", kind: "problem", title: "Knee", source: "journal" },
      { id: "pt", kind: "visit", title: "PT", source: "journal" }, { id: "spine", kind: "visit", title: "Spine clinic", source: "epic" },
      { id: "other", kind: "visit", title: "Dentist", source: "epic", diagnoses: ["Cavity"] },
      { id: "named", kind: "condition", title: "BACK PAIN ", source: "epic" }, { id: "cavity", kind: "condition", title: "Cavity", source: "epic" },
    ],
    edges: [{ id: "1", from: "back", to: "pt", label: "discussed at", evidence: "pt" }, { id: "2", from: "back", to: "spine", label: "discussed at", evidence: "spine" },
      { id: "3", from: "knee", to: "pt", label: "discussed at", evidence: "pt" }],
  };
  assert.deepEqual([...problemRecords(db, { id: "back", title: "Back pain" })].sort(), ["back", "named", "pt", "spine"]);
  assert.deepEqual([...problemRecords(db, { id: "knee", title: "Knee" })].sort(), ["knee", "pt"]);
  assert.deepEqual([...problemRecords(db, { title: "cavity" })].sort(), ["cavity", "other"]);
});

test("received files flag what the source withheld, sent in part, or never had", () => {
  const file = (id, kind, title, more) => ({ id, kind, title, text: title, source: "epic", ...more });
  const db = {
    nodes: [
      file("visit", "visit", "Office Visit", { resourceType: "Encounter" }),
      file("xray", "test", "Chest X-ray", { resourceType: "DiagnosticReport", reportType: "imaging", searches: ["DiagnosticReport · RAD"],
        attachments: [{ title: "Narrative", available: false, reason: "Attachment returned HTTP 403" }, { title: "Image", available: true }],
        resultReferences: [{ id: "n", display: "Narrative" }, { id: "h", display: "Heart" }] }),
      file("genes", "test", "Gene panel", { resourceType: "DiagnosticReport", reportType: "lab", searches: ["DiagnosticReport · LAB", "DiagnosticReport · RAD"], resultReferences: [{ id: "pulse", display: "Genotype" }] }),
      file("empty", "test", "Pathology", { resourceType: "DiagnosticReport", reportType: "lab", searches: ["DiagnosticReport · LAB"] }),
      file("a1c-report", "test", "A1c", { resourceType: "DiagnosticReport", reportType: "lab", searches: ["DiagnosticReport · LAB"] }),
      file("a1c", "test", "A1C", { resourceType: "Observation", text: "5.1", encounterReferences: [{ id: "gone", display: "Lab visit" }, { id: "visit" }] }),
      file("pulse", "test", "Pulse", { resourceType: "Observation", text: "60", encounterReferences: [{ id: "gone" }], requestReferences: ["order"] }),
      { id: "mine", kind: "note", title: "Mine", source: "journal" },
    ],
    sources: { epic: { coverage: { Encounter: "1 retrieved", "Condition · medical-history": "0 retrieved",
      MedicationRequest: "0 retrieved · incomplete (403)", "Referenced visits": "0 of 1 retrieved · incomplete (403)",
      "DiagnosticReport · LAB": "3 retrieved", "DiagnosticReport · RAD": "2 retrieved" }, refusals: { gone: "Not shared with patients." } } },
  };
  const { total, partial, calls } = receivedFiles(db, "epic");
  assert.equal(total, 7);
  assert.deepEqual(calls.map(call => [call.name, call.files.map(n => n.id), call.missing.map(item => [item.display, item.mentions, item.reason])]), [
    ["Encounter", ["visit"], []], ["Referenced visits", [], [["Lab visit", 2, "Not shared with patients."]]],
    ["DiagnosticReport · LAB", ["genes", "empty", "a1c-report"], []], ["Observation", ["a1c", "pulse"], []],
    ["DiagnosticReport · RAD", ["xray", "genes"], []], ["MedicationRequest", [], []], ["Referenced orders and referrals", [], [["", 1, ""]]],
  ]);
  assert.deepEqual([...partial], [["xray", [{ title: "Narrative", reason: "Attachment returned HTTP 403" },
    { title: "Heart", reason: "The report links to it, but it was not in the import" }]], ["empty", []]]);
  // Sections follow what a patient looks for, not the source's record types.
  const searched = ["Observation · external-results", "Observation · social-history", "Goal", "MedicationRequest", "Observation · vital-signs", "Condition · problem-list-item", "Observation · new-kind", "Basic", "Encounter"];
  assert.deepEqual(receivedFiles({ nodes: [], edges: [], sources: { epic: { coverage: Object.fromEntries(searched.map(name => [name, "incomplete (500)"])) } } }, "epic").calls.map(({ name, group }) => [name, group]), [
    ["Encounter", "Visits and notes"], ["Observation · new-kind", "Test results"], ["Observation · vital-signs", "Test results"], ["Condition · problem-list-item", "Health problems"],
    ["MedicationRequest", "Medicines, allergies and vaccines"], ["Goal", "Treatment and care"], ["Observation · social-history", "About you"], ["Observation · external-results", "From other hospitals"], ["Basic", "Other"]]);
  // A search that found nothing is not worth a line.
  assert.ok(!calls.some(({ name }) => name === "Condition · medical-history"));
});

test("records kept from the patient's login are listed apart from a failed import", () => {
  const kept = "The authenticated user is not authorized to view the requested data. (code 4118)";
  const pulse = { id: "pulse", kind: "test", title: "Pulse", text: "60", source: "epic", resourceType: "Observation", searches: ["Referenced results"],
    encounterReferences: [{ id: "e/Encounter/hidden", display: "Office Visit" }, { id: "e/Encounter/lost", display: "Surgery" }] };
  const coverage = { "Referenced visits": "0 of 2 retrieved · incomplete (403)", "Referenced results": "1 of 3 retrieved · incomplete (403)",
    FamilyMemberHistory: "0 retrieved · incomplete (403)", Goal: "0 retrieved · incomplete (500)" };
  const refusals = { "e/Encounter/hidden": kept, "e/Observation/a": kept, "e/Observation/b": kept, FamilyMemberHistory: kept };
  const read = change => receivedFiles({ nodes: [pulse], sources: { epic: { coverage: { ...coverage, ...change }, refusals } } }, "epic");
  const { unshared, calls } = read();
  assert.deepEqual(unshared.map(({ type, display, count, search }) => [type, display || count || search]),
    [["Encounter", "Office Visit"], ["Observation", 2], ["FamilyMemberHistory", "FamilyMemberHistory"]]);
  const left = Object.fromEntries(calls.map(call => [call.name, call]));
  assert.deepEqual(left["Referenced visits"].missing.map(item => item.display), ["Surgery"]);
  assert.equal(left["Referenced results"].result, "1 of 3 retrieved");
  assert.match(left.Goal.result, /incomplete/);
  assert.ok(!left.FamilyMemberHistory);
  // Any miss the refusals do not explain still counts as one.
  assert.match(read({ "Referenced results": "1 of 4 retrieved · incomplete (403)" }).calls.find(call => call.name === "Referenced results").result, /incomplete/);
});

test("a visit the source only mentions takes its dates from its own records", () => {
  const entry = (visit, ...records) => ({ visit: { title: "Office Visit", ...visit }, records, source: { name: "UW Health" } });
  const [latest, spans, dated, undated] = visitEntries([
    entry({ id: "undated", referenceOnly: true }, { date: "" }),
    entry({ id: "spans", referenceOnly: true }, { date: "2023-03-28" }, { date: "2019-05-28" }, { date: "2025-01-01", viaRequest: "X-ray" }, { date: "2025-02-01", placedByPatient: true }),
    entry({ id: "dated", date: "2022-01-05" }, { date: "2024-01-01" }),
    entry({ id: "latest", referenceOnly: true }, { date: "2026-12-07" }),
  ]);
  assert.deepEqual([latest, spans, dated, undated].map(({ visit }) => [visit.id, visit.recordsFrom, visit.date]),
    [["latest", "2026-12-07", "2026-12-07"], ["spans", "2019-05-28", "2023-03-28"], ["dated", undefined, "2022-01-05"], ["undated", undefined, undefined]]);
});

test("a report shows its linked results once, and a refused file is no gap when its words arrived", () => {
  const report = { id: "xray", kind: "test", reportType: "imaging", title: "Hip X-ray", text: "Hip X-ray", source: "epic", resourceType: "DiagnosticReport",
    attachments: [{ title: "Impression", available: false, reason: "Attachment returned HTTP 403" }],
    resultReferences: [{ id: "impression", display: "Impression" }, { id: "gone", display: "Narrative" }] };
  const impression = { id: "impression", kind: "test", title: "Impression", text: "No fracture.", source: "epic", resourceType: "Observation" };
  assert.deepEqual(visitHighlights([impression, report]).results.map(n => n.id), ["xray"]);
  const db = { nodes: [report, impression], sources: { epic: { coverage: { "Referenced results": "1 of 2 retrieved · incomplete (403)" } } } };
  assert.deepEqual([...receivedFiles(db, "epic").partial], [["xray", [{ title: "Narrative", reason: "1 of 2 retrieved · incomplete (403)" }]]]);
  const copy = { id: "copy", kind: "document", title: "Hip X-ray", source: "epic", documentNumbers: ["7"], attachments: [{ title: "PDF", available: false }] };
  assert.ok(receivedFiles({ ...db, nodes: [copy] }, "epic").partial.has("copy"));
  assert.equal(receivedFiles({ ...db, nodes: [copy, { ...copy, id: "text", attachments: [{ title: "Text", available: true }] }] }, "epic").partial.size, 0);
  report.attachments.push({ title: "Narrative", available: true });
  assert.equal(receivedFiles(db, "epic").partial.size, 0);
});

test("a note the source sent without a file is told apart from one the import lost, including in older saves", () => {
  const reason = "The source sent no file. Its stated reason: unknown";
  const db = loadWorkspace({ nodes: [
    { id: "empty", kind: "document", title: "Lab report", source: "athena", attachments: [{ title: "Clinical document", available: false, reason }] },
    { id: "lost", kind: "document", title: "Visit note", source: "athena", attachments: [{ title: "Clinical document", available: false, reason: "Attachment returned HTTP 403" }] },
  ], edges: [], sources: { athena: {} } });
  const { partial } = receivedFiles(db, "athena");
  assert.deepEqual(partial.get("empty"), [{ title: "Clinical document", reason, absent: true }]);
  assert.deepEqual(partial.get("lost"), [{ title: "Clinical document", reason: "Attachment returned HTTP 403" }]);
});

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

test("source sections follow the latest visit instead of an import or future appointment date", () => {
  const wrap = (name, dates, lastSync) => ({ source: { name, lastSync }, visits: dates.map(([date, encounterStatus]) => ({ visit: { date, encounterStatus } })) });
  const oldSource = wrap("Previous city", [["2027-04-03", "planned"], ["2024-04-03", "finished"]], "2026-12-12");
  const recentSource = wrap("Current city", [["2026-06-02", "finished"]], "2026-06-03");
  const emptySource = wrap("No visits", [], "2026-12-12");
  assert.deepEqual(recordSourceOrder([emptySource, oldSource, recentSource]), [recentSource, oldSource, emptySource]);
  const day = (date, encounterStatus = "finished") => ({ date, encounterStatus });
  assert.deepEqual(recordSpan([day("2023-06-02"), day("2020-06-09"), day("2019-01-01", "cancelled"), day("2027-01-01"), day("")], "2026-12-13"), ["2020-06-09", "2023-06-02"]);
  assert.equal(recordSpan([], "2026-12-13"), null);
});

test("older Epic sandbox profiles display the test hospital without changing source identity", () => {
  const db = seed(true, true);
  const issuer = "https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4";
  Object.assign(db.sources.epic, { name: "Epic sandbox", issuer, patientId: "test-chart" });
  loadWorkspace(db);
  assert.equal(db.sources.epic.name, "Epic Hospital System");
  assert.equal(db.sources.epic.sandbox, true);
  assert.equal(db.sources.epic.vendor, "Epic");
  assert.equal(db.sources.epic.issuer, issuer);
  assert.equal(db.sources.epic.patientId, "test-chart");
  assert.equal(db.sources.athena.name, "Test health system");
});

test("both graph perspectives point to the same original evidence", () => {
  const db = seed(),
    p = filteredMap(db, { problemIds: ["dizzy"], view: "problems" }),
    body = filteredMap(db, { problemIds: ["dizzy"], view: "systems", system: "heart" });
  assert.deepEqual(new Set(p.nodes.map(n => n.id)), new Set(["dizzy", ids.cardio, ids.review,
    ids.bp, ids.rx, ids.dose, "htn", "epic/DocumentReference/assessment", "athena/DocumentReference/assessment"]));
  assert.deepEqual(p.edges.filter(e => e.from === "dizzy").map(e => e.to), [ids.cardio, ids.review]);
  const expand = selected => filteredMap(db, { problemIds: ["dizzy"], view: "problems", selected });
  const result = expand(ids.cardio).nodes.find((n) => n.id === ids.bp);
  const med = expand(ids.review);
  assert.ok(med.edges.some(e => e.from === ids.review && e.to === ids.rx && e.label === "effect considered"));
  assert.ok(med.edges.some(e => e.from === ids.dose && e.to === ids.rx));
  assert.ok(related(db, ids.review).some(n => n.id === ids.dose));
  assert.deepEqual(med.nodes, p.nodes);
  assert.equal(expand(ids.cardio).edges.filter(e => [e.from, e.to].includes("dizzy")).length, 2);
  assert.ok(result);
  assert.equal(result, body.nodes.find((n) => n.id === ids.bp));
  assert.equal(new Set(db.nodes.map((n) => n.id)).size, db.nodes.length);
  const investigation = db.edges.find((e) => e.label === "investigated");
  assert.ok(body.edges.includes(investigation));
  assert.ok(!p.edges.includes(investigation));
  const ev = db.nodes.find((n) => n.id === investigation.evidence);
  assert.equal(ev.raw.resourceType, "DocumentReference");
  assert.match(Buffer.from(ev.attachments[0].data, "base64").toString(), /Cause remains open/);
  const s = { focus: "dizzy", selected: "dizzy", view: "problems", zoom: 1, panX: 0, panY: 0, labels: true };
  renderMap(p, s);
  const [x, y] = s.positions.dizzy;
  Object.assign(s, { view: "systems", focus: "heart", anchor: { id: "dizzy", x, y } });
  renderMap(body, s);
  assert.deepEqual(s.positions.dizzy, [x, y]);
  assert.equal(generateBrief(db, "dizzy").length, 4);
  assert.equal(related(db, "dizzy").filter((n) => n.id === ids.bp).length, 1);
  const old = structuredClone(db);
  old.edges.push(edge("dizzy", ids.rx, "effect considered", "athena/DocumentReference/assessment"));
  const personal = structuredClone(old);
  personal.demo = false;
  assert.deepEqual(loadWorkspace(personal).edges, old.edges);
  assert.deepEqual(loadWorkspace(loadWorkspace(old)).edges, db.edges);
});

test("problem selection combines evidence once without inheriting other problems through shared records", () => {
  const db = seed();
  const graph = (problemIds, system = "") => filteredMap(db, { problemIds, view: "systems", system });
  const dizzy = graph(["dizzy"]),
    pressure = graph(["pressure-question"]),
    both = graph(["dizzy", "pressure-question"]);
  assert.deepEqual(
    new Set(both.nodes.map((n) => n.id)),
    new Set([...dizzy.nodes, ...pressure.nodes].map((n) => n.id)),
  );
  assert.equal(both.nodes.filter((n) => n.id === ids.bp).length, 1);
  assert.equal(both.nodes.some((n) => n.id === "knee-pain"), false);
  assert.equal(pressure.nodes.some((n) => n.id === ids.dose), false);
  assert.ok(
    both.edges.every((e) => both.nodes.some((n) => n.id === e.from) && both.nodes.some((n) => n.id === e.to)),
  );
  assert.deepEqual(graph([]).nodes, []);
  assert.deepEqual(graph(["knee-pain"], "heart").nodes, []);
  db.nodes.push({ id: "unsorted", kind: "problem", title: "Still figuring this out", source: "journal" });
  assert.deepEqual(graph(["unsorted"]).nodes.map((n) => n.id), ["unsorted"]);
  const old = { nodes: [{ id: "heart", kind: "system", title: "Cardiovascular" }], edges: [] };
  includeBodyAreas(old);
  includeBodyAreas(old);
  assert.equal(old.nodes.length, 18);
  assert.equal(old.nodes.find((n) => n.id === "heart").text, "Cardiology");
  assert.equal(old.edges.length, 0);
  assert.ok(seed(true).nodes.every((n) => n.kind === "system"));
});

test("map years use dated evidence and resolution dates", () => {
  const db = seed(), root = "sample-ankle";
  const branch = (year, resolved) => filteredMap(snapshot(db, year, resolved), { problemIds: [root], view: "problems" });
  assert.deepEqual(branch(2023, false).nodes.map(n => n.id), [root]);
  assert.equal(branch(2024, false).nodes.length, 2);
  assert.equal(branch(2025, false).nodes.length, 0);
  assert.equal(branch(null, true).nodes.length, 3);
  db.edges.find(e => e.to === "sample-ankle-visit").enteredAt = "2026-02-01";
  assert.equal(branch(2024, true).nodes.length, 1);
  assert.equal(resolvedAt({ resolved: true }, 2024), false);
  assert.ok(!snapshot(db, 2023, true).nodes.some(n => n.id === "dizzy"));
  const records = filteredMap(db, { view: "problems", allNodes: true });
  assert.deepEqual(new Set(records.nodes), new Set(db.nodes.filter(n => n.kind !== "system")));
  const all = filteredMap(db, { view: "systems", allNodes: true });
  assert.equal(all.nodes.length, db.nodes.length);
  assert.equal(all.edges.length, db.edges.length);
});

test("focus follows the selected records even when the owning problem is hidden", () => {
  const db = seed(), visible = snapshot(db, null, false);
  const graph = filteredMap(visible, { view: "problems", allNodes: true });
  const roots = db.nodes.filter(n => ["problem", "condition"].includes(n.kind)).map(n => n.id);
  const branches = problemBranches(visible, graph, roots);
  const hidden = () => problemBranches(db, db, ["sample-ankle"]);
  const ankle = focusBranch(graph, branches, ["sample-ankle-visit"], "dizzy", hidden);
  assert.equal(ankle.label, "sample-ankle-visit");
  assert.ok(ankle.ids.has("sample-ankle-recovery"));
  assert.ok(!ankle.ids.has(ids.review));
  assert.equal(focusBranch(graph, branches, [ids.bp], "pressure-question", hidden).owner, "pressure-question");
  assert.equal(focusBranch(graph, branches, [ids.bp, ids.cardio], "pressure-question", hidden).owner, "dizzy");
  const loose = { nodes: ["a","b","c"].map(id => ({id})), edges: [{from:"a", to:"b"}] };
  assert.deepEqual(focusBranch(loose, new Map(), ["a"], null, () => new Map()).ids, new Set(["a","b"]));
  assert.deepEqual(focusBranch(loose, new Map(), ["c"], null, () => new Map()).ids, new Set(["c"]));
});

// Epic sends IDs longer than the 64 characters FHIR allows.
const longId = "impression".padEnd(88, "x");
test("overview focus includes shared evidence and the care window preserves its path", () => {
  const db = seed();
  const graph = filteredMap(db, { view: "problems", allNodes: true });
  const roots = db.nodes.filter(n => n.kind === "problem").map(n => n.id);
  const branches = problemBranches(db, graph, roots);
  assert.ok(branches.get("dizzy").has(ids.dose));
  assert.ok(branches.get("dizzy").has(ids.bp));
  assert.ok(branches.get("pressure-question").has(ids.bp));
  assert.ok(!branches.get("pressure-question").has(ids.dose));
  assert.ok(!branches.get("dizzy").has("knee-pain"));
  const recent = inCareWindow(graph, roots, 2, "2026-11-28");
  assert.ok(recent.nodes.some(n => n.id === "sample-ankle")); // Context for the 2025 note.
  assert.ok(!recent.nodes.some(n => n.id === "sample-ankle-visit")); // Visit was in January 2024.
  assert.ok(recent.evidence.has("sample-ankle-recovery"));
  const older = filteredMap(snapshot(db, 2024, true), { view: "problems", allNodes: true });
  assert.ok(!inCareWindow(older, roots, 2, "2024-12-31").nodes.some(n => n.id === ids.dose));
});

for (const provider of ["epic", "athena"]) {
  test(provider + " mocked SMART grant, patient boundary, attachments, idempotent reimport", async (t) => {
    const envKey = provider.toUpperCase() + "_CLIENT_ID", old = process.env[envKey];
    process.env[envKey] = "unit-test";
    const scopeKey = provider.toUpperCase() + "_SCOPES", oldScopes = process.env[scopeKey];
    process.env[scopeKey] = "launch/patient patient/Patient.read patient/ServiceRequest.read";
    // The Epic sandbox registration is the wide one. The test below covers what a real hospital is asked for.
    const oldMode = process.env.SMART_ENV;
    if (provider === "epic") process.env.SMART_ENV = "sandbox";
    const orig = globalThis.fetch;
    t.after(() => {
      globalThis.fetch = orig;
      if (oldMode === undefined) delete process.env.SMART_ENV;
      else process.env.SMART_ENV = oldMode;
      if (old === undefined) {
        delete process.env[envKey];
      } else process.env[envKey] = old;
      if (oldScopes === undefined) delete process.env[scopeKey];
      else process.env[scopeKey] = oldScopes;
    });
    const issuer = smart.configuration(provider).issuer,
      identity = "https://auth.example",
      pid = provider === "athena" ? "a-1366.E-42" : "123";
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    let launch, foreign = false, hits = 0;
    const reads = [];
    globalThis.fetch = async (input, options = {}) => {
      const u = new URL(input), json = (v) => Response.json(v);
      if (u.pathname.endsWith("smart-configuration")) {
        return json({
          authorization_endpoint: identity + "/authorize",
          token_endpoint: identity + "/token",
          issuer: identity,
          jwks_uri: identity + "/keys",
        });
      }
      if (u.pathname === "/keys") {
        return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "unit", use: "sig" }] });
      }
      if (u.pathname === "/token") {
        assert.equal(
          createHash("sha256").update(options.body.get("code_verifier")).digest("base64url"),
          launch.searchParams.get("code_challenge"),
        );
        const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url"),
          jwt = enc({ alg: "RS256", kid: "unit" }) + "." +
            enc({
              iss: identity,
              aud: "unit-test",
              nonce: launch.searchParams.get("nonce"),
              exp: Date.now() / 1000 + 100,
            });
        return json({
          patient: foreign ? "a-999.E-12" : pid,
          access_token: "fixture-bearer",
          scope: "launch/patient patient/Encounter.read patient/Observation.rs",
          id_token: jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), privateKey).toString("base64url"),
        });
      }
      assert.equal(options.method || "GET", "GET");
      assert.equal(options.headers.Authorization, "Bearer fixture-bearer");
      reads.push(u.href);
      if (u.pathname.endsWith("/Patient/" + pid)) {
        return json({ resourceType: "Patient", id: pid, birthDate: "1952-01-28", name: [{ text: "Sample patient" }] });
      }
      if (u.pathname.endsWith("/Binary/doc")) {
        return new Response("Clinical assessment excerpt.", { headers: { "content-type": "text/plain" } });
      }
      if (u.pathname.endsWith("/Binary/narrative")) {
        assert.equal(options.headers.Accept, "text/html");
        return new Response("<p>No acute findings.</p>", { headers: { "content-type": "text/html" } });
      }
      // Served only inside a FHIR Binary.
      if (u.pathname.endsWith("/Binary/wrapped")) {
        return options.headers.Accept === "application/pdf" ? new Response(null, { status: 400 }) : new Response(JSON.stringify({
          resourceType: "Binary", contentType: "application/pdf", data: Buffer.from("%PDF").toString("base64") }), { headers: { "content-type": "application/fhir+json" } });
      }
      if (u.pathname.endsWith("/Binary/denied")) return new Response(null, { status: 403 });
      if (u.pathname.endsWith("/Binary/image")) return new Response("png", { headers: { "content-type": "image/png" } });
      if (u.pathname.endsWith("/Media/key")) {
        return json({ resourceType: "Media", id: "key", content: { contentType: "image/png", url: "Binary/image", title: "Study Image" } });
      }
      if (u.pathname.endsWith("/Media/foreign")) {
        return json({ resourceType: "Media", id: "foreign", subject: { reference: "Patient/other" }, content: { url: "Binary/image" } });
      }
      if (u.pathname.endsWith("/Observation/" + longId)) {
        return json({ resourceType: "Observation", id: longId, subject: { reference: "Patient/" + pid },
          code: { text: "Impression" }, valueString: "Normal study.", hasMember: [{ reference: "Observation/finding", display: "TESTS - WALL MOTION - NORMAL" }] });
      }
      if (u.pathname.endsWith("/Observation/finding")) {
        return json({ resourceType: "Observation", id: "finding", subject: { reference: "Patient/" + pid }, code: { text: "Wall motion" } });
      }
      if (u.pathname.endsWith("/Observation/foreign")) {
        return json({ resourceType: "Observation", id: "foreign", subject: { reference: "Patient/other" }, valueString: "Not mine" });
      }
      if (provider === "epic" && u.pathname.endsWith("/Encounter/referenced")) {
        return json({ resourceType: "Encounter", id: "referenced", subject: { reference: "Patient/" + pid } });
      }
      if (provider === "epic" && u.pathname.endsWith("/Encounter/foreign")) {
        return json({ resourceType: "Encounter", id: "foreign", subject: { reference: "Patient/other" } });
      }
      if (u.pathname.endsWith("/ServiceRequest/referral")) {
        return json({ resourceType: "ServiceRequest", id: "referral", subject: { reference: "Patient/" + pid },
          encounter: { reference: "Encounter/order-visit" }, code: { text: "Physical therapy referral" } });
      }
      if (u.pathname.endsWith("/Encounter/order-visit")) {
        return json({ resourceType: "Encounter", id: "order-visit", subject: { reference: "Patient/" + pid } });
      }
      assert.equal(u.searchParams.get("patient"), pid);
      const t = u.pathname.split("/").pop(), subject = { reference: "Patient/" + pid };
      if (u.searchParams.get("category") === "reason-for-visit") {
        return json({ resourceType: "Bundle", entry: [{ resource: { resourceType: "Condition", id: "reason", subject,
          category: [{ coding: [{ code: "reason-for-visit" }] }], code: { text: "Rash" },
          encounter: { reference: "Encounter/visit" } } }] });
      }
      if (t === "Condition") {
        return new Response(JSON.stringify({ resourceType: "OperationOutcome", issue: [{ diagnostics: "Not shared with patients." }] }), { status: 403 });
      }
      // athenahealth refuses a medication search that does not say which kinds of record.
      if (provider === "athena" && t === "MedicationRequest" && !u.searchParams.get("intent")?.split(",").includes("order")) {
        return new Response(JSON.stringify({ resourceType: "OperationOutcome", issue: [{ diagnostics: "One of the required parameter combinations [[patient,intent],[_id]] was not provided." }] }), { status: 400 });
      }
      const doc = {
        id: "note",
        resourceType: t,
        subject,
        content: [{ attachment: { url: "Binary/doc", contentType: "text/plain" } }],
        context: { encounter: [{ reference: "Encounter/visit" }] },
      };
      if (t === "Observation" && !u.searchParams.has("page")) {
        return json({
          resourceType: "Bundle",
          entry: [],
          link: [{ relation: "next", url: u.href + "&page=2" }],
        });
      }
      if (t === "Observation") hits++;
      const other = { reference: "Patient/other" }, mine = { reference: "Patient/" + pid };
      if (t === "AllergyIntolerance") {
        return json({ resourceType: "Bundle", entry: [mine, other].map((patient, i) => ({ resource: { resourceType: t, id: ["mine", "wrong"][i],
          patient, code: { text: "Penicillin" }, reaction: [{ manifestation: [{ text: "Hives" }] }] } })) });
      }
      if (t === "Appointment") {
        return json({ resourceType: "Bundle", entry: [mine, other].map((actor, i) => ({ resource: { resourceType: t, id: ["mine", "wrong"][i],
          status: "booked", start: "2026-12-20T15:00:00Z", participant: [{ actor }, { actor: { reference: "Practitioner/1", display: "Dr. Lee" } }] } })) });
      }
      const r = t === "DocumentReference"
        ? doc
        : { id: t === "Encounter" ? "visit" : "item", resourceType: t, subject };
      if (t === "MedicationRequest") r.encounter = { reference: "Encounter/visit" };
      if (provider === "epic" && ["DiagnosticReport", "Observation"].includes(t)) r.encounter = { reference: "Encounter/referenced" };
      if (t === "ServiceRequest") {
        r.encounter = { reference: "Encounter/visit" };
        r.code = { text: "Imaging request" };
      }
      if (t === "DocumentReference") {
        if (provider === "epic") r.context.encounter.push({ reference: "Encounter/foreign" });
        r.context.related = [{ reference: `${issuer}/ServiceRequest/referral/_history/3` },
          { reference: "https://other.example/ServiceRequest/referral" }];
      }
      if (t === "DiagnosticReport") {
        r.basedOn = [{ reference: "ServiceRequest/item" }];
        if (provider === "epic") {
          r.result = [{ reference: "Observation/" + longId, display: "Impression" }, { reference: "Observation/foreign" }];
          r.media = [{ link: { reference: "Media/key" } }, { link: { reference: "Media/foreign" } }];
        }
        r.presentedForm = [{ url: "Binary/narrative", contentType: "text/html", title: "Narrative" },
          { url: "Binary/denied", contentType: "application/pdf" }, { url: "Binary/wrapped", contentType: "application/pdf", title: "Copy" },
          { url: "https://other.example/Binary/narrative", contentType: "text/html", title: "Outside" },
          { contentType: "application/octet-stream", title: "Absent", _data: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }];
      }
      return json({
        resourceType: "Bundle",
        entry: [{ resource: r }, {
          resource: { ...r, id: "wrong", subject: { reference: "Patient/other" } },
        }],
      });
    };
    const session = "one-local-session", db = seed(true);
    db.sources[provider] = { ...vendors[provider], mode: "Unconnected", lastSync: null };
    // Each vendor's test patient is someone else, so test mode saves a chart with another birth date.
    if (provider === "epic") db.birthDate = "1987-09-12";
    const start = async () => {
      launch = new URL(await smart.begin(provider, session, "http://localhost:5173/oauth/callback"));
      return new URLSearchParams({ code: "fake-code", state: launch.searchParams.get("state") });
    };
    for (let i = 0; i < 2; i++) {
      const q = await start();
      assert.equal(launch.searchParams.get("code_challenge_method"), "S256");
      assert.doesNotMatch(launch.searchParams.get("scope"), /write/);
      await assert.rejects(smart.receive(q, "other-session"), /expired/);
      const key = await smart.receive(q, session), preview = smart.preview(key, session);
      assert.equal(preview.name, "Sample patient");
      await assert.rejects(smart.receive(q, session), /expired/);
      smart.confirm(key, session, db);
      if (i) continue;
      // Refreshing from the portal must keep what the patient added to a visit.
      const visit = db.nodes.find((n) => n.kind === "visit") || db.nodes.find((n) => n.source === provider);
      db.nodes.push({ id: "my-problem", kind: "problem", title: "Back pain", source: "journal" });
      db.edges.push({ id: "my-tag", from: "my-problem", to: visit.id, label: "discussed at", enteredBy: db.patient });
      db.visitStories = { [visit.id]: { diagnosis: "Not sure yet" } };
    }
    const [taggedVisit] = Object.keys(db.visitStories);
    assert.ok(db.nodes.some((n) => n.id === taggedVisit));
    assert.deepEqual(db.visitStories[taggedVisit], { diagnosis: "Not sure yet" });
    assert.equal(db.edges.filter((e) => e.from === "my-problem" && e.to === taggedVisit).length, 1);
    const observationSearches = new Set(reads.filter((url) => url.includes("/Observation?")).map((url) => new URL(url).searchParams.get("category")));
    assert.equal(hits, 2 * observationSearches.size);
    assert.equal(observationSearches.has("imaging"), provider === "epic");
    assert.match(
      Object.entries(db.sources[provider].coverage).find(([k]) => k.startsWith("Condition"))[1],
      /incomplete/,
    );
    assert.equal(Object.entries(db.sources[provider].refusals).find(([name]) => name.startsWith("Condition"))[1], "Not shared with patients.");
    assert.deepEqual(db.sources[provider].granted, ["Encounter", "Observation"]);
    assert.equal(Buffer.from(db.nodes.find((n) => n.id.endsWith("/DiagnosticReport/item")).attachments.find((a) => a.title === "Copy").data, "base64").toString(), "%PDF");
    assert.ok(db.nodes.filter((n) => n.source === provider).every((n) => n.searches.every((name) => name in db.sources[provider].coverage)));
    assert.equal(db.nodes.filter((n) => n.kind === "document").length, 1);
    assert.equal(db.nodes.find((n) => n.kind === "document").text, "Clinical assessment excerpt.");
    const files = db.nodes.find((n) => n.id.endsWith("/DiagnosticReport/item")).attachments;
    assert.equal(Buffer.from(files[0].data, "base64").toString(), "<p>No acute findings.</p>");
    assert.deepEqual(files.map(({ title, available, reason }) => [title, available, reason]), [
      ["Narrative", true, undefined], ["Report", false, "Attachment returned HTTP 403"], ["Copy", true, undefined],
      ["Outside", false, "External attachment was not retrieved"], ["Absent", false, "The source sent no file. Its stated reason: unknown"],
      ...(provider === "epic" ? [["Study Image", true, undefined], ["Study image", false, "Study image unavailable"]] : []),
    ]);
    assert.equal(reads.filter((url) => url.endsWith("/Binary/narrative")).length, 2);
    assert.ok(db.edges.some((e) => e.label === "recorded at"));
    assert.ok(sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/visit")).records.some((n) => n.kind === "treatment"));
    assert.ok(!db.nodes.some((n) => n.id.endsWith("/wrong")));
    assert.equal(reads.some((url) => url.includes("/AllergyIntolerance?")), provider === "epic");
    assert.equal(db.sources[provider].coverage["Referenced orders and referrals"], "1 of 1 retrieved");
    assert.equal(reads.filter(url => url.endsWith("/ServiceRequest/referral")).length, 2);
    assert.equal(reads.filter(url => url.includes("/ServiceRequest?patient=")).length, 2);
    assert.ok(db.edges.some(e => e.from.endsWith("/ServiceRequest/referral") && e.to.endsWith("/Encounter/order-visit")));
    assert.ok(db.nodes.some(n => n.kind === "request" && n.id.endsWith("/ServiceRequest/item")));
    assert.match(db.sources[provider].coverage.MedicationRequest, /^1 retrieved(?!.*\b400\b)/);
    if (provider === "epic") {
      assert.equal(db.sources.epic.coverage["Condition · reason-for-visit"], "1 retrieved");
      assert.ok(sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/visit")).records.some((n) => n.title === "Rash"));
      assert.equal(reads.filter(url => url.endsWith("/Encounter/referenced")).length, 2);
      assert.match(db.sources.epic.coverage["Referenced visits"], /^2 of 3 retrieved · incomplete/);
      const recovered = sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/referenced"));
      assert.equal(recovered.records.filter(n => n.raw?.encounter?.reference === "Encounter/referenced").length, 2);
      assert.ok(!db.nodes.some((n) => n.id.endsWith("/foreign")));
      assert.equal(db.nodes.find((n) => n.id.endsWith("/Observation/" + longId)).text, "Normal study. · WALL MOTION: NORMAL");
      assert.ok(db.nodes.some((n) => n.id.endsWith("/Observation/finding")));
      assert.match(db.sources.epic.coverage["Referenced results"], /^2 of 3 retrieved · incomplete/);
      assert.equal(reads.filter((url) => new URL(url).searchParams.get("type") === "11502-2").length, 2);
      assert.equal(reads.filter((url) => url.endsWith("/Binary/doc")).length, 2, "a document found by two searches is downloaded once per import");
      const allergy = db.nodes.find((n) => n.id.endsWith("/AllergyIntolerance/mine"));
      assert.deepEqual([allergy.kind, allergy.title, allergy.text], ["background", "Allergy · Penicillin", "Hives"]);
      const appointment = db.nodes.find((n) => n.id.endsWith("/Appointment/mine"));
      assert.deepEqual([appointment.date, appointment.author], ["2026-12-20", "Dr. Lee"]);
    }
    if (provider === "athena" && !smart.configuration(provider).sandbox) {
      foreign = true;
      const n = reads.length;
      await assert.rejects(smart.receive(await start(), session), /Campbell Clinic/);
      assert.equal(reads.length, n);
    }
  });
}

test("the health system list updates itself from the vendors and keeps the old one when that fails", async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), "aster-directory-")), never = 2 ** 31 - 1;
  t.after(async () => {
    // Back to the shipped list for the other tests.
    directory.keepFresh(path.join(folder, "none"), { wait: never, every: never });
    await rm(folder, { recursive: true, force: true });
  });
  const lists = (count) => ({
    epic: { entry: Array.from({ length: count }, (_, i) => [
      { fullUrl: "urn:o" + i, resource: { resourceType: "Organization", name: "Lakeview Epic " + i, address: [{ state: "WI" }], endpoint: [{ reference: "urn:e" + i }] } },
      { fullUrl: "urn:e" + i, resource: { resourceType: "Endpoint", status: "active", address: "https://epic" + i + ".example/R4" } },
    ]).flat() },
    athena: { entry: Array.from({ length: count }, (_, i) => [
      { resource: { resourceType: "Endpoint", id: "a" + i, status: "active", address: "https://api.example/" + i + "/brand/1/fhir/r4" } },
      { resource: { resourceType: "Organization", name: "Hillside Athena " + i, address: [{ city: "Memphis", state: "TN" }], endpoint: [{ reference: "Endpoint/a" + i }] } },
    ]).flat() },
  });
  const vendor = (count, status = 200) => async (url) => ({ ok: status === 200, status, json: async () => lists(count)[url.includes("epic") ? "epic" : "athena"] });
  const to = path.join(folder, "health-systems.json.gz");
  await assert.rejects(directory.build(to, { get: vendor(3) }), /incomplete/);
  assert.equal(existsSync(to), false, "a list cut short is never saved");
  await assert.rejects(directory.build(to, { get: vendor(600, 503) }), /answered 503/);

  let calls = 0, works = true;
  const check = directory.keepFresh(folder, { days: 0, wait: never, every: never, update: (file) => { calls++; return works ? directory.build(file, { get: vendor(600) }) : Promise.reject(Error("offline")); } });
  assert.equal(await check(), true);
  assert.equal(directory.search("hillside athena 42")[0].name, "Hillside Athena 42");
  assert.equal(directory.search("campbell clinic").length, 0, "the new list replaces the old one");
  works = false;
  assert.equal(await check(), false);
  assert.equal(directory.search("lakeview epic 7")[0].name, "Lakeview Epic 7", "a failed update keeps the list already here");

  const weekly = directory.keepFresh(folder, { wait: never, every: never, update: () => { calls++; return Promise.reject(Error("not due")); } });
  assert.equal(await weekly(), false);
  assert.equal(calls, 2, "a list from today is not downloaded again");
});

test("an athenahealth chart from the shared sign-in is matched to its practice by brand and chart-sharing group", () => {
  const site = (p, b, c) => `https://api.platform.athenahealth.com/${p}/brand/${b}/csg/${c}/fhir/r4`;
  const rows = [["athena", site(7, 1, 21), "River Clinic", "TN", []], ["athena", site(8, 1, 1), "Hill Clinic", "TN", []],
    ["athena", site(8, 2, 5), "Lake Clinic", "TN", []], ["epic", "https://epic.example/R4", "Seven", "WI", []]];
  assert.equal(directory.athenaPractice({ practice: "7" }, rows).issuer, site(7, 1, 21));
  assert.equal(directory.athenaPractice({ practice: "8", brands: ["2"], groups: ["5"] }, rows).name, "Lake Clinic");
  assert.equal(directory.athenaPractice({ practice: "8", groups: ["1"] }, rows).name, "Hill Clinic");
  // Brand 0 says nothing. Two places are left, so neither is guessed.
  assert.equal(directory.athenaPractice({ practice: "8", brands: ["0"] }, rows), null);
  assert.equal(directory.athenaPractice({ practice: "9" }, rows), null);
  // The Epic search lists only places on Epic.
  const listed = directory.index(rows);
  assert.deepEqual(directory.search("seven", listed, 20, "epic").map(({ name }) => name), ["Seven"]);
  assert.deepEqual(directory.search("river clinic", listed, 20, "epic"), []);
  assert.equal(directory.search("river clinic", listed).length, 1);
  // The shipped list holds Campbell Clinic under practice 1366.
  assert.deepEqual(directory.athenaPractice({ practice: "1366", brands: ["1"], groups: ["21"] }),
    { name: "Campbell Clinic", vendor: "athenahealth", platform: "athena", issuer: vendors.athena.issuer });
});

test("one athenahealth sign-in at the shared server files each chosen chart under its own practice", async (t) => {
  const saved = Object.fromEntries(["ATHENA_CLIENT_ID", "ATHENA_SCOPES", "SMART_ENV"].map((k) => [k, process.env[k]]));
  process.env.ATHENA_CLIENT_ID = "unit-test";
  process.env.ATHENA_SCOPES = "launch/patient patient/Patient.read patient/Encounter.read";
  const orig = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = orig;
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  const identity = "https://auth.example", shared = smart.athenaShared;
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let launch, chart;
  const reads = [];
  globalThis.fetch = async (input, options = {}) => {
    const u = new URL(input), json = (v) => Response.json(v);
    if (u.pathname.endsWith("smart-configuration")) {
      return json({ authorization_endpoint: identity + "/authorize", token_endpoint: identity + "/token", issuer: identity, jwks_uri: identity + "/keys" });
    }
    if (u.pathname === "/keys") return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "unit", use: "sig" }] });
    if (u.pathname === "/token") {
      const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url"),
        jwt = enc({ alg: "RS256", kid: "unit" }) + "." + enc({ iss: identity, aud: "unit-test", nonce: launch.searchParams.get("nonce"), exp: Date.now() / 1000 + 100 });
      return json({ patient: chart.pid, ah_practice: chart.practice ?? "a-1.Practice-" + /^a-(\d+)/.exec(chart.pid)[1], ah_brand: chart.brand,
        access_token: "fixture-bearer", id_token: jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), privateKey).toString("base64url") });
    }
    reads.push(u.href);
    if (u.pathname.endsWith("/Patient/" + chart.pid)) {
      return json({ resourceType: "Patient", id: chart.pid, birthDate: "1952-01-28", name: [{ text: "Sample patient" }], extension: chart.extension || [],
        ...(chart.organization ? { managingOrganization: { display: chart.organization } } : {}) });
    }
    const type = u.pathname.split("/").pop();
    if (type === "Encounter") return json({ resourceType: "Bundle", entry: [{ resource: { resourceType: "Encounter", id: "visit-" + chart.pid, subject: { reference: "Patient/" + chart.pid } } }] });
    return json({ resourceType: "Bundle", entry: [] });
  };
  const session = "shared-login-session", db = seed(true);
  // Campbell Clinic is already in the list. The chart from it must land there, not in a copy.
  const campbell = directory.connectionId("athena", vendors.athena.issuer);
  db.sources[campbell] = { ...directory.athenaPractice({ practice: "1366" }), mode: "Unconnected", lastSync: null };
  const signIn = async (source = smart.athenaLogin) => {
    launch = new URL(await smart.begin("athena", session, "http://localhost:5173/oauth/callback", source));
    return smart.receive(new URLSearchParams({ code: "fake-code", state: launch.searchParams.get("state") }), session);
  };

  chart = { pid: "a-1366.E-42", brand: "a-1366.Brand-1", extension: [{ url: "ahChartSharingGroup", valueReference: { reference: "Organization/a-1366.CSG-21" } }] };
  const first = await signIn();
  assert.equal(launch.searchParams.get("aud"), shared.production);
  assert.ok(reads.every((url) => url.startsWith(shared.production + "/")), "the shared token reads the shared server");
  assert.equal(smart.preview(first, session).source, campbell);
  assert.deepEqual(smart.confirm(first, session, db), { source: campbell, platform: "athena", count: 1, added: 1, incomplete: true });
  assert.equal(db.sources[campbell].patientId, "a-1366.E-42");
  assert.ok(db.nodes.some((n) => n.source === campbell && n.id === campbell + "/Encounter/visit-a-1366.E-42"));

  // A second practice the list does not know becomes a health system of its own.
  chart = { pid: "a-424242.E-7", brand: "a-424242.Brand-0", organization: "Lakeside Family Medicine" };
  const second = await signIn();
  const filed = smart.confirm(second, session, db), lakeside = db.sources[filed.source];
  assert.notEqual(filed.source, campbell);
  assert.deepEqual([lakeside.name, lakeside.platform, lakeside.issuer, lakeside.practice, lakeside.patientId],
    ["Lakeside Family Medicine", "athena", shared.production, "424242", "a-424242.E-7"]);
  assert.ok(db.nodes.some((n) => n.source === filed.source && n.id.endsWith("/Encounter/visit-a-424242.E-7")));
  assert.equal(db.sources[campbell].patientId, "a-1366.E-42", "the first practice keeps its own chart");

  // Signing in again and choosing the same chart updates that health system.
  const again = await signIn();
  assert.equal(smart.confirm(again, session, db).source, filed.source);
  assert.equal(Object.values(db.sources).filter((source) => source.practice === "424242").length, 1);

  // Its own Connect button signs in at the shared server and accepts only that practice's chart.
  await signIn(lakeside);
  assert.equal(launch.searchParams.get("aud"), shared.production);
  chart = { pid: "a-1366.E-42" };
  await assert.rejects(signIn(lakeside), /Lakeside Family Medicine/);

  // The token's practice must agree with the patient ID.
  chart = { pid: "a-1366.E-42", practice: "a-1.Practice-99" };
  await assert.rejects(signIn(), /which practice/);

  // The per-practice address still refuses a chart from another practice.
  chart = { pid: "a-424242.E-7" };
  await assert.rejects(signIn(db.sources[campbell]), /Campbell Clinic/);

  // Test mode signs in at the vendor's preview server and keeps the test system.
  process.env.SMART_ENV = "sandbox";
  chart = { pid: "a-80000.E-14545", brand: "a-80000.Brand-0" };
  const practice = seed(true, true), test = await signIn();
  assert.equal(launch.searchParams.get("aud"), shared.sandbox);
  assert.deepEqual(smart.confirm(test, session, practice), { source: "athena", platform: "athena", count: 1, added: 1, incomplete: true });
  assert.equal(practice.sources.athena.patientId, "a-80000.E-14545");
});

test("the health system list groups a vendor's locations by sign-in and finds them by name or city", () => {
  const epic = directory.epicRows({ entry: [
    { fullUrl: "urn:a", resource: { resourceType: "Organization", name: "North Health", address: [{ state: "WI" }], endpoint: [{ reference: "urn:e" }] } },
    { fullUrl: "urn:b", resource: { resourceType: "Organization", name: "Insurer", type: [{ coding: [{ code: "pay" }] }], endpoint: [{ reference: "urn:e" }] } },
    { fullUrl: "urn:c", resource: { resourceType: "Organization", name: "EAST CLINIC", partOf: { reference: "urn:a" }, address: [{ city: "MADISON", state: "WI" }] } },
    { fullUrl: "urn:e", resource: { resourceType: "Endpoint", status: "active", address: "https://north.example/R4/" } },
  ] });
  assert.deepEqual(epic, [["epic", "https://north.example/R4", "North Health", "WI", [["East Clinic", "Madison, WI"]]]]);
  const practice = "https://api.platform.athenahealth.com/77/brand/1/csg/21/fhir/r4";
  const location = (name, city) => ({ resource: { resourceType: "Organization", name, address: [{ city, state: "TN" }], endpoint: [{ reference: "Endpoint/shared" }, { reference: "Endpoint/own" }] } });
  const athena = directory.athenaRows({ entry: [
    { resource: { resourceType: "Endpoint", id: "shared", status: "active", address: "https://api.platform.athenahealth.com/fhir/r4" } },
    { resource: { resourceType: "Endpoint", id: "own", status: "active", address: practice } },
    location("T1 RIVER CLINIC OXFORD", "OXFORD"), location("RIVER CLINIC ARLINGTON", "ARLINGTON"), location("RIVER CLINIC", "MEMPHIS"),
  ] });
  assert.equal(athena.length, 1);
  assert.deepEqual(athena[0].slice(0, 4), ["athena", practice, "River Clinic", "TN"]);
  const rows = directory.index([...epic, ...athena]);
  const names = (query) => directory.search(query, rows).map(({ name, match }) => [name, match]);
  assert.deepEqual(names("north madison"), [["North Health", undefined]]);
  assert.deepEqual(names("river oxford"), [["River Clinic", "T1 River Clinic Oxford · Oxford, TN"]]);
  assert.deepEqual(names("madison"), [["North Health", undefined]]);
  assert.deepEqual(names("orth"), [], "a word matches from its start");
  assert.deepEqual(names("n"), []);
  const spread = [["epic", "https://spread.example", "Spread", "TN, MS", [["Spread East", "MEMPHIS, TN"], ["Spread West", "Oxford, MS"]]],
    ["epic", "https://one.example", "One", "TN", [["A", "Memphis, TN"], ["B", "Memphis, TN"], ["C", "Oxford, MS"]]]];
  assert.equal(directory.whereabouts({ issuer: "https://spread.example" }, [], spread), "TN, MS");
  assert.equal(directory.whereabouts({ issuer: "https://spread.example" }, ["Spread East", "SPREAD EAST", "Spread West"], spread), "Memphis, TN");
  assert.equal(directory.whereabouts({ issuer: "https://one.example" }, [], spread), "Memphis, TN");
  assert.equal(directory.whereabouts({ issuer: "https://unknown.example" }, [], spread), "");
  const shared = [...spread, ["epic", "https://one.example", "Two", "WI", [["D", "Madison, WI"]]]];
  assert.equal(directory.whereabouts({ issuer: "https://one.example", name: "Two" }, [], shared), "Madison, WI");
  assert.equal(directory.whereabouts({ issuer: "https://one.example", name: "Other" }, [], shared), "");
  assert.equal(directory.whereabouts({ name: "two" }, [], shared), "Madison, WI", "a place typed in by hand");
  assert.equal(directory.whereabouts({ name: "Tw" }, [], shared), "");
  const [found] = directory.search("river clinic", rows);
  assert.equal(directory.choose(found.id, found.name, rows).issuer, practice);
  assert.throws(() => directory.choose(found.id, "North Health", rows), /from the list/);
});

test("the shipped list holds both vendors and only secure addresses", () => {
  for (const [query, vendor, issuer] of [["UW Health", "Epic", vendors.epic.issuer], ["Campbell Clinic Oxford", "athenahealth", vendors.athena.issuer]]) {
    const [found] = directory.search(query), chosen = directory.choose(found.id, found.name);
    assert.deepEqual([chosen.vendor, chosen.issuer], [vendor, issuer]);
  }
});

test("two hospitals on one vendor keep separate sign-ins, records and patients", async (t) => {
  const saved = { fetch: globalThis.fetch, client: process.env.EPIC_CLIENT_ID, scopes: process.env.EPIC_SCOPES, mode: process.env.SMART_ENV };
  const put = (name, value) => value === undefined ? delete process.env[name] : process.env[name] = value;
  t.after(() => {
    globalThis.fetch = saved.fetch;
    put("EPIC_CLIENT_ID", saved.client); put("EPIC_SCOPES", saved.scopes); put("SMART_ENV", saved.mode);
  });
  put("EPIC_CLIENT_ID", "unit-test"); put("EPIC_SCOPES", undefined); put("SMART_ENV", "production");
  const db = seed(true), hospitals = ["north", "south"].map((name) => {
    const issuer = "https://" + name + ".example/R4", id = directory.connectionId("epic", issuer);
    db.sources[id] = { name: name + " hospital", vendor: "Epic", platform: "epic", issuer, mode: "Unconnected", lastSync: null };
    return { id, issuer, name };
  });
  let birthDate = "1990-01-02";
  const asked = new Set();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input), base = url.origin;
    if (url.pathname.endsWith("smart-configuration")) return Response.json({ authorization_endpoint: base + "/authorize", token_endpoint: base + "/token" });
    if (url.pathname === "/token") return Response.json({ patient: "same-id", access_token: base });
    assert.equal(options.headers.Authorization, "Bearer " + base, "a token goes only to the hospital that issued it");
    if (url.pathname.endsWith("/Patient/same-id")) return Response.json({ resourceType: "Patient", id: "same-id", birthDate, name: [{ text: "Sample patient" }] });
    const type = url.pathname.split("/").at(-1);
    asked.add([type, url.searchParams.get("category") || url.searchParams.get("type")].filter(Boolean).join(" "));
    return Response.json({ resourceType: "Bundle", entry: type === "Encounter" ? [{ resource: { resourceType: "Encounter", id: "visit", status: "finished",
      type: [{ text: "Visit" }], period: { start: "2026-01-02" }, subject: { reference: "Patient/same-id" } } }] : [] });
  };
  const connect = async ({ id }) => {
    const launch = new URL(await smart.begin(id, "session", "http://localhost:5173/oauth/callback", db.sources[id]));
    return { launch, key: await smart.receive(new URLSearchParams({ code: "c", state: launch.searchParams.get("state") }), "session") };
  };
  for (const hospital of hospitals) {
    const { launch, key } = await connect(hospital);
    assert.equal(launch.searchParams.get("aud"), hospital.issuer);
    assert.doesNotMatch(launch.searchParams.get("scope"), /FamilyMemberHistory|Appointment|QuestionnaireResponse/);
    assert.match(launch.searchParams.get("scope"), /patient\/Media\.read/);
    smart.confirm(key, "session", db);
    assert.equal(db.sources[hospital.id].name, hospital.name + " hospital");
    assert.ok(db.sources[hospital.id].lastSync);
  }
  assert.deepEqual(db.nodes.filter((n) => n.kind === "visit").map((n) => [n.source, n.id]), hospitals.map(({ id }) => [id, id + "/Encounter/visit"]));
  // A real hospital is asked only for APIs that Epic sends out with the app on its own.
  for (const search of ["Appointment", "FamilyMemberHistory", "Condition medical-history", "Condition reason-for-visit", "DocumentReference imaging-result", "Observation genomics"]) {
    assert.ok(!asked.has(search), search);
  }
  for (const search of ["Condition problem-list-item", "DiagnosticReport RAD", "DocumentReference clinical-note", "Observation imaging", "ServiceRequest"]) {
    assert.ok(asked.has(search), search);
  }
  birthDate = "1971-05-06";
  const other = await connect(hospitals[1]);
  assert.throws(() => smart.confirm(other.key, "session", db), /birth date differs/);
  put("SMART_ENV", "sandbox");
  await assert.rejects(smart.begin(hospitals[0].id, "session", "http://localhost", db.sources[hospitals[0].id]), /practice systems/);
});

// A small but real DICOM file, written by the same library hospitals' tools use.
function scanFile(fields) {
  const { DicomDict, DicomMetaDictionary } = dcmjs.data;
  const file = new DicomDict(DicomMetaDictionary.denaturalizeDataset({ MediaStorageSOPClassUID: "1.2.840.10008.5.1.4.1.1.4", MediaStorageSOPInstanceUID: fields.SOPInstanceUID, TransferSyntaxUID: "1.2.840.10008.1.2.1", ImplementationClassUID: "1.2.3" }));
  file.dict = DicomMetaDictionary.denaturalizeDataset({ SOPClassUID: "1.2.840.10008.5.1.4.1.1.4", Modality: "MR", PatientName: "Sample^Pat", PatientBirthDate: "19900102", InstitutionName: "Northside Imaging",
    Rows: 2, Columns: 2, BitsAllocated: 8, BitsStored: 8, HighBit: 7, PixelRepresentation: 0, SamplesPerPixel: 1, PhotometricInterpretation: "MONOCHROME2", _vrMap: { PixelData: "OB" }, PixelData: new Uint8Array([1, 2, 3, 4]).buffer, ...fields });
  return Buffer.from(file.write());
}
function zipFile(entries, { encrypted = false } = {}) {
  const parts = [], directoryParts = [];
  let at = 0;
  for (const [name, data] of entries) {
    const title = Buffer.from(name), packed = deflateRawSync(data), fixed = Buffer.alloc(26);
    fixed.writeUInt16LE(20, 0); fixed.writeUInt16LE(encrypted ? 1 : 0, 2); fixed.writeUInt16LE(8, 4); fixed.writeUInt32LE(crc32(data), 10);
    fixed.writeUInt32LE(packed.length, 14); fixed.writeUInt32LE(data.length, 18); fixed.writeUInt16LE(title.length, 22);
    const local = Buffer.concat([Buffer.from("504b0304", "hex"), fixed, title, packed]), tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    directoryParts.push(Buffer.concat([Buffer.from("504b01021400", "hex"), fixed, tail, title]));
    parts.push(local);
    at += local.length;
  }
  const listing = Buffer.concat(directoryParts), end = Buffer.alloc(22);
  end.write("504b0506", "hex"); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(listing.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, listing, end]);
}

test("scans keep their original files, join their own reports, and stay out until the patient agrees", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "throughline-scans-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const report = (id, title, date, extra) => normalize({ resourceType: "DiagnosticReport", id, code: { text: title }, effectiveDateTime: date, category: [{ coding: [{ code: "RAD" }] }], ...extra }, "north", "epic-north");
  const db = seed(true);
  db.birthDate = "1990-01-02";
  db.nodes.push(report("knee", "MRI Knee", "2026-04-02", { identifier: [{ value: "ACC-1001" }] }), report("spine", "MRI Spine", "2026-05-02"), report("hand", "XR Hand", "2026-05-02"),
    report("reused", "MRI Brain", "2020-01-01", { identifier: [{ value: "ACC-1001" }] }));
  const knee = [1, 2].map((n) => scanFile({ StudyInstanceUID: "1.2.10", SeriesInstanceUID: "1.2.10.1", SOPInstanceUID: "1.2.10.1." + n, InstanceNumber: 3 - n, StudyDescription: "MRI KNEE: left/right", StudyDate: "20260402", AccessionNumber: "ACC-1001" }));
  const spine = scanFile({ StudyInstanceUID: "1.2.20", SeriesInstanceUID: "1.2.20.1", SOPInstanceUID: "1.2.20.1.1", InstanceNumber: 1, NumberOfFrames: 3, StudyDescription: "Spine", StudyDate: "20260502" });
  const stranger = scanFile({ StudyInstanceUID: "1.2.30", SeriesInstanceUID: "1.2.30.1", SOPInstanceUID: "1.2.30.1.1", StudyDate: "20250101", PatientBirthDate: "19550505", PatientName: "Other^Person" });
  const scans = imaging.imports(root), send = (id, data, who = "me") => scans.receive(id, who, Readable.from([data.subarray(0, 50), data.subarray(50)]));
  const id = scans.begin("me");
  await send(id, zipFile([["../../escape.dcm", knee[0]], ["viewer.exe", Buffer.alloc(5000, 7)], ["more/inner.zip", zipFile([["spine", spine]])], ["torn", Buffer.concat([Buffer.alloc(128), Buffer.from("DICM"), Buffer.alloc(60, 9)])]]));
  await send(id, stranger);
  await assert.rejects(send(id, spine, "someone-else"), /expired/);
  const review = scans.review(id, "me", db);
  assert.deepEqual(review.studies.map(({ title, report: match, certain, otherPerson, images }) => [title, match, certain, otherPerson, images]), [
    ["Spine", "epic-north/DiagnosticReport/spine", false, false, 3],
    ["MRI KNEE: left/right", "epic-north/DiagnosticReport/knee", true, false, 1],
    ["MRI", "", undefined, true, 1],
  ]);
  assert.deepEqual([review.skipped, review.unreadable], [1, 1]);
  assert.equal(db.nodes.filter((n) => n.kind === "imaging").length, 0);
  assert.throws(() => scans.save(id, "me", [{ uid: "1.2.10", report: "dizzy" }], db), /report/);
  scans.save(id, "me", [{ uid: "1.2.10", report: "epic-north/DiagnosticReport/knee" }, { uid: "1.2.20", report: "" }], db);
  // The scan nobody picked is gone, and so is the waiting folder.
  const saved = readdirSync(root).sort();
  assert.equal(saved.length, 2);
  assert.match(saved[0], /^2026-04-02 MRI KNEE left right [0-9a-f]{8}$/);
  const node = db.nodes.find((n) => n.id === "imaging/1.2.10");
  assert.deepEqual([node.date, node.author, node.text], ["2026-04-02", "Northside Imaging", "MRI · 1 set · 1 image"]);
  const original = readdirSync(path.join(root, saved[0])).find((name) => name.endsWith(".dcm"));
  assert.deepEqual(await readFile(path.join(root, saved[0], original)), knee[0], "the original is kept byte for byte");

  // A second disc adds the images the first one left out.
  const again = scans.begin("me");
  await send(again, knee[0]);
  await send(again, knee[1]);
  assert.deepEqual(scans.review(again, "me", db).studies.map((study) => [study.saved, study.report]), [[true, "epic-north/DiagnosticReport/knee"]]);
  scans.save(again, "me", [{ uid: "1.2.10", report: "epic-north/DiagnosticReport/knee" }], db);
  assert.equal(db.nodes.filter((n) => n.kind === "imaging").length, 2);
  assert.equal(db.edges.filter((e) => e.label === imaging.imagesFor).length, 1);
  const [study] = imaging.viewerList(root, db.nodes.find((n) => n.id === "imaging/1.2.10")).studies;
  assert.deepEqual(study.series[0].instances.map(({ metadata }) => metadata.InstanceNumber), [1, 2]);
  assert.ok(!JSON.stringify(study).includes("PixelData"));
  // Every frame of a moving scan has its own entry, and the first carries the description.
  const [loop] = imaging.viewerList(root, db.nodes.find((n) => n.id === "imaging/1.2.20")).studies;
  assert.deepEqual(loop.series[0].instances.map(({ url, metadata }) => [url.split("?")[1], metadata.Rows]), [["frame=1", 2], ["frame=2", undefined], ["frame=3", undefined]]);

  // With no report, a scan goes to the hospital it names. The clinic after the name does not make another one.
  const scan = (id, author) => ({ id, kind: "imaging", source: "imaging", author });
  const discs = { sources: { own: { name: "River Clinic" } }, edges: [], nodes: [scan("a", "UW HEALTH - RESEARCH PARK CLINIC"), scan("b", "UW Health"), scan("c", "RIVER CLINIC"),
    scan("d", "THE IMAGING CENTER AT WOLF RIVER"), scan("e", "Imported scan")] };
  placeScans(discs);
  placeScans(discs);
  assert.deepEqual(discs.nodes.map((n) => discs.sources[n.source]?.name), ["UW Health", "UW Health", "River Clinic", "The Imaging Center at Wolf River", undefined]);
  assert.equal(Object.keys(discs.sources).length, 3);

  // A later portal import brings the report. Only a matching number joins it without asking.
  imaging.linkScans(db);
  assert.equal(db.edges.filter((e) => e.label === imaging.imagesFor).length, 1, "a likely match is never joined alone");
  db.nodes.push(report("late", "MRI Spine again", "2026-06-01", { identifier: [{ value: "urn:oid:1.2.20" }] }));
  imaging.linkScans(db);
  assert.equal(db.edges.find((e) => e.from === "imaging/1.2.20")?.to, "epic-north/DiagnosticReport/late");
  assert.equal(db.nodes.find((n) => n.id === "imaging/1.2.20").source, db.nodes.find((n) => n.id === "epic-north/DiagnosticReport/late").source, "a scan joins the source of its report");

  const locked = scans.begin("me");
  await assert.rejects(send(locked, zipFile([["a", knee[0]]], { encrypted: true })), /password/);
  await assert.rejects(send(locked, Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.alloc(300, 1)])), /ZIP/);
  scans.cancel(locked, "me");
  assert.ok(!readdirSync(root).some((name) => name.startsWith(".")));
});

// Pretend hospitals. Loaded into the app's own process, so the whole run is real except for the portals.
const portals = `
  const people = { north: ["Sample Patient", "1990-01-02"], south: ["SAMPLE Q PATIENT", "1990-01-02"], twin: ["Simple Patient", "1990-01-02"], stranger: ["Sample Patient", "1955-05-05"] };
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input), who = url.hostname.split(".")[0];
    if (who === "broken") return new Response("", { status: 404 });
    if (url.pathname.endsWith("smart-configuration")) return Response.json({ authorization_endpoint: url.origin + "/authorize", token_endpoint: url.origin + "/token" });
    if (url.pathname === "/token") return Response.json({ patient: "p", access_token: who });
    if (url.pathname.endsWith("/Patient/p")) return Response.json({ resourceType: "Patient", id: "p", birthDate: people[who][1], name: [{ text: people[who][0] }] });
    const rad = url.pathname.endsWith("/DiagnosticReport") && url.searchParams.get("category") === "RAD";
    return Response.json({ resourceType: "Bundle", entry: rad ? [{ resource: { resourceType: "DiagnosticReport", id: "mri", status: "final", code: { text: "MRI" }, effectiveDateTime: "2026-01-02",
      category: [{ coding: [{ code: "RAD" }] }], subject: { reference: "Patient/p" } } }] : [] });
  };`;

test("one run signs in to each portal once, imports what is clearly the patient's, and stops to ask about the rest", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-run-")), port = await freePort(), db = seed(true), ids = {};
  db.sources = {};
  for (const name of ["north", "south", "broken", "twin", "stranger", "last"]) {
    const issuer = "https://" + name + ".example/R4";
    ids[name] = directory.connectionId("epic", issuer);
    db.sources[ids[name]] = { name, vendor: "Epic", platform: "epic", issuer, mode: "Unconnected", lastSync: null };
  }
  await writeFile(path.join(dir, "personal.json"), JSON.stringify(db));
  const child = spawn(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(portals), "server.mjs"], { env: { ...process.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", SMART_ENV: "production",
    EPIC_CLIENT_ID: "unit-test", EPIC_SCOPES: "", DIRECTORY_REFRESH: "off", PORT: String(port), SHARE_PORT: String(await freePort()), VIEWER_PORT: String(await freePort()) }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => {
    const done = once(child, "exit");
    child.kill();
    await done;
    await rm(dir, { recursive: true, force: true });
  });
  await once(child.stdout, "data");
  const owner = "http://127.0.0.1:" + port, cookie = (await fetch(owner)).headers.get("set-cookie").split(";")[0];
  const post = async (p, b) => {
    const res = await fetch(owner + "/api/" + p, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: JSON.stringify(b) });
    return { status: res.status, ...(await res.json()) };
  };
  const state = async () => (await fetch(owner + "/api/state", { headers: { cookie } })).json();
  const signIn = async (url, answer = "code=c") => (await fetch(owner + "/oauth/import?" + answer + "&state=" + new URL(url).searchParams.get("state"), { headers: { cookie }, redirect: "manual" })).headers.get("location");
  const saved = (s) => s.nodes.filter((n) => n.source);
  const at = async () => (await state()).gather.items.map((item) => item.status);

  assert.equal((await state()).gather, null);
  assert.equal((await post("gather-next", {})).status, 400);
  assert.equal((await post("gather-start", { sources: ["constructor"] })).status, 400);
  await post("gather-start", { sources: [ids.north, ids.south, ids.broken, ids.twin, ids.stranger, ids.last] });

  // The first portal tells the app who the patient is, so the patient checks it.
  const first = await post("gather-next", {});
  assert.equal(new URL(first.url).host, "north.example");
  const ask = await signIn(first.url);
  assert.match(ask, /^\/\?import=/);
  assert.equal(saved(await state()).length, 0, "nothing is saved before the check");
  const key = ask.split("=")[1];
  assert.equal((await post("gather-next", {})).confirm, key, "a closed window can be picked up again");
  assert.equal((await post("confirm", { key })).gather, true);

  // The second is clearly the same person. One sign-in is all it takes, even if the page is loaded twice.
  const second = await post("gather-next", {});
  assert.equal(new URL(second.url).host, "south.example");
  assert.deepEqual([await signIn(second.url), await signIn(second.url)], ["/?gather=1", "/?gather=1"]);
  assert.deepEqual(await at(), ["done", "done", "waiting", "waiting", "waiting", "waiting"]);

  // A hospital that does not answer is passed over. A twin shares a birth date, so the patient is asked.
  const third = await post("gather-next", {});
  assert.equal(new URL(third.url).host, "twin.example");
  assert.match(await signIn(third.url), /^\/\?import=/);
  const fourth = await post("gather-next", { skip: ids.twin });
  assert.equal(new URL(fourth.url).host, "stranger.example");
  assert.equal(await signIn(fourth.url), "/?gather=1");
  const skipLast = await post("gather-next", { skip: ids.last });
  assert.deepEqual([skipLast.url, skipLast.confirm], [undefined, undefined]);

  const end = await state();
  assert.deepEqual(end.gather.items.map((item) => item.status), ["done", "done", "failed", "skipped", "failed", "skipped"]);
  assert.match(end.gather.items[2].message, /404/);
  assert.match(end.gather.items[4].message, /birth date differs/);
  assert.equal(end.gather.finished, true);
  assert.deepEqual([end.gather.items[0].records, end.gather.items[0].added], [1, 1]);
  assert.deepEqual([...new Set(saved(end).map((n) => n.source))].sort(), [ids.north, ids.south].sort(), "nobody else's records are saved");
  assert.deepEqual([end.missingScans[ids.north], end.missingScans[ids.twin]], [1, 0]);
  assert.ok(!JSON.stringify(end.gather).includes(new URL(first.url).searchParams.get("state")), "sign-in secrets stay on the server");

  // Running it again refreshes without asking. A refused sign-in is reported, and a stopped run keeps what it has.
  await post("gather-start", { sources: [ids.north, ids.south, ids.twin] });
  assert.equal(await signIn((await post("gather-next", {})).url), "/?gather=1");
  assert.deepEqual([(await state()).gather.items[0].added, saved(await state()).length], [0, 2]);
  assert.equal(await signIn((await post("gather-next", {})).url, "error=access_denied"), "/?gather=1");
  await post("gather-stop", {});
  assert.deepEqual(await at(), ["done", "failed", "skipped"]);
  await post("gather-clear", {});
  assert.equal((await state()).gather, null);
  // Connecting one hospital by itself still asks, as before.
  assert.match(await signIn((await post("connect", { source: ids.south })).url), /^\/\?import=/);
  await post("workspace", { personal: false });
  assert.equal((await post("gather-start", { sources: [ids.north] })).status, 400);
});

test("a run imports without asking only for the same first name and birth date", () => {
  const db = { patient: "Zoë Sample", birthDate: "1990-01-02" }, same = (name, dob = "1990-01-02") => gather.samePerson(db, { name, dob });
  assert.deepEqual([same("ZOE A SAMPLE"), same("Zoe Newname"), same("Chloe Sample"), same("Zoë Sample", "1990-01-03"), same("Zoë Sample", ""), same("")], [true, true, false, false, false, false]);
  assert.equal(gather.samePerson({ patient: "My workspace" }, { name: "My Sample", dob: undefined }), false);
});

// A mail server on this computer. It keeps what it is given and delivers nothing.
async function mailbox(t, password) {
  const letters = [];
  const server = net.createServer((socket) => {
    let body = "", reading = false;
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      body += chunk;
      for (;;) {
        const end = reading ? body.indexOf("\r\n.\r\n") : body.indexOf("\r\n");
        if (end < 0) return;
        const part = body.slice(0, end);
        body = body.slice(end + (reading ? 5 : 2));
        if (reading) {
          letters.at(-1).message = part;
          reading = false;
          socket.write("250 ok\r\n");
        } else if (/^EHLO/i.test(part)) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/i.test(part)) socket.write(Buffer.from(part.split(" ")[2], "base64").toString().endsWith("\0" + password) ? "235 ok\r\n" : "535 no\r\n");
        else if (/^RCPT/i.test(part)) letters.push({ to: part.match(/<(.*)>/)[1] }) && socket.write("250 ok\r\n");
        else if (/^DATA/i.test(part)) { reading = true; socket.write("354 go\r\n"); }
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { letters, port: server.address().port };
}

test("records requests are written once per hospital, sent only when asked, and tracked to the legal deadline", async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), "throughline-requests-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const today = new Date().toLocaleDateString("en-CA"), day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  const db = seed(true);
  db.sources.north = { name: "Northside" };
  db.nodes.push(...["knee", "spine"].map((id) => normalize({ resourceType: "DiagnosticReport", id, code: { text: "MRI " + id }, effectiveDateTime: "2026-04-02", category: [{ coding: [{ code: "RAD" }] }] }, "north", "epic-north")),
    normalize({ resourceType: "DiagnosticReport", id: "blood", code: { text: "Blood count" }, category: [{ coding: [{ code: "LAB" }] }] }, "north", "epic-north"));
  const [knee] = requests.reportsWithoutScans(db, "north");
  db.edges.push({ from: "imaging/1", to: knee.id, label: imaging.imagesFor });
  const person = { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St\nSampletown", phone: "555-0100", email: "pat@example.com" };
  const ask = { ...person, sources: ["north"], others: ["Lakeside\r\nBcc: x@example.com", "lakeside bcc: x@example.com", ""], scans: true, chart: true, listScans: true, typedSignature: true };
  for (const bad of [{ typedSignature: false }, { email: "nope" }, { birthDate: "1990-02-31" }, { scans: false, chart: false }, { sources: ["__proto__"] }, { sources: [], others: [] }, { signature: "data:image/png;base64,AAAA" }])
    await assert.rejects(requests.create(db, { ...ask, ...bad }, folder));
  await assert.rejects(requests.create(seed(), ask, folder), /personal workspace/);
  assert.deepEqual(readdirSync(folder), [], "a refused request leaves no letter behind");
  const [id, other] = await requests.create(db, ask, folder);
  assert.deepEqual(db.recordRequests.map((r) => [r.hospital, r.known.map((k) => k.title)]), [["Northside", ["MRI spine"]], ["Lakeside Bcc: x@example.com", []]], "scans already saved and blood tests are not listed");
  await assert.rejects(requests.create(db, ask, folder), /already have an open request/);
  const [request] = db.recordRequests;
  assert.equal((await requests.letterFile(db, id, "request", folder)).bytes.subarray(0, 5).toString(), "%PDF-");
  const words = requests.letterParts(request).body.join(" ");
  assert.match(words, /original DICOM files/);
  assert.match(words, /45 CFR 164\.524/);
  assert.match(words, new RegExp(requests.daysToAnswer(today) + " calendar days"));

  // The clock: 30 days now, 15 once hospitals must follow the new rule, longer for paper mail, and one extension.
  const due = (date, method, extended) => requests.dueDate({ sent: [{ kind: "request", date, method }], extended });
  assert.deepEqual([due("2026-12-13", "email"), due("2026-12-13", "mail"), due("2026-12-13", "fax", true), due("2027-07-19", "email"), requests.dueDate({})], ["2027-01-12", "2027-01-17", "2027-02-11", "2027-08-03", ""]);

  // Sending. Nothing goes out without an account, and a refused sign-in leaves the request unsent.
  const saved = { ...process.env }, box = await mailbox(t, "right");
  t.after(() => { for (const key of ["MAIL_USER", "MAIL_PASSWORD", "MAIL_HOST", "MAIL_PORT"]) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; });
  for (const key of ["MAIL_USER", "MAIL_PASSWORD", "MAIL_HOST", "MAIL_PORT"]) delete process.env[key];
  const to = "records@northside.example";
  await assert.rejects(requests.send(db, { id, to }, folder), /not set up/);
  Object.assign(process.env, { MAIL_USER: "pat@example.com", MAIL_PASSWORD: "wrong", MAIL_HOST: "127.0.0.1", MAIL_PORT: String(box.port) });
  await assert.rejects(requests.send(db, { id, to }, folder), /Nothing was sent/);
  assert.deepEqual([box.letters.length, request.sent.length], [0, 0]);
  process.env.MAIL_PASSWORD = "right";
  for (const bad of ["a@b.example, c@d.example", "a@b.example\r\nBcc: c@d.example", "nobody"]) await assert.rejects(requests.send(db, { id, to: bad }, folder), /email address/);
  const twice = await Promise.allSettled([requests.send(db, { id, to }, folder), requests.send(db, { id, to }, folder)]);
  assert.deepEqual(twice.map((r) => r.status), ["fulfilled", "rejected"], "two clicks send one email");
  twice[0].value(db);
  assert.deepEqual(box.letters.map((l) => l.to), [to]);
  const [{ message }] = box.letters;
  assert.match(message, /^Subject: Patient request for records\r?$/m);
  assert.match(message, /Content-Type: application\/pdf/);
  assert.ok(!/1990|Example St/.test(message), "private details stay in the attached letter");
  assert.deepEqual([request.sent, request.contact], [[{ kind: "request", method: "email", date: today, to }], to]);
  await assert.rejects(requests.send(db, { id, to }, folder), /already sent/);
  const unsent = await requests.draft(db, other, "request", "", folder);
  assert.match(unsent.toString(), /^X-Unsent: 1\r?$/m);
  assert.doesNotMatch(unsent.toString(), /^Bcc:/m, "a typed name cannot add a recipient");

  // Following up.
  assert.deepEqual(requestStatus({ ...request, due: requests.dueDate(request) }, today), { step: "wait", text: "Answer due in " + requests.daysToAnswer(today) + " days" });
  await assert.rejects(requests.letterFile(db, id, "late", folder), /not overdue/);
  assert.throws(() => requests.update(db, { id: other, action: "sent", kind: "late", method: "fax", date: today }, folder), /Send the request/);
  assert.throws(() => requests.update(db, { id: other, action: "sent", method: "fax", date: day(1) }, folder), /day you sent/);
  request.created = request.sent[0].date = day(-40);
  assert.equal(requestStatus({ ...request, due: requests.dueDate(request) }, today).step, "late");
  (await requests.send(db, { id, to, kind: "late" }, folder))(db);
  assert.equal((box.letters[1].message.match(/Content-Type: application\/pdf/g) || []).length, 2, "the notice carries the original request");
  requests.update(db, { id, action: "extended" }, folder);
  assert.throws(() => requests.update(db, { id, action: "extended" }, folder), /one extension/);
  requests.update(db, { id, action: "missing", missing: "CT from 2021" }, folder);
  assert.match(requests.letterParts(request, "incomplete").body.join(" "), /Still missing: CT from 2021/);
  assert.throws(() => requests.update(db, { id, action: "remove" }, folder), /stays in your list/);
  requests.update(db, { id, action: "done" }, folder);
  requests.update(db, { id: other, action: "remove" }, folder);
  assert.deepEqual([db.recordRequests.length, readdirSync(folder).length], [1, 1]);
  // Passwords only ever travel encrypted, except to this computer.
  assert.equal(requests.mailAccount({ MAIL_USER: "a@gmail.com", MAIL_PASSWORD: "x" }).options.secure, true);
  assert.equal(requests.mailAccount({ MAIL_USER: "a@icloud.com", MAIL_PASSWORD: "x" }).options.requireTLS, true);
  assert.equal(requests.mailAccount({ MAIL_USER: "a@gmail.com" }), undefined);
});

test("a free fax waits for the patient's click, and the deadline starts when it is delivered", async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), "throughline-fax-")), saved = process.env.FAX_URL;
  const calls = [];
  let reply;
  // A fax service on this computer. It answers the way GotFreeFax documents, and faxes nothing.
  const service = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { name, arguments: args } = JSON.parse(body).params;
    calls.push([name, args]);
    const [answer, isError = false] = reply;
    if (answer === "broken") return res.writeHead(500).end("<html>");
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError, content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }] } }));
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  process.env.FAX_URL = "http://127.0.0.1:" + service.address().port;
  t.after(async () => {
    if (saved === undefined) delete process.env.FAX_URL; else process.env.FAX_URL = saved;
    service.close();
    await rm(folder, { recursive: true, force: true });
  });
  const today = new Date().toLocaleDateString("en-CA"), day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  assert.deepEqual(["(608) 555-0199", "+1 608 555 0199", "608.555.0199"].map(faxNumber), Array(3).fill("6085550199"));
  for (const bad of ["", "555-0199", "011 44 20 7946 0958", "900 555 0199", "608-555-0199 ext 4", "records@north.example"]) assert.throws(() => faxNumber(bad), /fax number/);

  const db = seed(true);
  const [id] = await requests.create(db, { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", others: ["Lakeside"], scans: true, chart: true, typedSignature: true }, folder);
  const [request] = db.recordRequests, fax = (extra = {}) => requests.sendFax(db, { id, to: "(608) 555-0199", ...extra }, folder), check = async () => (await requests.checkFax(db, { id }))(db).status;
  // A refusal or an outage leaves the letter unsent.
  for (const [answer, expected] of [[["Error: fax_number is blocked.", true], /fax_number is blocked/], [[{ status: "page_limit_exceeded", suggestion: "call purchase_credits" }, true], /too long/], [["broken"], /did not answer/], [[{ status: "confirmation_required" }], /No fax was sent/]]) {
    reply = answer;
    await assert.rejects(fax(), expected);
  }
  assert.deepEqual([request.fax, request.sent], [undefined, []]);

  reply = [{ status: "confirmation_required", job_id: "ABCDEFGHIJ", page_count: 1 }];
  calls.length = 0;
  const twice = await Promise.allSettled([fax(), fax()]);
  assert.deepEqual(twice.map((r) => r.status), ["fulfilled", "rejected"], "two clicks ask for one fax");
  assert.deepEqual(twice[0].value(db), { email: "pat@example.com" });
  const [[tool, sent]] = calls;
  assert.equal(tool, "send_free_fax");
  assert.deepEqual({ ...sent, files: sent.files.map((f) => f.filename) }, { fax_number: "6085550199", sender_name: "Pat Sample", sender_email: "pat@example.com", receiver_name: "Medical Records", cover_sheet: false, files: ["Letter.pdf"] });
  assert.deepEqual(Buffer.from(sent.files[0].content, "base64"), (await requests.letterFile(db, id, "request", folder)).bytes, "the fax is the letter the patient read");
  assert.equal(pageCount(Buffer.from(sent.files[0].content, "base64")), 1);

  // Not sent until the click, so no deadline yet.
  const view = () => ({ ...request, due: requests.dueDate(request), fax: request.fax && { ...request.fax, waiting: requests.faxWaiting(request) } });
  assert.deepEqual([request.sent, requests.dueDate(request), requestStatus(view(), today).step], [[], "", "fax"]);
  await assert.rejects(fax(), /waiting for you/);
  for (reply of [[{ status: "pending" }], ["broken"], ["Error: Fax job not found", true]]) if (reply[0] === "broken") await assert.rejects(check(), /did not answer/); else assert.equal(await check(), "pending");
  request.fax.date = day(-6);
  assert.deepEqual([requests.faxWaiting(request), requestStatus(view(), today).step], [false, "write"], "an expired link can be replaced");
  request.fax.date = today;
  reply = [{ status: "failure", detail: "Busy\u0000 line" }];
  assert.equal(await check(), "failed");
  assert.deepEqual([request.fax.detail, request.sent], ["Busy line", []]);

  // Cancelled while the service was answering: the late answer changes nothing.
  reply = [{ status: "confirmation_required", job_id: "SECONDJOB" }];
  (await fax())(db);
  reply = [{ status: "success", completed_at: new Date().toISOString() }];
  const late = await requests.checkFax(db, { id });
  requests.update(db, { id, action: "cancel-fax" }, folder);
  late(db);
  assert.deepEqual([request.fax, request.sent], [undefined, []]);

  reply = [{ status: "confirmation_required", job_id: "THIRDJOB" }];
  (await fax())(db);
  reply = [{ status: "success", completed_at: new Date().toISOString(), page_count: 1 }];
  assert.equal(await check(), "sent");
  assert.deepEqual([request.fax, request.sent], [undefined, [{ kind: "request", method: "fax", date: today, to: "(608) 555-0199", delivered: true }]]);
  assert.equal(requests.dueDate(request), day(requests.daysToAnswer(today)));
  await assert.rejects(fax(), /already sent/);
  // A follow-up carries the original. Too many pages never leaves this computer.
  reply = [{ status: "confirmation_required", job_id: "FOURTHJOB" }];
  calls.length = 0;
  (await fax({ kind: "incomplete" }))(db);
  assert.deepEqual(calls[0][1].files.map((f) => f.filename), ["Letter.pdf", "Original request.pdf"]);
  requests.update(db, { id, action: "cancel-fax" }, folder);
  request.missing = "scan ".repeat(5000);
  calls.length = 0;
  await assert.rejects(fax({ kind: "incomplete" }), /longer than the 3 pages/);
  assert.equal(calls.length, 0);
  process.env.FAX_URL = "http://fax.example";
  request.missing = "";
  await assert.rejects(fax({ kind: "incomplete" }), /https/);
});

test("the records office comes from the hospital's own pages by fixed rules", async () => {
  const at = "https://www.northside.example/patients/medical-records", on = (html, url = at) => contactsOn(parsePage({ url, html }));
  const ways = (html, url) => on(html, url).map((c) => [c.method, c.to, c.note]);
  const head = "<title>Medical Records | Northside Health</title><h1>Medical Records</h1>";
  assert.deepEqual(ways(head + '<p>Phone: 608-555-0100 Fax: <b>608.555.0199</b></p><p>Email requests to <a href="mailto:roi@northside.example?subject=x">our office</a></p><a href="https://www.swellbox.com/northside.html">Request records online</a>'),
    [["email", "roi@northside.example", undefined], ["fax", "(608) 555-0199", undefined], ["online form", "https://www.swellbox.com/northside.html", undefined]]);
  // A phone number, a billing fax, a script and another office's email are not the records office.
  assert.deepEqual(ways(head + "<p>Phone 608-555-0100</p><p>Billing office fax 608-555-0111</p><script>fax 608-555-0122</script><p>marketing@northside.example</p>"), []);
  assert.deepEqual(ways(head + "<p>Fax 608-555-0133. Call 608-555-0144</p>"), [["fax", "(608) 555-0133", undefined]]);
  assert.match(ways(head + "<p>If you are a provider: fax requests to 608-555-0155</p>")[0][2], /providers, not patients/);
  assert.match(ways(head + "<p>East records request fax 608-555-0101</p><p>West records request fax 608-555-0102</p>")[0][2], /2 fax numbers/);
  assert.deepEqual(on(head + "<p>East records request fax 608-555-0101</p><p>West records request fax 608-555-0102</p>")[0].options.map((o) => o.to), ["(608) 555-0101", "(608) 555-0102"]);
  assert.deepEqual(ways(head + "<p>File a discrimination complaint request: USDA, Washington, D.C. 20250, fax (202) 690-7442</p>"), []);
  assert.deepEqual(ways(head + "<p>Records request offices: Phone Fax Address Email Sacred Heart (608) 555-0161 (608) 555-0162</p><p>Records subpoenas: subpoenarecords@northside.example</p>"), [], "a table heading does not make a phone number a fax");
  assert.deepEqual((await findContacts("Northside Health", { states: ["WI"], known: [{ key: "northside health", state: "WI", host: "northside.example", joined: "northsidehealth" }],
    read: async (url) => ({ url, html: url.endsWith("/") ? "<title>Northside Health</title>Wisconsin<a href='/school/academics/health-information-management'>Health Information Management</a>" : "<title>Health Information Management</title>him@northside.example" }) })).contacts, [], "a degree program is not a records office");
  const hidden = Buffer.from([7, ...Buffer.from("him@northside.example").map((byte) => byte ^ 7)]).toString("hex");
  assert.deepEqual(ways(head + '<a href="/cdn" data-cfemail="' + hidden + '">[email&#160;protected]</a>')[0][1], "him@northside.example");
  const forms = [1, 2].map((n) => '<a href="https://portal.vrcnetwork.net/' + n + '">Open Medical Records Portal</a>').join("");
  assert.deepEqual(ways(head + forms).map(([method, to]) => [method, to]), [["online form", at]], "several forms lead to the page that lists them");

  // A website must say the hospital's name and place before it is trusted.
  const home = (title, text = "") => parsePage({ url: "https://x.example/", html: "<title>" + title + "</title>" + text });
  assert.deepEqual([["HonorHealth - All of us", "Honor Health"], ["Tower Behavioral Health", "Tower Health"], ["Brooklyn College", "Brooklyn Health"], ["Scheurer Hospital | Home", "Scheurer"], ["Casino slots", "Lowcountry Pediatrics"]]
    .map(([title, name]) => belongsTo(home(title), name)), [true, false, false, true, false]);
  // A town or a region in the title is not the hospital's name.
  assert.equal(belongsTo(home("Summit Oaks Hospital | Summit, New Jersey"), "Summit Health"), false);
  assert.equal(belongsTo(home("Trinity Health Of New England"), "Trinity Health"), false);
  assert.equal(belongsTo(home("Children's Healthcare of Atlanta"), "Children's Healthcare of Atlanta"), true);
  // A namesake in another state is refused, whatever else it mentions.
  const placed = (text, states, cities = []) => inPlace({ text, title: "", raw: text }, states, cities);
  assert.equal(placed("1 Example Ave, Minot, ND 58701. Visit us in Holland, Michigan", ["MI"], ["Holland"]), false);
  assert.equal(placed("Our doctors: Pat Sample, MD", ["MD"]), false);
  assert.equal(placed("1 Example Ave, Baltimore, MD 21201", ["MD"]), true);
  const formFrom = (link) => contactsOn(parsePage({ url: "https://www.example.org/medical-records", html: "<h1>Medical Records</h1>" + link })).find((item) => item.method === "online form")?.to;
  assert.equal(formFrom('<a href="https://x.formstack.com/forms/gifts">Community Donations Request</a>'), undefined);
  assert.equal(formFrom('<a href="https://x.formstack.com/forms/records">Request Medical Records</a>'), "https://x.formstack.com/forms/records");
  assert.equal(formFrom('<a href="https://www.scanstat.com/">https://www.scanstat.com/</a>'), undefined);
  const pages = {
    "https://northside.example/": '<title>Northside Health</title><a href="/patients">For Patients</a> Madison, WI 53703',
    "https://northside.example/patients": '<title>Patients</title><a href="/medical-records">Medical Records</a><a href="https://evil.example/medical-records">Medical Records</a>',
    "https://northside.example/medical-records": head + "Fax: 608-555-0199",
  };
  const asked = [], read = async (url) => { asked.push(url); if (!pages[url]) throw Object.assign(Error("no"), { refused: url.includes("refused") }); return { url, html: pages[url] }; };
  const known = combine([["Northside Health", "WI", "northside.example"], ["Refused Clinic", "WI", "http://refused.example"], ["Facebook Clinic", "WI", "facebook.com/x"]]).map(([key, state, host]) => ({ key, state, host, joined: key.replace(/ /g, "") }));
  assert.equal(known.length, 2);
  const found = await findContacts("Northside Health", { states: ["WI"], read, known });
  assert.deepEqual([found.contacts.map((c) => c.to), found.site, found.page], [["(608) 555-0199"], "northside.example", "https://northside.example/medical-records"]);
  assert.ok(!asked.some((url) => url.includes("evil")), "only the hospital's own pages are read");
  assert.deepEqual(await findContacts("Northside Health", { states: ["TX"], read, known }), { contacts: [], site: "", reason: "site" }, "the same name in another state is another hospital");
  assert.deepEqual(await findContacts("Refused Clinic", { states: ["WI"], read, known }), { contacts: [], site: "refused.example", reason: "refused" });
  assert.deepEqual(websitesFor("Main Office", ["WI"], [], [{ key: "main office", state: "WI", host: "x.example", joined: "mainoffice" }]), [{ host: "x.example", sure: false, placed: true }], "a name with only shared words proves nothing by itself");

  // A saved office is read again. When its page changed, the website is searched afresh.
  const list = [{ name: "Northside Health", issuer: "", page: "https://northside.example/medical-records", contacts: found.contacts }];
  asked.length = 0;
  assert.equal((await officeFor("northside health", { read, known, list })).contacts[0].to, "(608) 555-0199");
  assert.equal(asked.length, 1);
  pages["https://northside.example/medical-records"] = head + "Fax: 608-555-0177";
  assert.equal((await officeFor("Northside Health", { read, known, list })).contacts[0].to, "(608) 555-0177");
  assert.deepEqual(csvRows('a,b\r\n"x, ""y""",2\r\n'), [{ a: 'x, "y"', b: "2" }]);
  for (const bad of ["https://127.0.0.1/", "https://[::1]/", "https://localhost/", "https://example.com:8443/"]) await assert.rejects(readPage(bad), undefined, bad);
});

test("a letter with the sandbox patient's name cannot be sent", async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), "throughline-sandbox-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const db = seed(true);
  db.patient = "Camila Lopez";
  db.sources.epic = { name: "Epic", sandbox: true, lastSync: "2026-12-13" };
  const ask = { birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", typedSignature: true, scans: true };
  const [made] = await requests.create(db, { ...ask, name: "camila lopez", others: ["Northside"] }, folder), [real] = await requests.create(db, { ...ask, name: "Pat Sample", others: ["Lakeside"] }, folder);
  await assert.rejects(requests.sendFax(db, { id: made, to: "(608) 555-0199" }, folder), /test patient/);
  await assert.rejects(requests.draft(db, made, "request", "records@northside.example", folder), /test patient/);
  assert.match((await requests.draft(db, real, "request", "records@lakeside.example", folder)).toString(), /^X-Unsent: 1/m);
});

test("an agent can draft a records request, and only the patient can send it", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-drafts-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = seed(true), file = path.join(dir, "personal.json");
  db.sources.north = { name: "Northside" };
  db.recordRequests = [{ id: "sent", hospital: "Lakeside", sent: [{ kind: "request", method: "fax", date: "2026-12-01", to: "555-010-0100" }], person: { address: "PRIVATE-ADDRESS" } }];
  await writeFile(file, JSON.stringify(db));
  const before = await readFile(file, "utf8");
  const agent = (calls, profile = "personal") => {
    const r = spawnSync(process.execPath, ["mcp.mjs"], { encoding: "utf8", env: { ...process.env, ASTER_PROFILE: profile, ASTER_DATA: dir },
      input: [["initialize", {}], ...calls.map(([name, args]) => ["tools/call", { name, arguments: args }])].map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split("\n").slice(1).map((s) => JSON.parse(s).result).map((result) => result.isError ? result.content[0].text : JSON.parse(result.content[0].text));
  };
  const good = { hospital: "northside", method: "email", to: "records@northside.example", page: "https://www.northside.example/records", quote: "Email us\nat records@northside.example" };
  const bad = [{ ...good, to: "a@b.example, c@d.example" }, { ...good, page: "http://northside.example" }, { ...good, page: "javascript:alert(1)" }, { ...good, page: "https://northside.example@evil.example/" }, { ...good, page: undefined },
    { ...good, method: "fax", to: "call us" }, { ...good, method: "online form", to: "javascript:alert(1)" }, { ...good, method: "carrier pigeon" }, { hospital: "x", scans: false, chart: false }, { hospital: "x", scans: "yes" }, { hospital: "x", send: true }, { hospital: "lakeside" }];
  for (const answer of agent(bad.map((args) => ["draft_record_request", args]))) assert.equal(typeof answer, "string");
  assert.deepEqual(listDrafts(path.join(dir, "drafts")), [], "a refused draft leaves nothing behind");
  const [first, , , list] = agent([["draft_record_request", good], ["draft_record_request", { ...good, to: "records@elsewhere.example", chart: false }], ["draft_record_request", { ...good, method: "fax", to: "(555) 010-0100", note: "Listed for providers" }], ["list_record_requests", {}]]);
  assert.deepEqual([first.draft.hospital, first.draft.contacts[0].quote, first.draft.contacts[0].otherSite], ["Northside", "Email us at records@northside.example", undefined]);
  // The same method again replaces the address, another method joins it, and an address on another website is marked.
  assert.deepEqual(list.waitingForPatient.map((d) => [d.hospital, d.wants, ...d.contacts.map((c) => [c.to, c.otherSite, c.note])]), [["Northside", { scans: true, chart: false }, ["records@elsewhere.example", true, undefined], ["(555) 010-0100", undefined, "Listed for providers"]]]);
  assert.deepEqual(list.requests, [{ hospital: "Lakeside", status: "sent", sent: [{ kind: "request", method: "fax", date: "2026-12-01" }] }]);
  assert.ok(!JSON.stringify(list).includes("PRIVATE-ADDRESS"));
  assert.match(agent([["draft_record_request", good]], "demo")[0], /personal workspace/);
  assert.equal(await readFile(file, "utf8"), before, "the agent never writes the patient's records");
  // A file placed there by another program is checked again before anyone sees it.
  const folder = path.join(dir, "drafts"), [name] = readdirSync(folder), planted = JSON.parse(await readFile(path.join(folder, name), "utf8"));
  await writeFile(path.join(folder, name), JSON.stringify({ ...planted, contacts: [{ ...planted.contacts[0], page: "javascript:alert(1)" }] }));
  await writeFile(path.join(folder, "0".repeat(24) + ".json"), "{");
  assert.deepEqual(listDrafts(folder), []);
  assert.throws(() => removeDraft(folder, "../personal"), /not found/);
});

// A text PDF with each piece of text at its own place: [x, y, words].
async function textPdf(pieces, options = {}) {
  const { default: PDFDocument } = await import("pdfkit"), doc = new PDFDocument({ size: "LETTER", ...options }), chunks = [];
  const done = new Promise((resolve) => doc.on("data", (chunk) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(10);
  for (const [x, y, words] of pieces) doc.text(words, x, y, { lineBreak: false });
  if (!pieces.length) doc.rect(50, 50, 200, 200).fill("#888");
  doc.end();
  return done;
}
const onPaper = ({ date, who, where }) => [date, who, where].map((choices) => choices.map(({ value }) => value));

test("a text PDF fills in only what its own labels say", async () => {
  const today = "2026-12-13", read = async (pieces, options) => readPaper(await textPdf(pieces, options), today);
  const report = await read([[72, 60, "North Hospital Radiology"], [72, 100, "Patient: Sample Patient"], [320, 100, "Date of Birth: 01/02/1990"], [72, 116, "Referring Provider: Alex Wrong, MD"], [320, 116, "Date of Service: 04/02/2026 3:15 PM"],
    [72, 132, "Provider: Jordan O'Neil-Smith, MD"], [320, 132, "Facility: North Hospital"], [72, 148, "Printed: 12/01/2026"], [72, 190, "The provider discussed the result. The facility is open on the date given."]]);
  assert.deepEqual(onPaper(report), [["2026-04-02"], ["Jordan O'Neil-Smith, MD"], ["North Hospital"]]);
  assert.deepEqual(report.date[0], { value: "2026-04-02", page: 1, line: "Date of Service: 04/02/2026 3:15 PM" }, "each detail says where it came from");
  assert.equal(report.born, "1990-01-02");
  const table = await read([[72, 100, "Visit Date"], [200, 100, "Provider"], [320, 100, "Facility"], [72, 116, "March 5, 2025"], [200, 116, "Dr. Lee"], [320, 116, "Lakeside Clinic"]]);
  assert.deepEqual(onPaper(table), [["2025-03-05"], ["Dr. Lee"], ["Lakeside Clinic"]]);
  const squeezed = await read([[72, 100, "DOS: 2026-01-09 Provider: Maria de la Cruz, NP Facility: East Family Practice MRN: 555"]]);
  assert.deepEqual(onPaper(squeezed), [["2026-01-09"], ["Maria de la Cruz, NP"], ["East Family Practice"]]);
  // Two visits are a choice for the patient. The same clinician written two ways is not.
  const two = await read([[72, 100, "Visit Date: 01/02/2025"], [72, 116, "Provider: Ann Example, MD"], [72, 150, "Visit Date: 02/03/2025"], [72, 166, "Provider: Ann Example MD"]]);
  assert.deepEqual(onPaper(two), [["2025-01-02", "2025-02-03"], ["Ann Example, MD"], []]);
  const letter = await read([[72, 100, "I saw this patient last spring, and the provider before me agreed."], [72, 130, "Warmly, J. Person"]]);
  assert.deepEqual(onPaper(letter), [[], [], []], "a letter with no labels stays blank");
  const empty = await read([[72, 100, "Provider:"], [200, 100, "Room: 12"], [72, 116, "Facility: N/A"], [72, 132, "Date of Service: 13/45/2026"], [72, 148, "Primary Care Provider: Pat Other, MD"]]);
  assert.deepEqual(onPaper(empty), [[], [], []], "an empty or impossible value stays blank");
});

test("paper rules refuse dates and names that cannot be right, and files that cannot be read", async () => {
  const day = (value) => readDate(value, "2026-12-13");
  assert.deepEqual(["4/2/2026", "04-02-26", "2026-04-02T10:00", "Thursday, April 2, 2026", "2 Apr 2026", "Apr 2nd, 2026", "4/2/89"].map(day), [...Array(6).fill("2026-04-02"), "1989-04-02"]);
  assert.deepEqual(["2/30/2026", "12/14/2026", "1/1/1800", "soon", "", "555-123-4567", "4/2"].map(day), Array(7).fill(""));
  assert.deepEqual(["Robin Reader, MD on 11/30/2026", "Dr. Lee", "LEE, ANN B, M.D.", "Lee", "see note below", "Visit 12"].map(readName), ["Robin Reader, MD", "Dr. Lee", "LEE, ANN B, M.D.", "", "", ""]);
  const line = (text) => ({ page: 1, y: 1, size: 10, cells: [{ x: 1, text }] });
  assert.deepEqual(findDetails([line("Date: 01/02/1990"), line("DOB: 01/02/1990")], "2026-12-13").date, [], "a birth date is never the record date");
  const problem = async (bytes, options) => (await readPaper(bytes, "2026-12-13", options)).problem;
  assert.equal(await problem(await textPdf([])), "wordless");
  assert.equal(await problem(await textPdf([[72, 100, "Provider: Secret Person"]], { userPassword: "x" })), "locked");
  assert.equal(await problem(Buffer.from("%PDF-1.4 nonsense")), "unreadable");
  assert.equal(await problem(Buffer.from("89504e470d0a1a0a", "hex")), "unreadable");
  const huge = Buffer.alloc(40);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(huge);
  huge.writeUInt32BE(60000, 16);
  huge.writeUInt32BE(60000, 20);
  assert.equal(await problem(huge), "unreadable", "a picture that claims to be enormous is not opened");
  const stopped = new AbortController(), slow = problem(await textPdf([[72, 100, "Provider: Slow Person"]]), { signal: stopped.signal });
  stopped.abort();
  assert.equal(await slow, "unreadable", "closing the form stops the reading");
  assert.equal(await problem(await textPdf([[72, 100, "Provider: Slow Person"]]), { wait: 1 }), "unreadable", "a file that takes too long is stopped");
  await assert.rejects(readPaper(Buffer.alloc(10 * 1024 * 1024 + 1), "2026-12-13"), /10 MB/);
});

test("a scan or photo fills in what it clearly says", async () => {
  const { createCanvas, GlobalFonts } = await import("@napi-rs/canvas"), { createRequire } = await import("node:module"), { default: PDFDocument } = await import("pdfkit");
  GlobalFonts.registerFromPath(createRequire(import.meta.url).resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf"), "Scan Test");
  const words = [[200, 300, "Patient: Sample Patient"], [950, 300, "Date of Birth: 01/02/1990"], [200, 350, "Referring Provider: Alex Wrong, MD"], [950, 350, "Date of Service: 04/02/2026"], [200, 400, "Provider: Jordan Smith, MD"], [950, 400, "Facility: North Hospital"],
    [200, 600, "The provider discussed the result with the patient. No fracture is seen."], [200, 650, "The joint spaces are kept. Soft tissues look normal. Follow up in six weeks."]];
  const picture = ({ lean = 0, turn = 0, shade = 0 } = {}) => {
    const flat = createCanvas(1700, 1700), draw = flat.getContext("2d");
    draw.fillStyle = "#fff";
    draw.fillRect(0, 0, 1700, 1700);
    draw.translate(850, 850);
    draw.rotate(lean + turn * Math.PI / 2);
    draw.translate(-850, -850);
    draw.fillStyle = "#222";
    draw.font = "26px 'Scan Test'";
    for (const [x, y, text] of words) draw.fillText(text, x, y);
    draw.resetTransform();
    const shadow = draw.createLinearGradient(0, 0, 1700, 1700);
    shadow.addColorStop(0, "rgba(40,30,20,0)");
    shadow.addColorStop(1, "rgba(40,30,20," + shade + ")");
    draw.fillStyle = shadow;
    draw.fillRect(0, 0, 1700, 1700);
    return flat.toBuffer("image/jpeg", 75);
  };
  const right = [["2026-04-02"], ["Jordan Smith, MD"], ["North Hospital"]], read = (bytes) => readPaper(bytes, "2026-12-13");
  const photo = await read(picture({ lean: 0.03, shade: 0.6 }));
  assert.deepEqual([onPaper(photo), photo.scanned, photo.date[0].scanned, photo.born], [right, true, true, "1990-01-02"], "crooked and in shadow");
  // Read in the wrong order, a turned page would pair labels with the wrong words.
  for (const turn of [1, 2]) assert.deepEqual(onPaper(await read(picture({ turn }))), right, "turned " + turn * 90 + " degrees");
  const doc = new PDFDocument({ size: "LETTER", margin: 0 }), chunks = [];
  const done = new Promise((resolve) => doc.on("data", (chunk) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))));
  doc.image(picture(), 0, 0, { width: 612 }).fontSize(7).text("Printed on 12/01/2026", 20, 770, { lineBreak: false });
  doc.end();
  assert.deepEqual(onPaper(await read(await done)), right, "a scanned PDF with a stamp of real text");
  // A word that could not be read leaves a mark, because losing a "no" would turn the sentence around.
  assert.match((await read(picture())).text, /^Patient: Sample Patient {4}Date of Birth: 01\/02\/1990\n[^]*\n\nThe provider discussed the result with the patient\. No fracture is seen\.\n/);
  assert.deepEqual(findDetails([{ page: 1, y: 1, size: 10, scanned: true, cells: [{ x: 1, text: "Facility: [unclear] Hospital" }], words: [] }, { page: 1, y: 0, size: 10, scanned: true, cells: [{ x: 1, text: "Provider: [unclear] Smith, MD" }], words: [] }], "2026-12-13"), { date: [], who: [], where: [], born: "" });
  // A word the reader was not sure of is marked, so the form asks instead of filling it in.
  const line = (sure) => ({ page: 1, y: 1, size: 10, scanned: true, cells: [{ x: 1, text: "Date of Service: 04/02/2026" }], words: [{ text: "Service:", sure: 95 }, { text: "04/02/2026", sure }] });
  assert.deepEqual([50, 95].map((sure) => findDetails([line(sure)], "2026-12-13").date[0].unsure), [true, undefined]);
});

test("stdio MCP performs discovery, history and original document reads", () => {
  const requests = [
    ["initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    }],
    ["tools/list", {}],
    ["tools/call", { name: "get_history", arguments: { id: "dizzy" } }],
    ["tools/call", { name: "read_attachment", arguments: { id: "epic/DocumentReference/assessment" } }],
  ];
  const r = spawnSync(process.execPath, ["mcp.mjs"], {
    input: requests.map(([method, params], id) =>
      JSON.stringify({ jsonrpc: "2.0", id, method, params })
    ).join("\n") + "\n",
    encoding: "utf8",
    env: {
      ...process.env,
      ASTER_PROFILE: "demo",
      ASTER_DATA: path.join(tmpdir(), "aster-test-missing-" + Date.now()),
    },
  });
  assert.equal(r.status, 0, r.stderr);
  const results = r.stdout.trim().split("\n").map((s) => JSON.parse(s).result);
  assert.equal(results[1].tools.length, 7);
  assert.deepEqual(results[1].tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name), ["draft_record_request"]);
  assert.match(results[2].content[0].text, /I took 5 mg/);
  assert.match(results[2].content[0].text, /10 mg prescribed/);
  assert.ok(results[3].content[0].resource.blob);
});

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const p = server.address().port;
  await new Promise((r) => server.close(r));
  return p;
}
test("owner workflows, shared snapshot, expiration, revocation, and reader isolation", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "aster-test-")),
    port = await freePort(),
    reader = await freePort(),
    viewer = await freePort();
  const owner = "http://127.0.0.1:" + port;
  const initial = seed();
  initial.shares.push({
    id: "expired",
    hash: createHash("sha256").update("expired-fixture").digest("hex"),
    expires: "2000-01-01T00:00:00Z",
  });
  initial.nodes.push({
    id: "epic/DiagnosticReport/xray", kind: "test", source: "epic", title: "Chest X-ray", text: "Chest X-ray", date: "2026-05-14",
    attachments: [{ title: "Narrative", contentType: "text/html", available: true,
      data: Buffer.from("<p>No acute findings.</p>").toString("base64") }],
  });
  // A procedure holds one category, where other records hold a list.
  initial.nodes.push(normalize({ resourceType: "Procedure", id: "scope", category: { coding: [{ code: "387713003" }] }, code: { text: "Knee arthroscopy" } }, "epic"));
  await writeFile(path.join(dir, "demo.json"), JSON.stringify(initial));
  const child = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      ASTER_DATA: dir,
      ASTER_PROFILE: "demo",
      PORT: String(port),
      SHARE_PORT: String(reader),
      VIEWER_PORT: String(viewer),
      SHARE_BASE_URL: "",
      RECORDS_LOOKUP: "off",
      DIRECTORY_REFRESH: "off",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    const done = once(child, "exit");
    child.kill();
    await done;
    await rm(dir, { recursive: true, force: true });
  });
  await once(child.stdout, "data");
  let cookie = (await fetch(owner)).headers.get("set-cookie").split(";")[0];
  assert.equal((await fetch("http://127.0.0.1:" + reader + "/s/expired-fixture")).status, 410);
  const send = async (p, b) => {
    const r = await fetch(owner + "/api/" + p, {
      method: b ? "POST" : "GET",
      headers: { cookie, origin: owner, "Content-Type": "application/json" },
      body: b ? JSON.stringify(b) : undefined,
    });
    assert.equal(r.status, 200, p);
    return r.json();
  };
  const report = await fetch(owner + "/api/attachment?index=0&id=" + encodeURIComponent("epic/DiagnosticReport/xray"), { headers: { cookie } });
  assert.equal(await report.text(), "<p>No acute findings.</p>");
  assert.match(report.headers.get("content-type"), /^text\/html/);
  assert.match(report.headers.get("content-security-policy"), /^sandbox; default-src 'none'/);
  const callback = await fetch(owner + "/oauth/callback?code=a%22b&state=unknown", { headers: { cookie } });
  const page = await callback.text();
  assert.equal(callback.status, 200);
  assert.match(page, /url=\/oauth\/import\?code=a%22b&amp;state=unknown"/);
  const imported = await fetch(owner + "/oauth/import?code=a&state=unknown", { headers: { cookie }, redirect: "manual" });
  assert.equal(imported.status, 303);
  assert.match(imported.headers.get("location"), /syncError=.*expired/);
  // A patient adds a hospital by its place in the shipped list, never by an address the browser sends.
  const post = (p, b) => fetch(owner + "/api/" + p, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: JSON.stringify(b) });
  await send("workspace", { personal: true });
  const [hospital] = await send("health-systems?q=UW%20Health");
  const listed = Object.keys((await send("state")).sources);
  await send("health-system", { id: hospital.id, name: hospital.name, issuer: "https://attacker.example" });
  const added = (await send("state")).sources[hospital.id];
  assert.deepEqual([added.name, added.issuer, added.lastSync], ["UW Health", vendors.epic.issuer, null]);
  for (const [p, b] of [["health-system", hospital], ["health-system", { id: "epic-0", name: "Nowhere" }], ["health-system-remove", { id: "__proto__" }], ["connect", { source: "epic-0" }]]) {
    assert.equal((await post(p, b)).status, 400, p);
  }
  await send("health-system-remove", { id: hospital.id });
  assert.deepEqual(Object.keys((await send("state")).sources), listed);
  // Reading a paper saves nothing. Another site cannot ask for it.
  const readable = (body, from = owner) => fetch(owner + "/api/paper-read", { method: "POST", headers: { cookie, origin: from, "Content-Type": "application/octet-stream" }, body });
  const beforeReading = (await send("state")).nodes.length, paperFound = await (await readable(await textPdf([[72, 100, "Date of Service: 04/02/2026"], [72, 116, "DOB: 05/05/1955"]]))).json();
  assert.deepEqual([paperFound.date[0].value, paperFound.born, (await send("state")).nodes.length], ["2026-04-02", undefined, beforeReading]);
  assert.equal((await readable("%PDF-1.4", "https://attacker.example")).status, 403);
  assert.equal((await readable(Buffer.alloc(10 * 1024 * 1024 + 1))).status, 400);
  // Scans go in as plain files and come back only through the viewer's own address, for the signed-in workspace.
  const upload = (id, body, from = owner) => fetch(owner + "/api/imaging-file?id=" + id, { method: "POST", headers: { cookie, origin: from, "Content-Type": "application/octet-stream" }, body });
  const { id: scanImport } = await send("imaging-start", {});
  const picture = scanFile({ StudyInstanceUID: "1.2.40", SeriesInstanceUID: "1.2.40.1", SOPInstanceUID: "1.2.40.1.1", StudyDate: "20260402" });
  assert.equal((await upload(scanImport, picture, "https://attacker.example")).status, 403);
  assert.equal((await upload(scanImport, picture)).status, 200);
  assert.equal((await send("imaging?id=" + scanImport)).studies.length, 1);
  await send("imaging-save", { id: scanImport, studies: [{ uid: "1.2.40", report: "" }] });
  // A file goes under the place it came from. A place with no files left goes away.
  const sourceOf = async (id) => { const { nodes, sources } = await send("state"); const n = nodes.find((item) => item.id === id); return sources[n.parent || n.source]?.name; };
  await send("record-move", { id: "imaging/1.2.40", site: "new", siteName: "Corner  Clinic" });
  assert.equal(await sourceOf("imaging/1.2.40"), "Corner Clinic");
  const paper = await send("scan", { data: Buffer.from("%PDF-1.4").toString("base64"), title: "Letter", date: "2026-11-01", site: "new", siteName: "corner clinic" });
  const withFiles = await send("state"), own = withFiles.nodes.find((n) => n.id === paper.id).source;
  assert.equal(own, withFiles.nodes.find((n) => n.id === "imaging/1.2.40").parent, "one name is one source");
  assert.equal(withFiles.configured[own], false);
  await assert.rejects(send("record-move", { id: paper.id, site: "constructor" }));
  await send("record-move", { id: paper.id, site: "new", siteName: "UW Health" });
  assert.equal(Object.keys((await send("state")).sources).length, listed.length + 3, "where it was done, and both places named");
  // Adding the real hospital later takes over the files kept under its name.
  await send("health-system", { id: hospital.id, name: hospital.name });
  const joined = await send("state");
  assert.ok(Object.hasOwn(joined.sources, hospital.id) && Object.values(joined.sources).filter(({ name }) => name === "UW Health").length === 1);
  assert.equal(joined.nodes.find((n) => n.id === paper.id).parent, hospital.id);
  await send("record-move", { id: paper.id, site: "none" });
  assert.equal((await send("state")).nodes.find((n) => n.id === paper.id).parent, undefined);
  const scanViewer = "http://127.0.0.1:" + viewer, list = await fetch(scanViewer + "/scans/1.2.40.json", { headers: { cookie } });
  assert.match(list.headers.get("content-security-policy"), /connect-src 'self' data: blob:;/);
  const { url: pictureUrl } = (await list.json()).studies[0].series[0].instances[0];
  assert.match(await (await fetch(scanViewer + "/app-config.js")).text(), /window\.config = [\s\S]*plane-bar/);
  const address = scanViewer + pictureUrl.replace("dicomweb:", "");
  assert.deepEqual(Buffer.from(await (await fetch(address, { headers: { cookie } })).arrayBuffer()), picture);
  assert.equal((await fetch(address)).status, 404, "no session, no scan");
  assert.equal((await fetch(scanViewer + "/scans/1.2.40/..%2fscan.json", { headers: { cookie } })).status, 404);
  assert.equal((await fetch(scanViewer + "/scans/1.2.40.json", { method: "POST", headers: { cookie } })).status, 405);
  const { ids: [letterId] } = await send("request-create", { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", others: ["Lakeside"], scans: true, typedSignature: true });
  const letter = await fetch(owner + "/api/request-letter?id=" + letterId, { headers: { cookie } });
  assert.deepEqual([letter.status, letter.headers.get("content-type")], [200, "application/pdf"]);
  assert.match(await (await fetch(owner + "/api/request-email?id=" + letterId + "&to=records%40lakeside.example", { headers: { cookie } })).text(), /^To: records@lakeside\.example\r?$/m);
  await send("request-update", { id: letterId, action: "sent", method: "fax", date: new Date().toLocaleDateString("en-CA") });
  const tracked = await send("state");
  assert.ok(tracked.recordRequests[0].due > tracked.recordRequests[0].created);
  assert.ok(!JSON.stringify(tracked).includes("MAIL_PASSWORD"));
  assert.notEqual((await fetch(owner + "/api/request-letter?id=" + letterId)).status, 200, "no session, no letter");
  // An agent's draft waits for the patient's details, becomes one signed letter, and is still not sent.
  const drafted = (hospital, to) => writeDraft(path.join(dir, "drafts"), { hospital, method: "fax", to, page: "https://riverside.example/records" }, "2026-12-13");
  const { id: draftId } = drafted("Riverside", "(555) 010-0199");
  assert.deepEqual((await send("state")).agentDrafts.map((d) => d.hospital), ["Riverside"]);
  assert.equal((await post("request-draft", { id: draftId })).status, 400, "no signature yet");
  await send("request-details", { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", typedSignature: true });
  const { ids: [fromDraft] } = await send("request-draft", { id: draftId });
  const reviewed = async () => { const now = await send("state"); return { drafts: now.agentDrafts.length, request: now.recordRequests.find((r) => r.id === fromDraft) }; };
  let { drafts, request: riverside } = await reviewed();
  assert.deepEqual([drafts, riverside.hospital, riverside.sent, riverside.contacts[0].to], [0, "Riverside", [], "(555) 010-0199"]);
  // A later draft only updates where to send the letter, and goes away once the patient sends it.
  drafted("riverside", "(555) 010-0200");
  ({ drafts, request: riverside } = await reviewed());
  assert.deepEqual([drafts, riverside.contacts[0].to], [0, "(555) 010-0200"]);
  await send("request-update", { id: fromDraft, action: "sent", method: "fax", date: new Date().toLocaleDateString("en-CA"), to: "(555) 010-0200" });
  assert.deepEqual(readdirSync(path.join(dir, "drafts")), []);
  assert.equal((await reviewed()).request.contacts[0].to, "(555) 010-0200");
  await send("request-details", { forget: true });
  assert.equal((await send("state")).savedSignature, undefined);
  const { id: unwanted } = drafted("Hillside", "(555) 010-0300");
  await send("request-draft-remove", { id: unwanted });
  assert.equal((await send("state")).agentDrafts.length, 0);
  await send("workspace", { personal: false });
  assert.deepEqual((await send("state")).recordRequests, []);
  assert.notEqual((await fetch(owner + "/api/request-letter?id=" + letterId, { headers: { cookie } })).status, 200, "the sample workspace cannot open personal letters");
  assert.equal((await post("request-create", { others: ["Lakeside"] })).status, 400);
  assert.equal((await fetch(address, { headers: { cookie } })).status, 404, "the sample workspace cannot open personal scans");
  assert.equal((await post("imaging-start", {})).status, 400);
  assert.equal((await post("health-system", hospital)).status, 400, "sample records stay separate");
  const workspace=await send("state")
  assert.deepEqual(workspace.nodes.find(n => n.title === "Knee arthroscopy").searches, ["Procedure · 387713003"]);
  assert.equal(recap(workspace,2026)[0][2],"2")
  const original = await send("source?id=" + encodeURIComponent(ids.bp));
  await send("visit-placement", { recordId: ids.bp, visitId: ids.review });
  const placed = await send("state");
  assert.equal(sourceVisits(placed, "epic").visits[0].records.some(record => record.id === ids.bp), false);
  assert.ok(sourceVisits(placed, "athena").visits[0].records.some(record => record.id === ids.bp && record.placedByPatient));
  const saved = JSON.parse(await readFile(path.join(dir, "demo.json"), "utf8"));
  assert.equal(saved.visitPlacements[ids.bp].visitId, ids.review);
  assert.deepEqual(await send("source?id=" + encodeURIComponent(ids.bp)), original);
  const invalidPlacement = await fetch(owner + "/api/visit-placement", {
    method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" },
    body: JSON.stringify({ recordId: ids.bp, visitId: "unknown-visit" }),
  });
  assert.equal(invalidPlacement.status, 400);
  await send("visit-placement", { recordId: ids.bp, visitId: "" });
  assert.ok(sourceVisits(await send("state"), "epic").visits[0].records.some(record => record.id === ids.bp && !record.placedByPatient));
  const tag = (visitId, body) => send("visit-story", { visitId, problems: [], newProblems: [], ...body });
  const { problems: [backPain] } = await tag(ids.cardio, { problems: ["dizzy"], newProblems: ["Back pain", ""], diagnosis: " Maybe a strain " })
    .then(({ problems }) => ({ problems: problems.filter(id => id !== "dizzy") }));
  await tag(ids.review, { newProblems: ["back PAIN"] });
  const tagged = await send("state");
  const tagsOn = visitId => tagged.edges.filter(e => e.label === "discussed at" && e.to === visitId).map(e => e.from).sort();
  assert.deepEqual(tagsOn(ids.cardio), [backPain, "dizzy"].sort());
  assert.deepEqual(tagsOn(ids.review), [backPain]);
  assert.deepEqual(tagged.visitStories, { [ids.cardio]: { diagnosis: "Maybe a strain" } });
  await tag(ids.cardio, { problems: ["dizzy"] });
  await tag(ids.review, { problems: ["dizzy"] });
  assert.deepEqual((await send("state")).visitStories, {});
  const badTag = await fetch(owner + "/api/visit-story", {
    method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" },
    body: JSON.stringify({ visitId: ids.cardio, problems: [ids.bp], newProblems: [] }),
  });
  assert.equal(badTag.status, 400);
  await send("integration",{name:"Jane"})
  await send("integration",{name:" jane "})
  assert.equal((await send("state")).integrationRequests.length,1)
  await send("entries",{kind:"visit",date:"2026-05-14",specialty:"Physical therapy",attended:"yes",title:"Gym PT",text:"Follow-up"})
  assert.equal(recap(await send("state"),2026)[0][2],"3")
  const entry = await send("entries", {
    kind: "problem",
    title: "Unexplained ringing",
    date: "2026-11-01",
    text: "Ringing in one ear.",
  });
  const journal = await send("entries", {
    kind: "note",
    title: "Before the visit",
    text: "Still present",
    date: "2026-11-02",
    problem: entry.id,
    feedback: "PRIVATE-FEEDBACK",
    outcome: "Unchanged",
  });
  await send("resolution", { id: entry.id, date: "2026-11-03" });
  assert.equal((await send("state")).nodes.find(n => n.id === entry.id).resolvedOn, "2026-11-03");
  await send("resolution", { id: entry.id, date: "" });
  assert.equal((await send("state")).nodes.find(n => n.id === entry.id).resolvedOn, undefined);
  await send("link", {
    from: journal.id,
    to: ids.cardio,
    label: "discussed at",
    reason: "My later encounter.",
  });
  const draft = await send("drafts", { consent: true });
  await send("draft-action", {
    id: draft.id,
    action: "approve",
    text: "Edited synthetic note",
    problem: entry.id,
  });
  const paperFile = await textPdf([[72, 100, "Provider: Jordan Smith, MD"], [72, 140, "WHOLEPAGE words about the patient."]]);
  const { id: paperId } = await send("scan", {
    data: paperFile.toString("base64"),
    practice: "Paper practice",
    title: "Scan",
    date: "2026-11-01",
    problem: entry.id,
    text: "Paper excerpt",
  });
  const state = await send("state");
  assert.equal(state.drafts.length, 0);
  assert.equal(state.nodes.filter((n) => n.kind === "scan").length, 1);
  // Added before its words were read, as older ones were, so it is read when it is first opened, and then kept.
  const wordsKept = async () => (await send("state")).nodes.find((n) => n.id === paperId).fullText;
  assert.equal(await wordsKept(), undefined);
  const paperWords = await send("paper-text", { id: paperId });
  assert.deepEqual(paperWords, { text: "Provider: Jordan Smith, MD\n\nWHOLEPAGE words about the patient.", scanned: false, pages: 1, read: 1 });
  assert.deepEqual(await wordsKept(), paperWords);
  // A file read while the form was open keeps its words as it is saved.
  const followUp = await textPdf([[72, 100, "Visit Date: 01/02/2025 and more"]]);
  await (await readable(followUp)).json();
  const second = await send("scan", { data: followUp.toString("base64"), title: "Second", date: "2025-01-02", practice: "Paper practice" });
  assert.equal((await send("state")).nodes.find((n) => n.id === second.id).fullText.text, "Visit Date: 01/02/2025 and more");
  assert.equal((await fetch(owner + "/api/paper-text", { method: "POST", headers: { cookie, origin: "https://attacker.example", "Content-Type": "application/json" }, body: JSON.stringify({ id: paperId }) })).status, 403);
  const agent = (name, args) => JSON.parse(JSON.parse(spawnSync(process.execPath, ["mcp.mjs"], { encoding: "utf8", env: { ...process.env, ASTER_PROFILE: "demo", ASTER_DATA: dir },
    input: [["initialize", {}], ["tools/call", { name, arguments: args }]].map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n" }).stdout.trim().split("\n")[1]).result.content[0].text);
  assert.deepEqual(agent("search_records", { query: "wholepage" }).records.map(({ id }) => id), [paperId]);
  assert.match(agent("get_record", { id: paperId }).fullText.text, /WHOLEPAGE/);
  // The patient picks what goes to a clinic. The whole page is not part of it.
  const paperBrief = await send("brief?id=" + entry.id);
  const paperShare = await send("share", { problem: entry.id, sections: paperBrief.map((x) => ({ ...x, refs: [...new Set([...x.refs, paperId])] })), included: [0, 1, 2, 3], records: [entry.id, paperId], days: 1 });
  const paperHtml = await (await fetch(paperShare.url)).text();
  assert.match(paperHtml, /Paper excerpt/);
  assert.doesNotMatch(paperHtml + JSON.stringify(paperBrief), /WHOLEPAGE/);
  const ss = await send("brief?id=dizzy");
  await send("brief", { problem: "dizzy", sections: ss });
  const snap = await send("share", {
    problem: "dizzy",
    sections: ss,
    included: [0, 1, 2, 3],
    records: [...new Set(ss.flatMap((x) => x.refs))],
    days: 1,
  });
  const issued = (await send("state")).shares.find((s) => s.title === "Dizziness on standing");
  assert.equal(Date.parse(snap.expires) - Date.parse(issued.created), 86400000);
  const html = await (await fetch(snap.url)).text();
  assert.match(html, /10 mg/);
  assert.match(html, /5 mg/);
  assert.match(html, /cause remains open/i);
  assert.doesNotMatch(html, /PRIVATE-FEEDBACK/);
  assert.equal((await fetch(new URL("/api/state", snap.url))).status, 404);
  const one = await send("brief?id=" + entry.id);
  const subset = await send("share", {
    problem: entry.id,
    sections: one,
    included: [0],
    records: [entry.id],
    days: 7,
  });
  const subsetHtml = await (await fetch(subset.url)).text();
  assert.doesNotMatch(subsetHtml, /PRIVATE-FEEDBACK|Paper excerpt|What we tried/);
  await send("revoke", {
    id: (await send("state")).shares.find((s) => s.title === "Dizziness on standing").id,
  });
  assert.equal((await fetch(snap.url)).status, 410);
  await send("workspace", { personal: true });
  assert.equal((await send("state")).nodes.filter((n) => n.source && ![paper.id, "imaging/1.2.40"].includes(n.id)).length, 0);
});
import { recap } from "./public/wrapped.js";
import { sampleStories,split } from "./public/art.js";
test("Wrapped keeps the fictional deck out of personal data and reads resolved chapters",()=>{
 assert.equal(sampleStories.length,14)
 assert.equal(split.reduce((a,b)=>a+b[1],0),149)
 assert.equal(recap(seed(true),2026).length,1)
 assert.match(recap(seed(),2025)[0][4],/ankle feels back to normal/)
 const visit={kind:"visit",id:"a",date:"2026-02-04",completed:true,specialty:"PT"}
 const cards=recap({nodes:[visit,visit,{...visit,id:"b"},{...visit,id:"c",completed:false}],edges:[]},2026)
 assert.equal(cards[0][2],"2")
 assert.deepEqual(cards.find(c=>c[0]===2)[9].groups,[["PT",2]])
})

test("Each set of pictures says what it is for, from the scanner's own settings", () => {
  const front = [1, 0, 0, 0, 0, -1], tilted = [1, 0, 0, 0, 0.71, -0.71], across = [1, 0, 0, 0, 1, 0], side = [0, 1, 0, 0, 0, -1];
  const mr = (name, rest, way = front) => scanPurpose([{ Modality: "MR", SeriesDescription: name, ScanningSequence: "SE", ImageOrientationPatient: way, ...rest }]).purpose;
  assert.equal(mr("Obl COR T1", { RepetitionTime: 600, EchoTime: 10 }, tilted), "For seeing anatomy · tilted front view");
  assert.equal(mr("COR STIR", { ScanningSequence: ["SE", "IR"], RepetitionTime: 3500, EchoTime: 41, InversionTime: 170 }), "For seeing fluid and swelling · front view");
  assert.equal(mr("AX T2 FAT SAT", { RepetitionTime: 4320, EchoTime: 63, ScanOptions: "FS" }, across), "For seeing fluid and swelling · crosswise view");
  assert.equal(mr("T2 SAG", { RepetitionTime: 3500, EchoTime: 94 }, side), "For seeing fluid and anatomy · side view");
  assert.equal(mr("Series 4", { RepetitionTime: 600, EchoTime: 10 }), "For seeing anatomy · front view");
  assert.equal(mr("AX FLAIR", { ScanningSequence: ["SE", "IR"], RepetitionTime: 9000, EchoTime: 120, InversionTime: 2500 }, across), "For seeing swelling and scars, with normal fluid darkened · crosswise view");
  assert.equal(mr("T1 POST GAD", { RepetitionTime: 600, EchoTime: 10 }), "For seeing what takes up contrast dye · front view");
  assert.equal(mr("WATER: T1 Lava-Flex", { ScanningSequence: "GR", RepetitionTime: 7, EchoTime: 3, ImageType: ["DERIVED", "PRIMARY", "DIXON", "WATER"] }), "For seeing anatomy, with fat darkened · front view");
  // A name that contradicts the timing, or a file that says little, gets no claim about the purpose.
  assert.equal(mr("T1", { RepetitionTime: 4000, EchoTime: 100 }), "Front view");
  assert.equal(mr("Series 4", { ScanningSequence: "GR", RepetitionTime: 7, EchoTime: 3 }), "Front view");
  assert.equal(scanPurpose([{ Modality: "MR" }]).purpose, "");
  assert.equal(scanPurpose([]).purpose, "");
  assert.equal(scanPurpose([front, side, across].map((way) => ({ Modality: "MR", SeriesDescription: "Scan", ImageOrientationPatient: way }))).purpose, "Quick pictures for positioning");
  assert.equal(scanPurpose([{ Modality: "CR", SeriesDescription: "L-SPINE LAT STANDING" }]).purpose, "Side view, standing");
  assert.equal(scanPurpose([{ Modality: "CT", SeriesDescription: "CHEST", ConvolutionKernel: "LUNG", ImageOrientationPatient: across }]).purpose, "For seeing lung detail · crosswise view");
});

test("a record popup shows what the hospital sent and what is missing", async () => {
  const { facts } = await import("./facts.mjs");
  const { missingFrom } = await import("./public/record.js");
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
  const { linkedTo } = await import("./public/record.js");
  const at = (id, visit, extra) => ({ id, source: "x", kind: "document", title: id, date: "2026-05-20", encounterReferences: visit ? [{ id: visit }] : [], ...extra });
  const nodes = [at("surgery", "v", { kind: "treatment" }), at("pulse", "v", { kind: "test", resourceType: "Observation" }), at("note", "v", { date: "2026-05-29" }),
    at("sameday", "other"), at("lone", ""), at("v", "", { kind: "visit" }), at("report", "gone", { resultReferences: [{ id: "value" }, { id: "absent" }] }), at("value", "")];
  const db = { nodes, edges: [], sources: { x: {} } }, of = (id) => linkedTo(db, nodes.find((n) => n.id === id));
  const ids = (id) => of(id).records.map((n) => n.id);
  // Another visit on the same day stays out, and measurements come after the note.
  assert.deepEqual(ids("surgery"), ["v", "note", "pulse"]);
  assert.deepEqual(of("surgery").visits, ["v"]);
  assert.deepEqual(ids("v").sort(), ["note", "pulse", "surgery"]);
  assert.deepEqual(ids("lone"), []);
  // A visit the hospital never sent still has an ID to open, and a named result works in both directions.
  assert.deepEqual(of("report").visits, ["gone"]);
  assert.deepEqual(ids("report"), ["value"]);
  assert.deepEqual(ids("value"), ["report"]);
});

test("records the patient added answer the same questions as the hospital's", async () => {
  const { addedFacts } = await import("./public/record.js");
  const scan = { kind: "imaging", date: "2026-03-17", author: "North Imaging", text: "MRI · 1 set · 33 images", imaging: { images: 33, series: [{ name: "T1", images: 33 }], accession: "", folder: "2026-03-17 MRI", orderedBy: "" } };
  assert.deepEqual(addedFacts(scan), [["Type", ["MRI"]], ["Images", ["33 in 1 set"]], ["When", ["2026-03-17"]], ["Who", []], ["Where", ["North Imaging"]]]);
  // With no clinician typed in, the place is not repeated as a person.
  const paper = { kind: "scan", date: "2026-01-02", mime: "application/pdf", author: "North Clinic" };
  assert.deepEqual(addedFacts(paper, "North Clinic"), [["File", ["PDF"]], ["When", ["2026-01-02"]], ["Who", []], ["Where", ["North Clinic"]]]);
  assert.deepEqual(addedFacts({ ...paper, author: "Robin Sample" }, "North Clinic")[2], ["Who", ["Robin Sample"]]);
  // A paper filed under no hospital has no place.
  assert.deepEqual(addedFacts({ ...paper, source: "paper", author: "Imported files" }, "Imported files").slice(2), [["Who", []], ["Where", []]]);
});

test("a record popup does not repeat its header", async () => {
  const { addsToHeader } = await import("./public/record.js");
  const n = { date: "2026-05-20" }, rows = (list) => addsToHeader(list, n, ["Surgery", "Visit", "North Clinic"]);
  assert.deepEqual(rows([["Type", ["Surgery"]], ["When", ["2026-05-20T13:00:00Z"]], ["Where", ["NORTH CLINIC", "Room 2"]], ["Why", []]]), [["Where", ["Room 2"]], ["Why", []]]);
  // A stay of several days says more than the header's one date.
  assert.equal(rows([["When", ["2026-05-20", "2026-05-23"]]]).length, 1);
  // A longer name is not the same name.
  assert.equal(rows([["Type", ["Surgery follow-up"]]]).length, 1);
});

test("a record opens where it is saved", async () => {
  const { openCommand, savedAt } = await import("./reveal.mjs"), dir = path.resolve("records");
  const scan = savedAt(dir, "personal", { id: "imaging/1", kind: "imaging", imaging: { folder: "../2026-03-17 MRI" } });
  // A saved name can never lead outside the app's own folder.
  assert.equal(scan.place, path.join(dir, "imaging", "2026-03-17 MRI"));
  assert.equal(savedAt(dir, "personal", { id: "../../a", kind: "scan" }).place, path.join(dir, "a.scan"));
  assert.deepEqual(savedAt(dir, "personal", { id: "epic/Observation/1", kind: "test" }), { place: path.join(dir, "personal.json"), together: true });
  assert.deepEqual(openCommand(scan, "win32"), ["explorer.exe", ['"' + scan.place + '"']]);
  assert.deepEqual(openCommand({ place: "C:\\a b\\c.json" }, "win32")[1], ['/select,"C:\\a b\\c.json"']);
  assert.deepEqual(openCommand({ place: "/a b/c.json" }, "darwin"), ["open", ["-R", "/a b/c.json"]]);
});
