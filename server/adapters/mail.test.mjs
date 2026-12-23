// What the app takes a mail server's answer to mean: one that cannot be reached, or stops before the message, surely sent
// nothing, and one that hangs up after it may have sent it. The mail server is a stand-in on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "../records/model.mjs";
import { stateOf } from "../requests/request-states.mjs";
import { digest, emailTo, freePort } from "../requests/requests.test-help.mjs";
import { email, mailbox, make, tempStore } from "../requests/stand-ins.test-help.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

test("a mail server that cannot be reached, or stops before the message, surely sent nothing", async (t) => {
  const files = await tempStore(t), db = seed(true), lakeside = await make(db, files);
  await mailbox(t);
  process.env.MAIL_PORT = String(await freePort());
  await assert.rejects(email(db, files, lakeside), /could not be reached\. Nothing was sent\./);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox], ["draft", undefined]);
  for (const mode of ["hangup", "refuse-data"]) {
    const box = await mailbox(t, mode);
    await assert.rejects(email(db, files, lakeside), /Nothing was sent\./, mode);
    assert.deepEqual([stateOf(lakeside), lakeside.outbox, box.letters], ["draft", undefined, 0], mode);
  }
});

test("both ways of saying a letter may have gone send the patient to their Sent email", async (t) => {
  const files = await tempStore(t), box = await mailbox(t, "drop"), db = seed(true), lakeside = await make(db, files);
  await assert.rejects(email(db, files, lakeside), /did not confirm the message\. Look in your Sent email before trying again\./);
  assert.deepEqual([stateOf(lakeside), lakeside.outbox.checked, box.letters], ["sending", true, 1]);
  // After a restart, the same words.
  lakeside.outbox.checked = false;
  const restarted = await import("../requests/service.mjs?sent-email");
  await assert.rejects(restarted.send(db, { id: lakeside.id, to: emailTo, digest: digest(db, files, lakeside, "email", emailTo) }, files), /Look in your Sent email first\./);
});
