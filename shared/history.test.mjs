// Tests the history the server and the pages share: how records group into visits, what each visit and search shows,
// how problems and dates filter them, and which files arrived whole.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { edge, loadWorkspace } from "../server/records/model.mjs";
import { openStore } from "../server/adapters/store.mjs";
import { dateRange, inDates, importGaps, lastSeenYear, noteSections, problemRecords, recordSourceOrder, recordSpan, sourceVisits, receivedFiles, visitEntries, visitGroups, visitHighlights } from "./history.js";

// Every store a test opens uses this key, so nothing is put in this computer's password store.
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

test("a date filter keeps what falls in its days, and only once they are real days", () => {
  const range = (dates, from = "", to = "") => dateRange({ dates, from, to }, "2026-12-19");
  assert.equal(range(""), null);
  assert.deepEqual(range("2021"), ["2021-01-01", "2021-12-31"]);
  assert.deepEqual(range("recent"), ["2025-12-19", "2026-12-19"]);
  assert.deepEqual(range("choose", "2021-05-01", "2021-05-31"), ["2021-05-01", "2021-05-31"]);
  assert.deepEqual(range("choose", "2021-05-31", "2021-05-01"), ["2021-05-01", "2021-05-31"], "either order");
  assert.deepEqual(range("choose", "2021-05-01"), ["2021-05-01", ""]);
  assert.equal(range("choose"), null);
  assert.equal(range("choose", "0020-05-01"), null, "a year still being typed");
  const may = range("choose", "2021-05-01", "2021-05-31");
  assert.deepEqual(["2021-04-30", "2021-05-01", "2021-05-31T23:00:00Z", "2021-06-01", "2021", "2021-05", "2020", "", undefined].map(day => inDates(may, day)),
    [false, true, true, false, true, true, false, false, false]);
  assert.ok(inDates(may, "2021-04-20", "2021-05-02"), "a stay that reaches into the dates");
  assert.ok(inDates(["2021-05-01", ""], "2026-01-01") && !inDates(["", "2021-05-01"], "2026-01-01") && inDates(null, ""));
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
  assert.deepEqual(left["Referenced results"].result, { got: 1, of: 3, complete: true, reasons: [] });
  assert.equal(left.Goal.result.complete, false);
  assert.ok(!left.FamilyMemberHistory);
  // The import popup says how many, and why. A failed search has no number.
  const told = (change) => importGaps({ nodes: [pulse], sources: { epic: { coverage: { ...coverage, ...change }, refusals } } }, "epic");
  assert.deepEqual(told(), { refused: 4, missing: 1, uncounted: 1, why: "The portal had a problem sending this. Refresh to try again." });
  assert.deepEqual(told({ Goal: "0 retrieved" }), { refused: 4, missing: 1, uncounted: 0, why: "" });
  // Any miss the refusals do not explain still counts as one.
  assert.equal(read({ "Referenced results": "1 of 4 retrieved · incomplete (403)" }).calls.find(call => call.name === "Referenced results").result.complete, false);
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
  assert.deepEqual([...receivedFiles(db, "epic").partial], [["xray", [{ title: "Narrative", reason: { got: 1, of: 2, complete: false, reasons: [{ code: "http", status: 403 }] } }]]]);
  const copy = { id: "copy", kind: "document", title: "Hip X-ray", source: "epic", documentNumbers: ["7"], attachments: [{ title: "PDF", available: false }] };
  assert.ok(receivedFiles({ ...db, nodes: [copy] }, "epic").partial.has("copy"));
  assert.equal(receivedFiles({ ...db, nodes: [copy, { ...copy, id: "text", attachments: [{ title: "Text", available: true }] }] }, "epic").partial.size, 0);
  report.attachments.push({ title: "Narrative", available: true });
  assert.equal(receivedFiles(db, "epic").partial.size, 0);
});

test("a note the source sent without a file is told apart from one the import lost, including in older saves", async (t) => {
  const reason = "The source sent no file. Its stated reason: unknown";
  const db = await upgraded(t, { nodes: [
    { id: "empty", kind: "document", title: "Lab report", source: "athena", attachments: [{ title: "Clinical document", available: false, reason }] },
    { id: "lost", kind: "document", title: "Visit note", source: "athena", attachments: [{ title: "Clinical document", available: false, reason: "Attachment returned HTTP 403" }] },
  ], edges: [], sources: { athena: {} } });
  const { partial } = receivedFiles(db, "athena");
  assert.deepEqual(partial.get("empty"), [{ title: "Clinical document", reason, absent: true }]);
  assert.deepEqual(partial.get("lost"), [{ title: "Clinical document", reason: "Attachment returned HTTP 403" }]);
});

test("source sections follow the latest visit instead of an import or future appointment date", () => {
  const wrap = (name, dates, lastSync) => ({ source: { name, lastSync }, visits: dates.map(([date, encounterStatus]) => ({ visit: { date, encounterStatus } })) });
  const oldSource = wrap("Previous city", [["2027-04-03", "planned"], ["2024-04-03", "finished"]], "2026-12-12");
  const recentSource = wrap("Current city", [["2026-06-02", "finished"]], "2026-06-03");
  const emptySource = wrap("No visits", [], "2026-12-12");
  assert.deepEqual(recordSourceOrder([emptySource, oldSource, recentSource]), [recentSource, oldSource, emptySource]);
  // A place that sent only documents is ordered by the last date on them, not by its name.
  const papers = (name, dates) => ({ source: { name }, visits: [], referenced: [], unlinked: dates.map((date) => ({ date })) });
  const gym = papers("A gym", ["2021-02-01", "2021-03-01"]), dentist = papers("Zed dental", ["2025-05-05", "2027-05-05"]);
  assert.deepEqual(recordSourceOrder([gym, emptySource, dentist, oldSource, recentSource], "2026-12-13"), [recentSource, dentist, oldSource, gym, emptySource]);
  // A place whose papers are filed where the visits are not is ordered by what came from it.
  const filed = papers("A filed place", []), files = new Map([[filed, [{ date: "2026-10-14" }, { date: "2031-01-01" }]]]);
  assert.deepEqual(recordSourceOrder([gym, filed, dentist], "2026-12-13", (history) => files.get(history) || []), [filed, dentist, gym]);
  // The year a place was last visited in is the year of the record the order goes by: never a visit still to come, and nothing where no record has a date.
  assert.deepEqual([oldSource, recentSource, emptySource, gym, dentist, filed].map((history) => lastSeenYear(history, "2026-12-13", (one) => files.get(one) || [])), ["2024", "2026", "", "2021", "2025", "2026"]);
  // A date known only to its year is still that year.
  assert.equal(lastSeenYear(papers("Old", [{ date: "2018-01-01", when: "2018" }].map(({ date }) => date)), "2026-12-13"), "2018");
  assert.equal(lastSeenYear({ source: { name: "Year only" }, visits: [], unlinked: [{ date: "2018-01-01", when: "2018" }] }, "2026-12-13"), "2018");
  const day = (date, encounterStatus = "finished") => ({ date, encounterStatus });
  assert.deepEqual(recordSpan([day("2023-06-02"), day("2020-06-09"), day("2019-01-01", "cancelled"), day("2027-01-01"), day("")], "2026-12-13"), ["2020-06-09", "2023-06-02"]);
  assert.equal(recordSpan([], "2026-12-13"), null);
  // A date known only to its year or its month is never made a day.
  const said = (date, when) => ({ date, when });
  assert.deepEqual(recordSpan([said("2018-01-01", "2018"), day("2018-12-28"), said("2020-01-01", "2020")], "2026-12-13"), ["2018", "2020"]);
  assert.deepEqual(recordSpan([said("2026-01-01", "2026"), day("2026-03-17")], "2026-12-13"), ["2026", "2026"]);
  assert.deepEqual(recordSpan([said("2020-01-01", "2020"), said("2022-03-01", "March 2022")], "2026-12-13"), ["2020", "2022-03"]);
  assert.deepEqual(recordSpan([said("2019-03-01", "Spring 2019")], "2026-12-13"), ["2019", "2019"]);
});
