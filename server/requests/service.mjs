// What the app does around a records request: writes the letters, sends one when the patient says so and keeps track of the
// answer, remembers how each hospital can be reached, looks its records office up on its own website, and clears an agent's
// draft once the patient has acted on it. The rules it follows are in letters.mjs, requests.mjs and request-states.mjs.
import { randomUUID } from "node:crypto";
import { faxNumber, faxStatus, submitFax } from "../adapters/fax.mjs";
import { cluesFrom, officeFor } from "../adapters/hospitals/offices.mjs";
import { letterPdf } from "../adapters/letter-pdf.mjs";
import { MailComposer, mailAccount, post } from "../adapters/mail.mjs";
import { HttpError, logFault } from "../http/http.mjs";
import { today, txt } from "../http/input.mjs";
import { listDrafts, mergeContacts, removeDraft, reportsWithoutScans, sameHospital } from "./drafts.mjs";
import { discard, drawing, dueDate, emailWords, file, isDay, letterHead, letterParts, line, listed, longDate, pdfName, personFrom, signatureFrom } from "./letters.mjs";
import { faxWaiting, letterRefusal, linkRanOut, refusal, stateOf, wasSent } from "./request-states.mjs";
import * as requests from "./requests.mjs";
import { checkedAddress, keepSpare, realPatient, reviewDigest, setSpares, sha, spareFaxes, unsent } from "./requests.mjs";

// Other areas and the pages' routes reach a records request through here, so the rules and the adapters it uses are handed on.
export { faxWaiting, reportsWithoutScans, stateOf };
export { letterPdf, mailAccount };
export { daysToAnswer, dueDate, emailWords, letterHead, letterParts } from "./letters.mjs";
export { checkedAddress, reviewDigest, spareFaxes, spareWaiting, testPatient, unsent } from "./requests.mjs";

export default (app) => {
  const { files, profiles, scanOf } = app, save = (key, db) => app.save(key, db);
  const openRequest = (db, hospital) => (db.recordRequests || []).find((r) => !r.done && sameHospital(r.hospital, hospital));
  // Ways to reach each hospital, kept by its name so the next letter there starts with them.
  const contactsFor = (db, hospital) => mergeContacts(db.hospitalContacts?.[hospital.toLowerCase()]?.contacts, listDrafts(files).find((draft) => sameHospital(draft.hospital, hospital))?.contacts);
  function keepContacts(db, hospital, contacts) {
    const kept = (db.hospitalContacts ||= {})[hospital.toLowerCase()];
    db.hospitalContacts[hospital.toLowerCase()] = { ...kept, contacts: mergeContacts(kept?.contacts, contacts) };
  }
  // What this hospital's own records already say about it: its full name on a paper record, its address inside a scan.
  function cluesFor(db, { hospital, source }) {
    const mine = db.nodes.filter((n) => n.source === source), addresses = mine.filter((n) => n.imaging?.folder).map((n) => txt(scanOf(n).address, 300));
    return cluesFrom(hospital, { texts: mine.map((n) => n.fullText?.text || "").filter(Boolean), addresses });
  }
  // Reads the hospital's own website. Set RECORDS_LOOKUP=off to never do that.
  const lookups = new Map(), canLookUp = process.env.RECORDS_LOOKUP !== "off";
  // A website the patient typed while a lookup ran. It is read next, never dropped.
  const typedNext = new Map();
  function lookFor(key, request, website = "") {
    const { hospital, source } = request, name = hospital.toLowerCase();
    if (!canLookUp) return;
    if (lookups.get(name)?.looking) {
      if (website) typedNext.set(name, website);
      return;
    }
    lookups.set(name, { looking: true });
    // Each hospital is looked up on its own, so one slow website does not hold up the others.
    (async () => {
      for (let typedNow = website; ; ) {
        try {
          const kept = profiles[key].hospitalContacts?.[name], typed = typedNow || kept?.typed || "";
          const { contacts, ...answer } = await officeFor(hospital, { issuer: profiles[key].sources[source]?.issuer, website: typed, clues: cluesFor(profiles[key], request) }), next = structuredClone(profiles[key]);
          // A page that cannot be read today does not erase what was found before.
          (next.hospitalContacts ||= {})[name] = { ...answer, date: today(), ...(typed ? { typed } : {}), contacts: contacts.length || typedNow ? contacts : kept?.contacts || [] };
          // Paper was the only choice when nothing had been found. Now there is a better one.
          if (contacts.length && !kept?.contacts?.length) for (const item of next.recordRequests || []) if (requests.unsent(item) && item.hospital.toLowerCase() === name && item.way?.method === "mail") delete item.way;
          save(key, next);
          if (!typedNext.has(name)) lookups.delete(name);
        } catch (error) {
          logFault("Records office lookup failed.", error);
          if (!typedNext.has(name)) lookups.set(name, { error: "The lookup did not finish. Try again." });
        }
        typedNow = typedNext.get(name);
        if (!typedNow) return;
        typedNext.delete(name);
      }
    })();
  }
  // Once the patient acts on a request, keep the agent's addresses and clear the draft.
  function settleDraft(db, id, hospital) {
    const request = (db.recordRequests || []).find((r) => r.id === id), draft = listDrafts(files).find((d) => sameHospital(d.hospital, request?.hospital || hospital));
    if (!draft) return;
    keepContacts(db, request?.hospital || hospital, draft.contacts);
    removeDraft(files, draft.id);
  }
  return { openRequest, contactsFor, lookups, canLookUp, lookFor, settleDraft };
};

const methods = ["email", "fax", "mail", "online form", "portal message", "in person"];
const kinds = ["request", "late", "incomplete"];
// A change the rules refuse is answered with their reason.
function checkLetter(request, kind, day = today(), due = "") {
  const words = letterRefusal(request, kind, day, due);
  if (words) throw new HttpError(409, words);
}
function check(request, event, day = today(), state) {
  const words = refusal(request, event, day, state);
  if (words) throw new HttpError(409, words);
  return stateOf(request, day);
}

export const signatureOn = (db, id, files) => files.read(drawing(find(db, id)));
// Writes the letters. Nothing is sent. An agent's draft can ask one hospital for less than the rest.
export async function create(db, b, files, drafts = []) {
  if (db.demo) throw Error("Switch to your personal workspace to request your records.");
  const person = personFrom(b), wants = { scans: b.scans === true, chart: b.chart === true };
  if (!wants.scans && !wants.chart) throw Error("Choose what to ask for.");
  const signature = signatureFrom(b);
  const picked = (Array.isArray(b.sources) ? b.sources : []).map((key) => {
    if (!Object.hasOwn(db.sources, key)) throw Error("Choose a hospital from your list.");
    return { source: key, hospital: db.sources[key].name };
  });
  // A name typed by hand belongs to the health system of that name, when there is one.
  const typed = (Array.isArray(b.others) ? b.others : []).map((name) => line(name, 120)).filter(Boolean).map((hospital) => {
    const source = Object.keys(db.sources).find((key) => !db.sources[key].sandbox && db.sources[key].name.toLowerCase() === hospital.toLowerCase());
    return { hospital, ...(source ? { source } : {}) };
  });
  const hospitals = [...new Map([...picked, ...typed].reverse().map((item) => [item.hospital.toLowerCase(), item])).values()].reverse().slice(0, 30);
  if (!hospitals.length) throw Error("Choose or type at least one hospital.");
  db.recordRequests ||= [];
  // A letter that has not gone out is written again, with today's details. One on its way stays as it is.
  const open = (hospital) => db.recordRequests.find((r) => !r.done && r.hospital.toLowerCase() === hospital.toLowerCase());
  const busy = hospitals.find(({ hospital }) => open(hospital) && !unsent(open(hospital)));
  if (busy) throw Error("You already have an open request for " + busy.hospital + ".");
  const added = [], replaced = [], contacts = db.recordContacts || {};
  for (const { hospital, source } of hospitals) {
    const before = open(hospital), drafted = drafts.find((draft) => draft.hospital.toLowerCase() === hospital.toLowerCase())?.wants || before?.drafted, asks = drafted || wants;
    const known = asks.scans && b.listScans === true && source ? reportsWithoutScans(db, source).slice(0, 45).map(({ title, date }) => ({ title: line(title, 110), date: isDay(date) ? date : "" })) : [];
    const request = { id: randomUUID(), hospital, ...(source ? { source } : {}), created: today(), person, wants: asks, delivery: b.delivery === "disc" ? "disc" : "link", known,
      contact: contacts[hospital.toLowerCase()] || "", ...(before?.way ? { way: before.way } : {}), ...(drafted ? { drafted } : {}), signed: signature ? "drawn" : "typed", sent: [] };
    files.write(file(request, "request"), await letterPdf(request, "request", signature));
    if (signature) files.write(drawing(request), signature);
    added.push(request);
    if (before) replaced.push(before);
  }
  db.recordRequests = [...db.recordRequests.filter((r) => !replaced.includes(r)), ...added];
  for (const old of replaced) discard(files, old);
  db.contactDetails = person;
  return added.map(({ id }) => id);
}
export function find(db, id, kind = "request") {
  const request = (db.recordRequests || []).find((r) => r.id === id);
  if (!request || !kinds.includes(kind)) throw Error("Request not found.");
  checkLetter(request, kind, today(), dueDate(request));
  return request;
}
export async function letterFile(db, id, kind, files) {
  const request = find(db, id, kind);
  return { name: pdfName(request, kind), bytes: kind === "request" ? files.read(file(request, kind)) : await letterPdf(request, kind) };
}
// What the patient does to a request, each one an event of request-states.mjs. One the request cannot take now is refused.
const actions = { sent: "record", extended: "extend", way: "choose", "cancel-fax": "cancelFax", missing: "missing", done: "finish", reopen: "reopen", remove: "remove" };
export function update(db, b, files) {
  const request = find(db, b.id), kind = b.kind || "request";
  if (!Object.hasOwn(actions, b.action)) throw Error("Unknown request action.");
  // A send that stopped partway, before a restart, is not "being sent now". Until the patient has been told it may have gone,
  // only "I Sent It" settles it. Once told, the request is theirs again.
  // Saying so is kept (the route saves it), so whatever the patient does next goes ahead, the same as Send.
  const stalled = request.outbox && !live.has(request.id);
  if (stalled && !request.outbox.checked && b.action !== "sent") {
    request.outbox.checked = true;
    throw Object.assign(new HttpError(409, stopped(request.outbox)), { told: true });
  }
  check(request, b.action === "sent" && kind !== "request" ? "recordFollowUp" : actions[b.action], today(), stalled && b.action !== "sent" ? stateOf({ ...request, outbox: undefined }) : undefined);
  if (b.action === "sent") {
    if (!methods.includes(b.method)) throw Error("Choose how you sent it.");
    if (!isDay(b.date) || b.date > today() || b.date < request.created) throw Error("Choose the day you sent it, between the day you wrote it and today.");
    // A fax still waiting for the click may yet go, so it is kept apart and recorded if it does.
    if (request.fax?.status === "pending") keepSpare(request, request.fax);
    record(db, request, kind, b.method, b.date, line(b.to, 160), files);
  } else if (b.action === "extended") request.extended = true;
  else if (b.action === "way") request.way = checkedWay(b);
  else if (b.action === "cancel-fax") delete request.fax;
  else if (b.action === "missing") request.missing = line(b.missing, 300);
  // A send that stopped partway, which the patient was told about, is over once they finish the request or open it again.
  else if (b.action === "done") { request.done = today(); if (stalled) delete request.outbox; }
  else if (b.action === "reopen") { delete request.done; if (stalled) delete request.outbox; }
  else {
    discard(files, request);
    db.recordRequests = db.recordRequests.filter((r) => r !== request);
  }
}
// How the patient chose to send a letter. Choosing sends nothing.
function checkedWay({ method, to }) {
  if (method === "mail") return { method, to: "" };
  if (method === "email") return { method, to: checkedAddress(to) };
  if (method === "fax") return faxNumber(to) && { method, to: line(to, 40) };
  if (method === "online form" && /^https:\/\/[^\s"<>]+$/.test(to || "")) return { method, to: line(to, 500) };
  throw Error("Choose how to send it.");
}
// A letter went out. Whatever else was on its way for this request is over.
function record(db, request, kind, method, date, to, files) {
  find(db, request.id, kind);
  if (kind === "request" && wasSent(request)) throw Error("This request was already sent.");
  request.sent.push({ kind, method, date, to });
  files.remove(drawing(request));
  delete request.fax;
  delete request.outbox;
  // The next request to this hospital starts with the address that was used.
  if (method === "email" && to) (db.recordContacts ||= {})[request.hospital.toLowerCase()] = request.contact = to;
}

// Everything that decides what goes out for one letter: the email's words, the account it is from, who signs it, the letters
// themselves, and how and where the patient chose to send it, so changing any of them after reading it is refused. The request
// is the very bytes saved. A notice is made on the day it goes, from these exact words, so its words are what is sealed.
export function seal(request, kind, files, day = today(), from = mailAccount()?.user || "") {
  const original = sha(files.read(file(request, "request")));
  const letters = kind === "request" ? [original] : [sha(JSON.stringify({ head: letterHead(request), parts: letterParts(request, kind, day) })), original];
  return sha(JSON.stringify({ id: request.id, kind, hospital: request.hospital, sender: [request.person.name, request.person.email], way: request.way || null, from, email: emailWords(request, kind), letters }));
}
export const digestFor = (db, { id, kind = "request", method, to }, files) => reviewDigest(seal(find(db, id, kind), kind, files), method, to);

// What the patient reads before sending: the email, and the letter that goes with it or by fax.
export const preview = (request, files) => Object.fromEntries(kinds.filter((kind) => kind === "request" || wasSent(request))
  .map((kind) => {
    const day = kind === "request" ? request.created : today(), parts = letterParts(request, kind, day);
    let sealed;
    try { sealed = files && seal(request, kind, files); } catch { /* A letter that is not saved cannot be sent either. */ }
    return [kind, { email: emailWords(request, kind), letter: { ...letterHead(request), ...parts, list: parts.list.map(listed), signed: kind !== "request" ? "typed" : request.signed === "drawn" && request.sent.length ? "gone" : request.signed },
      ...(sealed ? { seal: sealed } : {}) }];
  }));
async function message(db, id, kind, to, from, files) {
  realPatient(db, find(db, id, kind));
  const request = find(db, id, kind), letter = await letterFile(db, id, kind, files), { person } = request;
  return {
    from: { name: person.name, address: from }, ...(to ? { to: { name: "", address: to } } : {}), ...(from === person.email ? {} : { replyTo: { name: person.name, address: person.email } }),
    ...emailWords(request, kind),
    attachments: [letter, ...(kind === "request" ? [] : [await letterFile(db, id, "request", files)])].map(({ name, bytes }) => ({ filename: name, content: bytes, contentType: "application/pdf" })),
    disableFileAccess: true, disableUrlAccess: true,
  };
}
// A draft the patient's own email app can open. It has not been sent.
export async function draft(db, id, kind, to, files) {
  const mail = await message(db, id, kind, to && checkedAddress(to), find(db, id).person.email, files);
  return new MailComposer({ ...mail, headers: { "X-Unsent": "1" } }).compile().build();
}

// The outbox. A letter is written down as going out, and that is saved, before it leaves this computer, and settled after. If the
// app stops in between, the request stays "sending", and the next Send says it may already have gone instead of sending it twice.
// `keep(change)` makes a change on the latest saved records and saves it. `live` holds the sends under way in this run of the
// app, so a send from before a restart is told apart from one still going.
const live = new Set();
const stopped = (outbox) => "Sending this letter stopped partway " + (outbox.method === "fax" ? "on its way to the fax service" : "on its way to your email account") + " on " + longDate(new Date(outbox.started).toLocaleDateString("en-CA")) +
  ", so it may already have gone. " + (outbox.method === "fax" ? "Look for an email from GotFreeFax first." : "Look in your Sent email first.") + " If it is not there, send it again.";
function begin(db, { id, kind, method, to, digest }, files) {
  const request = find(db, id, kind), event = kind === "request" ? "send" : "followUp";
  if (request.outbox) {
    if (live.has(id)) throw new HttpError(409, "This letter is being sent now.");
    // A send that stopped partway is said once. Sending again after that is the patient's choice.
    if (!request.outbox.checked) { request.outbox.checked = true; return { stopped: stopped(request.outbox) }; }
  }
  check(request, event, today(), stateOf({ ...request, outbox: undefined }));
  if (!digest || digest !== reviewDigest(seal(request, kind, files), method, to)) throw new HttpError(409, "This letter changed after you read it. Read it again, then send it.");
  request.outbox = { kind, method, to: line(to, 160), digest, started: new Date().toISOString() };
  return { started: request.outbox.started, db };
}
// Nothing went out, so the request goes back to where it was. When that is not certain, the patient was told to look first.
function failed(db, id, started, sure) {
  const request = (db.recordRequests || []).find((r) => r.id === id);
  if (request?.outbox?.started !== started) return;
  if (sure) delete request.outbox; else request.outbox.checked = true;
}
function start(db, body, method, files, keep) {
  const begun = keep((next) => begin(next, { ...body, method }, files));
  if (begun.stopped) throw new HttpError(409, begun.stopped);
  live.add(body.id);
  return begun;
}
// Settling moves a request out of "sending", and only the send that put it there. The patient may have said they sent it
// another way meanwhile, and then nothing is under way to settle.
const settled = (next, id, started) => {
  const request = find(next, id);
  if (request.outbox?.started !== started) return;
  check(request, "settle");
  delete request.outbox;
  return request;
};

export async function send(db, { id, kind = "request", to, digest }, files, keep = (change) => change(db)) {
  const account = mailAccount(), request = find(db, id, kind), recipient = checkedAddress(to);
  if (!account) throw Error("Sending from throughline is not set up. Open the letter in your email app instead.");
  realPatient(db, request);
  const { started, db: seen } = start(db, { id, kind, to, digest }, "email", files, keep);
  let mail;
  try {
    mail = await message(seen, id, kind, recipient, account.user, files);
    await post(account.options, mail);
  } catch (error) {
    // Only a message whose words reached the mail server may have gone.
    const sure = !mail || !error.handed;
    keep((next) => failed(next, id, started, sure));
    if (!mail) throw error;
    throw Error(error.code === "EAUTH" ? "Your email account refused the sign-in. Check MAIL_USER and MAIL_PASSWORD. Nothing was sent."
      : error.code === "EENVELOPE" ? "Your email account refused that address. Nothing was sent."
      : sure ? "Your email account could not be reached. Nothing was sent. Try again in a few minutes."
      : "Your email account did not confirm the message. Look in your Sent email before trying again.");
  } finally {
    live.delete(id);
  }
  return (next) => {
    const request = settled(next, id, started) || find(next, id);
    // The patient may have said they sent it while it was going.
    if (kind !== "request" || !wasSent(request)) record(next, request, kind, "email", today(), recipient, files);
  };
}

// The fax service emails the patient a link, and the fax goes out only once they click it, so a fax is "waiting" until then.
export async function sendFax(db, { id, kind = "request", to, digest }, files, keep = (change) => change(db)) {
  const request = find(db, id, kind), { person } = request, number = faxNumber(to);
  realPatient(db, request);
  const { started, db: seen } = start(db, { id, kind, to, digest }, "fax", files, keep);
  try {
    const letters = [await letterFile(seen, id, kind, files), ...(kind === "request" ? [] : [await letterFile(seen, id, "request", files)])];
    const job = await submitFax({ to: number, name: person.name, email: person.email, files: letters.map(({ bytes }, i) => ({ name: i ? "Original request.pdf" : "Letter.pdf", bytes })) });
    return (next) => {
      const request = settled(next, id, started), fax = { job, kind, to: line(to, 40), date: today(), status: "pending" };
      if (request) request.fax = fax;
      // The patient said they sent it while this fax went to the service, so the request stays sent. The service still emails
      // them its link, and the fax goes out if they click it: it is kept apart, and recorded if it goes.
      else keepSpare(find(next, id), fax);
      return { email: person.email };
    };
  } catch (error) {
    // Nothing reaches a hospital before the patient clicks the fax service's link, so a refusal here never sent anything. An
    // answer lost on the way back may still mean the service took it and emailed the link, so the patient was told to look.
    keep((next) => failed(next, id, started, !error.unsure));
    throw error;
  } finally {
    live.delete(id);
  }
}
// Asks the service about every fax still waiting: the request's own and the spares. A fax waits until the service says it went,
// failed, or still was not clicked once its link ran out. When the service cannot be reached, everything keeps waiting.
export async function checkFax(db, { id }, files) {
  const request = find(db, id), own = request.fax?.status === "pending" ? [request.fax] : [], faxes = [...own, ...spareFaxes(request)];
  if (!faxes.length) return () => ({ status: request.fax?.status || "" });
  const answers = await Promise.allSettled(faxes.map(({ job }) => faxStatus(job)));
  if (answers.every(({ status }) => status === "rejected")) throw answers[0].reason;
  return (next) => {
    const request = find(next, id), outcomes = [];
    faxes.forEach((fax, i) => {
      if (answers[i].status === "rejected") return;
      const { status, at, detail, answered, unknown } = answers[i].value, spare = i >= own.length;
      // A fax the service no longer knows, once its link has run out, cannot go any more, whether it is the request's own or a spare.
      const ranOut = status === "pending" && (answered || unknown) && linkRanOut(fax);
      if (status === "pending" && !ranOut) return;
      const went = Number.isNaN(Date.parse(at)) ? today() : new Date(at).toLocaleDateString("en-CA"), day = went < fax.date || went > today() ? today() : went;
      if (!spare) {
        // The patient may have cancelled, or sent it another way, while the service was answering.
        if (request.fax?.job !== fax.job || request.fax.status !== "pending") return;
        if (status === "sent") {
          record(next, request, fax.kind, "fax", day, fax.to, files);
          request.sent.at(-1).delivered = true;
        } else request.fax = { ...request.fax, status: ranOut ? "expired" : status, detail: ranOut ? "" : detail };
      } else {
        const kept = spareFaxes(request);
        if (!kept.some(({ job }) => job === fax.job)) return;
        if (status === "sent") request.sent.push({ kind: fax.kind, method: "fax", date: day, to: fax.to, delivered: true });
        setSpares(request, kept.filter(({ job }) => job !== fax.job));
      }
      outcomes.push(ranOut ? "expired" : status);
    });
    return { status: ["sent", "failed", "expired"].find((status) => outcomes.includes(status)) || "pending" };
  };
}
