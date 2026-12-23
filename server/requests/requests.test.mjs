// Rules about one request: a letter with the test patient's name never leaves, and a fax that reaches the fax service after
// the patient said they sent the letter is kept apart. The fax service is a stand-in on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { webcrypto } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { seed } from "../records/model.mjs";
import { openStore } from "../adapters/store.mjs";
import * as requests from "./service.mjs";
import { stateOf } from "./request-states.mjs";
import { today } from "./requests.test-help.mjs";
import { tempStore } from "./store.test-help.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";
// What a test leaves is cleared newest first, so a store is closed before its folder is removed.
const undo = new WeakMap(), afterwards = (t, work) => { if (!undo.has(t)) { undo.set(t, []); t.after(() => { for (const one of undo.get(t).reverse()) one(); }); } undo.get(t).push(work); };
const place = (t, name) => { const dir = mkdtempSync(path.join(tmpdir(), "throughline-" + name + "-")); afterwards(t, () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); return dir; };
const opened = (t, dir, options) => { const store = openStore(dir, options); afterwards(t, () => store.close()); return store; };

// A fax service that answers the way GotFreeFax documents. A fax waits for the patient's click until `clicked` is set.
// `hold` keeps the first fax's answer back until release().
async function faxService(t) {
  const service = { clicked: false, held: [], arrived: null };
  let arrive;
  service.arrived = new Promise((resolve) => { arrive = resolve; });
  service.release = () => { while (service.held.length) service.held.shift()(); };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { name } = JSON.parse(body).params;
    const answer = (value) => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError: false, content: [{ type: "text", text: JSON.stringify(value) }] } }));
    if (name === "check_fax_status") return answer(service.clicked ? { status: "success", completed_at: new Date().toISOString() } : { status: "awaiting_confirmation" });
    service.held.push(() => answer({ status: "confirmation_required", job_id: "JOB1" }));
    arrive();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const saved = process.env.FAX_URL;
  process.env.FAX_URL = "http://127.0.0.1:" + server.address().port;
  afterwards(t, () => { service.release(); if (saved === undefined) delete process.env.FAX_URL; else process.env.FAX_URL = saved; server.closeAllConnections(); server.close(); });
  return service;
}
const reviewed = async (request, files, method, to) => {
  const seal = requests.preview(request, files).request.seal;
  return Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode([seal, method, to].join("\n")))).toString("hex");
};

test("a letter with the sandbox patient's name cannot be sent", async (t) => {
  const { files: folder } = await tempStore(t, "sandbox");
  const db = seed(true);
  db.patient = "Camila Lopez";
  db.sources.epic = { name: "Epic", sandbox: true, lastSync: "2026-12-13" };
  const ask = { birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", typedSignature: true, scans: true };
  const [made] = await requests.create(db, { ...ask, name: "camila lopez", others: ["Northside"] }, folder), [real] = await requests.create(db, { ...ask, name: "Pat Sample", others: ["Lakeside"] }, folder);
  await assert.rejects(requests.sendFax(db, { id: made, to: "(608) 555-0199" }, folder), /test patient/);
  await assert.rejects(requests.draft(db, made, "request", "records@northside.example", folder), /test patient/);
  assert.match((await requests.draft(db, real, "request", "records@lakeside.example", folder)).toString(), /^X-Unsent: 1/m);
});

test("a fax that reaches the service after \"I Sent It\" is kept, and recorded if the patient lets it go", async (t) => {
  const files = opened(t, place(t, "spare")).files, service = await faxService(t), faxTo = "(608) 555-0199";
  const db = seed(true);
  const [id] = await requests.create(db, { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", others: ["Lakeside"], scans: true, chart: true, typedSignature: true }, files);
  const lakeside = db.recordRequests.find((r) => r.id === id);
  const going = requests.sendFax(db, { id, to: faxTo, digest: await reviewed(lakeside, files, "fax", faxTo) }, files);
  await service.arrived;
  requests.update(db, { id, action: "sent", method: "mail", date: today }, files);
  service.release();
  (await going)(db);
  assert.deepEqual([stateOf(lakeside), lakeside.fax, requests.spareFaxes(lakeside).map(({ job }) => job)], ["sent", undefined, ["JOB1"]], "the request stays sent, and the fax is kept apart");
  assert.equal(requests.spareWaiting(lakeside), true);

  // Not clicked yet: nothing changes.
  (await requests.checkFax(db, { id }, files))(db);
  assert.deepEqual([lakeside.sent.map((item) => item.method), requests.spareWaiting(lakeside)], [["mail"], true]);
  // Clicked: it went, so it is recorded beside the letter sent by mail, and the request is still only sent.
  service.clicked = true;
  assert.deepEqual((await requests.checkFax(db, { id }, files))(db), { status: "sent" });
  assert.deepEqual([stateOf(lakeside), lakeside.sent.map((item) => [item.method, item.to, item.delivered]), lakeside.spareFaxes], ["sent", [["mail", "", undefined], ["fax", faxTo, true]], undefined]);
});
