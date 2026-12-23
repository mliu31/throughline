// A records request from written to answered: one letter for each hospital, sent by email or by free fax only when asked,
// and followed to the legal deadline. The mail server and the fax service are stand-ins on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { normalize, seed } from "../records/model.mjs";
import * as imaging from "../adapters/imaging.mjs";
import { faxNumber, pageCount } from "../adapters/fax.mjs";
import { requestStatus } from "../../web/src/areas/requests/rules.ts";
import * as requests from "./service.mjs";
import { fileNames, tempStore } from "./store.test-help.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

// A mail server on this computer. It keeps what it is given and delivers nothing.
async function mailbox(t, password) {
  const letters = [];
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
        if (reading) {
          letters.at(-1).message = part;
          reading = false;
          socket.write("250 ok\r\n");
        } else if (/^EHLO/i.test(part)) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/i.test(part)) socket.write(Buffer.from(part.split(" ")[2], "base64").toString().endsWith("\0" + password) ? "235 ok\r\n" : "535 no\r\n");
        else if (/^RCPT/i.test(part)) letters.push({ to: part.match(/<(.*)>/)[1] }) && socket.write("250 ok\r\n");
        else if (/^DATA/i.test(part)) { reading = true; socket.write("354 go\r\n"); }
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { letters, port: server.address().port };
}

test("records requests are written once per hospital, sent only when asked, and tracked to the legal deadline", async (t) => {
  const { files: folder } = await tempStore(t, "requests");
  const today = new Date().toLocaleDateString("en-CA"), day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  const db = seed(true);
  db.sources.north = { name: "Northside" };
  db.nodes.push(...["knee", "spine"].map((id) => normalize({ resourceType: "DiagnosticReport", id, code: { text: "MRI " + id }, effectiveDateTime: "2026-04-02", category: [{ coding: [{ code: "RAD" }] }] }, "north", "epic-north")),
    normalize({ resourceType: "DiagnosticReport", id: "blood", code: { text: "Blood count" }, category: [{ coding: [{ code: "LAB" }] }] }, "north", "epic-north"));
  const [knee] = requests.reportsWithoutScans(db, "north");
  db.edges.push({ from: "imaging/1", to: knee.id, label: imaging.imagesFor });
  const person = { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St\nSampletown", phone: "555-0100", email: "pat@example.com" };
  const ask = { ...person, sources: ["north"], others: ["Lakeside\r\nBcc: x@example.com", "lakeside bcc: x@example.com", ""], scans: true, chart: true, listScans: true, typedSignature: true };
  for (const bad of [{ typedSignature: false }, { email: "nope" }, { birthDate: "1990-02-31" }, { scans: false, chart: false }, { sources: ["__proto__"] }, { sources: [], others: [] }, { signature: "data:image/png;base64,AAAA" }])
    await assert.rejects(requests.create(db, { ...ask, ...bad }, folder));
  await assert.rejects(requests.create(seed(), ask, folder), /personal workspace/);
  assert.deepEqual(fileNames(folder), [], "a refused request leaves no letter behind");
  const [id, other] = await requests.create(db, ask, folder);
  assert.deepEqual(db.recordRequests.map((r) => [r.hospital, r.known.map((k) => k.title)]), [["Northside", ["MRI spine"]], ["Lakeside Bcc: x@example.com", []]], "scans already saved and blood tests are not listed");
  const [request] = db.recordRequests;
  assert.equal((await requests.letterFile(db, id, "request", folder)).bytes.subarray(0, 5).toString(), "%PDF-");
  const words = requests.letterParts(request).body.join(" ");
  assert.match(words, /original DICOM files/);
  assert.match(words, /45 CFR 164\.524/);
  assert.match(words, new RegExp(requests.daysToAnswer(today) + " calendar days"));

  // The clock: 30 days now, 15 once hospitals must follow the new rule, longer for paper mail, and one extension.
  const due = (date, method, extended) => requests.dueDate({ sent: [{ kind: "request", date, method }], extended });
  assert.deepEqual([due("2026-12-13", "email"), due("2026-12-13", "mail"), due("2026-12-13", "fax", true), due("2027-07-19", "email"), requests.dueDate({})], ["2027-01-12", "2027-01-17", "2027-02-11", "2027-08-03", ""]);

  // Sending. Nothing goes out without an account, and a refused sign-in leaves the request unsent.
  const saved = { ...process.env }, box = await mailbox(t, "right");
  t.after(() => { for (const key of ["MAIL_USER", "MAIL_PASSWORD", "MAIL_HOST", "MAIL_PORT"]) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; });
  for (const key of ["MAIL_USER", "MAIL_PASSWORD", "MAIL_HOST", "MAIL_PORT"]) delete process.env[key];
  const to = "records@northside.example", digest = (kind = "request") => requests.digestFor(db, { id, kind, method: "email", to }, folder);
  await assert.rejects(requests.send(db, { id, to }, folder), /not set up/);
  Object.assign(process.env, { MAIL_USER: "pat@example.com", MAIL_PASSWORD: "wrong", MAIL_HOST: "127.0.0.1", MAIL_PORT: String(box.port) });
  await assert.rejects(requests.send(db, { id, to, digest: digest() }, folder), /Nothing was sent/);
  assert.deepEqual([box.letters.length, request.sent.length], [0, 0]);
  process.env.MAIL_PASSWORD = "right";
  for (const bad of ["a@b.example, c@d.example", "a@b.example\r\nBcc: c@d.example", "nobody"]) await assert.rejects(requests.send(db, { id, to: bad }, folder), /email address/);
  const twice = await Promise.allSettled([requests.send(db, { id, to, digest: digest() }, folder), requests.send(db, { id, to, digest: digest() }, folder)]);
  assert.deepEqual(twice.map((r) => r.status), ["fulfilled", "rejected"], "two clicks send one email");
  twice[0].value(db);
  assert.deepEqual(box.letters.map((l) => l.to), [to]);
  const [{ message }] = box.letters;
  assert.match(message, /^Subject: Patient request for records\r?$/m);
  assert.match(message, /Content-Type: application\/pdf/);
  assert.ok(!/1990|Example St/.test(message), "private details stay in the attached letter");
  assert.deepEqual([request.sent, request.contact], [[{ kind: "request", method: "email", date: today, to }], to]);
  await assert.rejects(requests.send(db, { id, to }, folder), /already sent/);
  const unsent = await requests.draft(db, other, "request", "", folder);
  assert.match(unsent.toString(), /^X-Unsent: 1\r?$/m);
  assert.doesNotMatch(unsent.toString(), /^Bcc:/m, "a typed name cannot add a recipient");

  // An unsent letter is written again with today's details, and keeps how it will be sent. One already sent is not asked for twice.
  await assert.rejects(requests.create(db, ask, folder), /already have an open request/);
  for (const bad of [{ method: "email", to: "nobody" }, { method: "fax", to: "call us" }, { method: "online form", to: "javascript:alert(1)" }, { method: "pigeon" }]) assert.throws(() => requests.update(db, { id: other, action: "way", ...bad }, folder));
  requests.update(db, { id: other, action: "way", method: "fax", to: "(608) 555-0199" }, folder);
  const letters = fileNames(folder).length, [again] = await requests.create(db, { ...ask, sources: [], others: ["Lakeside Bcc: x@example.com"], phone: "555-0199" }, folder), rewritten = db.recordRequests.find((r) => r.id === again);
  assert.deepEqual([db.recordRequests.length, fileNames(folder).length, rewritten.person.phone, rewritten.way], [2, letters, "555-0199", { method: "fax", to: "(608) 555-0199" }]);
  assert.ok(!db.recordRequests.some((r) => r.id === other));
  // What the patient reads before sending is what goes out.
  const shown = requests.preview(request).request, sentWords = message.replace(/=\r\n/g, "");
  assert.ok(sentWords.includes("Subject: " + shown.email.subject) && sentWords.includes("My signed request is attached."));
  assert.deepEqual([shown.letter.body, Object.keys(requests.preview(rewritten))], [requests.letterParts(request).body, ["request"]]);
  assert.match(shown.letter.closing, /\(patient\) · \w+ \d+, \d{4}$/);
  assert.match(shown.letter.listNote, /every scan you have/);
  for (const detail of [person.address, person.phone, person.email]) assert.ok(shown.letter.from.includes(detail), "every private detail in the letter is shown before it goes");
  assert.match(shown.letter.to, /Northside$/);

  // The drawn signature is shown with its letter and leaves with it. A rewrite of an agent's narrower draft stays narrower.
  const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", river = { ...ask, sources: [], others: ["River"], signature: pixel, typedSignature: false };
  await requests.create(db, river, folder, [{ hospital: "River", wants: { scans: true, chart: false } }]);
  const [drawn] = await requests.create(db, river, folder), signed = db.recordRequests.find((r) => r.id === drawn);
  assert.deepEqual([signed.wants, requests.preview(signed).request.letter.signed, requests.signatureOn(db, drawn, folder).length > 50, fileNames(folder).length], [{ scans: true, chart: false }, "drawn", true, letters + 2]);
  requests.update(db, { id: drawn, action: "remove" }, folder);
  assert.equal(fileNames(folder).length, letters);
  // Signed each time. The drawing is gone once its letter is sent, and nothing else keeps it.
  await assert.rejects(requests.create(db, { ...river, signature: "" }, folder), /Sign in the box/);
  const [mailed] = await requests.create(db, river, folder);
  requests.update(db, { id: mailed, action: "sent", method: "mail", date: today }, folder);
  assert.deepEqual(fileNames(folder).filter((name) => name.endsWith(".png")), []);
  db.recordRequests = db.recordRequests.filter((r) => r.id !== mailed);
  folder.remove("letter/" + mailed + "-request.pdf");

  // Following up.
  assert.deepEqual(requestStatus({ ...request, due: requests.dueDate(request) }, today), { step: "wait", text: "Answer due in " + requests.daysToAnswer(today) + " days" });
  await assert.rejects(requests.letterFile(db, id, "late", folder), /not overdue/);
  assert.throws(() => requests.update(db, { id: again, action: "sent", kind: "late", method: "fax", date: today }, folder), /Send the request/);
  assert.throws(() => requests.update(db, { id: again, action: "sent", method: "fax", date: day(1) }, folder), /day you sent/);
  request.created = request.sent[0].date = day(-40);
  assert.equal(requestStatus({ ...request, due: requests.dueDate(request) }, today).step, "late");
  (await requests.send(db, { id, to, kind: "late", digest: digest("late") }, folder))(db);
  assert.equal((box.letters[1].message.match(/Content-Type: application\/pdf/g) || []).length, 2, "the notice carries the original request");
  requests.update(db, { id, action: "extended" }, folder);
  assert.throws(() => requests.update(db, { id, action: "extended" }, folder), /one extension/);
  requests.update(db, { id, action: "missing", missing: "CT from 2021" }, folder);
  assert.match(requests.letterParts(request, "incomplete").body.join(" "), /Still missing: CT from 2021/);
  assert.throws(() => requests.update(db, { id, action: "remove" }, folder), /stays in your list/);
  requests.update(db, { id, action: "done" }, folder);
  requests.update(db, { id: again, action: "remove" }, folder);
  assert.deepEqual([db.recordRequests.length, fileNames(folder).length], [1, 1]);
  // Passwords only ever travel encrypted, except to this computer.
  assert.equal(requests.mailAccount({ MAIL_USER: "a@gmail.com", MAIL_PASSWORD: "x" }).options.secure, true);
  assert.equal(requests.mailAccount({ MAIL_USER: "a@icloud.com", MAIL_PASSWORD: "x" }).options.requireTLS, true);
  assert.equal(requests.mailAccount({ MAIL_USER: "a@gmail.com" }), undefined);
});

test("a free fax waits for the patient's click, and the deadline starts when it is delivered", async (t) => {
  const { files: folder } = await tempStore(t, "fax"), saved = process.env.FAX_URL;
  const calls = [];
  let reply;
  // A fax service on this computer. It answers the way GotFreeFax documents, and faxes nothing.
  const service = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { name, arguments: args } = JSON.parse(body).params;
    calls.push([name, args]);
    const [answer, isError = false] = reply;
    if (answer === "broken") return res.writeHead(500).end("<html>");
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError, content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }] } }));
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  process.env.FAX_URL = "http://127.0.0.1:" + service.address().port;
  t.after(async () => {
    if (saved === undefined) delete process.env.FAX_URL; else process.env.FAX_URL = saved;
    service.close();
  });
  const today = new Date().toLocaleDateString("en-CA"), day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  assert.deepEqual(["(608) 555-0199", "+1 608 555 0199", "608.555.0199"].map(faxNumber), Array(3).fill("6085550199"));
  for (const bad of ["", "555-0199", "011 44 20 7946 0958", "900 555 0199", "608-555-0199 ext 4", "records@north.example"]) assert.throws(() => faxNumber(bad), /fax number/);

  const db = seed(true);
  const [id] = await requests.create(db, { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", others: ["Lakeside"], scans: true, chart: true, typedSignature: true }, folder);
  const [request] = db.recordRequests, fax = (extra = {}) => requests.sendFax(db, { id, to: "(608) 555-0199", digest: requests.digestFor(db, { id, kind: extra.kind, method: "fax", to: "(608) 555-0199" }, folder), ...extra }, folder), check = async () => (await requests.checkFax(db, { id }, folder))(db).status;
  // A refusal or an outage leaves the letter unsent.
  for (const [answer, expected] of [[["Error: fax_number is blocked.", true], /fax_number is blocked/], [[{ status: "page_limit_exceeded", suggestion: "call purchase_credits" }, true], /too long/], [["broken"], /did not answer/], [[{ status: "confirmation_required" }], /No fax was sent/]]) {
    reply = answer;
    await assert.rejects(fax(), expected);
  }
  assert.deepEqual([request.fax, request.sent], [undefined, []]);

  reply = [{ status: "confirmation_required", job_id: "ABCDEFGHIJ", page_count: 1 }];
  calls.length = 0;
  const twice = await Promise.allSettled([fax(), fax()]);
  assert.deepEqual(twice.map((r) => r.status), ["fulfilled", "rejected"], "two clicks ask for one fax");
  assert.deepEqual(twice[0].value(db), { email: "pat@example.com" });
  const [[tool, sent]] = calls;
  assert.equal(tool, "send_free_fax");
  assert.deepEqual({ ...sent, files: sent.files.map((f) => f.filename) }, { fax_number: "6085550199", sender_name: "Pat Sample", sender_email: "pat@example.com", receiver_name: "Medical Records", cover_sheet: false, files: ["Letter.pdf"] });
  assert.deepEqual(Buffer.from(sent.files[0].content, "base64"), (await requests.letterFile(db, id, "request", folder)).bytes, "the fax is the letter the patient read");
  assert.equal(pageCount(Buffer.from(sent.files[0].content, "base64")), 1);

  // Not sent until the click, so no deadline yet.
  const view = () => ({ ...request, due: requests.dueDate(request), fax: request.fax && { ...request.fax, waiting: requests.faxWaiting(request) } });
  assert.deepEqual([request.sent, requests.dueDate(request), requestStatus(view(), today).step], [[], "", "fax"]);
  await assert.rejects(fax(), /waiting for you/);
  for (reply of [[{ status: "pending" }], ["broken"], ["Error: Fax job not found", true]]) if (reply[0] === "broken") await assert.rejects(check(), /did not answer/); else assert.equal(await check(), "pending");
  // Past its link's five days, a fax still waits until the service says it was never clicked. Then the link ran out.
  request.fax.date = day(-7);
  assert.deepEqual([requests.faxWaiting(request), requestStatus(view(), today).step], [true, "fax"]);
  reply = [{ status: "awaiting_confirmation" }];
  assert.equal(await check(), "expired");
  assert.deepEqual([request.fax.status, requests.faxWaiting(request), requestStatus(view(), today).step], ["expired", false, "write"], "an expired link can be replaced");
  request.fax = { ...request.fax, status: "pending", date: today };
  reply = [{ status: "failure", detail: "Busy\u0000 line" }];
  assert.equal(await check(), "failed");
  assert.deepEqual([request.fax.detail, request.sent], ["Busy line", []]);

  // Cancelled while the service was answering: the late answer changes nothing.
  reply = [{ status: "confirmation_required", job_id: "SECONDJOB" }];
  (await fax())(db);
  reply = [{ status: "success", completed_at: new Date().toISOString() }];
  const late = await requests.checkFax(db, { id }, folder);
  requests.update(db, { id, action: "cancel-fax" }, folder);
  late(db);
  assert.deepEqual([request.fax, request.sent], [undefined, []]);

  reply = [{ status: "confirmation_required", job_id: "THIRDJOB" }];
  (await fax())(db);
  reply = [{ status: "success", completed_at: new Date().toISOString(), page_count: 1 }];
  assert.equal(await check(), "sent");
  assert.deepEqual([request.fax, request.sent], [undefined, [{ kind: "request", method: "fax", date: today, to: "(608) 555-0199", delivered: true }]]);
  assert.equal(requests.dueDate(request), day(requests.daysToAnswer(today)));
  await assert.rejects(fax(), /already sent/);
  // A follow-up carries the original. Too many pages never leaves this computer.
  reply = [{ status: "confirmation_required", job_id: "FOURTHJOB" }];
  calls.length = 0;
  (await fax({ kind: "incomplete" }))(db);
  assert.deepEqual(calls[0][1].files.map((f) => f.filename), ["Letter.pdf", "Original request.pdf"]);
  requests.update(db, { id, action: "cancel-fax" }, folder);
  request.missing = "scan ".repeat(5000);
  calls.length = 0;
  await assert.rejects(fax({ kind: "incomplete" }), /longer than the 3 pages/);
  assert.equal(calls.length, 0);
  process.env.FAX_URL = "http://fax.example";
  request.missing = "";
  await assert.rejects(fax({ kind: "incomplete" }), /https/);
});
