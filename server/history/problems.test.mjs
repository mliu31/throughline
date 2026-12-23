// Which problems the records name, found once each by medical code and by what a visit says.
import test from "node:test";
import assert from "node:assert/strict";

test("every problem the records name is found, once, by its code", async () => {
  const { problemOf } = await import("./problems.mjs"), schema = await import("./schema.mjs");
  const code = (system, value, extra = {}) => ({ resourceType: "Condition", code: { coding: [{ system, code: value }] }, ...extra }), icd = (value, extra) => code("http://hl7.org/fhir/sid/icd-10-cm", value, extra);
  assert.equal(problemOf({ title: "Essential hypertension", raw: icd("I10") }), "High blood pressure");
  assert.equal(problemOf({ title: "Pain in right knee", raw: icd("M25.561") }), "Knee problem");
  assert.equal(problemOf({ title: "Heart disease", raw: code("http://snomed.info/sct", "56265001") }), "Heart problem", "no ICD code, so its words decide");
  assert.equal(problemOf({ title: "Polycystic ovaries", raw: icd("E28.2") }), "Polycystic ovaries", "one with no everyday name keeps its own");
  for (const [title, raw] of [["Ex-smoker", icd("Z87.891")], ["Adult health examination", icd("Z00.00")], ["Asthma", icd("J45.909", { verificationStatus: { coding: [{ code: "entered-in-error" }] } })]]) assert.equal(problemOf({ title, raw }), "");
  const visit = (id, date, more = {}) => ({ id, kind: "visit", source: "a", title: "Office Visit", date, encounterStatus: "finished", resourceType: "Encounter", ...more });
  const nodes = [{ id: "p", kind: "problem", source: "journal", title: "Right Shoulder and Neck", date: "2020-01-01" }, visit("v1", "2022-02-02"), visit("v2", "2023-03-03", { reasons: ["HTN follow up", "Hypertension"] }), visit("v3", "2023-04-04", { encounterStatus: "cancelled" }),
    { id: "c1", kind: "condition", source: "a", title: "Essential hypertension", date: "2021-01-01", raw: icd("I10"), encounterReferences: [{ id: "v1" }] }, { id: "c2", kind: "condition", source: "a", title: "Neck pain", date: "2022-02-02", raw: icd("M54.2"), encounterReferences: [{ id: "v1" }] }];
  const db = { patient: "Pat Doe", sources: { a: { name: "Clinic A" } }, nodes, edges: [] }, suggestions = { v2: [{ title: "Headaches" }], v3: [{ title: "Asthma" }] };
  const build = (more = {}) => schema.build({ ...db, ...more }, { ...db, ...more }, { today: "2026-01-01", suggestions }), built = build(), found = built.problems.filter((p) => p.found);
  assert.deepEqual(found.map((p) => [p.title, p.visits, p.records]), [["Headaches", ["v2"], []], ["High blood pressure", ["v1", "v2"], ["c1"]]], "a code and a reason are one problem, Jeff adds one, a cancelled visit names nothing, and neck pain is part of theirs");
  assert.deepEqual(found.map((p) => p.by), ["Jeff", "record"]);
  assert.equal(found[1].date, "2021-01-01");
  assert.equal(built.charts[found[1].id].events.length, 3, "both visits and the diagnosis");
  assert.equal(JSON.stringify(build()), JSON.stringify(built));
  const mixed = { nodes: [...nodes].reverse() };
  assert.deepEqual([build(mixed).problems, build(mixed).charts], [built.problems, built.charts], "the order records arrive in changes nothing");
  assert.deepEqual(build({ notProblems: { "*": ["high blood pressure"] } }).problems.filter((p) => p.found).map((p) => p.title), ["Headaches"]);
});

test("a visit's problems come from what it says, never from what it rules out", async () => {
  const { visitProblems } = await import("./problems.mjs"), { covers } = await import("./schema.mjs");
  const of = (visit, story) => visitProblems({ visit: { id: "a/Encounter/1", title: "Visit", ...visit }, records: [] }, new Map(), story);
  assert.deepEqual(of({ reasons: ["Follow up"] }, { diagnosis: "Left thumb instability. No wrist fracture" }), ["Thumb problem"]);
  assert.deepEqual(of({ reasons: ["Migraine"] }, { diagnosis: "Asthma" }), ["Headaches"], "the hospital's own reason comes before a paper's words");
  assert.deepEqual(of({ reasons: ["New patient"] }), []);
  assert.deepEqual([covers("Right Shoulder and Neck", "Shoulder problem"), covers("Right Shoulder and Neck", "Upper back pain"), covers("Left Knee", "Knee problem", ["pain in right knee"]), covers("Concussion", "Headaches")], [true, false, false, false]);
});
