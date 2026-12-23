// What an agent can do with records requests through its tools: read them, and write a checked draft for the patient to
// review. It never sends, never changes the records and never leaves a file beside them.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { seed } from "../records/model.mjs";
import { openStore } from "../adapters/store.mjs";
import { root } from "../root.mjs";
import { draftsOnly, listDrafts, removeDraft } from "./drafts.mjs";
import { emailTo, person, today } from "./requests.test-help.mjs";
import { fileNames, inStore } from "./store.test-help.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

test("an agent can draft a records request, and only the patient can send it", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-drafts-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = seed(true);
  db.sources.north = { name: "Northside" };
  db.recordRequests = [{ id: "sent", hospital: "Lakeside", sent: [{ kind: "request", method: "fax", date: "2026-12-01", to: "555-010-0100" }], person: { address: "PRIVATE-ADDRESS" } }];
  inStore(dir, (store) => store.save("personal", db));
  const before = JSON.stringify(db);
  const agent = (calls, profile = "personal") => {
    const r = spawnSync(process.execPath, ["mcp.mjs"], { encoding: "utf8", env: { ...process.env, ASTER_PROFILE: profile, ASTER_DATA: dir },
      input: [["initialize", {}], ...calls.map(([name, args]) => ["tools/call", { name, arguments: args }])].map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split("\n").slice(1).map((s) => JSON.parse(s).result).map((result) => result.isError ? result.content[0].text : JSON.parse(result.content[0].text));
  };
  const good = { hospital: "northside", method: "email", to: "records@northside.example", page: "https://www.northside.example/records", quote: "Email us\nat records@northside.example" };
  const bad = [{ ...good, to: "a@b.example, c@d.example" }, { ...good, page: "http://northside.example" }, { ...good, page: "javascript:alert(1)" }, { ...good, page: "https://northside.example@evil.example/" }, { ...good, page: undefined },
    { ...good, method: "fax", to: "call us" }, { ...good, method: "online form", to: "javascript:alert(1)" }, { ...good, method: "carrier pigeon" }, { hospital: "x", scans: false, chart: false }, { hospital: "x", scans: "yes" }, { hospital: "x", send: true }, { hospital: "lakeside" }];
  for (const answer of agent(bad.map((args) => ["draft_record_request", args]))) assert.equal(typeof answer, "string");
  assert.deepEqual(inStore(dir, ({ files }) => listDrafts(files)), [], "a refused draft leaves nothing behind");
  const [first, , , list] = agent([["draft_record_request", good], ["draft_record_request", { ...good, to: "records@elsewhere.example", chart: false }], ["draft_record_request", { ...good, method: "fax", to: "(555) 010-0100", note: "Listed for providers" }], ["list_record_requests", {}]]);
  assert.deepEqual([first.draft.hospital, first.draft.contacts[0].quote, first.draft.contacts[0].otherSite], ["Northside", "Email us at records@northside.example", undefined]);
  // The same method again replaces the address, another method joins it, and an address on another website is marked.
  assert.deepEqual(list.waitingForPatient.map((d) => [d.hospital, d.wants, ...d.contacts.map((c) => [c.to, c.otherSite, c.note])]), [["Northside", { scans: true, chart: false }, ["records@elsewhere.example", true, undefined], ["(555) 010-0100", undefined, "Listed for providers"]]]);
  assert.deepEqual(list.requests, [{ hospital: "Lakeside", status: "sent", sent: [{ kind: "request", method: "fax", date: "2026-12-01" }] }]);
  assert.ok(!JSON.stringify(list).includes("PRIVATE-ADDRESS"));
  assert.match(agent([["draft_record_request", good]], "demo")[0], /personal workspace/);
  assert.equal(inStore(dir, (store) => JSON.stringify(store.load("personal"))), before, "the agent never writes the patient's records");
  // A file placed there by another program is checked again before anyone sees it.
  inStore(dir, ({ files }) => {
    const [name] = fileNames(files), planted = JSON.parse(files.read(name));
    files.write(name, Buffer.from(JSON.stringify({ ...planted, contacts: [{ ...planted.contacts[0], page: "javascript:alert(1)" }] })));
    files.write("draft/" + "0".repeat(24) + ".json", Buffer.from("{"));
    assert.deepEqual(listDrafts(files), []);
    assert.throws(() => removeDraft(files, "../personal"), /not found/);
  });
});

test("the agent's tools only read the records, never create a file, and write nothing but a checked draft", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-requests-mcp-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const agent = (calls) => {
    const r = spawnSync(process.execPath, ["mcp.mjs"], { cwd: root, encoding: "utf8", env: { ...process.env, ASTER_PROFILE: "personal", ASTER_DATA: dir },
      input: [["initialize", {}], ...calls.map(([name, args]) => ["tools/call", { name, arguments: args }])].map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split("\n").slice(1).map((s) => JSON.parse(s).result).map((result) => result.isError ? result.content[0].text : JSON.parse(result.content[0].text));
  };
  const good = { hospital: "Lakeside", method: "email", to: emailTo, page: "https://www.lakeside.example/records", quote: "Email " + emailTo };
  // No records here yet: the tools answer, and leave no file behind.
  const [list, refused] = agent([["list_record_requests", {}], ["draft_record_request", good]]);
  assert.deepEqual([list.requests, list.waitingForPatient], [[], []]);
  assert.match(refused, /Open throughline once first/);
  assert.equal(existsSync(path.join(dir, "throughline.db")), false);

  // With records: a draft is written, and nothing else changes.
  const db = seed(true);
  db.recordRequests = [{ id: "out", hospital: "Northside", created: today, person, sent: [], outbox: { kind: "request", method: "email", to: "a@north.example", started: new Date().toISOString() } }];
  const store = openStore(dir);
  store.save("personal", db);
  const before = JSON.stringify(store.load("personal"));
  store.close();
  const [drafted, , listed] = agent([["draft_record_request", good], ["draft_record_request", { hospital: "Northside" }], ["list_record_requests", {}]]);
  assert.equal(drafted.draft.hospital, "Lakeside");
  assert.deepEqual(listed.requests, [{ hospital: "Northside", status: "being sent", sent: [] }]);
  assert.deepEqual(listed.waitingForPatient.map((d) => d.hospital), ["Lakeside"]);
  const after = openStore(dir, { readonly: true });
  assert.equal(JSON.stringify(after.load("personal")), before, "the records themselves are untouched");
  assert.deepEqual(after.files.list("").map(({ name }) => name), ["draft/" + listDrafts(after.files)[0].id + ".json"]);
  // A read-only store cannot be written, and the draft path takes only drafts.
  assert.throws(() => after.save("personal", { ...db, patient: "Someone Else" }), /readonly|read-only/i);
  assert.throws(() => after.files.write("draft/" + "a".repeat(24) + ".json", Buffer.from("{}")), /readonly|read-only/i);
  after.close();
  const desk = openStore(dir);
  for (const name of ["paper/x", "letter/x-request.pdf", "draft/../paper/x", "draft/x.json"]) assert.throws(() => draftsOnly(desk.files).write(name, Buffer.from("{}")), /Only drafts/);
  desk.close();
});
