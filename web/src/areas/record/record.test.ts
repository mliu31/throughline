import assert from "node:assert/strict";
import { test } from "node:test";
import { addedFacts, addsToHeader, askable, canMove, detailRows, headerPlace, kindHue, kindName, linkedTo, linkRows, listedGaps, missingFrom, paperBlocks, paperStart, readingNotes, startOf, unreadable, whatItSays } from "./record.ts";
import type { RecordNode, State } from "../../lib/types.ts";

const make = (id: string, rest: Partial<RecordNode> = {}): RecordNode => ({ id, kind: "document", title: id, text: id, author: "", source: "x", date: "2026-05-20", ...rest });
const state = (nodes: RecordNode[], rest: object = {}) => ({ patient: "Robin Sample", demo: false, nodes, edges: [], sources: { x: { name: "north clinic" }, y: { name: "Lake Hospital" } }, recordRequests: [], ...rest }) as unknown as State;

test("a record is named for what it is", () => {
  const named = (rest: Partial<RecordNode>) => kindName(make("a", rest));
  assert.deepEqual([named({ resourceType: "Procedure", kind: "treatment" }), named({ resourceType: "Procedure", kind: "background" }), named({ reportType: "imaging", resourceType: "DiagnosticReport" }), named({ reportType: "report" })],
    ["Surgery", "Procedure", "Imaging report", "Test report"]);
  assert.deepEqual([named({ resourceType: "Observation", kind: "test", searches: ["Observation · vital-signs"] }), named({ resourceType: "Observation", kind: "test" }), named({ resourceType: "MedicationRequest" }), named({ kind: "scan" })],
    ["Vital sign", "Test result", "Medicine", "Paper record"]);
  assert.deepEqual([kindHue(make("a", { kind: "visit" })), kindHue(make("a", { kind: "background" }))], [300, 165]);
});
test("people read as one name with no label, and come first", () => {
  const n = make("a", { kind: "treatment", title: "Knee Repair", facts: [["When", ["2026-05-20T13:00:00Z", "2026-05-22"]], ["Who", ["Megan Jones, MD", "Physician", "Sam Lee, RN"]], ["Where", ["North Clinic"]], ["Why", ["Torn meniscus"]], ["Status", ["completed"]]] });
  // The place is in the header, a role is not a person, and a usual status goes without saying.
  assert.deepEqual(detailRows(state([n]), n), [["", ["Dr. Megan Jones", "Sam Lee, RN"]], ["When", ["May 20, 2026 to May 22, 2026"]], ["Why", ["Torn meniscus"]]]);
  // The header's own day is not said again, and an unusual status is.
  const missed = { ...n, facts: [["When", ["2026-05-20"]], ["Status", ["entered-in-error"]], ["Where", []]] as [string, string[]][] };
  assert.deepEqual(detailRows(state([missed]), missed), [["Status", ["Entered in error"]]]);
});
test("a missing visit is named only when there is no record of it to open", () => {
  const n = make("a", { facts: [], encounterReferences: [{ id: "gone", display: "Office Visit" }], resultReferences: [{ id: "r", display: "One" }, { id: "lost", display: "Two" }] }), r = make("r");
  assert.deepEqual(detailRows(state([n, r]), n), [["Visit", ["Office Visit"]], ["Results", ["1 of 2 received"]]]);
  assert.deepEqual(detailRows(state([n, r, make("gone", { kind: "visit" }), make("lost")]), n), []);
  assert.deepEqual(detailRows(state([n, r, make("lost")], { visitPlacements: { a: { visitId: "away", source: "x", display: "Checkup" } } }), n), [["Visit", ["Checkup (placed by you)"]]]);
});
test("records the patient added answer the same questions as the hospital's", () => {
  const imaging = { images: 33, series: [{ name: "T1", images: 33, type: "", number: 1 }], accession: "", folder: "", orderedBy: "", uid: "1", types: [], files: 33 };
  const scan = make("s", { kind: "imaging", title: "Scan", author: "North Imaging", text: "MRI · 1 set · 33 images", imaging });
  assert.deepEqual(addedFacts(scan), [["Type", ["MRI"]], ["Images", ["33 in 1 set"]], ["When", ["2026-05-20"]], ["Ordered by", []], ["Where", ["North Imaging"]]]);
  assert.deepEqual(addedFacts({ ...scan, title: "MRI Knee", imaging: { ...imaging, orderedBy: "Ana Ruiz" } }).map(([name]) => name), ["Images", "When", "Ordered by", "Where"]);
  const paper = make("p", { kind: "scan", mime: "application/pdf", author: "North Clinic" });
  assert.deepEqual(addedFacts(paper, "North Clinic"), [["File", ["PDF"]], ["When", ["2026-05-20"]], ["Who", []], ["Where", ["North Clinic"]]]);
  assert.deepEqual(addedFacts({ ...paper, source: "paper" }, "Imported files").at(-1), ["Where", []]);
  // A kind the app keeps as it is: named once, by its ending, and with no words of its own to show.
  const solid = make("s", { kind: "scan", mime: "application/octet-stream", ending: "stl", text: "The file kept with this visit." });
  assert.deepEqual([addedFacts(solid)[0]![0], kindName(solid), kindName({ ...solid, ending: undefined }), kindName(paper), whatItSays(solid, solid.text)], ["When", "STL file", "File", "Paper record", null]);
  assert.deepEqual(addsToHeader([["Where", ["north clinic", "Room 4"]], ["Type", ["MRI"]]], paper, ["MRI", "North Clinic"]), [["Where", ["Room 4"]]]);
});
test("what is missing is listed with its reason, and can be asked for once", () => {
  const report = (id: string, rest: Partial<RecordNode> = {}) => make(id, { kind: "test", resourceType: "DiagnosticReport", reportType: "report", title: "MRI", text: "MRI", hasRaw: true, ...rest });
  const empty = report("empty"), full = report("full", { text: "Clear." }), moved = report("moved", { parent: "y", attachments: [{ title: "Page", contentType: "application/pdf", available: false, reason: "Access denied (403)" }] });
  const db = state([empty, full, moved]);
  assert.deepEqual([missingFrom(db, empty), missingFrom(db, full), missingFrom(db, moved)], [[], undefined, [{ title: "Page", reason: "Access denied (403)" }]]);
  assert.deepEqual([listedGaps([]), listedGaps(undefined), listedGaps([{ title: "Page", reason: "", absent: true }]), listedGaps(missingFrom(db, moved)).length], [[], [], [], 1]);
  assert.equal(askable(db, empty), "north clinic");
  assert.equal(askable(state([], { recordRequests: [{ hospital: "North Clinic" }] }), empty), "");
  assert.equal(askable(state([], { recordRequests: [{ hospital: "North Clinic", done: "2026-01-01" }] }), empty), "north clinic");
  assert.equal(askable(state([], { demo: true }), empty), "");
  assert.equal(askable(state([], { sources: { x: { name: "Test", sandbox: true } } }), empty), "");
});
test("words already in the details are not repeated, and findings read as rows", () => {
  const n = make("a", { kind: "test", title: "Panel", facts: [["Result", ["12 g/dL"]]] });
  assert.equal(whatItSays(n, "12 g/dL"), null);
  assert.equal(whatItSays(n, "Result: 12 g/dL · 12"), null);
  assert.equal(whatItSays(n, ""), null);
  assert.deepEqual(whatItSays(n, "12 g/dL · A little low"), { words: "A little low", pairs: [] });
  assert.deepEqual(whatItSays(n, "Walls: normal · Valve: mild leak · Seen twice · Muscle: muscle type"), { words: "Seen twice", pairs: [["Walls", "Normal"], ["Valve", "Mild leak"]] });
  assert.deepEqual(whatItSays(n, "Walls: normal\nValve: mild · leak")?.pairs, []);
  assert.equal(whatItSays(make("p", { kind: "scan", text: "Original scanned document." }), "Original scanned document."), null);
});
test("long words show their start, cut between words", () => {
  assert.equal(startOf("short"), "");
  assert.match(startOf("word ".repeat(200)), /^(word ){83}word…$/);
});
test("a paper's start never ends on a heading, and a lone leftover is shown", () => {
  const para = (size: number) => ({ type: "para" as const, text: "x".repeat(size) }), heading = { type: "heading" as const, text: "Plan" };
  assert.equal(paperStart([para(200), heading, para(200), para(300), para(9)]), 3);
  assert.equal(paperStart([para(400), heading, para(50), para(50), para(50)]), 3);
  assert.equal(paperStart([para(400), para(5), para(50)]), 3);
  assert.deepEqual(paperBlocks("PLAN:\nRest for two weeks: yes\n", make("p", { kind: "scan" })).map(({ type }) => type), ["heading", "rows"]);
  assert.equal(readingNotes({ scanned: false, read: 2, pages: 5 }), "Only the first 2 of 5 pages were read.");
  assert.equal(readingNotes({ scanned: false, read: 2, pages: 2 }), "");
  assert.match(unreadable({ problem: "locked" }), /password/);
  assert.equal(unreadable({}), "The words could not be read this time.");
});
test("a record lists what it is linked to by visit, not by date", () => {
  const at = (id: string, visit: string, rest: Partial<RecordNode> = {}) => make(id, { encounterReferences: visit ? [{ id: visit, display: "" }] : [], ...rest });
  const nodes = [at("surgery", "v", { kind: "treatment" }), at("pulse", "v", { kind: "test", resourceType: "Observation" }), at("note", "v", { date: "2026-05-29" }), at("sameday", "other"), at("lone", ""), at("v", "", { kind: "visit" }),
    at("report", "gone", { resultReferences: [{ id: "value", display: "" }, { id: "absent", display: "" }] }), at("value", "")];
  const db = state(nodes), of = (id: string) => linkedTo(db, nodes.find((n) => n.id === id)!), ids = (id: string) => of(id).records.map((n) => n.id);
  assert.deepEqual([ids("surgery"), of("surgery").visits, ids("v").sort(), ids("lone")], [["v", "note"], ["v"], ["note", "pulse", "surgery"], []]);
  assert.deepEqual([of("report").visits, ids("report"), ids("value")], [["gone"], ["value"], ["report"]]);
});
test("the same note sent twice is one row, and rows that read alike are told apart", () => {
  const note = (id: string, text: string) => make(id, { title: "Progress Notes", text, encounterReferences: [{ id: "v", display: "" }] });
  const visit = make("v", { kind: "visit", title: "Visit" }), nodes = [visit, note("a", "Plan:\nSame start.\nKnee is better."), note("b", "Plan:\nSame start.\nKnee is better."), note("c", "Plan:\nSame start.\nHip is sore.")];
  const { rows, unread } = linkRows(state(nodes), visit, (n) => n.text);
  assert.deepEqual([rows.map(({ n, told }) => [n.id, told]), unread], [[["a", "Knee is better."], ["c", "Hip is sore."]], []]);
  // Their files are read first, and only theirs.
  const waiting = linkRows(state(nodes), visit, (n) => n.id === "c" ? undefined : n.text);
  assert.deepEqual(waiting.unread.map(({ id }) => id), ["c"]);
});
test("the header names the place only when the picker below names another", () => {
  const n = make("a"), db = state([n]);
  assert.deepEqual([canMove(db, n), headerPlace(db, n)], [true, ""]);
  assert.equal(headerPlace(db, { ...n, parent: "y" }), "North Clinic");
  assert.equal(headerPlace(db, { ...n, parent: "gone" }), "");
  assert.equal(headerPlace(db, make("b", { source: "paper", kind: "scan" })), "Imported Files");
  assert.equal(canMove(db, make("c", { source: "journal" })), false);
  assert.equal(headerPlace(state([n], { sources: { x: { name: "north clinic" } } }), n), "North Clinic");
});
