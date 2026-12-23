import assert from "node:assert/strict";
import { test } from "node:test";
import { fitPages, fitParts, leftOut } from "./fit.ts";
import { ageOn, personOf, startWords } from "./own.ts";
import { linksFor, partsIn, shareWay, without, withWords } from "./share.ts";
import { conclusionOf, sheetOf, type Part, type Row } from "./sheet.ts";
import type { Events, HealthEvent, RecordNode, State } from "../../lib/types.ts";

// Made-up patients only.
type Given = Partial<HealthEvent> & { id: string; kind: HealthEvent["kind"]; said?: string; rule?: string; type?: string; on?: string[]; maybe?: string[] };
function built(problems: string[], given: Given[], found: string[] = []): Events {
  const events = given.map(({ said = "", rule = "note-heading", type: _type, on: _on, maybe: _maybe, ...e }): HealthEvent => ({ title: "", start: "2026-01-05", end: "2026-01-05", precision: "day", shown: "Jan 5, 2026", dated: "happened", people: [], places: ["North Clinic"], records: ["r-" + e.id], evidence: [{ id: "x-" + e.id, record: "r-" + e.id, rule, quote: said, said, wrote: "" }], ...e }));
  const charts = Object.fromEntries(problems.map((id) => [id, { events: given.filter((e) => (e.on ?? [problems[0]]).includes(id)).map((e) => e.id), suggested: given.filter((e) => e.maybe?.includes(id)).map((e) => e.id), asks: [], left: [] }]));
  return { events, records: given.map((e) => ({ id: "r-" + e.id, nodes: ["n-" + e.id], source: "north", place: "North Clinic", arrived: "portal", type: e.type ?? "Encounter", title: "Record", date: "2026-01-05" })), problems: problems.map((title) => ({ id: title, title, ...(found.includes(title) ? { found: true } : {}) })), links: [], asks: [], left: [], charts };
}
const rowsOf = (all: Events, id: string, part: string): Row[] => sheetOf(all, id).parts.find((one) => one.id === part)?.rows ?? [];

test("a part with nothing in it is left out, and a name alone still makes a sheet", () => {
  assert.deepEqual(sheetOf(built(["Knee Pain"], []), "Knee Pain"), { title: "Knee Pain", doubt: "", parts: [] });
  assert.deepEqual(sheetOf(built(["Knee Pain"], [{ id: "a", kind: "visit", people: ["Ana Ruiz, MD"] }]), "Knee Pain").parts.map((part) => part.title), ["Visits"]);
});
test("the wording tells a prescription, the patient's account and a clinic's own entry apart", () => {
  const all = built(["Knee Pain"], [{ id: "rx", kind: "treatment", title: "Naproxen 500 mg", rule: "prescription", type: "MedicationRequest", people: ["Ana Ruiz"], helped: "little" }, { id: "dx", kind: "explanation", title: "Patellar tendinitis", rule: "diagnosis", type: "Condition" },
    { id: "v", kind: "visit", people: ["Sam Lee, PT"] }, { id: "mine", kind: "explanation", title: "Weak Hips", rule: "my-history", places: ["My Notes"], from: ["v"] }, { id: "hurt", kind: "injury", title: "Fall on Ice", rule: "my-history", places: ["My Notes"], said: "Fell on the ice and twisted my knee." }]);
  const by = Object.fromEntries(sheetOf(all, "Knee Pain").parts.flatMap((part) => part.rows).map((row) => [row.id, row.by.replace(/\u00a0/g, " ")]));
  assert.deepEqual(by, { rx: "Prescribed by Dr. Ana Ruiz, North Clinic", dx: "Diagnosis listed at North Clinic", v: "Sam Lee, PT, North Clinic", mine: "Sam Lee, PT, from My Notes", hurt: "My Notes" });
  assert.equal(rowsOf(all, "Knee Pain", "tried")[0]!.went, "Helped a little.");
});
test("whether the patient would go back, and anything only suggested, never reaches the sheet", () => {
  const all = built(["Knee Pain"], [{ id: "a", kind: "visit", people: ["Ana Ruiz, MD"], back: "no" }, { id: "b", kind: "treatment", title: "Maybe Medicine", on: [], maybe: ["Knee Pain"] }]), said = JSON.stringify(sheetOf(all, "Knee Pain"));
  assert.doesNotMatch(said, /back|Maybe Medicine/i);
  assert.equal(said, JSON.stringify(sheetOf(structuredClone(all), "Knee Pain")), "the same records give the same report");
});
test("a record about several problems gives each report only what is about it", () => {
  const all = built(["Knee Pain", "Thumb Fracture", "Anxiety"], [{ id: "a", kind: "visit", people: ["Ana Ruiz, MD"], on: ["Knee Pain", "Thumb Fracture"], said: "Knee pain is better with the brace. The thumb stays in its splint. Continue at night. Anxiety is worse at work." },
    { id: "b", kind: "visit", people: ["Jo Park, MD"], said: "Started sertraline for anxiety. Also discussed birth control." }, { id: "c", kind: "treatment", title: "Exercises", said: "Her shoulder was sore after. The knee bends further now." }], ["Anxiety"]);
  assert.deepEqual(rowsOf(all, "Knee Pain", "visits").map((row) => row.words), ["“Knee pain is better with the brace.”", ""]);
  assert.equal(rowsOf(all, "Thumb Fracture", "visits")[0]!.words, "“The thumb stays in its splint.”");
  assert.equal(rowsOf(all, "Knee Pain", "tried")[0]!.words, "“The knee bends further now.”");
});
test("the sheet is headed with the patient's own name, or the one their records have", () => {
  const db = { patient: "Rosa Vale", birthDate: "1990-02-03", onRecord: { name: "R. Vale", birthDate: "1990-02-03" } } as unknown as State;
  assert.deepEqual(personOf(db), { name: "Rosa Vale", born: "1990-02-03" });
  assert.deepEqual([personOf({ ...db, patient: "My workspace" }).name, personOf({ ...db, patient: "My workspace", onRecord: {} }).name], ["R. Vale", ""]);
  assert.deepEqual([ageOn("1990-12-20", "2026-12-20"), ageOn("1990-12-21", "2026-12-20"), ageOn("", "2026-12-20")], ["36", "35", ""]);
});
test("a quote ends at a sentence, says where words were left out, and is said once", () => {
  const said = "The knee was swollen. " + "It would not bend that week. ".repeat(20), all = built(["Knee Pain"], [{ id: "a", kind: "injury", title: "Fall", said }, { id: "b", kind: "injury", title: "Fall", said, start: "2025-01-05" }, { id: "c", kind: "treatment", title: "Physical Therapy", rule: "my-history", said: "Saw a therapist for the knee. " + "We did many slow squats and bridges every week. ".repeat(6) + "Stopped when I moved away." }]);
  const long = "Counseled that the knee is most likely torn and that a picture would settle it. Rest until then.";
  assert.deepEqual(rowsOf(built(["Knee Pain"], [{ id: "a", kind: "treatment", title: long.slice(0, 60) + "…", said: long }]), "Knee Pain", "tried").map((row) => [row.name, row.words]), [["", "“" + long + "”"]]);
  const [first, second] = rowsOf(all, "Knee Pain", "happened");
  assert.ok(first!.words.length < 230 && first!.words.endsWith("week.”"));
  assert.equal(second!.words, "");
  assert.match(rowsOf(all, "Knee Pain", "tried")[0]!.words, /Stopped when I moved away\.”$/);
});
test("words written down twice are said once, on the injury they tell of, and the visit keeps the rest", () => {
  const fall = "Slipped on the back step and the knee hit the stone edge.", all = built(["Knee Pain"], [{ id: "hurt", kind: "injury", title: "Fall", rule: "my-words", said: fall, start: "2026-02-03" },
    { id: "v", kind: "visit", title: "Knee check", people: ["Ana Ruiz, MD"], rule: "my-appointment", said: "2/3/26 " + fall + "\nThe knee still clicks on stairs.", start: "2026-03-04" }, { id: "w", kind: "visit", title: "Knee check", people: ["Jo Park, MD"], rule: "my-appointment", said: "02/03/2026 " + fall, start: "2026-03-05" }]);
  assert.equal(rowsOf(all, "Knee Pain", "happened")[0]!.words, "“" + fall + "”");
  assert.deepEqual(rowsOf(all, "Knee Pain", "visits").map((row) => row.words), ["", "“The knee still clicks on stairs.”"]);
  const clear = built(["Knee Pain"], [{ id: "a", kind: "scan", title: "MRI Left Knee", rule: "scan-report", said: "No findings." }, { id: "b", kind: "scan", title: "X-Ray Left Knee", rule: "scan-report", said: "No findings." }]);
  assert.deepEqual(rowsOf(clear, "Knee Pain", "results").map((row) => row.words), ["“No findings.”", "“No findings.”"], "two scans can both find nothing");
  const one = "Uptake along the outer edge of the left knee is likely why it hurts.", both = built(["Knee Pain"], [{ id: "a", kind: "scan", title: "PET Scan", rule: "scan-report", said: one }, { id: "b", kind: "scan", title: "MRI Left Knee", rule: "scan-report", said: one }, { id: "c", kind: "scan", title: "X-Ray Pelvis", rule: "scan" }]);
  assert.deepEqual(rowsOf(both, "Knee Pain", "results").map((row) => [row.name, row.words, row.count]), [["PET Scan and Left Knee MRI", "“" + one + "”", 2], ["Pelvis X-Ray", "", 1]]);
});
test("rows that are only a name become one, with their dates", () => {
  const visit = (i: number) => ({ id: "v" + i, kind: "visit" as const, title: "Office Visit", people: ["Ana Ruiz, MD"], start: "202" + i + "-03-04", shown: "Mar 4, 202" + i }), plain = (text: string) => text.replace(/\u00a0/g, " ");
  const rows = rowsOf(built(["Knee Pain"], [0, 1, 2, 3, 4, 5, 6].map(visit)), "Knee Pain", "visits");
  assert.deepEqual(rows.map((row) => [plain(row.when), plain(row.words), row.count, row.records.length]), [["Mar 4, 2026", "Also Mar 4, 2025, Mar 4, 2024, Mar 4, 2023 and 3 more since Mar 4, 2020.", 7, 7]]);
  const therapy = (id: string, shown: string, more = {}) => ({ id, kind: "treatment" as const, title: "Physical Therapy", shown, start: "20" + shown.slice(-2) + "-06-01", ...more });
  const tried = rowsOf(built(["Knee Pain"], [therapy("a", "Summer 2024"), therapy("b", "Summer 2023"), therapy("c", "May 1, 2022", { title: "Therapy", people: ["Sam Lee, PT"], said: "The knee is stronger." }), therapy("d", "May 9, 2021", { title: "Therapy", people: ["Sam Lee, PT"] }), therapy("e", "May 1, 2022", { title: "Therapy" })]), "Knee Pain", "tried");
  assert.deepEqual(tried.map((row) => [row.name, plain(row.words), row.count]), [["Therapy", "“The knee is stronger.” Also May 9, 2021.", 3], ["Also", "Physical Therapy, Summer 2024 and Summer 2023.", 2]]);
  assert.deepEqual(rowsOf(built(["Knee Pain"], [{ id: "n", kind: "note", title: "Exercise List", rule: "my-note" }, { id: "i", kind: "injury", title: "Car Accident" }]), "Knee Pain", "happened").map((row) => row.name), ["Car Accident"], "an injury stays without words, a title of a note does not");
});
test("what a clinician advised stays with its visit, and a guess says it is one", () => {
  const all = built(["Thumb Problem"], [{ id: "v", kind: "visit", title: "Thumb pain", rule: "visit", people: ["Ana Ruiz, MD"], said: "Left thumb instability at the joint. " + "The thumb was stable in extension on the other side. ".repeat(4) + "I recommend an MRI." }], ["Thumb Problem"]);
  assert.match(rowsOf(all, "Thumb Problem", "visits")[0]!.words, /^“Left thumb instability at the joint\..*I recommend an MRI\.”$/);
  assert.equal(sheetOf(all, "Thumb Problem").doubt, "");
  all.problems[0]!.by = "Jeff";
  const { doubt } = sheetOf(all, "Thumb Problem");
  assert.match(doubt, /^Not a confirmed diagnosis\./);
  assert.doesNotMatch(doubt, /Jeff/);
});
test("a scan's conclusion is read from its report, without the signature or the next heading", () => {
  assert.equal(conclusionOf("FINDINGS:\nLong words.\n\nIMPRESSION:\n1. Small tear\n2. No fracture.\nElectronically signed by Jo Park\n\nTECHNIQUE: long"), "Small tear. No fracture.");
  assert.equal(conclusionOf("No findings."), "No findings.");
  assert.equal(conclusionOf("Findings: " + "long words ".repeat(60)), "");
});

const part = (id: Part["id"], count: number, need: Row["need"] = 1, at = 0): Part => ({ id, title: id, one: "visit", many: "visits", rows: Array.from({ length: count }, (_, i) => ({ id: id + (at + i), start: 2040 - i + "-01-01", when: "", name: "", words: "", by: "", went: "", records: [], count: 1, rank: i, need })) });
const tall = (parts: Part[]) => ({ top: 80, questions: 20, next: 20, more: 20, heads: Object.fromEntries(parts.map(({ id }) => [id, 30])), rows: Object.fromEntries(parts.flatMap(({ rows }) => rows.map((row) => [row.id, 20]))) });
test("what is kept always fits the page, and a long list leaves room for the others", () => {
  const parts = [part("results", 3), part("visits", 80)], t = tall(parts), { kept, whole } = fitParts(parts, t, 500), height = 100 + 60 + 20 * (kept.results!.length + kept.visits!.length) + 20;
  assert.equal(whole, false);
  assert.equal(kept.results!.length, 3);
  assert.ok(height <= 500 && height > 460, String(height));
  assert.equal(fitParts([part("results", 3)], t, 500).whole, true, "nothing to choose when everything fits");
  assert.equal(fitParts(parts, { ...t, top: 600 }, 500).over, true);
  assert.equal(leftOut(parts[1]!, parts[1]!.rows.slice(0, 74)), "and 6 earlier visits");
  assert.equal(leftOut(parts[1]!, parts[1]!.rows.slice(1)), "and 1 more visit");
  assert.equal(leftOut(parts[1]!, parts[1]!.rows), "");
});
test("no injury is ever left out, and the patient's own notes go before anything else does", () => {
  const happened = { ...part("happened", 9, 0), rows: [...part("happened", 9, 0).rows, ...part("happened", 5, 2, 9).rows] }, parts = [happened, part("visits", 12)], t = tall(parts);
  for (const room of [420, 500, 560, 700]) {
    const { kept, whole } = fitParts(parts, t, room), notes = kept.happened!.filter((id) => +id.slice(8) > 8).length;
    assert.equal(kept.happened!.length - notes, 9, "every injury, with " + room);
    assert.ok(!notes || kept.visits!.length === 12, "a note is there only when every visit is");
    assert.equal(whole, room === 700);
  }
  assert.ok(fitParts(parts, t, 660).kept.happened!.length > 9, "with room to spare, notes come back");
});
test("a second page goes on where the first stopped, and repeats nothing", () => {
  const parts = [part("happened", 6, 0), part("results", 8), part("visits", 14)], t = tall(parts), { first, second } = fitPages(parts, t, 500), on = (page: Record<string, string[]>) => parts.flatMap(({ id }) => page[id] ?? []);
  assert.deepEqual([...on(first), ...on(second)], parts.flatMap(({ rows }) => rows.map((row) => row.id)), "everything, once, in order");
  const high = (page: Record<string, string[]>, top: number) => Object.values(page).reduce((sum, ids) => sum + 30 + ids.length * 20, top);
  assert.ok(high(first, 80) <= 500 && high(second, 20) + 20 <= 500);
  // So many that two pages cannot hold them: they are full, and still two.
  const many = [part("happened", 6, 0), part("visits", 80)], full = fitPages(many, tall(many), 500);
  assert.equal(on(full.first).filter((id) => id.startsWith("happened")).length + (full.second.happened?.length ?? 0), 6);
  const size = high(full.second, 20) + 20 + 20;
  assert.ok(size <= 500 && size > 420, String(size));
  assert.deepEqual([full.over, fitPages(many, { ...tall(many), top: 700 }, 500).over], [false, true]);
});

const node = (more: Partial<RecordNode>) => ({ id: "p", kind: "problem", title: "Knee Pain", text: "Knee Pain", author: "Rosa Vale", source: "journal", ...more }) as RecordNode;
test("a report starts from what the patient already wrote, and keeps what they clear", () => {
  const blank = { doctor: "", why: "", short: "", questions: "" };
  assert.deepEqual(startWords({ nodes: [node({})], briefs: {} }, "p"), blank);
  assert.equal(startWords({ nodes: [node({ text: "It hurts on stairs." })], briefs: {} }, "p").short, "It hurts on stairs.");
  assert.equal(startWords({ nodes: [node({ text: "It hurts on stairs." })], briefs: {}, reportWords: { p: { short: "" } } }, "p").short, "");
  const brief = ["To find the cause", "", "", "Is it the tendon?"].map((text) => ({ text, refs: [] }));
  assert.deepEqual(startWords({ nodes: [node({})], briefs: { p: brief } }, "p"), { ...blank, why: "To find the cause", questions: "Is it the tendon?" });
});
test("a link carries the sheet and nothing the patient took out, and lists itself with its problem or apart", () => {
  const report = withWords({ title: "Knee Pain", name: "Rosa Vale", prepared: "Dec 20, 2026", doubt: "", parts: [{ title: "Visits", rows: [{ when: "", name: "Dr. Ana Ruiz", by: "" }], more: "" }, { title: "Visits", rows: [{ when: "", name: "Dr. Jo Park", by: "" }], more: "", next: true }] }, { doctor: "", why: "It hurts", short: " ", questions: "One?\n\nTwo?" });
  assert.deepEqual(partsIn(report), ["Why I’m Here", "Visits", "My Questions"]);
  assert.deepEqual(partsIn(without(report, new Set(["Visits", "My Questions"]))), ["Why I’m Here"]);
  const link = (id: string, title: string, more = {}) => ({ id, title, created: "2026-12-01", expires: "2027-01-01", revoked: false, ...more }), now = Date.parse("2026-12-20");
  const { own, gone } = linksFor({ shares: [link("a", "knee pain"), link("b", "Old Name", { problem: "p" }), link("c", "Sore Wrist"), link("d", "Headaches"), link("e", "Knee Pain", { revoked: true }), link("f", "Knee Pain", { expires: "2026-12-19" })] }, [{ id: "p", title: "Knee Pain" }, { id: "h", title: "Headaches" }], "p", now);
  assert.deepEqual([own.map(({ id }) => id), gone.map(({ id }) => id)], [["a", "b"], ["c"]]);
});
test("Share is there only when a link can reach someone, and links already made can always be taken back", () => {
  const link = { id: "a", title: "Knee Pain", created: "2026-12-01", expires: "2027-01-01", revoked: false }, none = { own: [], gone: [] };
  assert.deepEqual([shareWay(true, none), shareWay(true, { own: [link], gone: [] }), shareWay(true, { own: [], gone: [link] }), shareWay(false, none), shareWay(undefined, none)], ["", "links", "links", "share", "share"]);
});
