// The events worked out from records and the patient's answers: what joins what, how exact each date is, and what is asked.
import test from "node:test";
import assert from "node:assert/strict";
import * as schema from "./schema.mjs";

const chartDay = "2026-12-01", chartOfTwo = () => {
  const me = "Jo Park", sources = { own: { name: "North Clinic", manual: true }, other: { name: "Lake Hospital", manual: true } };
  const paper = (id, source, text) => ({ id, kind: "scan", source, author: "", title: id, date: "2026-01-01", text: "x", fileKey: "f".repeat(20) + id, fullText: { text } });
  const tie = (from, to) => ({ id: from + to, from, to, label: "documented in", evidence: to });
  const nodes = [
    { id: "head", kind: "problem", title: "Concussion", text: "", date: "2022-01-01", source: "journal", author: me },
    { id: "knee", kind: "problem", title: "Right Knee", text: "", date: "2022-01-01", source: "journal", author: me },
    paper("first", "own", "Ada Moss, MD at 3/4/2022 9:15 AM\nDate of Injury: 2/10/2022\nThe patient had a concussion on 2/10/2022 due to a bike crash."),
    paper("second", "other", "Head Injuries\nFebruary 2022:\nShe was struck by a car door in a bike crash. She rested."),
    paper("third", "own", "Head Injuries\nMarch 2022:\nShe fell on ice. She rested."),
    paper("odd", "other", "Concussion Spring 2091; Skating; unknown recovery"),
    paper("scan", "own", "Exam: MRI KNEE WO CONTRAST 73721\nExam Start: 5/6/2022\nImpression\nNormal.\nElectronically signed by: Dr. Lee Hart, North Clinic"),
    paper("printed", "own", "X-RAY KNEE 2 VIEWS. Standing.\nFindings: Normal.\n1 of 1    6/7/2022, 6:26 PM"),
    paper("course", "other", "Date Seen: 5/10/2022\nIvy Cole, DPT License 1\nDate Seen: 5/17/2022\nIvy Cole, DPT License 1"),
    paper("handout", "other", "Straight leg raise, three sets of ten."),
    { id: "mine", kind: "note", source: "journal", author: me, title: "Knee history", date: "2026-01-01", text: "Initial Injury (2022)\n\nI was playing tennis. I hurt my right knee badly.\n\n1. Spring 2022: Saw a knee doctor. Dx: bruised bone (mild). Didn't see a PT.\n2. **June 2022:** Rolled my left ankle.\n3. Summer 2023-Pres: Seeing Dr. Ana Ruiz, a physio, online." },
  ];
  const edges = [["head", "first"], ["head", "second"], ["head", "third"], ["head", "odd"], ["knee", "scan"], ["knee", "printed"], ["knee", "course"], ["knee", "handout"], ["knee", "mine"]].map(([a, b]) => tie(a, b));
  return { patient: me, sources, nodes, edges };
};
const chart = (db, id) => schema.chartOf(schema.build(db, db, { today: chartDay }), id), lines = (events) => events.map((e) => [e.kind, e.shown, e.title].join("|"));

test("advice at a visit is not something the patient tried", () => {
  assert.equal(schema.doneIn("I recommend an MRI for further evaluation. She will return for follow up after MRI."), "");
  assert.equal(schema.doneIn("• Counseled about rest. • Cortisone injection in the left shoulder. • Return in 6 weeks."), "Cortisone injection in the left shoulder.");
  assert.deepEqual([schema.doneIn("Physical therapy twice a week"), schema.doneIn(undefined)], ["Physical therapy twice a week", ""]);
  // What names no treatment is no treatment, and neither is one that was put off.
  assert.equal(schema.doneIn("Deferred additional imaging as it is unlikely to change management. Reviewed the X-rays together. Deferred the injection for now."), "");
  // What is not needed, and what is still to come, was not done.
  assert.equal(schema.doneIn("Ligament repair or reconstruction not indicated due to stable joint. Patient will continue to follow with her primary care provider. Continue home exercises."), "");
  assert.equal(schema.doneIn("Splint applied. Should ice twice a day. Strengthen the muscles around the thumb. Use tape for support. Braces may be cumbersome. Started on naproxen."), "Splint applied. Started on naproxen.");
});

test("a record can be linked to a visit only a paper tells of", () => {
  const paper = (id, text) => ({ id, kind: "note", source: "own", title: id, date: "2024-06-01", text, attachments: [{ id: "a" + id }] });
  const db = { patient: "Pat Lee", sources: { own: { name: "North Clinic" } }, edges: [], nodes: [paper("plan", "Care plan\nAna Ruiz, PT    Date: 5/10/2024"), { id: "shot", kind: "imaging", source: "own", title: "Knee X-ray", date: "2024-05-11" }] };
  const built = (more) => schema.build({ ...db, ...more }, { ...db, ...more }, { today: chartDay }), on = (b) => b.events.find((e) => e.people.some((name) => /Ruiz/.test(name)));
  const before = on(built()), scan = built().records.find((r) => r.nodes.includes("shot")).id;
  assert.deepEqual([before.visits, before.records.includes(scan)], [[], false]);
  const after = on(built({ visitPlacements: { shot: { visitId: "event:" + before.evidence[0].id, source: "", display: "" } } }));
  assert.deepEqual([after.id, after.start, after.records.includes(scan)], [before.id, before.start, true]);
  assert.deepEqual(on(built({ visitPlacements: { shot: { visitId: "event:gone", source: "", display: "" } } })).records, before.records, "a visit that is no longer there takes nothing");
});

test("of two copies of one visit, the one that tells more is kept", () => {
  const visit = (id) => ({ id, kind: "visit", source: "journal", title: "North Clinic", date: "2024-09-30", clinicians: ["Sam Lee, PA"], raw: {} });
  const db = { patient: "Pat Lee", sources: {}, edges: [], nodes: [visit("a"), visit("b")], visitStories: { a: { diagnosis: "Wrist strain" }, b: { diagnosis: "Wrist strain", treatment: "I recommend an MRI." } } };
  const [e, ...rest] = schema.build(db, db, { today: chartDay }).events.filter((x) => x.kind === "visit");
  assert.equal(rest.length, 0);
  assert.deepEqual(e.visits, ["a", "b"]);
  assert.ok(e.evidence.some(({ said }) => /Wrist strain\. I recommend an MRI\./.test(said)));
});

test("a visit counts whatever it was saved from, and the sample's events hold every one of its visits", async () => {
  const { seed } = await import("../records/model.mjs"), db = seed(false), built = schema.build(db, db, { today: "2027-01-01" });
  const visits = db.nodes.filter((n) => n.kind === "visit").map((n) => n.date.slice(0, 10)), told = new Set(built.events.filter((e) => ["visit", "treatment"].includes(e.kind)).map((e) => e.start));
  assert.ok(visits.length > 1);
  assert.deepEqual(visits.filter((day) => !told.has(day)), []);
});

test("events come from the words of the records, with how exact each date is", () => {
  const db = chartOfTwo(), head = chart(db, "head"), knee = chart(db, "knee");
  assert.deepEqual(lines(head.events), ["injury|Feb 10, 2022|Bike Crash", "injury|March 2022|Injury", "visit|Mar 4, 2022|", "injury||Skating"]);
  assert.equal(head.events[0].evidence.length, 3, "two papers, one injury: the vague date holds only one exact one");
  assert.deepEqual(head.events.find((e) => e.kind === "visit").people, ["Ada Moss, MD"]);
  const said = lines(knee.events);
  for (const line of ["injury|2022|Knee Injury", "visit|Spring 2022|Knee Doctor", "explanation|Spring 2022|Bruised Bone", "scan|May 6, 2022|MRI Knee Without Contrast", "treatment|May 10, 2022 to May 17, 2022|Physical Therapy", "scan|Jun 7, 2022|X-Ray Knee 2 Views", "treatment|Summer 2023|Physical Therapy"]) assert.ok(said.includes(line), line + " in " + said.join("; "));
  assert.equal(said.length, 7, said.join("; "));
  assert.deepEqual(knee.events.find((e) => e.start === "2023-06-01").people, ["Dr. Ana Ruiz"]);
  assert.equal(knee.events.find((e) => e.title.startsWith("X-Ray")).dated, "written", "the day it was printed is not the day of the scan");
  assert.deepEqual(lines(knee.suggested), ["injury|June 2022|Ankle Injury"], "an injury somewhere else waits for the patient");
  assert.ok(!head.events.some((e) => e.evidence.some(({ record }) => record === "mine")), "a year that holds another problem's injury joins nothing");
});

test("a therapy diary with no name on it joins that day's therapist only when there is one", () => {
  const paper = (id, text) => ({ id, kind: "scan", source: "own", title: id, date: "2024-05-01", author: "North Clinic", fullText: { text } }), diary = paper("diary", "Balance work\nTreatment Diary for 5/10/2024:\nWalking, ten minutes");
  const signed = (id, name) => paper(id, `Care plan\n${name}, PT    Date: 5/10/2024`), therapy = (...nodes) => { const db = { patient: "Pat Lee", sources: { own: { name: "North Clinic" } }, nodes, edges: [] }; return schema.build(db, db, { today: chartDay }).events.filter((e) => e.kind === "treatment"); };
  assert.deepEqual(therapy(diary, signed("a", "Ivy Cole")).map((e) => [e.shown, e.people.join(), e.records.length]), [["May 10, 2024", "Ivy Cole, PT", 2]]);
  assert.deepEqual(therapy(diary, signed("a", "Ivy Cole"), signed("b", "Rae Finn")).map((e) => e.records.length), [1, 1, 1], "two therapists that day: nobody can tell whose it is");
});

test("the same records give the same events in any order, and none is dropped", () => {
  const db = chartOfTwo(), built = schema.build(db, db, { today: chartDay }), again = chartOfTwo();
  again.nodes.reverse(); again.edges.reverse();
  // The same file saved a second time is the same record.
  const copy = { ...again.nodes.find((n) => n.id === "first"), id: "zz-copy" };
  assert.deepEqual(schema.build(again, again, { today: chartDay }), built);
  again.nodes.push(copy);
  const twice = schema.build(again, again, { today: chartDay });
  assert.equal(twice.records.length, built.records.length);
  assert.deepEqual(twice.events, built.events);
  const on = new Set(built.events.flatMap((e) => e.records)), off = built.left.map(({ record }) => record);
  assert.ok(built.records.every(({ id }) => on.has(id) !== off.includes(id)));
  assert.equal(off.length, 1);
  assert.match(built.left[0].why, /No visit, injury or scan found/);
});

test("the patient is asked once, and the answer holds when more records come in", () => {
  const db = chartOfTwo(), build = () => schema.build(db, db, { today: chartDay });
  const odd = build().asks.find((a) => a.wrote === "Spring 2091");
  assert.equal(odd.kind, "date");
  schema.answer(db, build(), { kind: "date", evidence: odd.evidence, when: "Winter 2021" }, chartDay);
  assert.ok(!build().asks.some((a) => a.evidence === odd.evidence));
  assert.equal(chart(db, "head").events[0].shown, "Winter 2021");
  const same = build().asks.find((a) => a.kind === "same" && a.shown.includes("March 2022")), injuries = () => chart(db, "head").events.filter((e) => e.kind === "injury").length, before = injuries();
  schema.answer(db, build(), { ...same, kind: "same" }, chartDay);
  assert.equal(injuries(), before - 1);
  db.nodes.push({ id: "later", kind: "scan", source: "own", author: "", title: "later", date: "2026-02-01", fileKey: "later".padEnd(30, "0"), fullText: { text: "Date of Injury: 2/10/2022" } });
  db.edges.push({ id: "x", from: "head", to: "later", label: "documented in", evidence: "later" });
  assert.equal(injuries(), before - 1);
  // Changing their mind replaces the answer.
  schema.answer(db, build(), { kind: "different", evidence: same.evidence, with: same.with }, chartDay);
  assert.equal(injuries(), before);
  assert.ok(!build().asks.some((a) => a.kind === "same" && a.evidence === same.evidence));
  const visit = () => chart(db, "head").events.find((e) => e.kind === "visit");
  schema.answer(db, build(), { kind: "back", evidence: visit().evidence[0].id, value: "no" }, chartDay);
  assert.equal(visit().back, "no");
  schema.answer(db, build(), { kind: "back", evidence: visit().evidence[0].id, value: null }, chartDay);
  assert.equal(visit().back, undefined);
  assert.throws(() => schema.answer(db, build(), { kind: "date", evidence: odd.evidence, when: "2091" }, chartDay), /passed/);
  assert.throws(() => schema.answer(db, build(), { kind: "back", evidence: "made-up", value: "no" }, chartDay), /not found/);
  assert.throws(() => schema.answer(db, build(), { kind: "toString", evidence: odd.evidence }, chartDay), /Choose an answer/);
});

test("a hospital diagnosis is dated by when it began, and an explanation waits for the patient", () => {
  const raw = (code, text, onset) => ({ resourceType: "Condition", code: { text, coding: [{ code }] }, recordedDate: "2024-05-01", ...(onset && { onsetDateTime: onset }) });
  const node = (id, title, code, onset) => ({ id, kind: "condition", source: "s", title, date: "2024-05-01", author: "", text: "", raw: raw(code, title, onset) });
  const db = { patient: "Jo Park", sources: { s: { name: "North Clinic" } }, edges: [], nodes: [node("a", "Sprain of right wrist", "S63.501A", "2024-04"), node("b", "Iron deficiency", "E61.1"), { id: "p", kind: "problem", title: "Iron Deficiency", date: "2024-01-01", source: "journal" }] };
  const { events, links } = schema.build(db, db, { today: chartDay });
  assert.deepEqual(events.map((e) => [e.kind, e.start, e.dated]), [["injury", "2024-04-01", "happened"], ["explanation", "2024-05-01", "written"]]);
  assert.deepEqual(links.filter((l) => l.problem === "p").map(({ status, by }) => [status, by]), [["confirmed", "record"]], "only the same name links by itself");
});

test("a guess waits for the patient, a visit leads to what came out of it, and a report joins its own pictures", () => {
  const scan = (id, title, date, extra) => ({ id, kind: "scan", source: "own", author: "", title, date, fileKey: id.padEnd(30, "0"), ...extra });
  const db = { patient: "Jo Park", sources: { own: { name: "North Clinic" } }, edges: [], nodes: [
    { id: "hip", kind: "problem", title: "Left Hip", date: "2022-01-01", source: "journal", author: "Jo Park" },
    { id: "knee", kind: "problem", title: "Right Knee", date: "2022-01-01", source: "journal", author: "Jo Park" },
    { id: "pictures", kind: "imaging", source: "own", title: "MRI Pelvis With and Without Contrast", date: "2021-08-09", author: "", text: "", raw: { resourceType: "ImagingStudy" } },
    { id: "right", kind: "imaging", source: "own", title: "MRI Right Hip", date: "2021-09-09", author: "", text: "", raw: { resourceType: "ImagingStudy" } },
  ] };
  const build = () => schema.build(db, db, { today: chartDay }), hip = () => schema.chartOf(build(), "hip");
  assert.deepEqual(hip().suggested.map((e) => e.title), ["MRI Pelvis With and Without Contrast"], "the pelvis is offered to a hip, and the right hip is not offered to the left");
  assert.equal(schema.chartOf(build(), "knee").suggested.length, 0);
  const say = (value) => schema.answer(db, build(), { kind: "about", evidence: hip().suggested[0]?.evidence[0].id || hip().events[0].evidence[0].id, problem: "hip", value }, chartDay);
  say("yes");
  assert.deepEqual([hip().events.length, hip().suggested.length, schema.chartOf(build(), "knee").events.length], [1, 0, 0]);
  say("no");
  assert.deepEqual([hip().events.length, hip().suggested.length], [0, 0], "a guess that was turned down does not come back");
  assert.throws(() => schema.answer(db, build(), { kind: "about", evidence: build().events[0].evidence[0].id, problem: "made-up", value: "yes" }, chartDay), /Choose a problem/);
  // Only a written report with the same kind of scan, part and day is about those pictures.
  db.nodes.push(scan("report", "report", "2021-08-09", { fullText: { text: "EXAM: MRI PELVIS WITH AND WITHOUT CONTRAST\nDATE OF EXAM: 8/9/2021\nFINDINGS: Normal.\nIMPRESSION: Normal." } }));
  db.edges.push({ id: "e", from: "hip", to: "report", label: "documented in", evidence: "report" });
  const mris = build().events.filter((e) => e.kind === "scan" && e.start === "2021-08-09");
  assert.equal(mris.length, 1);
  assert.equal(mris[0].records.length, 2);
  // One entry of the patient's own history: the visit, and what was said and tried there.
  const own = chartOfTwo(), built = schema.build(own, own, { today: chartDay }), from = (title) => built.events.find((e) => e.title === title)?.from?.map((id) => built.events.find((e) => e.id === id).title);
  assert.deepEqual(from("Bruised Bone"), ["Knee Doctor"]);
  assert.deepEqual(Object.keys(built.charts).sort(), ["head", "knee"]);
});

test("what is quoted from a record is its conclusion in plain words, never its codes, markup or bare dates", async () => {
  const { readWords } = await import("./schema.mjs"), { scanName, shorten } = await import("../../shared/words.js"), { saidAbout } = await import("../../web/src/areas/map/words.ts"), today = "2026-12-19";
  const one = (text, mine) => readWords(text, { mine, today })[0].said;
  assert.equal(one("Impression\nIMPRESSION:\nMild widening of the joint, which could be\ninflammation. Consider an MRI.\nNarrative\nX-RAY KNEE 3 VIEWS LEFT 3/2/2025\nFINDINGS:\nNo fracture."), "Mild widening of the joint, which could be inflammation. Consider an MRI.");
  assert.equal(one("Findings:\nNo fracture.\nExam: MRI KNEE WO CONTRAST 73721\nExam Start: 3/2/2025"), "", "a report with no impression says nothing");
  assert.equal(one("Progress Notes\nAna Ruiz, MD at 4/10/2024 8:30 AM\nDiagnostic Imaging: none\nAssessment: Pat Lee is a 40 year old who came in. Her symptoms are\nimproving with rest.\nPlan: return in May."), "Her symptoms are improving with rest.");
  assert.equal(one("You saw Ana Ruiz, MD on Monday March 4, 2024. The following issue was addressed: Wrist pain."), "Wrist Pain");
  assert.equal(one("Pt was seen for a hand evaluation. All testing of the\nwrist was normal. No more therapy needed.\n\nANN SMITH, PT\nDate: 9/24/2025"), "All testing of the wrist was normal. No more therapy needed.");
  assert.equal(one("Appt 3/23/24\n- Wrist\n- It hurts when I [type](https://example.com/a) for long\n- https://example.com/b\n4/23/24\n- Better now", true), "It hurts when I type for long");
  assert.deepEqual(["X-RAY HIP UNILATERAL W/PEL WHEN PFRMD 2-3 VIEWS RIGHT", "MRI SHOULDER W/ O CONTRAST", "PET LIMITED AREA", "MRI BRAIN WITH AND WITHOUT CONTRAST", "CT CHEST W CONTRAST", "Echocardiogram"].map(scanName), ["Right Hip X-Ray", "Shoulder MRI", "PET Scan", "Brain MRI With Contrast", "Chest CT Scan With Contrast", "Echocardiogram"]);
  assert.equal(shorten("She would like to talk it over with Dr. Ruiz before she starts anything new at all", 45), "She would like to talk it over with Dr. Ruiz…");
  const records = [{ id: "a", place: "North Clinic", arrived: "scan" }, { id: "b", place: "North Clinic", arrived: "scan" }];
  const say = (title, ...said) => saidAbout({ title, evidence: said.map((words, i) => ({ record: "ab"[i], said: words })) }, records, "Wrist Pain");
  assert.deepEqual(say("", "A long answer about sleeping better and eating well.", "Her wrist is healing."), [["North Clinic", "Her wrist is healing."]], "the record about this problem speaks first");
  assert.deepEqual(say("Hand Doctor", "Saw a hand doctor."), [], "a quote never only repeats the title");
});

test("a date is kept as exact as it was said", () => {
  const at = (text) => { const w = schema.when(text, chartDay); return w && [w.start, w.end, w.precision, w.shown]; };
  assert.deepEqual(at("Spring 2019"), ["2019-03-01", "2019-05-31", "season", "Spring 2019"]);
  assert.deepEqual(at("february 2020"), ["2020-02-01", "2020-02-29", "month", "February 2020"]);
  assert.deepEqual(at("2018"), ["2018-01-01", "2018-12-31", "year", "2018"]);
  assert.deepEqual(at("3/4/2022"), ["2022-03-04", "2022-03-04", "day", "Mar 4, 2022"]);
  for (const bad of ["", "soon", "Spring 2091", "2022-13", "2/30/2022"]) assert.equal(at(bad), null, bad);
});
