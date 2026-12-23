// Imports from a health system against stand-in FHIR servers: a busy server is asked again, an ended sign-in stops the run,
// each search's coverage is a typed value, old saved coverage still reads, and a re-import keeps what the app added.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as smart from "./smart.mjs";
import { coverageOf, incomplete } from "../../shared/coverage.js";
import { importGaps, receivedFiles } from "../../shared/history.js";
import { importFailure, refusal } from "../../shared/words.js";
import { openStore } from "./store.mjs";
import { migrations } from "./migrations.mjs";
import { pid, birthDate, identity, bundle, visit, status, labelOf, workspace } from "./smart.test-help.mjs";

// Epic's production registration, signing in at a stand-in server that answers each search with `answer`, or an empty bundle.
function standIn(t, answer, scopes) {
  const saved = Object.fromEntries(["EPIC_CLIENT_ID", "EPIC_SCOPES", "SMART_ENV"].map((k) => [k, process.env[k]]));
  const { fetch } = globalThis, { sleep } = smart.retry;
  process.env.EPIC_CLIENT_ID = "unit-test";
  if (scopes) process.env.EPIC_SCOPES = scopes; else delete process.env.EPIC_SCOPES;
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
async function signIn(session = "one-session") {
  const launch = new URL(await smart.begin("epic", session, "http://localhost:5173/oauth/callback"));
  return smart.receive(new URLSearchParams({ code: "c", state: launch.searchParams.get("state") }), session);
}
const importInto = async (db) => smart.confirm(await signIn(), "one-session", db);

test("a busy server is asked again after the wait it names, and a refusal is not asked again", async (t) => {
  const asked = {};
  const later = new Date(Date.now() + 2000).toUTCString();
  const { waited } = standIn(t, (u) => {
    const label = labelOf(u), time = (asked[label] = (asked[label] || 0) + 1);
    // Too busy, then down for a moment, then the answer.
    if (label === "Encounter") return time === 1 ? status(429, { "retry-after": "7" }) : time === 2 ? status(503, { "retry-after": later }) : bundle(visit("v1"));
    // The network dropped once.
    if (label === "Goal" && time === 1) throw new TypeError("fetch failed");
    // Asks for a wait no patient would sit through: the answer stands.
    if (label === "Immunization") return status(429, { "retry-after": "3600" });
    // A refusal with the source's own words.
    if (label === "Procedure") return status(403, {}, { resourceType: "OperationOutcome", issue: [{ diagnostics: "Not shared with patients." }] });
    // Busy every time.
    if (label === "CarePlan · 38717003") return status(500);
  });
  const db = workspace(), done = await importInto(db), { coverage, refusals } = db.sources.epic;
  assert.equal(asked.Encounter, 3);
  assert.equal(waited[0], 7000, "Retry-After in seconds");
  assert.ok(waited[1] > 0 && waited[1] <= 2000, "Retry-After as a date");
  assert.deepEqual(coverage.Encounter, { got: 1, complete: true, reasons: [] });
  assert.equal(asked.Goal, 2);
  assert.deepEqual(coverage.Goal, { got: 0, complete: true, reasons: [] });
  assert.equal(asked.Immunization, 1);
  assert.deepEqual(coverage.Immunization, { got: 0, complete: false, reasons: [{ code: "http", status: 429 }] });
  assert.equal(asked.Procedure, 1, "403 is an answer");
  assert.deepEqual(coverage.Procedure, { got: 0, complete: false, reasons: [{ code: "http", status: 403 }] });
  assert.equal(refusals.Procedure, "Not shared with patients.");
  assert.equal(asked["CarePlan · 38717003"], 3, "asked again twice at most");
  assert.deepEqual(waited.slice(2), [1000, 3000, 1000], "with no Retry-After, the app's own waits: CarePlan twice, then Goal");
  assert.equal(done.incomplete, true);
  assert.ok(db.sources.epic.lastSync, "the searches that came back whole refreshed it");
});

test("each search's coverage is typed: count, complete or not, and why", async (t) => {
  standIn(t, (u) => {
    const label = labelOf(u);
    if (label === "Encounter") return bundle(visit("v1"), visit("v2", { subject: { reference: "Patient/someone-else" } }), visit("v3", { subject: undefined }));
    if (label === "MedicationRequest") return status(404);
    if (label === "Goal") return new Response("<html>not json</html>");
  }, "launch/patient patient/Patient.read patient/Encounter.read"); // This registration does not ask for orders and referrals.
  const db = workspace();
  await importInto(db);
  const { coverage } = db.sources.epic;
  assert.deepEqual(coverage.Encounter, { got: 1, complete: false, reasons: [{ code: "no-patient", count: 2 }] });
  assert.deepEqual(coverage.MedicationRequest, { got: 0, complete: false, reasons: [{ code: "http", status: 404 }] });
  assert.deepEqual(coverage.Goal, { got: 0, complete: false, reasons: [{ code: "unreadable" }] });
  assert.deepEqual(coverage.ServiceRequest, { got: 0, complete: false, reasons: [{ code: "not-configured" }] });
  assert.deepEqual(coverage.AllergyIntolerance, { got: 0, complete: true, reasons: [] });
  // Every value is the same shape, so every reader asks the same question.
  assert.ok(Object.values(coverage).every((value) => typeof value.got === "number" && typeof value.complete === "boolean" && Array.isArray(value.reasons)));
  assert.equal(refusal(coverage.Encounter), "2 records didn’t say whose they are, so they were left out.");
  assert.equal(refusal(coverage.MedicationRequest), "The portal couldn’t find it.");
  assert.equal(refusal(coverage.Goal), "The portal’s answer couldn’t be read. Refresh to try again.");
  const call = receivedFiles(db, "epic").calls.find(({ name }) => name === "MedicationRequest");
  assert.deepEqual(call.result, coverage.MedicationRequest);
});

test("a 401 ends the run: nothing more is asked, the rest keep their last answer, and the date stays", async (t) => {
  let cut = "", after = 0;
  const { reads } = standIn(t, (u) => {
    const label = labelOf(u);
    if (cut && label === cut) return status(401);
    if (cut && reads.some((read) => labelOf(read) === cut)) after++;
    if (label === "Encounter") return bundle(visit("v1"));
    if (label === "Goal") return status(403);
  });
  const db = workspace();
  await importInto(db);
  const first = structuredClone(db.sources.epic), order = [...new Set(reads.map(labelOf))];
  // The sign-in ends at the third search.
  cut = order[2];
  reads.length = 0;
  const done = await importInto(db), { coverage, lastSync } = db.sources.epic;
  assert.equal(after, 0, "nothing was asked after the 401");
  assert.equal(reads.at(-1) && labelOf(reads.at(-1)), cut);
  assert.deepEqual(coverage[cut], { got: 0, complete: false, reasons: [{ code: "signed-out" }] });
  assert.equal(refusal(coverage[cut]), "The sign-in ended before this arrived. Refresh to try again.");
  // The searches never asked are not marked as failed. Their last answer stands.
  for (const label of order.slice(3)) assert.deepEqual(coverage[label], first.coverage[label], label);
  assert.deepEqual(coverage.Goal, first.coverage.Goal);
  assert.equal(Object.values(coverage).filter((value) => value.reasons.some((reason) => reason.code === "signed-out")).length, 1);
  assert.equal(lastSync, first.lastSync, "a run cut short is no fresh refresh");
  assert.equal(done.incomplete, true);
  assert.ok(db.nodes.some((n) => n.id.endsWith("/Encounter/v1")), "what arrived before is kept");

  // Ended at the very first read, with nothing to keep: the patient is told to sign in again, and nothing changes.
  cut = order[0];
  const before = structuredClone(db.sources.epic);
  await assert.rejects(importInto(db), { message: importFailure.signedOut });
  assert.deepEqual(db.sources.epic, before);
});

test("a run where nothing came back never stamps a fresh date", async (t) => {
  let failing = false;
  standIn(t, (u) => failing ? status(500) : labelOf(u) === "Encounter" ? bundle(visit("v1")) : undefined);
  const db = workspace();
  await importInto(db);
  const first = structuredClone(db.sources.epic);
  failing = true;
  await assert.rejects(importInto(db), { message: importFailure.nothing });
  assert.deepEqual(db.sources.epic, first, "the failed run left everything as it was");
});

test("a run where records came but no search finished keeps them and keeps the old date", async (t) => {
  let failing = false;
  standIn(t, (u) => {
    if (!failing) return labelOf(u) === "Encounter" ? bundle(visit("v1")) : undefined;
    // One page of visits, then the second page fails. Every other search fails too.
    if (labelOf(u) === "Encounter") return u.searchParams.has("page") ? status(500) : Response.json({ resourceType: "Bundle", entry: [{ resource: visit("v2") }], link: [{ relation: "next", url: u.href + "&page=2" }] });
    return status(500);
  });
  const db = workspace();
  await importInto(db);
  const { lastSync } = db.sources.epic;
  failing = true;
  await importInto(db);
  assert.ok(db.nodes.some((n) => n.id.endsWith("/Encounter/v2")));
  assert.deepEqual(db.sources.epic.coverage.Encounter, { got: 1, complete: false, reasons: [{ code: "http", status: 500 }] });
  assert.equal(db.sources.epic.lastSync, lastSync);
});

test("coverage saved as a line of text reads the same as the typed value", async (t) => {
  const lines = {
    "12 retrieved": { got: 12, complete: true, reasons: [] },
    "2 of 3 retrieved · incomplete (403, lookup limit reached)": { got: 2, of: 3, complete: false, reasons: [{ code: "http", status: 403 }, { code: "limit" }] },
    "3 retrieved · incomplete (2 not read: no clear patient)": { got: 3, complete: false, reasons: [{ code: "no-patient", count: 2 }] },
    "0 retrieved · incomplete (read error)": { got: 0, complete: false, reasons: [{ code: "unreadable" }] },
    "0 retrieved · incomplete (order and referral access not configured)": { got: 0, complete: false, reasons: [{ code: "not-configured" }] },
  };
  for (const [line, typed] of Object.entries(lines)) {
    assert.deepEqual(coverageOf(line), typed, line);
    assert.equal(refusal(line), refusal(typed), line);
  }
  // A vendor's own words are not coverage.
  assert.equal(coverageOf("Not shared with patients."), null);
  assert.equal(refusal("Attachment returned HTTP 400: Transient processing issues."), "The portal had a problem sending this. Refresh to try again.");
  // The Records page and the import popup read an old import as they read a new one.
  const pulse = { id: "e/Observation/p", kind: "test", title: "Pulse", text: "60", source: "epic", resourceType: "Observation", searches: ["Observation · vital-signs"] };
  const asLines = { "Observation · vital-signs": "1 retrieved", Goal: "0 retrieved · incomplete (500)" };
  const asTyped = Object.fromEntries(Object.entries(asLines).map(([name, line]) => [name, coverageOf(line)]));
  const read = (coverage) => ({ nodes: [pulse], sources: { epic: { coverage, refusals: {} } } });
  assert.deepEqual(receivedFiles(read(asLines), "epic"), receivedFiles(read(asTyped), "epic"));
  assert.deepEqual(importGaps(read(asLines), "epic"), { refused: 0, missing: 0, uncounted: 1, why: "The portal had a problem sending this. Refresh to try again." });

  // A file saved before migration 4 is rewritten once, as it opens.
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-coverage-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const older = migrations.filter((step) => step.version < 5);
  const saved = { patient: "Sam", nodes: [], edges: [], sources: { epic: { name: "North", coverage: { ...asLines, ...lines } }, paper: { name: "Paper", manual: true } } };
  let store = openStore(dir, { steps: older });
  store.save("personal", saved);
  store.close();
  store = openStore(dir);
  const opened = store.load("personal");
  store.close();
  assert.deepEqual(opened.sources.epic.coverage, { ...asTyped, ...lines });
  assert.deepEqual(opened.sources.paper, { name: "Paper", manual: true });
  assert.ok(Object.values(opened.sources.epic.coverage).some(incomplete));
});

test("a re-import keeps the record as it arrived, and what the app or patient added to it", async (t) => {
  let title = "Office Visit";
  standIn(t, (u) => labelOf(u) === "Encounter" ? bundle(visit("v1", { type: [{ text: title }] })) : undefined);
  const db = workspace();
  db.sources.clinic = { name: "Lakeside Clinic", manual: true, mode: "Imported manually", lastSync: null };
  await importInto(db);
  const id = db.nodes.find((n) => n.id.endsWith("/Encounter/v1")).id;
  const saved = db.nodes.find((n) => n.id === id);
  // The app read words into it, and the patient filed it under another health system.
  saved.fullText = { text: "Seen for a sore knee.", scanned: false, pages: 1, read: 1 };
  saved.source = "clinic";
  title = "Follow-up Visit";
  const done = await importInto(db);
  const again = db.nodes.find((n) => n.id === id);
  assert.equal(done.added, 0);
  assert.equal(db.nodes.filter((n) => n.id === id).length, 1);
  assert.deepEqual(again.raw.type, [{ text: "Follow-up Visit" }], "the record is the one that arrived");
  assert.equal(again.title, "Follow-up Visit");
  assert.deepEqual(again.fullText, saved.fullText, "the app's words stay");
  assert.equal(again.source, "clinic", "the patient's move stays");
  assert.deepEqual(again.searches, ["Encounter"]);
});
