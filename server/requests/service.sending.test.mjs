// Sending a records request: a change of address or method after the review, "I Sent It" while a fax is on its way, Done on
// a send that stopped partway, the day a stopped send is dated, and refusals answered as conflicts. Nothing here reaches a
// real mail server or fax service: both are stand-ins on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { webcrypto } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { seed } from "../records/model.mjs";
import { openStore } from "../adapters/store.mjs";
import * as requests from "./service.mjs";
import { stateOf } from "./request-states.mjs";
import { day, emailTo, faxTo, make, today } from "./requests.test-help.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";
const conflict = (words) => (error) => error.status === 409 && words.test(error.message);

async function tempStore(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-fixes-")), store = openStore(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  return { dir, store, files: store.files };
}
// A mail server on this computer. It keeps what it is given and delivers nothing.
async function mailbox(t) {
  const box = { letters: [] };
  const server = net.createServer((socket) => {
    let body = "", reading = false;
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      body += chunk;
      for (;;) {
        const end = reading ? body.indexOf("\r\n.\r\n") : body.indexOf("\r\n");
        if (end < 0) return;
        const part = body.slice(0, end);
        body = body.slice(end + (reading ? 5 : 2));
        if (reading) { reading = false; socket.write("250 ok\r\n"); }
        else if (/^EHLO/i.test(part)) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/i.test(part)) socket.write("235 ok\r\n");
        else if (/^RCPT/i.test(part)) { box.letters.push({ to: part.match(/<(.*)>/)[1] }); socket.write("250 ok\r\n"); }
        else if (/^DATA/i.test(part)) { reading = true; socket.write("354 go\r\n"); }
        else if (/^QUIT/i.test(part)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const keys = ["MAIL_USER", "MAIL_PASSWORD", "MAIL_HOST", "MAIL_PORT"], saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { MAIL_USER: "pat@example.com", MAIL_PASSWORD: "right", MAIL_HOST: "127.0.0.1", MAIL_PORT: String(server.address().port) });
  t.after(() => { for (const key of keys) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; server.close(); });
  return box;
}
// A fax service on this computer that answers the way GotFreeFax documents. `hold` keeps a fax's answer back until release().
async function faxService(t, { hold = false } = {}) {
  const service = { calls: [], held: [], arrived: null };
  let arrive;
  service.arrived = new Promise((resolve) => { arrive = resolve; });
  service.release = () => { while (service.held.length) service.held.shift()(); };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { name } = JSON.parse(body).params;
    service.calls.push(name);
    const reply = () => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError: false, content: [{ type: "text", text: JSON.stringify({ status: "confirmation_required", job_id: "JOB" + service.calls.length }) }] } }));
    if (hold) { service.held.push(reply); arrive(); } else reply();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const saved = process.env.FAX_URL;
  process.env.FAX_URL = "http://127.0.0.1:" + server.address().port;
  t.after(() => { service.release(); if (saved === undefined) delete process.env.FAX_URL; else process.env.FAX_URL = saved; server.close(); });
  return service;
}
// What the page computes from the review it shows (web/src/areas/requests/flow.ts reviewed).
const reviewed = async (request, files, method, to, kind = "request") => {
  const seal = requests.preview(request, files)[kind].seal;
  return Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode([seal, method, to].join("\n")))).toString("hex");
};

test("changing the address or the method after review refuses the send, and nothing goes out", async (t) => {
  const { files } = await tempStore(t), box = await mailbox(t), service = await faxService(t);
  const db = seed(true), lakeside = await make(db, files, "Lakeside"), oldTo = "records@old-address.example";
  const stale = conflict(/^This letter changed after you read it\./);
  requests.update(db, { id: lakeside.id, action: "way", method: "email", to: oldTo }, files);
  const read = await reviewed(lakeside, files, "email", oldTo);

  // A new address, saved after the review was read.
  requests.update(db, { id: lakeside.id, action: "way", method: "email", to: emailTo }, files);
  await assert.rejects(requests.send(db, { id: lakeside.id, to: oldTo, digest: read }, files), stale, "the old address, with the old review");
  // Fax instead of email.
  requests.update(db, { id: lakeside.id, action: "way", method: "fax", to: faxTo }, files);
  await assert.rejects(requests.send(db, { id: lakeside.id, to: oldTo, digest: read }, files), stale, "email, after fax was chosen");
  assert.deepEqual([box.letters.length, service.calls.length, stateOf(lakeside), lakeside.outbox], [0, 0, "ready", undefined], "nothing went out and nothing changed");

  // Read again, it goes where it now says.
  requests.update(db, { id: lakeside.id, action: "way", method: "email", to: emailTo }, files);
  (await requests.send(db, { id: lakeside.id, to: emailTo, digest: await reviewed(lakeside, files, "email", emailTo) }, files))(db);
  assert.deepEqual([box.letters.map((letter) => letter.to), stateOf(lakeside)], [[emailTo], "sent"]);
});

test("\"I Sent It\" while a fax is on its way to the fax service leaves the request sent", async (t) => {
  const { files } = await tempStore(t), service = await faxService(t, { hold: true });
  const db = seed(true), lakeside = await make(db, files, "Lakeside");
  const going = requests.sendFax(db, { id: lakeside.id, to: faxTo, digest: await reviewed(lakeside, files, "fax", faxTo) }, files);
  await service.arrived;
  assert.equal(stateOf(lakeside), "sending");
  requests.update(db, { id: lakeside.id, action: "sent", method: "mail", date: today }, files);
  assert.equal(stateOf(lakeside), "sent");
  service.release();
  (await going)(db);
  assert.deepEqual([stateOf(lakeside), lakeside.fax, lakeside.sent.map((item) => item.method)], ["sent", undefined, ["mail"]], "the fax does not take it back to waiting");
  // So the hospital's answer can be tracked as usual.
  requests.update(db, { id: lakeside.id, action: "extended" }, files);
  requests.update(db, { id: lakeside.id, action: "done" }, files);
  assert.equal(stateOf(lakeside), "done");
});

test("Done on a follow-up whose send stopped partway finishes the request, and Reopen opens it again", async (t) => {
  const { files } = await tempStore(t);
  await mailbox(t);
  const db = seed(true), lakeside = await make(db, files, "Lakeside");
  requests.update(db, { id: lakeside.id, action: "sent", method: "mail", date: today }, files);
  // A follow-up was on its way when the app stopped.
  lakeside.outbox = { kind: "incomplete", method: "email", to: emailTo, digest: "x", started: new Date().toISOString() };
  const digest = await reviewed(lakeside, files, "email", emailTo, "incomplete");
  await assert.rejects(requests.send(db, { id: lakeside.id, kind: "incomplete", to: emailTo, digest }, files), conflict(/stopped partway/));
  assert.equal(lakeside.outbox.checked, true, "the patient was told");

  requests.update(db, { id: lakeside.id, action: "done" }, files);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox], ["done", undefined]);
  assert.throws(() => requests.update(db, { id: lakeside.id, action: "extended" }, files), conflict(/finished\. Reopen it first/));
  requests.update(db, { id: lakeside.id, action: "reopen" }, files);
  assert.equal(stateOf(lakeside), "sent");
  requests.update(db, { id: lakeside.id, action: "extended" }, files);
  assert.equal(stateOf(lakeside), "extended");

  // A request saved finished with a stopped send still beside it opens as it was.
  const north = await make(db, files, "Northside");
  requests.update(db, { id: north.id, action: "sent", method: "mail", date: today }, files);
  Object.assign(north, { extended: true, done: today, outbox: { kind: "late", method: "email", to: emailTo, digest: "x", started: new Date().toISOString(), checked: true } });
  requests.update(db, { id: north.id, action: "reopen" }, files);
  assert.deepEqual([stateOf(north), north.outbox], ["extended", undefined]);
});

test("a stopped send is dated by the patient's own day, not the UTC one", async (t) => {
  // The computer's own zone is put back by name: taking TZ away again leaves Node in Seattle on Windows, and the tests after this one
  // then disagree about today in the hours after midnight anywhere east of it.
  const { files } = await tempStore(t), was = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  t.after(() => { process.env.TZ = was; });
  const db = seed(true), lakeside = await make(db, files, "Lakeside");
  // 7 in the evening of March 4 in Seattle is March 5 in UTC.
  lakeside.outbox = { kind: "request", method: "email", to: emailTo, digest: "x", started: "2026-03-05T03:00:00.000Z" };
  process.env.TZ = "America/Los_Angeles";
  assert.throws(() => requests.update(db, { id: lakeside.id, action: "remove" }, files), conflict(/stopped partway on its way to your email account on March 4, 2026,/));
});

test("a follow-up before the request, and a late notice before it is late, are refused as conflicts", async (t) => {
  const { files } = await tempStore(t), box = await mailbox(t);
  const db = seed(true), lakeside = await make(db, files, "Lakeside");
  await assert.rejects(requests.send(db, { id: lakeside.id, kind: "incomplete", to: emailTo, digest: "x" }, files), conflict(/^Send the request before a follow-up\.$/));
  await assert.rejects(requests.sendFax(db, { id: lakeside.id, kind: "late", to: faxTo, digest: "x" }, files), conflict(/^Send the request before a follow-up\.$/));
  requests.update(db, { id: lakeside.id, action: "sent", method: "mail", date: today }, files);
  await assert.rejects(requests.send(db, { id: lakeside.id, kind: "late", to: emailTo, digest: "x" }, files), conflict(/^This request is not overdue yet\.$/));
  assert.throws(() => requests.update(db, { id: lakeside.id, kind: "late", action: "sent", method: "mail", date: today }, files), conflict(/^This request is not overdue yet\.$/));
  // Once it is late, the notice goes.
  lakeside.created = lakeside.sent[0].date = day(-40);
  (await requests.send(db, { id: lakeside.id, kind: "late", to: emailTo, digest: await reviewed(lakeside, files, "email", emailTo, "late") }, files))(db);
  assert.equal(box.letters.length, 1);
});
