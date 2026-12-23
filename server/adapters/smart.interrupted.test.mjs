// Imports that go wrong partway, against stand-in FHIR servers: a sign-in that ends while a file is read, a source that stops
// answering, a wait given in parts of a second, a note whose file could not be read again, and old coverage lines that say
// less than they should.
import test from "node:test";
import assert from "node:assert/strict";
import * as smart from "./smart.mjs";
import { coverageOf, incomplete, resultOf, someIncomplete } from "../../shared/coverage.js";
import { receivedFiles } from "../../shared/history.js";
import { importFailure, refusal } from "../../shared/words.js";
import { pid, birthDate, identity, bundle, visit, status, words, labelOf, isFile, workspace, importInto, earlier } from "./smart.test-help.mjs";

const note = (id) => ({
  resourceType: "DocumentReference", id, subject: { reference: "Patient/" + pid }, date: "2026-03-01", description: "Progress note",
  content: [{ attachment: { contentType: "text/plain", url: "Binary/b" + id, title: "Note" } }],
});
const timedOut = () => { throw new DOMException("The operation timed out.", "TimeoutError"); };

// Epic's production registration, signing in at a stand-in server that answers each read with `answer`, or an empty bundle.
function standIn(t, answer) {
  const saved = Object.fromEntries(["EPIC_CLIENT_ID", "EPIC_SCOPES", "SMART_ENV"].map((k) => [k, process.env[k]]));
  const { fetch } = globalThis, { sleep } = smart.retry;
  process.env.EPIC_CLIENT_ID = "unit-test";
  delete process.env.EPIC_SCOPES;
  delete process.env.SMART_ENV;
  const reads = [], waited = [];
  smart.retry.sleep = async (ms) => { waited.push(ms); };
  t.after(() => {
    globalThis.fetch = fetch;
    smart.retry.sleep = sleep;
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  globalThis.fetch = async (input) => {
    const u = new URL(input);
    if (u.pathname.endsWith("smart-configuration")) {
      return Response.json({ authorization_endpoint: identity + "/authorize", token_endpoint: identity + "/token", issuer: identity, jwks_uri: identity + "/keys" });
    }
    if (u.pathname === "/token") return Response.json({ patient: pid, access_token: "bearer", scope: "launch/patient patient/Encounter.read" });
    if (u.pathname.endsWith("/Patient/" + pid)) return Response.json({ resourceType: "Patient", id: pid, birthDate, name: [{ text: "Sam Sample" }] });
    reads.push(u);
    return (await answer(u, reads)) || bundle();
  };
  return { reads, waited };
}

test("a 401 while a file is read ends the run as a 401 on a search does", async (t) => {
  // A note's file, then a report's study image. Each is turned away in its own run.
  const report = { resourceType: "DiagnosticReport", id: "r1", subject: { reference: "Patient/" + pid }, effectiveDateTime: "2026-03-01", code: { text: "Knee X-Ray" }, media: [{ link: { reference: "Media/m1" } }] };
  const image = { resourceType: "Media", id: "m1", content: { contentType: "image/jpeg", data: Buffer.from("jpeg").toString("base64"), title: "Knee" } };
  let refuse = "";
  const { reads } = standIn(t, (u) => {
    if (u.pathname.includes("/Binary/")) return refuse === "Binary" ? status(401) : words("Seen for a sore knee.");
    if (u.pathname.includes("/Media/")) return refuse === "Media" ? status(401) : Response.json(image);
    const label = labelOf(u);
    if (label === "Encounter") return bundle(visit("v1"));
    if (label.startsWith("DocumentReference")) return bundle(note("d1"), note("d2"));
    if (label.startsWith("DiagnosticReport")) return bundle(report);
  });
  const db = workspace();
  await importInto(db);
  const order = [...new Set(reads.filter((u) => !isFile(u)).map(labelOf))];
  db.sources.epic.lastSync = earlier;
  for (const [kind, prefix] of [["Binary", "DocumentReference"], ["Media", "DiagnosticReport"]]) {
    const before = structuredClone(db.sources.epic);
    refuse = kind;
    reads.length = 0;
    const done = await importInto(db), { coverage, lastSync } = db.sources.epic;
    const turnedAway = reads.findIndex((u) => u.pathname.includes("/" + kind + "/"));
    const cut = order.find((label) => label.startsWith(prefix));
    assert.equal(reads.length, turnedAway + 1, kind + ": nothing was asked after the 401");
    assert.equal(labelOf(reads[turnedAway - 1]), cut, kind + ": the search it came from");
    assert.deepEqual(coverage[cut], { got: 0, complete: false, reasons: [{ code: "signed-out" }] }, kind);
    // The searches never asked keep their last answer.
    for (const label of order.slice(order.indexOf(cut) + 1)) assert.deepEqual(coverage[label], before.coverage[label], kind + " " + label);
    assert.equal(lastSync, earlier, kind + ": a run cut short is no fresh refresh");
    assert.equal(done.incomplete, true);
    // No file is saved as unavailable for a 401: the sign-in ended, the file did not fail. What opened before stays.
    const files = db.nodes.flatMap((n) => n.attachments || []);
    assert.ok(files.length >= 3 && files.every((a) => a.available), kind);
    assert.ok(!files.some((a) => /401/.test(a.reason || "")), kind);
  }
});

test("a source that stops answering is not asked search after search", async (t) => {
  let down = new Set(), slow = "";
  const { reads } = standIn(t, (u) => {
    const label = labelOf(u);
    if (down.has(label) || label === slow) timedOut();
    if (label === "Encounter") return bundle(visit("v1"));
  });
  const db = workspace();
  await importInto(db);
  const order = [...new Set(reads.map(labelOf))];
  const first = structuredClone(db.sources.epic);
  db.sources.epic.lastSync = earlier;
  // One search that never answers, between others that do, is only that search.
  slow = order[3];
  reads.length = 0;
  await importInto(db);
  assert.equal(reads.length, order.length + 2, "the slow one was asked three times, the rest once");
  assert.deepEqual(db.sources.epic.coverage[slow], { got: 0, complete: false, reasons: [{ code: "unreachable" }] });
  assert.equal(Object.values(db.sources.epic.coverage).filter(incomplete).length, 1);
  assert.notEqual(db.sources.epic.lastSync, earlier);

  // The source goes down after the second search. Three reads that could not reach it, each asked three times, and no more.
  slow = "";
  down = new Set(order.slice(2));
  db.sources.epic.lastSync = earlier;
  reads.length = 0;
  const done = await importInto(db), { coverage, lastSync } = db.sources.epic;
  assert.equal(reads.length, 2 + 3 * 3);
  assert.deepEqual([...new Set(reads.map(labelOf))], order.slice(0, 5));
  for (const label of order.slice(0, 2)) assert.deepEqual(coverage[label], first.coverage[label], label);
  // Those asked and those not asked read the same: the source could not be reached.
  for (const label of order.slice(2)) assert.deepEqual(coverage[label], { got: 0, complete: false, reasons: [{ code: "unreachable" }] }, label);
  assert.equal(refusal(coverage[order.at(-1)]), "The portal couldn’t be reached. Refresh to try again.");
  assert.equal(lastSync, earlier, "not every search was asked");
  assert.equal(done.incomplete, true);
  assert.ok(db.nodes.some((n) => n.id.endsWith("/Encounter/v1")));

  // Down from the first read: nine reads, and the patient is told nothing arrived.
  down = new Set(order);
  reads.length = 0;
  const before = structuredClone(db.sources.epic);
  await assert.rejects(importInto(db), { message: importFailure.nothing });
  assert.equal(reads.length, 9);
  assert.deepEqual(db.sources.epic, before);
});

test("a wait given in parts of a second is waited, rounded up", async (t) => {
  let after = "", n = 0;
  const { waited } = standIn(t, (u) => {
    if (labelOf(u) !== "Encounter") return;
    n++;
    return n === 1 ? status(429, { "retry-after": after }) : bundle(visit("v1"));
  });
  const cases = [["3.9", 4000], ["0.5", 1000], ["2.", 2000], ["30", 30000], ["-5", 1000], ["0x10", 1000], ["1e3", 1000]];
  for (const [value, wait] of cases) {
    after = value; n = 0; waited.length = 0;
    const db = workspace();
    await importInto(db);
    assert.equal(waited[0], wait, value);
    assert.equal(n, 2, value);
    assert.deepEqual(db.sources.epic.coverage.Encounter, { got: 1, complete: true, reasons: [] }, value);
  }
  // Over 30 seconds is not waited, with a fraction or without. A date still counts.
  for (const value of ["30.5", "31"]) {
    after = value; n = 0; waited.length = 0;
    const db = workspace();
    await importInto(db);
    assert.equal(n, 1, value);
    assert.deepEqual(db.sources.epic.coverage.Encounter, { got: 0, complete: false, reasons: [{ code: "http", status: 429 }] }, value);
  }
  after = new Date(Date.now() + 5000).toUTCString(); n = 0; waited.length = 0;
  await importInto(workspace());
  assert.ok(waited[0] > 0 && waited[0] <= 5000, "a date");
});

test("a note whose file is kept from last time keeps the words read from it", async (t) => {
  let failing = false;
  standIn(t, (u) => {
    if (u.pathname.includes("/Binary/")) return failing ? status(503) : words("Seen for a sore knee. Plan: rest.");
    const label = labelOf(u);
    if (label.startsWith("DocumentReference")) return bundle(note("d1"));
    if (label === "Encounter") return bundle(visit("v1"));
  });
  const db = workspace();
  await importInto(db);
  const saved = () => db.nodes.find((n) => n.id.endsWith("/DocumentReference/d1"));
  assert.equal(saved().text, "Seen for a sore knee. Plan: rest.");
  failing = true;
  await importInto(db);
  assert.equal(saved().attachments[0].available, true, "the file that opened last time stays");
  assert.equal(saved().text, "Seen for a sore knee. Plan: rest.", "and so do its words");
});

test("an old coverage line that says it is incomplete, or can't be read, reads as incomplete", () => {
  const unreadable = (got) => ({ got, complete: false, reasons: [{ code: "unreadable" }] });
  assert.deepEqual(coverageOf("2 retrieved · incomplete"), unreadable(2));
  assert.deepEqual(coverageOf("1 retrieved · INCOMPLETE (403)"), { got: 1, complete: false, reasons: [{ code: "http", status: 403 }] });
  assert.deepEqual(coverageOf("4 retrieved and more"), unreadable(4));
  for (const line of ["failed", "", "Not shared with patients."]) {
    assert.deepEqual(resultOf(line), unreadable(0), line);
    assert.equal(incomplete(line), true, line);
  }
  assert.equal(someIncomplete({ Encounter: "12 retrieved", Goal: "failed" }), true);
  // Still complete: a line with nothing after its count, and no value at all.
  assert.deepEqual(resultOf("2 of 3 retrieved"), { got: 2, of: 3, complete: true, reasons: [] });
  assert.equal(incomplete(undefined), false);
  assert.equal(incomplete(null), false);
  // The Records page lists each of them with its reason.
  const db = { nodes: [], sources: { epic: { coverage: { Goal: "failed", Procedure: "", Immunization: "2 retrieved · incomplete", Encounter: "3 retrieved" }, refusals: {} } } };
  const calls = Object.fromEntries(receivedFiles(db, "epic").calls.map(({ name, result }) => [name, result]));
  assert.deepEqual(calls, { Goal: unreadable(0), Procedure: unreadable(0), Immunization: unreadable(2) });
  assert.equal(refusal(calls.Goal), "The portal’s answer couldn’t be read. Refresh to try again.");
  // The reason a file did not open is still read as words.
  assert.equal(refusal("Not received"), "Not received.");
});
