// One run through every portal: the whole app signs in to each one once, and imports on its own only what is clearly the patient's.

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { enter } from "../../tests/enter.mjs";
import { seed } from "./model.mjs";
import * as directory from "../adapters/hospitals/directory.mjs";
import * as gather from "./gather.mjs";

// A server a test runs. One that quits before it is ready says why, instead of leaving the test waiting.
const started = (child) => new Promise((ready, failed) => { let said = ""; child.stderr.on("data", (text) => { said += text; }); child.stdout.once("data", ready); child.once("exit", (code) => failed(Error("The server quit with " + code + ". " + said))); });

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

// Pretend hospitals. Loaded into the app's own process, so the whole run is real except for the portals.
const portals = `
  const people = { north: ["Sample Patient", "1990-01-02"], south: ["SAMPLE Q PATIENT", "1990-01-02"], twin: ["Simple Patient", "1990-01-02"], stranger: ["Sample Patient", "1955-05-05"] };
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input), who = url.hostname.split(".")[0];
    if (who === "broken") return new Response("", { status: 404 });
    if (url.pathname.endsWith("smart-configuration")) return Response.json({ authorization_endpoint: url.origin + "/authorize", token_endpoint: url.origin + "/token" });
    if (url.pathname === "/token") return Response.json({ patient: "p", access_token: who });
    if (url.pathname.endsWith("/Patient/p")) return Response.json({ resourceType: "Patient", id: "p", birthDate: people[who][1], name: [{ text: people[who][0] }] });
    const rad = url.pathname.endsWith("/DiagnosticReport") && url.searchParams.get("category") === "RAD";
    return Response.json({ resourceType: "Bundle", entry: rad ? [{ resource: { resourceType: "DiagnosticReport", id: "mri", status: "final", code: { text: "MRI" }, effectiveDateTime: "2026-01-02",
      category: [{ coding: [{ code: "RAD" }] }], subject: { reference: "Patient/p" } } }] : [] });
  };`;

// Stands in for Jeff, and writes down each passage it is asked about. It is sure of one thing: a note about a knee is a knee problem.
async function jeffStandIn(dir) {
  const worker = path.join(dir, "worker.cjs"), log = path.join(dir, "asked.txt");
  await writeFile(log, "");
  await writeFile(worker, `const fs = require("node:fs"); console.log(JSON.stringify({ hello: "jeff", protocol: 2, model: "stand-in", version: "1", prompt: "test" }));
    require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => { const ask = JSON.parse(line);
      fs.appendFileSync(${JSON.stringify(log)}, ask.record.replaceAll("\\n", " ") + "\\n");
      console.log(JSON.stringify({ id: ask.id, chances: ask.problems.map((name) => name === "knee problem" && /knee/i.test(ask.record) ? 0.9 : 0.1) })); });`);
  return { command: '"' + process.execPath + '" "' + worker + '"', async asked(state) {
    for (let i = 0; i < 200 && (await state()).suggesting; i++) await new Promise((r) => setTimeout(r, 25));
    const lines = (await readFile(log, "utf8")).trim();
    await writeFile(log, "");
    return lines ? lines.split("\n").sort() : [];
  } };
}

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const p = server.address().port;
  await new Promise((r) => server.close(r));
  return p;
}

test("one run signs in to each portal once, imports what is clearly the patient's, and stops to ask about the rest", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-run-")), port = await freePort(), db = seed(true), ids = {};
  db.sources = {};
  for (const name of ["north", "south", "broken", "twin", "stranger", "last"]) {
    const issuer = "https://" + name + ".example/R4";
    ids[name] = directory.connectionId("epic", issuer);
    db.sources[ids[name]] = { name, vendor: "Epic", platform: "epic", issuer, mode: "Unconnected", lastSync: null };
  }
  db.nodes.push({ id: "mine", kind: "visit", source: "journal", title: "Clinic", text: "I feel tired", date: "2026-01-05" });
  await writeFile(path.join(dir, "personal.json"), JSON.stringify(db));
  const jeffs = await jeffStandIn(dir);
  const child = spawn(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(portals), "server/server.mjs"], { env: { ...process.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", SMART_ENV: "production",
    JEFF_COMMAND: jeffs.command, EPIC_CLIENT_ID: "unit-test", EPIC_SCOPES: "", DIRECTORY_REFRESH: "off", PORT: String(port), SHARE_PORT: String(await freePort()), VIEWER_PORT: String(await freePort()) }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => {
    const done = once(child, "exit");
    child.kill();
    await done;
    await rm(dir, { recursive: true, force: true });
  });
  await started(child);
  const owner = "http://127.0.0.1:" + port, cookie = await enter(dir);
  const post = async (p, b) => {
    const res = await fetch(owner + "/api/" + p, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: JSON.stringify(b) });
    return { status: res.status, ...(await res.json()) };
  };
  const state = async () => (await fetch(owner + "/api/state", { headers: { cookie } })).json();
  const signIn = async (url, answer = "code=c") => (await fetch(owner + "/oauth/import?" + answer + "&state=" + new URL(url).searchParams.get("state"), { headers: { cookie }, redirect: "manual" })).headers.get("location");
  const saved = (s) => s.nodes.filter((n) => n.source && n.source !== "journal");
  const at = async () => (await state()).gather.items.map((item) => item.status);

  assert.equal((await state()).gather, null);
  assert.equal((await post("gather-next", {})).status, 400);
  assert.equal((await post("gather-start", { sources: ["constructor"] })).status, 400);
  await post("gather-start", { sources: [ids.north, ids.south, ids.broken, ids.twin, ids.stranger, ids.last] });

  // The first portal tells the app who the patient is, so the patient checks it.
  const first = await post("gather-next", {});
  assert.equal(new URL(first.url).host, "north.example");
  const ask = await signIn(first.url);
  assert.match(ask, /^\/\?import=/);
  assert.equal(saved(await state()).length, 0, "nothing is saved before the check");
  const key = ask.split("=")[1];
  assert.equal((await post("gather-next", {})).confirm, key, "a closed window can be picked up again");
  assert.equal((await post("confirm", { key })).gather, true);

  // The second is clearly the same person. One sign-in is all it takes, even if the page is loaded twice.
  const second = await post("gather-next", {});
  assert.equal(new URL(second.url).host, "south.example");
  assert.deepEqual([await signIn(second.url), await signIn(second.url)], ["/?gather=1", "/?gather=1"]);
  assert.deepEqual(await at(), ["done", "done", "waiting", "waiting", "waiting", "waiting"]);

  // A hospital that does not answer is passed over. A twin shares a birth date, so the patient is asked.
  const third = await post("gather-next", {});
  assert.equal(new URL(third.url).host, "twin.example");
  assert.match(await signIn(third.url), /^\/\?import=/);
  const fourth = await post("gather-next", { skip: ids.twin });
  assert.equal(new URL(fourth.url).host, "stranger.example");
  assert.equal(await signIn(fourth.url), "/?gather=1");
  const skipLast = await post("gather-next", { skip: ids.last });
  assert.deepEqual([skipLast.url, skipLast.confirm], [undefined, undefined]);

  const end = await state();
  assert.deepEqual(end.gather.items.map((item) => item.status), ["done", "done", "failed", "skipped", "failed", "skipped"]);
  assert.equal(end.gather.items[2].message, "Its system isn’t working right now. Try again later.", "no error number reaches the patient");
  assert.match(end.gather.items[4].message, /birth date differs/);
  assert.equal(end.gather.finished, true);
  assert.deepEqual([end.gather.items[0].records, end.gather.items[0].added], [1, 1]);
  assert.deepEqual([...new Set(saved(end).map((n) => n.source))].sort(), [ids.north, ids.south].sort(), "nobody else's records are saved");
  assert.deepEqual([end.missingScans[ids.north], end.missingScans[ids.twin]], [1, 0]);
  assert.ok(!JSON.stringify(end.gather).includes(new URL(first.url).searchParams.get("state")), "sign-in secrets stay on the server");

  // Jeff read at the import. A problem added since waits for the next one, even one that brings nothing new.
  assert.ok((await jeffs.asked(state)).some((line) => line.includes("I feel tired")));
  await post("entries", { kind: "problem", title: "Worn out", text: "Worn out", date: "2026-03-06" });
  assert.deepEqual(await jeffs.asked(state), []);

  // Running it again refreshes without asking. A refused sign-in is reported, and a stopped run keeps what it has.
  await post("gather-start", { sources: [ids.north, ids.south, ids.twin] });
  assert.equal(await signIn((await post("gather-next", {})).url), "/?gather=1");
  assert.deepEqual([(await state()).gather.items[0].added, saved(await state()).length], [0, 2]);
  assert.ok((await jeffs.asked(state)).some((line) => line.includes("I feel tired")), "a refresh has Jeff read the visits with no problem on them");
  assert.equal(await signIn((await post("gather-next", {})).url, "error=access_denied"), "/?gather=1");
  await post("gather-stop", {});
  assert.deepEqual(await at(), ["done", "failed", "skipped"]);
  await post("gather-clear", {});
  assert.equal((await state()).gather, null);
  // Connecting one hospital by itself still asks, as before.
  assert.match(await signIn((await post("connect", { source: ids.south })).url), /^\/\?import=/);
  await post("workspace", { open: "demo" });
  assert.equal((await post("gather-start", { sources: [ids.north] })).status, 400);
});

test("a run imports without asking only for the same first name and birth date", () => {
  const db = { patient: "Zoë Sample", birthDate: "1990-01-02" }, same = (name, dob = "1990-01-02") => gather.samePerson(db, { name, dob });
  assert.deepEqual([same("ZOE A SAMPLE"), same("Zoe Newname"), same("Chloe Sample"), same("Zoë Sample", "1990-01-03"), same("Zoë Sample", ""), same("")], [true, true, false, false, false, false]);
  assert.equal(gather.samePerson({ patient: "My workspace" }, { name: "My Sample", dob: undefined }), false);
});
