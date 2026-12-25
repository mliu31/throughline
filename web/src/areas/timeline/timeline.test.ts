import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../../../../server/history/schema.mjs";
import { aboutEntries, answersFor, tagsByNode, tagsShown } from "./about.ts";
import { entryOf, everything, listed, placeIdOf, type Entry } from "./entries.ts";
import { linkable, offeredRecords, offeredVisits } from "./linking.ts";
import { apartIn, previewOf, recordName } from "./naming.ts";
import { cardOf, exactDay, nameOf, shortRange, taggable, tagRows } from "./timeline.ts";
import { excerptOf, oneVisit, quotesOf, recordGroups, storyOf, visitWords } from "./visit.ts";
import type { Edge, Events, RecordNode, State } from "../../lib/types.ts";

const node = (id: string, kind: RecordNode["kind"], more: Partial<RecordNode> = {}): RecordNode => ({ id, kind, title: id, text: id, author: "", source: "elm", ...more });
const edge = (from: string, to: string, label: string): Edge => ({ id: from + to, from, to, label, evidence: from });
const at = (id: string) => ({ encounterReferences: [{ id, display: "" }] });
// One visit to Dr. Reed came as three copies of one paper. Dr. Plum's is the hospital's own. One visit never happened, and one is only mentioned.
const paper = (n: number) => [node("paper" + n, "scan", { title: "2024.09.30 clinical notes - reed PA", date: "2024-09-30", source: "own", fileKey: "same" }), node("typed" + n, "visit", { title: "Oak", date: "2024-09-30", source: "journal", organization: "Oak", clinicians: ["Bo Reed, PA"], paper: "paper" + n, completed: true })];
const nodes = [
  node("v1", "visit", { title: "Office Visit", date: "2024-03-05", reasons: ["Sore knee"], clinicians: ["Ada Plum, MD"], specialty: "Orthopedics" }),
  node("v2", "visit", { title: "Checkup", date: "2022-07-01", clinicians: ["Bo Reed, PA"], source: "oak" }),
  node("v3", "visit", { title: "Office Visit", date: "2024-05-01", encounterStatus: "cancelled" }),
  node("n1", "document", { title: "Progress note", text: "Chief complaint: Knee hurts\nPlan: Rest it", date: "2024-03-05", ...at("v1") }),
  node("t1", "test", { title: "Iron", text: "Low", date: "2021-02-02", source: "oak" }),
  node("m1", "test", { title: "Zinc", date: "2023-01-04", encounterReferences: [{ id: "gone", display: "Urgent Care" }] }),
  node("i1", "imaging", { title: "MRI LEFT KNEE WITHOUT CONTRAST", date: "2024-03-20" }),
  node("j1", "note", { title: "My week", text: "- See https://example.com/a\n- Walked a whole mile today\n- Slept", date: "2024-04-01", source: "journal" }),
  node("j2", "note", { title: "Someday", source: "journal" }),
  node("p1", "problem", { title: "Knee pain", source: "journal", date: "2024-01-01" }),
  node("p2", "problem", { title: "Old cough", source: "journal", date: "2019-01-01", resolved: true }),
  ...[1, 2, 3].flatMap(paper),
];
const base = { nodes, edges: [edge("p1", "v1", "discussed at"), edge("p1", "j1", "described in")], sources: { elm: { name: "Elm Clinic", vendor: "Elm" }, oak: { name: "oak health" }, own: { name: "Oak" } },
  visitPlacements: Object.fromEntries([1, 2, 3].map((n) => ["paper" + n, { visitId: "typed" + n, source: "journal", display: "Oak" }])), visitStories: Object.fromEntries([1, 2, 3].map((n) => ["typed" + n, { diagnosis: n === 2 ? "Sprained thumb, wear a splint" : "Sprained thumb" }])), patient: "Sam Vale", suggestions: {} };
const open = (change: object = {}) => {
  const db = { ...base, ...change } as unknown as State, events = build(db, db, { today: "2026-12-20", suggestions: db.suggestions }) as unknown as Events, held = everything(db), all = listed(held, db.nodes, events);
  return { db, events, held, all, about: aboutEntries(db, all.entries, events) };
};
const { db, events, held, all, about } = open({ suggestions: { v2: [{ title: "Sleep problem" }] } });
const of = (id: string, entries = all.entries) => entryOf(entries, id)!;

test("nothing is lost: every record is in an entry or on the list with no visit, and never on both", () => {
  const inEntries = new Set(all.entries.flatMap((entry) => [...entry.visits.map(({ visit }) => visit.id), ...entry.records.flatMap((n) => all.copies.get(n.id) || [n.id])])), loose = all.loose.map((n) => n.id);
  assert.deepEqual(loose, ["t1"]);
  assert.deepEqual(nodes.filter((n) => n.kind !== "problem" && !inEntries.has(n.id) && !loose.includes(n.id)), []);
  assert.ok(loose.every((id) => !inEntries.has(id)));
});
test("the records inside an entry are oldest first too", () => {
  for (const { records } of all.entries) { const days = records.map((n) => (n.date || "9999").slice(0, 10)); assert.deepEqual(days, [...days].sort()); }
});
test("a visit that three copies of one paper describe is one entry with one record", () => {
  const entry = of("typed3"), card = cardOf(entry, "", false);
  assert.deepEqual([entry.visits.map(({ visit }) => visit.id), entry.records.map((n) => n.id).sort()], [["typed1", "typed2", "typed3"], ["paper1"]]);
  assert.deepEqual(all.copies.get("paper2"), ["paper1", "paper2", "paper3"], "a move takes every copy along");
  assert.deepEqual([card.title, card.meta, card.count, card.when], ["Bo Reed, PA", "Oak", "1 record", ["Sep 30, 2024"]]);
  // What was read from the paper is the paper's. Of two that say the same, the fuller one stays.
  const { diagnosis } = storyOf(entry.visits, db.visitStories);
  assert.deepEqual(diagnosis!.map(({ words, paper }) => [words, paper?.id]), [["Sprained thumb, wear a splint", "paper2"]]);
  assert.deepEqual(storyOf(of("v1").visits, { v1: { diagnosis: "A sprain" } }).diagnosis!.map(({ paper }) => paper), [null]);
  assert.deepEqual(visitWords(oneVisit(entry.visits), entry.records, {}, () => "").results.items, [], "a paper is no test or scan");
});
test("a tag goes on every visit an entry stands for, and on its evidence when it has none", () => {
  const three = of("typed1"), scan = of(events.events.find((e) => e.kind === "scan")!.id), evidence = (entry: Entry) => entry.event!.evidence[0]!.id;
  assert.deepEqual(answersFor(three, { title: "Knee pain", problem: "p1", on: true }, "p1", []), ["typed1", "typed2", "typed3"].map((visitId) => ["visit-tag", { visitId, problem: "p1", on: true }]));
  assert.deepEqual(answersFor(three, { suggested: "Thumb", yes: false }, "", []).map(([path, body]) => [path, "visitId" in body && body.visitId]), ["typed1", "typed2", "typed3"].map((id) => ["suggestion", id]));
  assert.deepEqual(answersFor(scan, { title: "Knee pain", problem: "p1", on: true }, "p1", []), [["answer", { kind: "about", evidence: evidence(scan), problem: "p1", value: "yes" }]]);
  // Taking one off says no on the map too, and putting it back takes an earlier no back.
  assert.deepEqual(answersFor(of("v1"), { title: "Knee pain", problem: "p1", on: false }, "p1", []).map(([path, body]) => [path, "value" in body ? body.value : undefined]), [["visit-tag", undefined], ["answer", "no"]]);
  assert.deepEqual(answersFor(of("v1"), { title: "Knee pain", problem: "p1", on: true }, "p1", [{ event: of("v1").event!.id, problem: "p1", status: "refused", by: "me", why: "I said no" }]).map(([path, body]) => [path, "value" in body ? body.value : undefined]), [["visit-tag", undefined], ["answer", "yes"]]);
});
test("a card says each thing once, in plain words", () => {
  const card = (id: string, group = "", single = false) => cardOf(of(id), group, single);
  assert.deepEqual([card("v1").title, card("v1").meta, card("v1").issues], ["Sore Knee", "Elm Clinic · Orthopedics · Dr. Ada Plum", ""]);
  assert.deepEqual([card("v1", "clinician").meta, card("v1", "specialty", true).meta], ["Elm Clinic · Orthopedics", "Dr. Ada Plum"]);
  assert.deepEqual([card("v3").title, card("v3").status, card("v3").when], ["Office Visit", "Canceled", ["May 1, 2024"]]);
  assert.deepEqual([card("gone").title, card("gone").unsent], ["Urgent Care", "Elm didn’t send this visit, only records that mention it. Date is from that record."]);
  assert.deepEqual([card("j1").title, card("j1").preview, card("j1").count], ["My week", "Walked a whole mile today", ""]);
  assert.equal(nameOf(all.entries.find((entry) => entry.kind === "scan")!), "Left Knee MRI");
});
test("a tag line holds the patient's own problems, then what waits for an answer, with the map's looks", () => {
  assert.deepEqual([about.of.get("v1")!.tags, about.of.get("v1")!.guesses], [[{ id: "p1", title: "Knee pain" }], []]);
  assert.deepEqual([about.of.get("v2")!.tags, about.of.get("v2")!.guesses.map(({ title, look }) => [title, look])], [[], [["Sleep problem", "guess"]]]);
  const other = open({ notProblems: { v2: ["Sleep problem"] } });
  assert.deepEqual(other.about.of.get("v2"), { tags: [], guesses: [] });
  // Suggested for a problem of their own: it is on the line to answer and listed under the problem, as one that waits.
  const asked = open({ suggestions: { v2: [{ title: "Knee pain" }] } });
  assert.deepEqual([asked.about.of.get("v2")!.guesses, [...asked.about.on.get("v2")!], [...asked.about.maybe.get("v2")!]], [[{ id: "p1", title: "Knee pain", look: "mine" }], ["p1"], ["p1"]]);
});
test("a file saved twice is listed once when it has no visit, and never when one of its copies has one", () => {
  const card = (n: number) => node("card" + n, "scan", { title: "Card", source: "own", fileKey: "card" }), two = open({ nodes: [...nodes, card(1), card(2)] });
  assert.deepEqual(two.all.loose.map((n) => n.id).filter((id) => id.startsWith("card")), ["card1"]);
  assert.deepEqual(linkable(two.held, two.all).map((n) => n.id).filter((id) => id.startsWith("card")), ["card1"]);
  const put = open({ nodes: [...nodes, card(1), card(2)], visitPlacements: { ...base.visitPlacements, card2: { visitId: "v1", source: "elm", display: "" } } });
  assert.deepEqual([put.all.loose, linkable(put.held, put.all)].map((list) => list.filter((n) => n.id.startsWith("card")).length), [0, 0]);
});
test("an answer to a tag shows before the records come back, and only once after", () => {
  const knee = tagsByNode(db).get("v1")!, guess = (title: string) => ({ id: title, title, look: "found" as const });
  assert.deepEqual(knee, [{ id: "p1", title: "Knee pain" }]);
  assert.deepEqual(tagsShown([], [guess("Knee pain"), guess("Cough")], [{ on: "Knee pain" }]), { tags: [{ id: "new Knee pain", title: "Knee pain" }], guesses: [guess("Cough")] });
  assert.deepEqual(tagsShown(knee, [], [{ on: "knee pain" }]).tags, knee);
  assert.deepEqual(tagsShown(knee, [guess("Cough")], [{ off: "p1" }, { guess: "Cough" }]), { tags: [], guesses: [] });
});
test("the problem list narrows as the person types, and offers a new one only when nothing matches", () => {
  const none = new Set<string>(), mine = taggable(nodes, none);
  assert.deepEqual(mine.map((n) => n.title), ["Knee pain"]);
  assert.deepEqual(taggable(nodes, new Set(["p2"])).map((n) => n.title), ["Knee pain", "Old cough"]);
  assert.deepEqual(tagRows(mine, new Set(["p1"]), ""), [{ title: "Knee pain", problem: "p1", on: false }]);
  assert.deepEqual(tagRows(mine, none, " KNEE "), [{ title: "Knee pain", problem: "p1", on: true }]);
  assert.deepEqual(tagRows(mine, none, "knee   PAIN"), [{ title: "Knee pain", problem: "p1", on: true }]);
  assert.deepEqual(tagRows(mine, none, " Sore   Wrist "), [{ title: "Sore Wrist", on: true }]);
  assert.deepEqual(tagRows(mine, none, " Wrist "), [{ title: "Wrist", on: true }]);
  assert.deepEqual(tagRows([], none, "  "), []);
});
test("a date is written as exactly as it was given", () => {
  assert.deepEqual([exactDay("2024-03-05T10:00:00Z")?.words, exactDay("2024-03")?.words, exactDay("2024")?.words, exactDay("soon"), exactDay(undefined)], ["Mar 5, 2024", "Mar 2024", "2024", null, null]);
});
test("a record can go to any visit in the list, nearest first, and no two read the same", () => {
  const places = offeredVisits(all.entries, "2024-03-20", "");
  assert.deepEqual(places.map((p) => [p.title, p.when]), [["Sore Knee", "Mar 5, 2024"], ["Office Visit", "May 1, 2024"], ["Bo Reed, PA", "Sep 30, 2024"], ["Urgent Care", "Jan 4, 2023"], ["Checkup", "Jul 1, 2022"]]);
  assert.deepEqual(offeredVisits(all.entries, "", "reed 2024").map((p) => p.id), ["typed1"]);
  const twins = open({ nodes: [1, 2, 3].map((n) => node("w" + n, "visit", { title: "Office Visit", date: "2024-03-05" })) }).all.entries, read = offeredVisits(twins, "", "").map((p) => [p.title, p.when, p.about].join());
  assert.equal(new Set(read).size, 3);
});
test("a visit only a paper tells of can take a record, and one whose place is gone is never lost", () => {
  const told = node("card", "scan", { title: "Visit card", source: "own", fullText: { text: "Date of visit: 04/10/2024\nProvider: Ada Plum, MD", scanned: false, pages: 1, read: 1 } } as Partial<RecordNode>), one = open({ nodes: [...nodes, told] }), visit = one.all.entries.find((entry) => entry.kind === "visit" && entry.event && !entry.visits.length);
  assert.match(placeIdOf(visit!), /^event:/);
  const linked = open({ nodes: [...nodes, told], visitPlacements: { ...base.visitPlacements, t1: { visitId: placeIdOf(visit!), source: "", display: "" } } });
  assert.ok(entryOf(linked.all.entries, placeIdOf(visit!))!.records.some((n) => n.id === "t1"));
  assert.ok(linked.all.loose.every((n) => n.id !== "t1"));
  const lost = open({ visitPlacements: { ...base.visitPlacements, t1: { visitId: "event:none", source: "", display: "" } } });
  assert.ok(lost.all.loose.some((n) => n.id === "t1"));
});
test("records to link come closest to the visit first, and are found by name, place or date", () => {
  const near = [node("a", "test", { title: "Iron", date: "2024-03-20" }), node("b", "document", { title: "Letter", date: "2024-03-01", source: "oak" }), node("c", "test", { title: "Zinc" }), node("d", "test", { title: "Iron", date: "2020-01-09" })], look = (typed: string) => offeredRecords(db, near, "2024-03-05", typed).map((n) => n.id);
  assert.deepEqual([look(""), look("iron"), look("march 2024"), look("mar 1, 2024"), look("OAK letter"), look("2020-01-09"), look("zebra")], [["b", "a", "d", "c"], ["a", "d"], ["b", "a"], ["b"], ["b"], ["d"], []]);
  assert.deepEqual(linkable(held, all).map((n) => n.id).sort(), ["i1", "j1", "j2", "t1"]);
});
test("a paper is named by what it is, not by its file", () => {
  const name = (title: string, kind: RecordNode["kind"] = "scan") => recordName(node("x", kind, { title }));
  assert.deepEqual([name("2024.09.30 clinical notes - reed PA"), name("4.10.24 - Ada Plum, MD at Elm Clinic"), name("Knee - Care Plan"), name("3.4.21 hw exercises"), name("2024-01-02")], ["Clinical Notes", "Notes From Ada Plum, MD", "Knee: Care Plan", "Homework Exercises", "Paper Record"]);
  // A camera's own name for a picture is no name.
  assert.deepEqual([name("IMG_2325"), name("Scan 12"), name("PXL_20240102_123456"), name("IMG_0042 - Ada Plum, MD"), name("Imaging Report"), name("Photo of Rash")], ["Paper Record", "Paper Record", "Paper Record", "Notes From Ada Plum, MD", "Imaging Report", "Photo of Rash"]);
  assert.deepEqual([name("X-ray hip unilateral w pelv 2-3 views right"), name("MRI CERVICAL SPINE WITHOUT CONTRAST", "imaging")], ["Right Hip X-Ray", "Cervical Spine MRI"]);
});
test("two records that read the same say what differs, or are numbered", () => {
  const note = (id: string, more: Partial<RecordNode> = {}) => node(id, "document", { title: "History note", date: "2024-03-05", ...more }), files = (available: boolean) => ({ attachments: [{ title: "Note", available }] }) as unknown as Partial<RecordNode>;
  assert.deepEqual([...apartIn([note("a", files(true)), note("b", files(false))])], [["a", ""], ["b", "No file came with it"]]);
  assert.deepEqual([...apartIn([note("a"), node("b", "request", { title: "History note", date: "2024-03-05" })])], [["a", "Clinical note"], ["b", "Order or referral"]]);
  assert.deepEqual([...apartIn([note("a", { facts: [["Status", ["Entered in error"]]] }), note("b")]).values()], ["Entered in error", ""]);
  assert.deepEqual([...apartIn([note("a", { facts: [["Ended", ["Jan 7, 2020"]]] }), note("b")]).values()], ["Ended: Jan 7, 2020", ""]);
  assert.deepEqual([...apartIn([note("a"), note("b"), note("c", { date: "2024-03-06" })])], [["a", "1 of 2"], ["b", "2 of 2"]]);
  assert.equal(apartIn([node("a", "test", { title: "Pulse", text: "80" }), node("b", "test", { title: "Pulse", text: "81" })]).size, 0, "their own words already differ");
});
test("what two days share is said once", () => {
  assert.deepEqual([["Aug 24, 2018", "Aug 27, 2018"], ["Apr 10, 2024", "Jul 17, 2024"], ["Oct 28, 2019", "May 18, 2021"], ["Spring 2024", "Fall 2024"], ["Spring 2025", "Winter 2026"], ["2019", "2021"], ["2024"], []].map(shortRange),
    [["Aug 24 to 27, 2018"], ["Apr 10", "Jul 17, 2024"], ["Oct 28, 2019", "May 18, 2021"], ["Spring", "Fall 2024"], ["Spring 2025", "Winter 2026"], ["2019", "2021"], ["2024"], []]);
});
test("a clinician's words come before the patient's, which are marked as theirs", () => {
  const entry = (evidence: object[], kind = "visit") => ({ id: "x", kind, event: { title: "Sore knee", shown: "", people: [], places: [], start: "2024-03-05", evidence }, visits: [], records: [], start: "2024-03-05", end: "" }) as unknown as Entry, from = [{ id: "a", arrived: "portal" as const }, { id: "b", arrived: "me" as const }];
  const asked = { id: "1", record: "b", rule: "my-appointment", said: "is it all in my head, and what do I do next?" }, told = { id: "2", record: "a", rule: "note-heading", said: "Rest the knee for a week." }, look = (evidence: object[]) => { const { preview, mine } = cardOf(entry(evidence), "", false, from); return [preview, mine]; };
  assert.deepEqual([look([asked, told]), look([asked]), look([])], [["Rest the knee for a week.", false], ["Is it all in my head, and what do I do next?", true], ["", false]]);
});
test("the line under an entry has no bullets and no web addresses, or is not there", () => {
  assert.deepEqual([previewOf("- https://example.com/a-b\n- My sore knee again"), previewOf("## **Plan**\n\n1. Rest the knee daily"), previewOf("• Ice it • Walk a mile daily"), previewOf("https://example.com"), previewOf(undefined)], ["My sore knee again", "Rest the knee daily", "Walk a mile daily", "", ""]);
});
test("what a record says is quoted with where it is from", () => {
  const from = events.records.find((r) => r.nodes.includes("n1"))!, event = { ...of("v1").event!, evidence: [{ id: "x", record: from.id, rule: "note-heading", quote: "", said: "The knee is sprained", wrote: "" }] };
  assert.deepEqual(quotesOf(event, events.records, of("v1").records).map((q) => [q.record.id, q.words, q.from]), [["n1", "The knee is sprained", "Elm Clinic"]]);
});

const said = (n: RecordNode) => n.text === n.title ? "" : n.text;
test("an open visit quotes the note's own headings, and knows what is left to add", () => {
  const entry = of("v1"), visit = oneVisit(entry.visits), read = visitWords(visit, entry.records, { diagnosis: [{ words: "A sprain, I think", visitId: "v1", paper: null }] }, said);
  assert.deepEqual([read.complaint.names, read.complaint.quotes[0]!.items.map((q) => q.words)], [["Sore knee"], ["Knee hurts"]]);
  assert.deepEqual([read.treatment.quotes[0]!.items[0]!.words, read.treatment.empty, read.diagnosis.told[0]!.words, read.diagnosis.empty], ["Rest it", false, "A sprain, I think", false]);
  assert.equal(visitWords(visit, entry.records, {}, said).diagnosis.empty, true);
  assert.equal(visitWords(null, [], {}, said).diagnosis.empty, true);
});
test("lists in an open visit stop at six, and nothing is dropped from all of its records", () => {
  const many = Array.from({ length: 8 }, (_, i) => node("pill" + i, "treatment")), { treatment } = visitWords(null, many, {}, said);
  assert.deepEqual([treatment.listed.items.length, treatment.listed.more], [6, 2]);
  assert.deepEqual(recordGroups(many).map(({ title, lists }) => [title, lists[0]!.items.length]), [["Medications", 8]]);
});
test("a record without its words says why", () => {
  const file = (available: boolean, reason = "") => node("x", "document", { attachments: [{ title: "Note", contentType: "text/html", available, reason }] });
  assert.deepEqual(excerptOf(file(true), "note", undefined, 0, "Elm"), { opening: true });
  assert.equal(excerptOf(file(false, "HTTP 403"), "note", "", -1, "Elm").missing, "The written note didn’t come through. Elm blocked the file.");
  assert.deepEqual(excerptOf(file(true), "note", "", 0, "Elm"), { link: { index: 0, label: "Open the Original" } });
  const long = excerptOf(file(true), "note", "word ".repeat(200), 0, "Elm");
  assert.deepEqual([long.words!.length, long.link!.label], [600, "Read the Full Note"]);
});
