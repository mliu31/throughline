// The routes for records requests, asked the way the pages ask them: a send must carry what Review and Send showed, a
// request takes only the shape the page sends, and the stopped-partway warning is answered once and saved.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { enter } from "../../tests/enter.mjs";
import { seed } from "../records/model.mjs";
import { root } from "../root.mjs";
import { ask, emailTo, faxTo, freePort, mailbox } from "./requests.test-help.mjs";
import requestRoutes from "./routes.mjs";
import { make, tempStore } from "./stand-ins.test-help.mjs";
import * as requests from "./service.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

// A throughline of its own, on free ports. `inProject` puts its data folder inside the project, as the default one is.
async function app(t, { dev = false, inProject = false } = {}) {
  const dir = await mkdtemp(inProject ? path.join(root, ".aster-test-") : path.join(tmpdir(), "throughline-fixes-"));
  const cache = dev ? await mkdtemp(path.join(tmpdir(), "throughline-vite-")) : "";
  const ports = [await freePort(), await freePort(), await freePort()];
  const env = { ...process.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", PORT: String(ports[0]), SHARE_PORT: String(ports[1]), VIEWER_PORT: String(ports[2]),
    SHARE_BASE_URL: "", RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: "", RECORDS_KEY: "TEST-TEST-TEST-TEST-TEST-TEST-TEST", SMART_ENV: "production",
    ...(dev ? { VITE_CACHE_DIR: cache } : {}) };
  const child = spawn(process.execPath, ["server/server.mjs", ...(dev ? ["--dev"] : [])], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  child.stderr.on("data", (text) => { err += text; });
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) { child.kill(); await once(child, "exit"); }
    for (const folder of [dir, cache].filter(Boolean)) await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  await new Promise((ready, failed) => {
    child.stdout.on("data", (text) => { out += text; if (out.includes("throughline workspace:") && out.includes("Share reader:")) ready(); });
    child.once("exit", () => failed(Error(err)));
  });
  const owner = "http://localhost:" + ports[0];
  return {
    dir, ports, owner, said: () => err,
    get: (p, headers = {}) => fetch(owner + p, { headers, redirect: "manual" }),
    post: async (name, body, cookie) => {
      const r = await fetch(owner + "/api/" + name, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    },
  };
}

test("the server refuses a send that does not carry what Review and Send showed, and saves it as sending before it leaves", async (t) => {
  const box = await mailbox(t, { hold: true }), dir = await mkdtemp(path.join(tmpdir(), "throughline-requests-app-")), port = await freePort();
  const env = { ...process.env, ...box.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", PORT: String(port), SHARE_PORT: String(await freePort()), VIEWER_PORT: String(await freePort()),
    RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: "", SMART_ENV: "production", FAX_URL: "http://127.0.0.1:9" };
  const child = spawn(process.execPath, ["server/server.mjs"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => { if (child.exitCode === null) { child.kill(); await once(child, "exit"); } await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  await new Promise((ready, failed) => { let said = ""; child.stderr.on("data", (text) => { said += text; }); child.stdout.once("data", ready); child.once("exit", () => failed(Error(said))); });
  const owner = "http://localhost:" + port, cookie = await enter(dir);
  const post = async (name, body) => { const r = await fetch(owner + "/api/" + name, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const state = async () => (await (await fetch(owner + "/api/state", { headers: { cookie } })).json()).recordRequests;

  const { body: { ids: [id] } } = await post("request-create", ask("Lakeside"));
  const [written] = await state(), seal = written.preview.request.seal;
  assert.deepEqual([written.state, typeof seal], ["draft", "string"]);
  const digest = (method, to) => createHash("sha256").update([seal, method, to].join("\n")).digest("hex");
  for (const body of [{ id, to: emailTo }, { id, to: emailTo, digest: digest("email", "other@lakeside.example") }, { id, to: emailTo, digest: digest("fax", emailTo) }]) {
    const refused = await post("request-send", body);
    assert.deepEqual([refused.status, refused.body.error], [409, "This letter changed after you read it. Read it again, then send it."]);
  }
  assert.equal(box.letters.length, 0);

  const going = post("request-send", { id, to: emailTo, digest: digest("email", emailTo) });
  await box.arrival(1);
  const [sending] = await state();
  assert.deepEqual([sending.state, sending.outbox.method, sending.outbox.to], ["sending", "email", emailTo], "saved as sending before the mail server answered");
  assert.deepEqual(await post("request-send", { id, to: emailTo, digest: digest("email", emailTo) }), { status: 409, body: { error: "This letter is being sent now." } });
  assert.deepEqual(await post("request-fax", { id, to: faxTo, digest: digest("fax", faxTo) }), { status: 409, body: { error: "This letter is being sent now." } });
  box.release();
  assert.equal((await going).status, 200);
  const [sent] = await state();
  assert.deepEqual([sent.state, sent.outbox, sent.sent.map((s) => s.method), box.letters.length], ["sent", undefined, ["email"], 1]);
  assert.deepEqual(await post("request-update", { id, action: "remove" }), { status: 409, body: { error: "This request was sent, so it stays in your list." } });
});

test("a records request takes only the shape the page sends, so nothing but words reaches the letter", async (t) => {
  const { dir, post, get } = await app(t), cookie = await enter(dir);
  const ask = { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", typedSignature: true, scans: true, chart: true, others: ["Lakeside"] };
  const wrong = [{ phone: {} }, { name: { a: 1 } }, { name: ["Pat"] }, { birthDate: 5 }, { email: { a: 1 } }, { address: { a: 1 } }, { otherNames: 7 },
    { signature: { a: 1 }, typedSignature: false }, { signature: 5, typedSignature: false }, { typedSignature: "yes" }, { others: [1, null, {}] }, { sources: [null] },
    { scans: "true" }, { listScans: 1 }, { delivery: "pigeon" }];
  for (const body of wrong) assert.deepEqual(await post("request-create", { ...ask, ...body }, cookie), { status: 400, body: { error: "Invalid request." } }, JSON.stringify(body));
  const requests = async () => (await (await get("/api/state", { cookie })).json()).recordRequests;
  assert.deepEqual(await requests(), [], "nothing was written");
  // Words outside the shape are dropped, not carried into the request.
  const made = await post("request-create", '{"__proto__":{"name":"Someone Else"},"extra":{"a":1},' + JSON.stringify(ask).slice(1), cookie);
  assert.equal(made.status, 200);
  const [request] = await requests();
  assert.deepEqual([request.person.name, request.person.phone], ["Pat Sample", "555-0100"]);
  const { id } = request;
  for (const body of [{ id, action: "pigeon" }, { id }, { id, action: "missing", missing: { a: 1 } }, { id, action: "way", method: {}, to: "x" },
    { id, action: "way", method: "email", to: ["records@lakeside.example"] }, { id, action: "sent", method: "fax", date: 20260101 }, { id, action: "done", kind: "other" }]) {
    assert.deepEqual(await post("request-update", body, cookie), { status: 400, body: { error: "Invalid request." } }, JSON.stringify(body));
  }
  assert.equal((await post("request-update", { id, action: "way", method: "email", to: "records@lakeside.example" }, cookie)).status, 200);
  assert.deepEqual((await requests())[0].way, { method: "email", to: "records@lakeside.example" });
});

test("once the stopped-partway warning was shown, the bin goes ahead", async (t) => {
  const files = await tempStore(t), db = seed(true), lakeside = await make(db, files);
  // A send from before a restart: saved as going out, and not under way in this run of the app.
  const outbox = { kind: "request", method: "email", to: emailTo, digest: "0".repeat(64), started: new Date().toISOString() };
  lakeside.outbox = { ...outbox };
  assert.throws(() => requests.update(db, { id: lakeside.id, action: "remove" }, files), /stopped partway/);
  assert.equal(lakeside.outbox.checked, true, "that it was said is kept");
  requests.update(db, { id: lakeside.id, action: "remove" }, files);
  assert.deepEqual(db.recordRequests, []);

  // Through the route, the warning is answered and what it changed is saved.
  const north = await make(db, files, "Northside");
  north.outbox = { ...outbox };
  const route = requestRoutes({ files, txt: String, lookFor: () => {}, settleDraft: () => {}, profiles: {}, save: () => {} })["POST /api/request-update"];
  const answer = route.apply(db, { body: { id: north.id, action: "remove" } });
  assert.deepEqual([answer?.status, /stopped partway/.test(answer?.body?.error), north.outbox.checked], [409, true, true]);
  route.apply(db, { body: { id: north.id, action: "remove" } });
  assert.deepEqual(db.recordRequests, []);
});
