import assert from "node:assert/strict";
import { test } from "node:test";
import { droppedFiles, otherFile, sendScans, sorted, type Progress, type Review, type ScanServer } from "./bringing.ts";
import { matchPlace, placesOf, samePerson, samePlace, sameVisits } from "./matching.ts";
import { asking, beside, blank, carried, changed, dateInName, duplicates, filled, foundOn, leaving, missing, nextToCheck, notes, savedNote, sourceOf, submitLabel, type PageWords } from "./paperForm.ts";
import { readInTurn } from "./reading.ts";
import type { State } from "../../lib/types.ts";

const db = { sources: { cedar: { name: "Cedar Hollow Clinic", manual: true }, birch: { name: "Birch Health" } }, nodes: [
  { id: "v1", kind: "visit", title: "Maple Street Clinic", date: "2022-05-04", source: "journal", clinicians: ["Dr. Robin Vale"] },
  { id: "v2", kind: "visit", title: "Office Visit", department: "Cedar Hollow Clinic", date: "2022-11-03", source: "cedar", clinicians: ["Ines Calloway"] },
  { id: "v3", kind: "visit", title: "Office Visit", department: "Cedar Hollow Clinic", date: "2022-11-03", source: "cedar", clinicians: ["Ines Calloway"] }] } as unknown as State;
const page = (more: PageWords = {}): PageWords => ({ pages: 1, read: 1, ...more });
const flush = () => new Promise((done) => setTimeout(done));

test("a place is matched by name, inside a longer name or by its letters, and never by one shared word", () => {
  const places = [{ name: "Birch Health" }, { name: "MHMC" }];
  assert.equal(matchPlace("Birch Health 1 Main St Orthopedics", places), "Birch Health");
  assert.equal(matchPlace("Mercy-Hillcrest Medical Center", places), "MHMC");
  assert.equal(matchPlace("Health Partners", places), "");
  assert.ok(samePlace("Cedar Hollow", "Cedar Hollow Clinic"));
  assert.ok(!samePlace("", "Cedar Hollow Clinic"));
  assert.deepEqual(placesOf(db), [{ name: "Birch Health", detail: "Connected" }, { name: "Cedar Hollow Clinic", detail: "2 records" }, { name: "Maple Street Clinic", detail: "Your visits" }]);
});
test("a person is the same in any order and with any letters after the name, but a role is not a name", () => {
  assert.ok(samePerson("Vale, Robin PA-C", "Robin Vale, PA"));
  assert.ok(!samePerson("Physician", "Physician"));
  assert.ok(!samePerson(undefined, "Robin Vale"));
});
test("a portal's visit counts a day either side, and one typed in only its own day", () => {
  const found = (date: string, place = "", clinician = "") => sameVisits(db, { date, place, clinician }).map(({ visit, why }) => visit.id + ":" + why.join("+"));
  assert.deepEqual(found("2022-11-02", "Cedar Hollow Clinic", "Ines Calloway, PA-C"), ["v2:place+clinician", "v3:place+clinician"]);
  assert.deepEqual(found("2022-05-04", "", "Vale, Robin"), ["v1:clinician"]);
  assert.deepEqual(found("2022-05-05", "Maple Street Clinic"), []);
  assert.deepEqual(found("", "Maple Street Clinic"), []);
});
test("the same visit saved twice is one line, and the same file says when it came in", () => {
  const values = { ...blank("2022-11-03").values, title: "Cedar Hollow Clinic" };
  assert.equal(duplicates(db, values), "Same day and place: Office Visit at Cedar Hollow Clinic · Nov 3, 2022 · Ines Calloway, from Cedar Hollow Clinic (saved 2 times).");
  assert.equal(duplicates(db, values, { title: "Maple Street Clinic", date: "2022-05-04", importedAt: "2025-01-05T10:00:00Z" }), "Same file: imported Jan 5, 2025, as Maple Street Clinic on May 4, 2022.");
  assert.equal(duplicates(db, blank("2019-01-01").values), "");
});
test("the first answer on the page goes in its box, spelled the patient's way, and waits to be checked", () => {
  const answer = page({ where: [{ value: "Orthopedics Suite 4" }, { value: "CEDAR HOLLOW CLINIC Suite 2", unsure: true }, { value: "cedar hollow clinic" }], date: [{ value: "2022-11-03" }, { value: "2022-12-01" }], who: [] });
  const found = foundOn(answer, placesOf(db)), draft = filled(found, "p1");
  assert.deepEqual(found.title?.map(({ value }) => value), ["Cedar Hollow Clinic"], "a known place beats words that only look like one");
  assert.deepEqual(draft.marks, { title: "unsure", date: "check" });
  assert.deepEqual([draft.values.title, draft.values.date, draft.values.clinician, draft.values.problem], ["Cedar Hollow Clinic", "2022-11-03", "", "p1"]);
  assert.equal(asking("title", draft, found)?.unsure, "Hard to read");
  assert.equal(asking("date", draft, found)?.question, "The page has 2 dates. Which one?");
  assert.equal(asking("date", changed(draft, "date", "2022-12-01", "ok"), found), null, "choosing one is checking it");
  assert.equal(asking("clinician", draft, found), null);
  assert.equal(sourceOf(found.date, "2022-12-01")?.value, "2022-12-01");
  assert.equal(sourceOf(found.date, "typed over")?.value, "2022-11-03");
});
test("only a box the page filled in gets a mark", () => {
  const draft = changed(blank("2024-01-01"), "clinician", "Dr. Robin Vale");
  assert.deepEqual(draft.marks, {});
  assert.equal(draft.values.clinician, "Dr. Robin Vale");
  assert.ok(!("problem" in draft.values), "with no problems to choose from, none is sent");
});
test("a file that could not be read says why, and fills in nothing", () => {
  const failed = { problem: "failed", message: "It is over 100 MB.", date: [{ value: "2022-11-03" }] };
  assert.deepEqual(foundOn(failed, []), {});
  assert.equal(notes(failed, {}), "This file could not be read. It is over 100 MB. Type the details from the page.");
  assert.equal(notes({ problem: "failed", message: "This file could not be opened." }, {}, true), "This file could not be opened. You can still type in the details yourself.", "no page to type from, and said once");
  assert.equal(notes({ problem: "locked" }, {}, true), "This PDF is locked with a password, so it could not be opened. You can still type in the details yourself.");
  assert.match(notes({ problem: "locked" }, {}), /^This PDF is locked/);
  assert.equal(notes({ problem: "kept" }, {}), "This file is kept as it is. Add the details below.", "a kind the app has no reader for is not a failure");
  assert.equal(notes(page({ pages: 30, read: 20 }), {}), "Nothing on the page was labelled clearly enough to fill in. Type the details from the page. Only the first 20 of 30 pages were read.");
  assert.equal(notes(page(), { date: [{ value: "2022-11-03" }] }), "");
});
test("several records are checked one by one, then saved together", () => {
  const steps = [{}, {}, {}], ready = filled({ title: [{ value: "Birch Health" }], date: [{ value: "2022-11-03" }] });
  assert.equal(submitLabel([{}], 0), "Save Visit");
  // A paper from a sitting that already has a visit is said to have gone under it, not to have made a visit.
  assert.deepEqual([savedNote(1, 0), savedNote(0, 1), savedNote(2, 3)], ["Visit added, with its paper record.", "Record added to the visit you already had that day.", "2 visits added, with their paper records. 3 records added to visits you already had."]);
  assert.deepEqual([savedNote(1, 0, false), savedNote(3, 0, false)], ["Visit added, with its file.", "3 visits added, with their files."], "a kind kept as it is, is a file and no paper");
  assert.equal(submitLabel(steps, 0), "Continue");
  assert.equal(nextToCheck([{}, { done: true }, {}], 2), 0, "then from the start");
  assert.equal(submitLabel([{ done: true }, {}, { done: true }], 1), "Save All 3");
  assert.equal(nextToCheck([{ done: true }, { done: true }], 1), undefined);
  assert.deepEqual([beside(steps, 0, -1), beside([{}, { saved: true }, {}], 0, 1), beside(steps, 2, 1)], [undefined, 2, undefined], "a saved one is passed over");
  assert.equal(leaving([{ done: true }], 0, blank(""))[0]!.done, false);
  assert.equal(leaving([{ done: true }], 0, ready)[0]!.done, true);
  assert.deepEqual([missing(blank("2022-11-03")), missing(filled({ title: [{ value: "Birch Health" }] })), missing(ready)], ["title", "date", undefined]);
  assert.equal(missing(changed(ready, "title", "   ")), "title", "spaces are not a place");
});

test("pages are read a few at a time, and the one on screen never waits", async () => {
  const started: number[] = [], heard: number[] = [], finish: Record<number, () => void> = {};
  const reading = readInTurn<number>({ count: 5, together: 2, read: (i) => { started.push(i); return new Promise((done) => { finish[i] = () => done(i); }); }, heard: (i) => heard.push(i) });
  reading.show(0);
  assert.deepEqual(started, [0, 1]);
  reading.show(3);
  assert.deepEqual(started, [0, 1, 3], "the one on screen goes first");
  for (const i of [0, 1]) finish[i]!();
  await flush();
  assert.deepEqual(started, [0, 1, 3, 4], "then the ones after it");
  reading.close();
  finish[3]!();
  await flush();
  assert.deepEqual([started.length, heard], [4, [0, 1]], "closing stops the rest and hears nothing more");
});

const scan = (name: string) => new File([new Uint8Array(128), "DICM", "rest"], name);
test("scans are told by their first bytes, papers by their kind, and any other file is kept as it is", async () => {
  const { scans, papers } = await sorted([scan("IM0001"), new File(["PK\u0003\u0004"], "disc.zip"), new File(["x"], "Letter.PDF"), new File(["x"], "photo", { type: "image/jpeg" }), new File(["solid jaw"], "jaw.stl", { type: "model/stl" }),
    new File(["MZ\u0090"], "viewer.exe"), new File([], "empty.stl")]);
  assert.deepEqual([scans.map(({ name }) => name), papers.map(({ name, type }) => [name, type])], [["IM0001", "disc.zip"], [["Letter.PDF", "application/pdf"], ["photo", "image/jpeg"], ["jaw.stl", otherFile]]], "a program and an empty file are no record");
  assert.deepEqual(await sorted([new File(["MZ\u0090"], "viewer.exe"), new File(["MZ\u0090"], "setup.exe"), new File([], "empty.stl")]), { scans: [], papers: [], programs: 2, empty: 1 }, "and how many of each were left out is counted, to say why");
  const bare = await sorted([new File(["%PDF-1.7 rest"], "letter"), new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "page.pdf", { type: "application/pdf" }), new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "page"), new File(["x"], "broken.pdf")]);
  assert.deepEqual(bare.papers.map(({ name, type }) => [name, type]), [["letter", "application/pdf"], ["page.pdf", "image/png"], ["page", "image/jpeg"], ["broken.pdf", "application/pdf"]], "the bytes decide, with or without a type");
});
test("a whole day in a file's name fills in When, and nothing less does", () => {
  const now = "2026-12-22", day = (name: string) => dateInName(name, now);
  assert.deepEqual(["2025.03.04 - scan (upper jaw).stl", "scan 2025-03-04.stl", "scan_20250304.stl", "jaw 3-4-2025.stl", "03.04.2025 jaw.stl"].map(day), Array(5).fill("2025-03-04"));
  assert.deepEqual(["2025.03 scan.stl", "scan.stl", "2025.02.30 scan.stl", "2027.01.01 scan.stl", "2021.12.17 - 2025.12.23 notes.pdf", "IMG_12025030499.stl", "25.03.2025 scan.stl"].map(day), Array(7).fill(""),
    "a month alone, a day that never was, one still to come, two days, a long number and a day written the other way round");
  assert.equal(day("2025.03.04 scan, exported 2025-03-04.stl"), "2025-03-04", "the same day twice is one day");
  // A file that cannot be read still gets its day from its name. A page's own date comes before the name's.
  assert.deepEqual(foundOn({ problem: "kept" }, [], "2025.03.04 scan.stl", now), { date: [{ value: "2025-03-04" }] });
  assert.deepEqual(foundOn({ problem: "kept" }, [], "scan.stl", now), {});
  assert.deepEqual(foundOn({ date: [{ value: "2025-03-01" }] }, [], "2025.03.04 note.pdf", now).date, [{ value: "2025-03-01" }]);
  assert.deepEqual(foundOn({ who: [{ value: "Ann Lee, MD" }] }, [], "2025.03.04 note.pdf", now).date, [{ value: "2025-03-04" }], "a page with no date of its own");
  assert.equal(filled(foundOn({ problem: "kept" }, [], "2025.03.04 scan.stl", now)).marks.date, "check", "and it waits to be checked, like a date read from a page");
});
test("a file that cannot be read starts from the visit before it", () => {
  const first = blank("2025-03-04", "knee");
  Object.assign(first.values, { title: "Harbor Dental", mode: "In person", clinician: "Ann Lee, DDS", specialty: "Dentistry", complaint: "A chipped tooth" });
  const next = carried(first, filled({ date: [{ value: "2025-03-04" }] }, ""));
  assert.deepEqual([next.values.title, next.values.date, next.values.mode, next.values.clinician, next.values.specialty, next.values.problem, next.values.complaint, next.marks],
    ["Harbor Dental", "2025-03-04", "In person", "Ann Lee, DDS", "Dentistry", "knee", "", { date: "check" }], "the place, day and people come along, and what was said at the visit does not");
  assert.equal(carried(first, blank("")).values.date, "2025-03-04", "a name with no day takes the day too");
  const other = filled({ date: [{ value: "2025-06-01" }] });
  assert.equal(carried(first, other), other, "a file from another day is another visit, and starts empty");
});
test("a folder's own files are kept, but a disc gives only its scans and papers", async () => {
  const stl = () => new File(["solid jaw"], "jaw.stl"), letter = () => new File(["%PDF-1.7"], "letter.pdf"), names = async (files: File[], inside: File[]) => (await sorted(files, new Set(inside))).papers.map(({ name }) => name);
  const plain = [stl(), letter(), new File(["x"], ".DS_Store"), new File(["x"], "Thumbs.db"), new File(["PK\u0003\u0004"], "notes.docx")];
  assert.deepEqual(await names(plain, plain), ["jaw.stl", "letter.pdf"], "a folder of the patient's files, without what the computer left in it");
  const disc = [stl(), letter(), scan("IM0001"), new File(["x"], "DICOMDIR")];
  assert.deepEqual(await names(disc, disc), ["letter.pdf"], "beside scans, the rest is the disc's own");
  const viewer = [stl(), letter(), new File(["MZ\u0090"], "viewer.exe")];
  assert.deepEqual(await names(viewer, viewer), ["letter.pdf"], "beside a program too");
  const chosen = stl();
  assert.deepEqual(await names([chosen, ...disc], disc), ["jaw.stl", "letter.pdf"], "a file dropped by itself beside a disc is still kept");
});
test("a dropped folder is read at every level, however many at a time the browser gives", async () => {
  const file = (name: string) => ({ isFile: true, file: (done: (f: File) => void) => done(new File(["x"], name)) });
  const folder = (...batches: unknown[][]) => ({ isFile: false, createReader: () => ({ readEntries: (done: (b: unknown[]) => void) => done(batches.shift() ?? []) }) });
  const items = [{ kind: "string" }, { kind: "file", webkitGetAsEntry: () => folder([file("a")], [file("b"), folder([file("c")])]) }, { kind: "file", webkitGetAsEntry: () => null, getAsFile: () => new File(["x"], "d") }];
  const { files, inside } = await droppedFiles(items as unknown as DataTransferItemList);
  assert.deepEqual([files.map(({ name }) => name).sort(), [...inside].map(({ name }) => name).sort()], [["a", "b", "c", "d"], ["a", "b", "c"]], "which ones were in the folder is remembered");
});
function pretend(change: Partial<ScanServer> = {}) {
  const canceled: string[] = [], told: Progress[] = [], review = { studies: [{}], unreadable: 0 } as unknown as Review;
  return { canceled, told, review, server: { start: async () => ({ id: "run" }), send: async () => ({}), review: async () => review, cancel: (id: string) => void canceled.push(id), ...change } };
}
test("scans are counted as they go, and handed over without being canceled", async () => {
  const { server, told, canceled, review } = pretend(), run = sendScans([scan("a"), scan("b")], (now) => told.push(now), server);
  assert.deepEqual(await run.done, { id: "run", review });
  run.stop();
  assert.deepEqual([told, canceled], [[{ value: 0.5, words: "1 of 2 files read" }, { value: 1, words: "2 of 2 files read" }], []]);
});
test("stopping part way sends no more and clears what was sent, even before it has a number", async () => {
  let sent = 0;
  const { server, canceled } = pretend({ send: async () => { sent++; await flush(); } }), run = sendScans(Array.from({ length: 9 }, (_, i) => scan("s" + i)), () => {}, server);
  await Promise.resolve(); await Promise.resolve();
  run.stop();
  assert.equal(await run.done, null);
  assert.ok(sent <= 4);
  assert.deepEqual(canceled, ["run"]);
  const early = pretend(), soon = sendScans([scan("a")], () => {}, early.server);
  soon.stop();
  assert.equal(await soon.done, null);
  assert.deepEqual(early.canceled, ["run"]);
});
test("a file that is refused ends the import with the reason, and so does finding no scans", async () => {
  const refused = pretend({ send: async () => { throw Error("This ZIP is damaged."); } });
  await assert.rejects(sendScans([scan("a")], () => {}, refused.server).done, /This ZIP is damaged/);
  const empty = pretend({ review: async () => ({ studies: [], unreadable: 3 }) });
  await assert.rejects(sendScans([scan("a")], () => {}, empty.server).done, /No scans could be read/);
  assert.deepEqual([refused.canceled, empty.canceled], [["run"], ["run"]]);
});
