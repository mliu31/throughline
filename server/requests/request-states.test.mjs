// Records requests as a state machine: every transition, email and fax never both at once, a letter that changed after the
// patient read it is refused, and a send cut off partway is never sent again without the patient knowing. Nothing here reaches
// a real mail server or fax service: both are stand-ins on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { webcrypto } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { seed } from "../records/model.mjs";
import { openStore } from "../adapters/store.mjs";
import * as requests from "./service.mjs";
import { events, refusal, stateOf, states } from "./request-states.mjs";
import { ask, day, digest, emailTo, fax, faxTo, mailbox, make, person, today } from "./requests.test-help.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

async function tempStore(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-requests-")), store = openStore(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  return { dir, store, files: store.files };
}
// Mail settings for this test only.
function useMail(t, env) {
  const keys = ["MAIL_USER", "MAIL_PASSWORD", "MAIL_HOST", "MAIL_PORT"], saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  t.after(() => { for (const key of keys) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; });
  Object.assign(process.env, env);
}
// A fax service on this computer. It answers the way GotFreeFax documents, and faxes nothing.
async function faxService(t) {
  const service = { calls: [], reply: [{ status: "confirmation_required", job_id: "JOBONE1" }] };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { name, arguments: args } = JSON.parse(body).params;
    service.calls.push([name, args]);
    const [answer, isError = false] = service.reply;
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError, content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }] } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const saved = process.env.FAX_URL;
  process.env.FAX_URL = "http://127.0.0.1:" + server.address().port;
  t.after(() => { if (saved === undefined) delete process.env.FAX_URL; else process.env.FAX_URL = saved; server.close(); });
  return service;
}
const email = (db, files, request, kind = "request", to = emailTo) => requests.send(db, { id: request.id, kind, to, digest: digest(db, files, request, "email", to, kind) }, files);
const overdue = (request) => { request.created = request.sent[0].date = day(-40); };

test("every event is allowed from exactly the states the diagram says, and refused in words a person can read", () => {
  const base = { id: "r", hospital: "Lakeside", created: day(-40), person, sent: [] }, gone = { kind: "request", method: "email", date: day(-40), to: emailTo };
  const sent = { ...base, sent: [gone] }, outbox = { kind: "request", method: "email", to: emailTo, started: new Date().toISOString() }, fax = { status: "pending", date: today, job: "J1", kind: "request", to: faxTo };
  // A request in each state. "sending" and "waiting" happen before the request is sent, and again for a follow-up after it.
  const fixtures = {
    draft: base, ready: { ...base, way: { method: "fax", to: faxTo } }, sending: { ...base, outbox }, waiting: { ...base, fax }, sent, extended: { ...sent, extended: true }, done: { ...sent, done: today },
    "sending a follow-up": { ...sent, outbox: { ...outbox, kind: "late" } }, "waiting on a follow-up": { ...sent, fax: { ...fax, kind: "incomplete" } },
  };
  for (const [name, request] of Object.entries(fixtures)) assert.equal(stateOf(request), name.split(" ")[0] === "sending" ? "sending" : name.split(" ")[0] === "waiting" ? "waiting" : name, name);
  // A fax past its link's five days still waits until the fax service says it was never clicked. An old request saved before
  // the outbox existed reads as it always did.
  assert.equal(stateOf({ ...base, fax: { ...fax, date: day(-6) } }), "waiting");
  assert.equal(stateOf({ ...base, contact: emailTo }), "ready");
  assert.equal(stateOf({ id: "old", hospital: "Lakeside", sent: [gone] }), "sent");

  const allowed = {
    write: ["draft", "ready"], choose: ["draft", "ready", "sent", "extended"], send: ["draft", "ready"], followUp: ["sent", "extended"],
    settle: ["sending", "sending a follow-up"], abort: ["sending", "sending a follow-up"], record: ["draft", "ready", "sending", "waiting"],
    recordFollowUp: ["sent", "extended", "sending a follow-up", "waiting on a follow-up"], delivered: ["waiting", "waiting on a follow-up"], faxFailed: ["waiting", "waiting on a follow-up"],
    cancelFax: ["waiting", "waiting on a follow-up"], extend: ["sent"], missing: ["sent", "extended"], finish: ["sent", "extended"], reopen: ["done"], remove: ["draft", "ready", "waiting"],
  };
  assert.deepEqual(Object.keys(events).sort(), Object.keys(allowed).sort(), "every event is in the diagram");
  assert.deepEqual(states, ["draft", "ready", "sending", "waiting", "sent", "extended", "done", "cancelled"]);
  for (const [event, from] of Object.entries(allowed)) {
    for (const [name, request] of Object.entries(fixtures)) {
      const words = refusal(request, event);
      if (from.includes(name)) assert.equal(words, "", event + " from " + name);
      else {
        assert.ok(words, event + " from " + name + " is refused");
        assert.match(words, /^[A-Z][^]*\.$/, "a sentence: " + words);
        assert.doesNotMatch(words, /outbox|undefined|followUp|recordFollowUp|cancelFax|Invalid|state/, "no system words: " + words);
      }
    }
  }
  assert.equal(refusal(base, "pigeon"), "Unknown request action.");
  assert.throws(() => requests.update({ recordRequests: [base] }, { id: "r", action: "pigeon" }, {}), /Unknown request action/);
});

test("every transition happens through the same functions the routes call", async (t) => {
  const { files } = await tempStore(t), box = await mailbox(t), service = await faxService(t);
  useMail(t, box.env);
  const db = seed(true), state = (request) => stateOf(request);

  // Written, then given somewhere to go.
  const lakeside = await make(db, files, "Lakeside");
  assert.equal(state(lakeside), "draft");
  requests.update(db, { id: lakeside.id, action: "way", method: "email", to: emailTo }, files);
  assert.equal(state(lakeside), "ready");
  // Rewriting an unsent letter replaces it. One on its way is not rewritten.
  const [again] = await requests.create(db, { ...ask("Lakeside"), phone: "555-0199" }, files);
  const rewritten = db.recordRequests.find((r) => r.id === again);
  assert.deepEqual([db.recordRequests.length, state(rewritten), rewritten.way], [1, "ready", { method: "email", to: emailTo }]);

  // Email: sending, saved before it leaves, then sent.
  const finish = await email(db, files, rewritten);
  assert.equal(state(rewritten), "sending", "still sending until the change is saved");
  finish(db);
  assert.deepEqual([state(rewritten), rewritten.outbox, box.letters.length], ["sent", undefined, 1]);
  requests.update(db, { id: again, action: "way", method: "fax", to: faxTo }, files);
  assert.equal(state(rewritten), "sent", "choosing how a follow-up goes changes nothing else");

  // A follow-up by email, then more time, then a follow-up by fax that fails, is cancelled, and at last is delivered.
  overdue(rewritten);
  (await email(db, files, rewritten, "late"))(db);
  assert.deepEqual([state(rewritten), rewritten.sent.map((s) => s.kind)], ["sent", ["request", "late"]]);
  requests.update(db, { id: again, action: "extended" }, files);
  assert.equal(state(rewritten), "extended");
  requests.update(db, { id: again, action: "missing", missing: "CT from 2021" }, files);
  const check = async () => (await requests.checkFax(db, { id: again }, files))(db).status;
  for (const end of ["failed", "cancelled", "delivered"]) {
    service.reply = [{ status: "confirmation_required", job_id: "JOB" + end.toUpperCase() }];
    const going = fax(db, files, rewritten, "incomplete");
    assert.equal(state(rewritten), "sending");
    assert.deepEqual((await going)(db), { email: person.email });
    assert.equal(state(rewritten), "waiting");
    if (end === "failed") { service.reply = [{ status: "failure", detail: "Busy" }]; assert.equal(await check(), "failed"); }
    else if (end === "cancelled") requests.update(db, { id: again, action: "cancel-fax" }, files);
    else { service.reply = [{ status: "success", completed_at: new Date().toISOString() }]; assert.equal(await check(), "sent"); }
    assert.equal(state(rewritten), "extended", "back to where it was after the fax " + end);
  }
  assert.deepEqual(rewritten.sent.at(-1), { kind: "incomplete", method: "fax", date: today, to: faxTo, delivered: true });
  requests.update(db, { id: again, action: "done" }, files);
  assert.equal(state(rewritten), "done");
  requests.update(db, { id: again, action: "reopen" }, files);
  assert.equal(state(rewritten), "extended");

  // A fax waiting for the click is overtaken when the patient says they sent the letter another way.
  const north = await make(db, files, "Northside");
  service.reply = [{ status: "confirmation_required", job_id: "JOBNORTH" }];
  (await fax(db, files, north))(db);
  assert.equal(state(north), "waiting");
  requests.update(db, { id: north.id, action: "sent", method: "mail", date: today }, files);
  assert.deepEqual([state(north), north.fax], ["sent", undefined]);
  assert.throws(() => requests.update(db, { id: north.id, action: "remove" }, files), /stays in your list/);

  // Cancelled: an unsent letter, or one whose fax still waits, is deleted with its files.
  const river = await make(db, files, "Riverside"), hill = await make(db, files, "Hillside");
  service.reply = [{ status: "confirmation_required", job_id: "JOBRIVER" }];
  (await fax(db, files, river))(db);
  for (const request of [river, hill]) requests.update(db, { id: request.id, action: "remove" }, files);
  assert.deepEqual(db.recordRequests.map((r) => r.hospital), ["Lakeside", "Northside"]);
  assert.deepEqual(files.list("letter/").map(({ name }) => name).filter((name) => name.includes(river.id) || name.includes(hill.id)), []);
});

test("email and fax exclude each other", async (t) => {
  const { files } = await tempStore(t), box = await mailbox(t, { hold: true }), service = await faxService(t);
  useMail(t, box.env);
  const db = seed(true);

  // A fax waiting for the patient's click: no email can go, even with a digest that matches.
  const lakeside = await make(db, files, "Lakeside");
  (await fax(db, files, lakeside))(db);
  await assert.rejects(email(db, files, lakeside), /waiting for you to click the link/);
  assert.deepEqual([box.letters.length, lakeside.outbox, stateOf(lakeside)], [0, undefined, "waiting"]);
  await assert.rejects(fax(db, files, lakeside), /waiting for you to click the link/);
  assert.equal(service.calls.length, 1);

  // An email on its way: no fax, no second email, and how it goes cannot change under it.
  const north = await make(db, files, "Northside");
  const going = email(db, files, north, "request", "records@northside.example");
  await box.arrival(1);
  assert.equal(stateOf(north), "sending");
  await assert.rejects(fax(db, files, north), /being sent now/);
  await assert.rejects(email(db, files, north, "request", "records@northside.example"), /being sent now/);
  assert.throws(() => requests.update(db, { id: north.id, action: "way", method: "fax", to: faxTo }, files), /being sent now/);
  assert.throws(() => requests.update(db, { id: north.id, action: "remove" }, files), /being sent now/);
  assert.equal(service.calls.length, 1, "the fax service was never asked");
  box.release();
  (await going)(db);
  assert.deepEqual([stateOf(north), box.letters.length], ["sent", 1]);

  // The same after the request: a follow-up fax waiting blocks a follow-up email.
  overdue(north);
  service.reply = [{ status: "confirmation_required", job_id: "JOBLATE" }];
  (await fax(db, files, north, "late"))(db);
  await assert.rejects(email(db, files, north, "late", "records@northside.example"), /waiting for you to click the link/);
  assert.equal(box.letters.length, 1);
});

test("a letter that changed after the patient read it is not sent", async (t) => {
  const { files } = await tempStore(t), box = await mailbox(t), service = await faxService(t);
  useMail(t, box.env);
  const db = seed(true), lakeside = await make(db, files, "Lakeside"), send = (body) => requests.send(db, { id: lakeside.id, to: emailTo, ...body }, files);
  const stale = /changed after you read it/;
  const seen = digest(db, files, lakeside, "email", emailTo);

  // What the page computes from the review it shows is what the server checks.
  const shown = requests.preview(lakeside, files).request.seal;
  const page = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode([shown, "email", emailTo].join("\n")))).toString("hex");
  assert.equal(page, seen);

  await assert.rejects(send({}), stale, "no review, no send");
  await assert.rejects(send({ digest: "0".repeat(64) }), stale);
  await assert.rejects(send({ to: "other@lakeside.example", digest: seen }), stale, "the recipient is part of what was read");
  await assert.rejects(requests.sendFax(db, { id: lakeside.id, to: faxTo, digest: seen }, files), stale, "so is the way it goes");
  // The letter written again under it, or sent from another account.
  const letter = "letter/" + lakeside.id + "-request.pdf", saved = files.read(letter);
  files.write(letter, Buffer.concat([saved, Buffer.from("\n% rewritten")]));
  await assert.rejects(send({ digest: seen }), stale);
  files.write(letter, saved);
  process.env.MAIL_USER = "someone@example.com";
  await assert.rejects(send({ digest: seen }), stale);
  process.env.MAIL_USER = "pat@example.com";
  assert.deepEqual([box.letters.length, service.calls.length, stateOf(lakeside), lakeside.outbox], [0, 0, "draft", undefined], "nothing went out and nothing changed");

  (await send({ digest: seen }))(db);
  assert.equal(box.letters.length, 1);
  // A notice is sealed by its own words: what is missing, and the day it is dated.
  overdue(lakeside);
  requests.update(db, { id: lakeside.id, action: "missing", missing: "MRI" }, files);
  const notice = digest(db, files, lakeside, "email", emailTo, "incomplete");
  requests.update(db, { id: lakeside.id, action: "missing", missing: "MRI and CT" }, files);
  await assert.rejects(send({ kind: "incomplete", digest: notice }), stale);
  (await send({ kind: "incomplete", digest: digest(db, files, lakeside, "email", emailTo, "incomplete") }))(db);
  assert.equal(box.letters.length, 2);
});

test("a send cut off partway is shown as sending, and is never sent again without the patient knowing", async (t) => {
  const { files } = await tempStore(t), box = await mailbox(t, { hold: true }), service = await faxService(t);
  useMail(t, box.env);
  const db = seed(true), lakeside = await make(db, files, "Lakeside");
  // The records on disk. The app saves through `keep`, until it stops.
  let disk = structuredClone(db), crashed = false;
  const keep = (change) => { if (crashed) return change(structuredClone(disk)); const next = structuredClone(disk), result = change(next); disk = next; return result; };
  const going = requests.send(disk, { id: lakeside.id, to: emailTo, digest: digest(db, files, lakeside, "email", emailTo) }, files, keep);
  await box.arrival(1);
  // The message is in the mail server's hands. The app stops before it hears back.
  crashed = true;
  const left = structuredClone(disk), mine = (copy) => copy.recordRequests.find((r) => r.id === lakeside.id);
  assert.equal(stateOf(mine(left)), "sending", "saved as sending before it left");
  assert.deepEqual(Object.keys(mine(left).outbox).sort(), ["digest", "kind", "method", "started", "to"]);

  // Started again: what this run of the app is sending is forgotten, the outbox is not.
  const restarted = await import("./service.mjs?restarted");
  const retry = (copy) => restarted.send(copy, { id: lakeside.id, to: emailTo, digest: restarted.digestFor(copy, { id: lakeside.id, method: "email", to: emailTo }, files) }, files);
  const tryAgain = structuredClone(left);
  await assert.rejects(retry(tryAgain), /stopped partway on its way to your email account on \w+ \d+, \d{4}, so it may already have gone\. Look in your Sent email first\. If it is not there, send it again\./);
  assert.deepEqual([box.letters.length, mine(tryAgain).outbox.checked, stateOf(mine(tryAgain))], [1, true, "sending"], "nothing more went out, and the request still says so");
  // The patient looked and it was not there, so they send it again.
  box.release();
  const second = retry(tryAgain);
  await box.arrival(2);
  box.release();
  (await second)(tryAgain);
  assert.deepEqual([box.letters.length, stateOf(mine(tryAgain)), mine(tryAgain).outbox], [2, "sent", undefined]);
  // Or it was there: "I Sent It" settles it without sending anything.
  const found = structuredClone(left);
  restarted.update(found, { id: lakeside.id, action: "sent", method: "email", date: today, to: emailTo }, files);
  assert.deepEqual([stateOf(mine(found)), mine(found).outbox, box.letters.length], ["sent", undefined, 2]);
  await going;

  // A fax cut off on its way to the fax service is said the same way, once.
  const faxLeft = structuredClone(left);
  mine(faxLeft).outbox = { ...mine(faxLeft).outbox, method: "fax", to: faxTo };
  const faxAgain = () => restarted.sendFax(faxLeft, { id: lakeside.id, to: faxTo, digest: restarted.digestFor(faxLeft, { id: lakeside.id, method: "fax", to: faxTo }, files) }, files);
  await assert.rejects(faxAgain(), /stopped partway on its way to the fax service.*Look for an email from GotFreeFax first/);
  assert.equal(service.calls.length, 0);
  (await faxAgain())(faxLeft);
  assert.deepEqual([service.calls.length, stateOf(mine(faxLeft))], [1, "waiting"]);
  // Until the patient has been told, a stopped send is not deleted or moved by mistake. Once told, the letter is theirs again.
  const unsure = structuredClone(left);
  assert.throws(() => restarted.update(unsure, { id: lakeside.id, action: "remove" }, files), /stopped partway/);
  mine(unsure).outbox.checked = true;
  restarted.update(unsure, { id: lakeside.id, action: "way", method: "fax", to: faxTo }, files);
  assert.deepEqual([stateOf(mine(unsure)), mine(unsure).way], ["sending", { method: "fax", to: faxTo }]);
  restarted.update(unsure, { id: lakeside.id, action: "remove" }, files);
  assert.deepEqual(unsure.recordRequests, []);
});

test("a failed send goes back to where it was only when nothing surely went", async (t) => {
  const { files } = await tempStore(t), box = await mailbox(t, { drop: true });
  useMail(t, { ...box.env, MAIL_PASSWORD: "wrong" });
  const db = seed(true), lakeside = await make(db, files, "Lakeside");
  // Refused at sign-in: nothing went, so it is a draft again and can be sent at once.
  await assert.rejects(email(db, files, lakeside), /refused the sign-in\. Check MAIL_USER and MAIL_PASSWORD\. Nothing was sent\./);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox], ["draft", undefined]);
  // Cut off after the message was handed over: it may have gone. The patient was told to look, so it stays visible, and the
  // next Send is theirs to make.
  process.env.MAIL_PASSWORD = "right";
  await assert.rejects(email(db, files, lakeside), /did not confirm the message\. Look in your Sent email before trying again\./);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox.checked, box.letters.length], ["sending", true, 1]);
  await assert.rejects(email(db, files, lakeside), /did not confirm/, "sent again at once, with no second warning");
  assert.equal(box.letters.length, 2);
});
