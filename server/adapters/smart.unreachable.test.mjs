// Imports against stand-in FHIR servers that go wrong in ways a review found: a source too busy to answer, file reads that
// cannot reach it, a re-import that lists a note's files in another order, and paging that leads back to itself.
import test from "node:test";
import assert from "node:assert/strict";
import * as smart from "./smart.mjs";
import { importFailure, refusal } from "../../shared/words.js";
import { pid, birthDate, identity, bundle, status, labelOf, isFile, earlier, workspace, importInto } from "./smart.test-help.mjs";

const visit = (id) => ({ resourceType: "Encounter", id, subject: { reference: "Patient/" + pid }, period: { start: "2026-03-01" } });
const doc = (id, attachments) => ({
  resourceType: "DocumentReference", id, subject: { reference: "Patient/" + pid }, date: "2026-03-01", description: "Note " + id,
  content: attachments.map((attachment) => ({ attachment })),
});
const words = (text, type = "text/plain") => new Response(text, { headers: { "content-type": type } });
const sum = (list) => list.reduce((a, b) => a + b, 0);
const busyWords = "The portal was too busy. Refresh to try again.", unreachableWords = "The portal couldn’t be reached. Refresh to try again.";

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
  return { reads, waited };
}

test("a source too busy to answer is not asked search after search, and one run waits a few minutes at most", async (t) => {
  let busy = () => false;
  const { reads, waited } = standIn(t, (u) => {
    if (busy(labelOf(u))) return status(503, { "retry-after": "30" });
    if (labelOf(u) === "Encounter") return bundle(visit("v1"));
  });
  const db = workspace();
  await importInto(db);
  const order = [...new Set(reads.map(labelOf))];
  const first = structuredClone(db.sources.epic);

  // Busy at every search: three searches, and nothing more is asked.
  busy = () => true;
  reads.length = 0;
  waited.length = 0;
  const before = structuredClone(db.sources.epic);
  await assert.rejects(importInto(db), { message: importFailure.nothing });
  assert.deepEqual([...new Set(reads.map(labelOf))], order.slice(0, 3), "three searches");
  assert.ok(reads.length <= 9, "each asked three times at most");
  assert.ok(sum(waited) <= smart.retry.patience, "the waits fit the run's patience");
  assert.deepEqual(db.sources.epic, before);

  // Busy after the second search: the searches asked say what they were told, and those not asked say why.
  busy = (label) => order.indexOf(label) >= 2;
  db.sources.epic.lastSync = earlier;
  reads.length = 0;
  const done = await importInto(db), { coverage, lastSync } = db.sources.epic;
  assert.deepEqual([...new Set(reads.map(labelOf))], order.slice(0, 5));
  for (const label of order.slice(0, 2)) assert.deepEqual(coverage[label], first.coverage[label], label);
  for (const label of order.slice(2, 5)) assert.deepEqual(coverage[label], { got: 0, complete: false, reasons: [{ code: "http", status: 503 }] }, label);
  for (const label of order.slice(5)) assert.deepEqual(coverage[label], { got: 0, complete: false, reasons: [{ code: "busy" }] }, label);
  assert.equal(refusal(coverage[order.at(-1)]), busyWords);
  assert.equal(lastSync, earlier, "a run cut short is no fresh refresh");
  assert.equal(done.incomplete, true);

  // Busy at every other search: no three in a row, but once the run's patience is spent the next busy answer stops it.
  busy = (label) => order.indexOf(label) % 2 === 1;
  reads.length = 0;
  waited.length = 0;
  await importInto(db);
  assert.ok(sum(waited) <= smart.retry.patience, "waited " + sum(waited) + " ms");
  const asked = [...new Set(reads.map(labelOf))];
  assert.ok(asked.length < order.length, "the run stopped early");
  assert.deepEqual(asked, order.slice(0, asked.length));
  assert.deepEqual(db.sources.epic.coverage[order.at(-1)], { got: 0, complete: false, reasons: [{ code: "busy" }] });
  assert.equal(db.sources.epic.lastSync, earlier);
});

test("a file the source cannot be reached for leaves its search incomplete, and does not stop the run", async (t) => {
  let files = () => words("Seen for a sore knee.");
  const { reads } = standIn(t, (u) => {
    if (isFile(u)) return files(u);
    if (labelOf(u) === "Encounter") return bundle(visit("v1"));
    if (labelOf(u) === "DocumentReference · clinical-note") {
      return bundle(...Array.from({ length: 20 }, (_, i) => doc("d" + i, [{ contentType: "text/plain", url: "Binary/b" + i, title: "Note" }])));
    }
  });
  const db = workspace();
  await importInto(db);
  const order = [...new Set(reads.filter((u) => !isFile(u)).map(labelOf))], notes = "DocumentReference · clinical-note";

  // Every file read fails on the network. Each is asked three times, and the searches after them are still asked: only
  // searches and lookups count toward stopping a run.
  files = () => { throw new TypeError("fetch failed"); };
  db.sources.epic.lastSync = earlier;
  reads.length = 0;
  const done = await importInto(db), { coverage, lastSync } = db.sources.epic;
  assert.equal(reads.filter(isFile).length, 60);
  assert.deepEqual(coverage[notes], { got: 20, complete: false, reasons: [{ code: "unreachable" }] });
  for (const label of order.slice(order.indexOf(notes) + 1)) assert.equal(coverage[label].complete, true, label);
  assert.notEqual(lastSync, earlier, "every search was asked");
  assert.equal(done.incomplete, true);
  assert.ok(db.nodes.flatMap((n) => n.attachments || []).every((a) => a.available), "the files that opened last time stay");
  // Read for the first time, each says why in the patient's words.
  const fresh = workspace();
  await importInto(fresh);
  const reasons = fresh.nodes.flatMap((n) => n.attachments || []).map((a) => a.reason);
  assert.equal(reasons.length, 20);
  for (const reason of reasons) {
    assert.doesNotMatch(reason, /fetch failed/i);
    assert.equal(refusal(reason), unreachableWords);
  }
  // A file saved by an older import with the network's own words reads the same.
  assert.equal(refusal("fetch failed"), unreachableWords);

  // One file that cannot be reached, among files that open, does not stop the run. Its search is incomplete.
  files = (u) => u.pathname.endsWith("/b3") ? (() => { throw new TypeError("fetch failed"); })() : words("Seen for a sore knee.");
  db.sources.epic.lastSync = earlier;
  await importInto(db);
  assert.deepEqual(db.sources.epic.coverage[notes], { got: 20, complete: false, reasons: [{ code: "unreachable" }] });
  assert.ok(Object.entries(db.sources.epic.coverage).every(([label, value]) => label === notes || label === "ServiceRequest" || value.complete), "nothing else was cut");
  assert.notEqual(db.sources.epic.lastSync, earlier, "every search was asked");

  // A file the source refused is an answer: it keeps the source's status, which is worded where it is shown, and its
  // search came back whole.
  files = (u) => u.pathname.endsWith("/b3") ? status(403) : words("Seen for a sore knee.");
  const refused = workspace();
  await importInto(refused);
  const file = refused.nodes.find((n) => n.id.endsWith("/DocumentReference/d3")).attachments[0];
  assert.equal(file.reason, "Attachment returned HTTP 403");
  assert.equal(refusal(file.reason), "The portal didn’t allow it.");
  assert.deepEqual(refused.sources.epic.coverage[notes], { got: 20, complete: true, reasons: [] });
});

test("a re-import keeps a file that opened before in its own place, matched by where it came from", async (t) => {
  let second = false, listed = [];
  standIn(t, (u) => {
    if (isFile(u)) {
      if (!second) return words(u.pathname.endsWith("bA") ? "file A words" : "file B words");
      return u.pathname.endsWith("bA") ? status(500) : words("file B words");
    }
    if (labelOf(u) === "DocumentReference · clinical-note") return bundle(doc("d1", listed));
  });
  const text = (a) => a.available ? Buffer.from(a.data, "base64").toString() : "";
  const saved = (db) => db.nodes.find((n) => n.id.endsWith("/DocumentReference/d1"));

  // Two untitled files by link, listed in the other order, and the one that opened before fails.
  const a = { contentType: "text/plain", url: "Binary/bA" }, b = { contentType: "text/plain", url: "Binary/bB" };
  let db = workspace();
  listed = [a, b];
  second = false;
  await importInto(db);
  listed = [b, a];
  second = true;
  await importInto(db);
  assert.deepEqual(saved(db).attachments.map(text), ["file B words", "file A words"]);
  assert.equal(saved(db).text, "file B words", "the note's words are its first file's");

  // Files sent inside the record, with the hash the source gave of each. The second time one comes with no file.
  const data = (words) => Buffer.from(words).toString("base64");
  const inline = (words, hash) => ({ contentType: "text/plain", data: data(words), hash });
  db = workspace();
  listed = [inline("file A words", "hashA"), inline("file B words", "hashB")];
  await importInto(db);
  listed = [inline("file B words", "hashB"), { contentType: "text/plain", hash: "hashA" }];
  await importInto(db);
  assert.deepEqual(saved(db).attachments.map(text), ["file B words", "file A words"]);

  // With neither a link nor a hash, nothing says which file is which. A place in the list alone is not enough.
  db = workspace();
  listed = [inline("file A words"), inline("file B words")];
  await importInto(db);
  listed = [inline("file B words"), { contentType: "text/plain" }];
  await importInto(db);
  assert.deepEqual(saved(db).attachments.map(text), ["file B words", ""]);
});

test("a next link that leads back to a page already read is unreadable, and pages past the limit read as the limit", async (t) => {
  let page = (u) => Response.json({ resourceType: "Bundle", entry: [{ resource: visit("v1") }], link: [{ relation: "next", url: u.href }] });
  const { reads } = standIn(t, (u) => labelOf(u) === "Encounter" ? page(u) : undefined);
  const db = workspace();
  await importInto(db);
  assert.deepEqual(db.sources.epic.coverage.Encounter, { got: 1, complete: false, reasons: [{ code: "unreadable" }] });

  // A source whose pages never end is read up to the limit.
  page = (u) => {
    const n = Number(u.searchParams.get("page") || 0), next = new URL(u.href);
    next.searchParams.set("page", n + 1);
    return Response.json({ resourceType: "Bundle", entry: [{ resource: visit("v" + n) }], link: [{ relation: "next", url: next.href }] });
  };
  reads.length = 0;
  await importInto(db);
  assert.equal(reads.filter((u) => labelOf(u) === "Encounter").length, 100);
  assert.deepEqual(db.sources.epic.coverage.Encounter, { got: 100, complete: false, reasons: [{ code: "limit" }] });
  assert.equal(refusal(db.sources.epic.coverage.Encounter), "There were too many to fetch in one go.");
});

test("a source that slows the app down a little finishes, one that answers everything late is stopped, and one that stops after all was asked is refreshed", async (t) => {
  // Every read is first told to wait a few seconds. The whole import fits the run's patience.
  const tries = new Map();
  let throttle = "3", busyVisits = false;
  const { reads, waited } = standIn(t, (u) => {
    const n = (tries.get(u.href) || 0) + 1;
    tries.set(u.href, n);
    if (throttle && n === 1) return status(429, { "retry-after": throttle });
    const id = /\/Encounter\/(e\d)$/.exec(u.pathname)?.[1];
    if (id) return busyVisits && ["e0", "e1", "e2"].includes(id) ? status(503) : Response.json(visit(id));
    if (busyVisits && labelOf(u) === "DocumentReference · clinical-note") {
      return bundle(...["e0", "e1", "e2", "e3", "e4", "e5"].map((e, i) => ({ ...doc("d" + i, []), context: { encounter: [{ reference: "Encounter/" + e }] } })));
    }
  });
  const db = workspace();
  db.sources.epic.lastSync = earlier;
  await importInto(db);
  assert.ok(Object.values(db.sources.epic.coverage).every((value) => value.complete || value.reasons[0].code === "not-configured"));
  assert.notEqual(db.sources.epic.lastSync, earlier);

  // Every read is answered only after the longest wait. The run spends its patience and stops: it never sits for long.
  throttle = "30";
  tries.clear();
  reads.length = 0;
  waited.length = 0;
  db.sources.epic.lastSync = earlier;
  await importInto(db);
  assert.ok(sum(waited) <= smart.retry.patience, "waited " + sum(waited) + " ms");
  const asked = [...new Set(reads.map(labelOf))], all = Object.keys(db.sources.epic.coverage).filter((label) => label !== "ServiceRequest");
  assert.ok(asked.length < all.length, "the run stopped early");
  assert.deepEqual(db.sources.epic.coverage[all.at(-1)], { got: 0, complete: false, reasons: [{ code: "busy" }] });
  assert.equal(db.sources.epic.lastSync, earlier);

  // The last three reads of the run, visits the notes point to, are too busy to answer. Nothing was left unasked, so
  // the run is a fresh refresh, and the visits say why they are missing.
  throttle = false;
  busyVisits = true;
  db.sources.epic.lastSync = earlier;
  await importInto(db);
  assert.deepEqual(db.sources.epic.coverage["Referenced visits"], { got: 3, of: 6, complete: false, reasons: [{ code: "http", status: 503 }] });
  assert.notEqual(db.sources.epic.lastSync, earlier);
});

test("a file is kept by where it came from, written either way, and one link served two ways keeps both", async (t) => {
  let failing = false, listed = [];
  const { reads } = standIn(t, (u, _, init) => {
    if (isFile(u)) {
      if (failing) throw new TypeError("fetch failed");
      return init.headers.Accept === "text/html" ? words("<p>the note</p>", "text/html") : words("the note", "text/plain");
    }
    if (labelOf(u) === "DocumentReference · clinical-note") return bundle(doc("d1", listed()));
  });
  const text = (a) => a.available ? Buffer.from(a.data, "base64").toString() : "";
  const saved = (db) => db.nodes.find((n) => n.id.endsWith("/DocumentReference/d1"));
  // One link, as a web page and as plain text.
  let db = workspace();
  listed = () => [{ contentType: "text/html", url: "Binary/e1" }, { contentType: "text/plain", url: "Binary/e1" }];
  await importInto(db);
  failing = true;
  await importInto(db);
  assert.deepEqual(saved(db).attachments.map(text), ["<p>the note</p>", "the note"]);
  // A link sent as a path the first time and as a full address the next.
  failing = false;
  db = workspace();
  listed = () => [{ contentType: "text/plain", url: "Binary/bA" }];
  await importInto(db);
  const base = reads.find(isFile).href.replace(/\/Binary\/.*$/, "");
  listed = () => [{ contentType: "text/plain", url: base + "/Binary/bA" }];
  failing = true;
  await importInto(db);
  assert.deepEqual(saved(db).attachments.map(text), ["the note"]);
});

test("a file the source sends on to another site is an answer, and old saved reasons read in the patient's words", async (t) => {
  const redirect = () => { throw Object.assign(new TypeError("fetch failed"), { cause: new Error("unexpected redirect") }); };
  const { reads } = standIn(t, (u) => {
    if (isFile(u)) redirect();
    if (labelOf(u) === "DocumentReference · clinical-note") return bundle(...Array.from({ length: 5 }, (_, i) => doc("d" + i, [{ contentType: "text/plain", url: "Binary/b" + i }])));
  });
  const db = workspace();
  await importInto(db);
  assert.equal(reads.filter(isFile).length, 5, "each asked once, and the run went on");
  assert.deepEqual(db.sources.epic.coverage["DocumentReference · clinical-note"], { got: 5, complete: true, reasons: [] });
  const file = db.nodes.find((n) => n.id.endsWith("/DocumentReference/d0")).attachments[0];
  assert.equal(file.reason, "External attachment was not retrieved");
  for (const said of ["fetch failed", "terminated", "other side closed", "read ECONNRESET", "getaddrinfo ENOTFOUND fhir.example", "The operation was aborted due to timeout"]) {
    assert.equal(refusal(said), unreachableWords, said);
  }
  for (const said of ["Unexpected token < in JSON at position 0", "Unexpected non-whitespace character after JSON at position 4", "\"<html>\" is not valid JSON"]) {
    assert.equal(refusal(said), "The portal’s answer couldn’t be read. Refresh to try again.", said);
  }
});

test("a connection that drops partway through an answer is a source that cannot be reached", async (t) => {
  const cutOff = () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("{"));
      controller.error(Object.assign(new TypeError("terminated"), { cause: Object.assign(new Error("other side closed"), { name: "SocketError", code: "UND_ERR_SOCKET" }) }));
    },
  }), { headers: { "content-type": "text/plain" } });
  let searches = false;
  const { reads } = standIn(t, (u) => {
    if (isFile(u)) return cutOff();
    if (searches && labelOf(u) !== "Encounter") return cutOff();
    if (labelOf(u) === "Encounter") return bundle(visit("v1"));
    if (labelOf(u) === "DocumentReference · clinical-note") return bundle(...Array.from({ length: 20 }, (_, i) => doc("d" + i, [{ contentType: "text/plain", url: "Binary/b" + i }])));
  });
  // Every file's answer is cut off: each is asked three times, its search is incomplete, and the run goes on.
  const db = workspace();
  db.sources.epic.lastSync = earlier;
  await importInto(db);
  assert.equal(reads.filter(isFile).length, 60);
  assert.deepEqual(db.sources.epic.coverage["DocumentReference · clinical-note"], { got: 20, complete: false, reasons: [{ code: "unreachable" }] });
  assert.notEqual(db.sources.epic.lastSync, earlier);
  assert.equal(refusal(db.nodes.find((n) => n.id.endsWith("/DocumentReference/d0")).attachments[0].reason), unreachableWords);
  // Every search's answer after the first is cut off: three more searches, and the run stops.
  searches = true;
  reads.length = 0;
  db.sources.epic.lastSync = earlier;
  await importInto(db);
  assert.equal(new Set(reads.map(labelOf)).size, 4);
  assert.equal(db.sources.epic.lastSync, earlier);
});
