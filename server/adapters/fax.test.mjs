// What the app takes a fax service's answer to mean: a fax waits until the service says it went, failed or was never clicked,
// a lost answer may still mean it went, and every spare fax is followed. The fax service is a stand-in on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "../records/model.mjs";
import { stateOf } from "../requests/request-states.mjs";
import { day, fax, faxTo, freePort, today } from "../requests/requests.test-help.mjs";
import { check, email, faxService, mailbox, make, tempStore } from "../requests/stand-ins.test-help.mjs";
import * as requests from "../requests/service.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

test("a fax clicked after its link's five days is still checked and recorded, and its letter never goes twice", async (t) => {
  const files = await tempStore(t), service = await faxService(t), box = await mailbox(t), db = seed(true);
  const lakeside = await make(db, files);
  (await fax(db, files, lakeside))(db);
  // Six days on. The patient clicked on day three, while the app was closed.
  lakeside.created = lakeside.fax.date = day(-6);
  assert.deepEqual([stateOf(lakeside), requests.faxWaiting(lakeside)], ["waiting", true], "still waiting for the service to say");
  await assert.rejects(email(db, files, lakeside), /waiting for you to click the link/);
  assert.equal(box.letters, 0, "no second letter");
  // The service cannot be reached: it keeps waiting.
  process.env.FAX_URL = "http://127.0.0.1:" + await freePort();
  await assert.rejects(check(db, files, lakeside), /^Error: The fax service did not answer\. Try again in a few minutes\.$/, "not hearing back says nothing about whether it went");
  assert.equal(stateOf(lakeside), "waiting");
  process.env.FAX_URL = service.url;
  service.status.JOB1 = "success";
  assert.equal(await check(db, files, lakeside), "sent");
  assert.deepEqual([stateOf(lakeside), lakeside.fax, lakeside.sent.map(({ method, delivered }) => [method, delivered])], ["sent", undefined, [["fax", true]]]);

  // Never clicked: once the link ran out and the service says so, the letter is unsent again, and says why.
  const north = await make(db, files, "Northside");
  (await fax(db, files, north))(db);
  assert.equal(await check(db, files, north), "pending", "inside the five days, an unclicked fax waits");
  // A link clicked at its last moment has a day to go out.
  north.created = north.fax.date = day(-6);
  assert.equal(await check(db, files, north), "pending");
  north.created = north.fax.date = day(-7);
  assert.equal(await check(db, files, north), "expired");
  assert.deepEqual([stateOf(north), north.fax.status, requests.faxWaiting(north)], ["draft", "expired", false]);
  // Still going out, however late: it waits.
  const hill = await make(db, files, "Hillside");
  (await fax(db, files, hill))(db);
  hill.created = hill.fax.date = day(-30);
  service.status.JOB3 = "sending";
  assert.deepEqual([await check(db, files, hill), stateOf(hill)], ["pending", "waiting"]);
  // Failed, past the window too.
  const river = await make(db, files, "Riverside");
  (await fax(db, files, river))(db);
  river.created = river.fax.date = day(-6);
  service.status.JOB4 = "failure";
  assert.equal(await check(db, files, river), "failed");
  assert.deepEqual([stateOf(river), river.fax.status, river.fax.detail], ["draft", "failed", "Busy line"]);
});

test("a fax whose answer was lost is not taken as surely unsent", async (t) => {
  const files = await tempStore(t), service = await faxService(t), db = seed(true), lakeside = await make(db, files);
  service.send = "lose";
  await assert.rejects(fax(db, files, lakeside), /may be on its way\. Look for an email from GotFreeFax first\. If it is not there, send it again\./);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox?.method, lakeside.outbox?.checked], ["sending", "fax", true], "it stays sending, and the patient was told to look");
  assert.deepEqual(service.jobs, ["JOB1"]);
  // A broken answer is no more certain.
  service.send = "broken";
  await assert.rejects(fax(db, files, lakeside), /may be on its way/);
  assert.equal(stateOf(lakeside), "sending");
  // Only the service's own refusal, or a service never reached, is sure.
  service.send = "internal";
  await assert.rejects(fax(db, files, lakeside), /may be on its way/, "an internal error may come after the service took it");
  service.send = "turned away";
  await assert.rejects(fax(db, files, lakeside), /^Error: The fax service refused this\. No fax was sent\.$/);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox], ["draft", undefined]);
  service.send = "refuse";
  await assert.rejects(fax(db, files, lakeside), /refused this\. No fax was sent\./);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox], ["draft", undefined]);
  process.env.FAX_URL = "http://127.0.0.1:" + await freePort();
  await assert.rejects(fax(db, files, lakeside), /did not answer\. No fax was sent\./);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox], ["draft", undefined]);
});

test("every spare fax is kept, and each is recorded if it went and dropped if it failed", async (t) => {
  const files = await tempStore(t), service = await faxService(t), db = seed(true), lakeside = await make(db, files);
  // A fax reaches the service after the patient said they sent the letter another way, twice.
  service.hold = true;
  const spare = async (kind, said) => {
    service.next();
    const going = fax(db, files, lakeside, kind);
    await service.arrived;
    requests.update(db, { id: lakeside.id, kind, action: "sent", method: "mail", date: today }, files);
    service.release();
    (await going)(db);
    assert.deepEqual(requests.spareFaxes(lakeside).map(({ job }) => job), said);
  };
  await spare("request", ["JOB1"]);
  await spare("incomplete", ["JOB1", "JOB2"]);
  assert.equal(stateOf(lakeside), "sent");
  // The first was clicked and went. The second failed.
  service.status.JOB1 = "success";
  service.status.JOB2 = "failure";
  assert.equal(await check(db, files, lakeside), "sent");
  assert.deepEqual([lakeside.sent.map(({ kind, method, delivered }) => [kind, method, !!delivered]), lakeside.spareFaxes, lakeside.spareFax],
    [[["request", "mail", false], ["incomplete", "mail", false], ["request", "fax", true]], undefined, undefined]);

  // A fax still waiting when the patient says they sent the letter another way is kept apart too, beside one saved before
  // there could be more than one.
  service.hold = false;
  const north = await make(db, files, "Northside");
  (await fax(db, files, north))(db);
  north.spareFax = { job: "OLDJOB", kind: "request", to: faxTo, date: today };
  requests.update(db, { id: north.id, action: "sent", method: "mail", date: today }, files);
  assert.deepEqual([stateOf(north), north.fax, requests.spareFaxes(north).map(({ job }) => job).sort()], ["sent", undefined, ["JOB3", "OLDJOB"]]);
  service.status.JOB3 = "success";
  assert.equal(await check(db, files, north), "sent");
  assert.deepEqual([north.sent.map(({ method }) => method), requests.spareFaxes(north).map(({ job }) => job)], [["mail", "fax"], ["OLDJOB"]]);
  // Its link ran out and the service says it was never clicked: forgotten.
  north.spareFaxes[0].date = day(-7);
  assert.equal(await check(db, files, north), "expired");
  assert.deepEqual([requests.spareFaxes(north), north.sent.length], [[], 2]);
  // One the service no longer knows, long after its link ran out, can no longer go: a spare is let go, and the request's own
  // fax runs out, so the request is back to be sent.
  north.spareFaxes = [{ job: "GONEJOB", kind: "request", to: faxTo, date: day(-7) }];
  service.status.GONEJOB = "unknown";
  assert.equal(await check(db, files, north), "expired");
  assert.equal(north.spareFaxes, undefined);
  const river = await make(db, files, "Riverside");
  (await fax(db, files, river))(db);
  river.created = river.fax.date = day(-7);
  service.status[river.fax.job] = "unknown";
  assert.deepEqual([await check(db, files, river), stateOf(river)], ["expired", "draft"]);
});
