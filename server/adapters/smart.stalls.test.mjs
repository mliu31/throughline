// Imports against stand-in FHIR servers: a body that stalls after its headers, a file served only inside a FHIR Binary
// whose read times out, a slow but healthy source, files that fail in a row, a file whose link changed, pages that lead
// back to one already read, and the import popup's words for searches that did not finish.
import test from "node:test";
import assert from "node:assert/strict";
import { seed, vendors } from "../records/model.mjs";
import * as smart from "./smart.mjs";
import { searched } from "../../shared/coverage.js";
import { pid, birthDate, identity, bundle, visit, words, labelOf, isFile, earlier, importInto } from "./smart.test-help.mjs";

const { gapLines } = await import("../../web/src/areas/connect/rules.ts");
const doc = (id, url, more = {}) => ({ resourceType: "DocumentReference", id, subject: { reference: "Patient/" + pid }, date: "2026-03-01", description: "Note " + id,
  content: [{ attachment: { contentType: "text/plain", url, title: "Note", ...more } }] });
const status = (code) => new Response(null, { status: code });
const timeout = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");
// Headers at once, then the body never finishes: the read's timeout ends it while it is read.
const stalledBody = () => new Response(new ReadableStream({ pull(c) { c.error(timeout()); } }), { headers: { "content-type": "application/fhir+json" } });

function standIn(t, answer) {
  const saved = Object.fromEntries(["EPIC_CLIENT_ID", "EPIC_SCOPES", "SMART_ENV"].map((k) => [k, process.env[k]]));
  const { fetch } = globalThis, { sleep } = smart.retry;
  process.env.EPIC_CLIENT_ID = "unit-test";
  delete process.env.EPIC_SCOPES;
  delete process.env.SMART_ENV;
  const reads = [];
  smart.retry.sleep = async () => {};
  t.after(() => {
    globalThis.fetch = fetch;
    smart.retry.sleep = sleep;
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  globalThis.fetch = async (input, init) => {
    const u = new URL(input);
    if (u.pathname.endsWith("smart-configuration")) {
      return Response.json({ authorization_endpoint: identity + "/authorize", token_endpoint: identity + "/token", issuer: identity, jwks_uri: identity + "/keys" });
    }
    if (u.pathname === "/token") return Response.json({ patient: pid, access_token: "bearer", scope: "launch/patient patient/Encounter.read" });
    if (u.pathname.endsWith("/Patient/" + pid)) return Response.json({ resourceType: "Patient", id: pid, birthDate, name: [{ text: "Sam Sample" }] });
    reads.push(u);
    return (await answer(u, reads, init)) || bundle();
  };
  return { reads };
}
const workspace = () => ({ ...seed(true), birthDate, sources: { epic: { ...vendors.epic, mode: "Unconnected", lastSync: earlier } } });
const codes = (db) => Object.values(db.sources.epic.coverage).flatMap((result) => result.reasons.map((reason) => reason.code));
const file = (db, id) => db.nodes.find((n) => n.id.endsWith("DocumentReference/" + id))?.attachments?.[0];

test("a search whose body stalls after its headers is asked again", async (t) => {
  let stalls = 0;
  standIn(t, (u) => {
    if (labelOf(u) === "Encounter") return stalls++ ? bundle(visit("v1")) : stalledBody();
  });
  const db = workspace();
  await importInto(db);
  assert.equal(stalls, 2);
  assert.deepEqual(db.sources.epic.coverage.Encounter, searched(1));
});

test("a file served only inside a FHIR Binary is asked again when that read times out", async (t) => {
  let tries = 0;
  standIn(t, (u, reads, init) => {
    if (isFile(u)) {
      if (init?.headers?.Accept !== "application/fhir+json") return status(415);
      if (!tries++) throw timeout();
      return Response.json({ resourceType: "Binary", contentType: "text/plain", data: Buffer.from("knee note").toString("base64") });
    }
    if (labelOf(u) === "DocumentReference · clinical-note") return bundle(doc("d1", "Binary/b1"));
  });
  const db = workspace();
  await importInto(db);
  assert.equal(tries, 2);
  assert.equal(file(db, "d1").available, true);
});

test("a slow but healthy source stops at the run's total time, and Last refreshed stays", async (t) => {
  let offset = 0;
  const realNow = Date.now;
  Date.now = () => realNow() + offset;
  t.after(() => { Date.now = realNow; });
  const { reads } = standIn(t, () => { offset += 24000; });
  const db = workspace(), start = offset;
  await importInto(db);
  assert.ok(offset - start <= smart.retry.total + 30000, "the run lasted " + (offset - start) / 60000 + " min");
  assert.ok(reads.length < 20);
  assert.ok(codes(db).includes("unreachable"));
  assert.equal(db.sources.epic.lastSync, earlier);
});

test("three files in a row that fail do not stop a healthy source's searches", async (t) => {
  standIn(t, (u) => {
    if (isFile(u)) return ["b3", "b4", "b5"].includes(u.pathname.split("/").pop()) ? status(500) : words("ok");
    if (labelOf(u) === "Encounter") return bundle(visit("v1"));
    if (labelOf(u) === "DocumentReference · clinical-note") return bundle(...Array.from({ length: 10 }, (_, i) => doc("d" + i, "Binary/b" + i)));
  });
  const db = workspace();
  await importInto(db);
  assert.ok(!codes(db).includes("busy"), JSON.stringify(codes(db)));
  assert.deepEqual([6, 7, 8, 9].map((i) => file(db, "d" + i).available), [true, true, true, true]);
  assert.notEqual(db.sources.epic.lastSync, earlier);
});

test("a kept file stays when the hospital gives it a new link and that read fails", async (t) => {
  let round = 1;
  standIn(t, (u) => {
    if (isFile(u)) return round === 1 ? words("knee note") : status(503);
    if (labelOf(u) === "DocumentReference · clinical-note") return bundle(doc("d1", "Binary/r" + round + "-b1"));
  });
  const db = workspace();
  await importInto(db);
  round = 2;
  await importInto(db);
  assert.equal(file(db, "d1").available, true);
  assert.equal(Buffer.from(file(db, "d1").data, "base64").toString(), "knee note");
});

test("pages that lead back to one already read are the portal's fault, not too many to fetch", async (t) => {
  let first = "";
  standIn(t, (u) => {
    if (labelOf(u) !== "Encounter") return;
    const second = u.searchParams.has("page");
    first ||= u.href;
    return Response.json({ resourceType: "Bundle", entry: [{ resource: visit(second ? "v2" : "v1") }],
      link: [{ relation: "next", url: second ? first : u.href + "&page=2" }] });
  });
  const db = workspace();
  await importInto(db);
  assert.deepEqual(db.sources.epic.coverage.Encounter, searched(2, [{ code: "unreadable" }]));
});

test("the popup leaves out searches that only skipped records with no patient, and gives every reason once", () => {
  const db = { ...seed(true), nodes: [], edges: [], sources: { epic: { ...vendors.epic, coverage: {
    Encounter: searched(1, [{ code: "no-patient", count: 2 }]),
    "Observation · laboratory": searched(0, [{ code: "unreachable" }]),
    "Observation · vital-signs": searched(0, [{ code: "unreachable" }]),
    "Condition · problem-list-item": searched(0, [{ code: "http", status: 404 }]),
  } } } };
  assert.deepEqual(gapLines(db, { id: "epic", name: "Epic", incomplete: true }).map((line) => line.words),
    ["3 searches didn’t finish. The portal couldn’t be reached. The portal couldn’t find it. Refresh to try again."]);
});
