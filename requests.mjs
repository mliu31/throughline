// Records requests: one signed letter per hospital, sent only when the patient says so, with the legal deadline tracked.
// The right to a copy comes from 45 CFR 164.524. https://www.law.cornell.edu/cfr/text/45/164.524
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import PDFDocument from "pdfkit";
import { emailAddress as address, reportsWithoutScans } from "./drafts.mjs";
import { faxDays, faxNumber, faxStatus, submitFax } from "./fax.mjs";

export { reportsWithoutScans };

const require = createRequire(import.meta.url);
// The fonts built into PDF cannot write every name. These cover most alphabets.
const font = (name) => require.resolve("dejavu-fonts-ttf/ttf/" + name + ".ttf");
const methods = ["email", "fax", "mail", "online form", "portal message", "in person"];
const kinds = ["request", "late", "incomplete"];
const text = (value, max) => String(value || "").replace(/[^\P{C}\n]/gu, "").trim().slice(0, max);
const line = (value, max) => text(value, max).replace(/\s+/g, " ");
const today = () => new Date().toLocaleDateString("en-CA");
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || "") && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const addDays = (day, count) => new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);
const longDate = (day) => new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(day));

// Hospitals must follow the shorter 15-day rule by July 19, 2027 (91 FR 74848).
export const daysToAnswer = (sent) => sent >= "2027-07-19" ? 15 : 30;
// The clock starts when the hospital receives the request. Allow five days for paper mail.
export function dueDate({ sent = [], extended }) {
  const first = sent.find((item) => item.kind === "request");
  return first ? addDays(first.date, daysToAnswer(first.date) + (first.method === "mail" ? 5 : 0) + (extended ? 30 : 0)) : "";
}

const pdfName = (request, kind) => ({ request: "Records request", late: "Overdue records request", incomplete: "Incomplete records request" })[kind] +
  " - " + (request.hospital.replace(/[^\p{L}\p{N} .-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "hospital") + ".pdf";
const file = (folder, request, kind) => path.join(folder, path.basename(request.id) + "-" + kind + ".pdf");

// The letter in plain parts, so the same words reach paper, fax and the screen.
export function letterParts(request, kind = "request", day = today()) {
  const { wants, person } = request, first = request.sent?.find((item) => item.kind === "request");
  const reach = [person.phone, person.email].filter(Boolean).join(" or ");
  const identity = "Patient: " + person.name + "\nDate of birth: " + longDate(person.birthDate) + (person.otherNames ? "\nOther names used: " + person.otherNames : "") +
    (person.recordNumber ? "\nMedical record number: " + person.recordNumber : "");
  const scans = "All of my imaging, from every year, as the original DICOM files. Please include every study and every series: X-ray, CT, MRI, ultrasound, echocardiogram, nuclear medicine, mammogram and any other scan. " +
    "Reports, screenshots, JPEGs and PDFs are not a substitute. If radiology or cardiology keeps images in a separate system, please pass this request to them.";
  const chart = "My complete medical record (the “designated record set”), from every year: visit notes, test results, imaging and pathology reports, procedure notes, medicines, orders, letters and scanned documents.";
  const asked = [wants.scans && scans, wants.chart && chart].filter(Boolean);
  const how = request.delivery === "disc" ? "Please mail them on a disc or USB drive to the address above."
    : "Please send a secure download link to " + person.email + ". If you cannot, a disc or USB drive mailed to the address above is fine.";
  if (kind === "request") return {
    title: "Request for copies of my own health records", identity,
    body: ["I am the patient. Under the HIPAA right of access (45 CFR 164.524), please send me copies of the records listed here.",
      ...asked.map((item, i) => (asked.length > 1 ? i + 1 + ". " : "") + item),
      how + " I am asking for electronic copies in the format above. If you cannot readily make that format, please contact me so we can agree on another one.",
      "Time: HIPAA gives you " + daysToAnswer(day) + " calendar days from the day you receive this. If you need the one 30-day extension, please write to me with the reason and the date you will finish.",
      "Cost: HIPAA allows only a reasonable, cost-based fee for a patient’s own copies. Please tell me the amount before you start any work you would charge for.",
      "If you need to confirm who I am, or need your own form, please contact me right away at " + reach + ". This is a request for my own records, not permission to release them to anyone else."],
    list: request.known || [],
  };
  const opening = "On " + longDate(first.date) + " I asked for copies of my own health records under the HIPAA right of access (45 CFR 164.524). A copy of that request is attached.";
  return { title: kind === "late" ? "Second notice: my records request is overdue" : "My records request is not complete", identity, list: [],
    body: kind === "late"
      ? [opening, "The time to answer ended on " + longDate(dueDate(request)) + ". I have not received everything I asked for or a written denial.",
        "Please send the records now, or write to me with the reason for the delay and the date I will have them.", "You can reach me at " + reach + ". If this is not resolved, I can file a complaint with the Office for Civil Rights at the U.S. Department of Health and Human Services."]
      : [opening, "What I received is not complete." + (request.missing ? " Still missing: " + request.missing : ""), ...(wants.scans ? ["For imaging, I need the original DICOM files for every series. Reports, screenshots, JPEGs and PDFs are not a substitute."] : []),
        "Please send the rest, or write to me with the reason you cannot.", "You can reach me at " + reach + "."] };
}
export async function letterPdf(request, kind, signature, day = today()) {
  const { person } = request, parts = letterParts(request, kind, day);
  const doc = new PDFDocument({ size: "LETTER", margins: { top: 46, bottom: 46, left: 62, right: 62 }, info: { Title: parts.title, Author: person.name } });
  const chunks = [], done = new Promise((resolve, reject) => doc.on("data", (chunk) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject));
  doc.registerFont("plain", font("DejaVuSans")).registerFont("bold", font("DejaVuSans-Bold"));
  doc.font("plain").fontSize(9).text([person.name, person.address, person.phone, person.email].filter(Boolean).join("\n"), { lineGap: 1 });
  doc.moveDown(0.8).text(longDate(day)).moveDown(0.8).text("To: Medical Records (Health Information Management) and Radiology\n" + request.hospital);
  doc.moveDown(0.9).font("bold").fontSize(12).text(parts.title).moveDown(0.5).font("plain").fontSize(9).text(parts.identity, { lineGap: 1.5 });
  for (const item of parts.body) doc.moveDown(0.65).text(item, { lineGap: 1.8 });
  // Keep the signature with its name.
  if (doc.y > doc.page.height - 46 - 100) doc.addPage();
  doc.moveDown(0.9).text("Sincerely,");
  if (signature) {
    doc.image(signature, doc.x, doc.y + 4, { fit: [190, 44] });
    doc.y += 52;
  } else doc.moveDown(0.6).font("bold").text("/s/ " + person.name).font("plain");
  doc.text(person.name + " (patient) · " + longDate(day));
  if (parts.list.length) {
    doc.addPage().font("bold").fontSize(12).text("Scans I already know about").font("plain").fontSize(9).moveDown(0.4)
      .text("Please send every scan you have, not only these. Patient: " + person.name + ", born " + longDate(person.birthDate) + ".").moveDown(0.8);
    for (const item of parts.list) doc.text("• " + (item.date ? longDate(item.date) + " · " : "") + item.title, { lineGap: 2 });
  }
  doc.end();
  return done;
}
function signatureImage(value) {
  if (!value) return;
  const bytes = Buffer.from(String(value).replace(/^data:image\/png;base64,/, ""), "base64");
  if (bytes.length > 400000 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw Error("The signature could not be read. Sign again.");
  return bytes;
}

const savedSignature = (folder) => path.join(folder, "signature.png");
function personFrom(b) {
  const person = { name: line(b.name, 120), birthDate: b.birthDate, otherNames: line(b.otherNames, 160), address: text(b.address, 240), phone: line(b.phone, 40),
    email: line(b.email, 160), recordNumber: "" };
  if (!person.name || !person.address || !person.phone) throw Error("Add your name, address and phone number, so the hospital can find you and reply.");
  if (!isDay(person.birthDate) || person.birthDate > today()) throw Error("Enter your date of birth.");
  if (!address.test(person.email)) throw Error("Enter your email address.");
  return person;
}
// The drawing to put on a letter, or undefined for a typed name.
function signatureFrom(db, b, folder) {
  if (b.savedSignature === true && db.savedSignature === "typed") return;
  if (b.savedSignature === true && db.savedSignature === "drawn" && fs.existsSync(savedSignature(folder))) return fs.readFileSync(savedSignature(folder));
  const signature = signatureImage(b.signature);
  if (!signature && b.typedSignature !== true) throw Error("Sign in the box, or choose to sign with your typed name.");
  return signature;
}
// Kept only when the patient asks, so later letters need no new signature. Each one still waits for them to press Send.
function keepSignature(db, signature, folder) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (signature) fs.writeFileSync(savedSignature(folder), signature, { mode: 0o600 });
  else fs.rmSync(savedSignature(folder), { force: true });
  db.savedSignature = signature ? "drawn" : "typed";
}
export function saveDetails(db, b, folder) {
  if (db.demo) throw Error("Switch to your personal workspace to request your records.");
  if (b.forget === true) {
    fs.rmSync(savedSignature(folder), { force: true });
    delete db.savedSignature;
    return;
  }
  const person = personFrom(b), signature = signatureFrom(db, b, folder);
  keepSignature(db, signature, folder);
  db.contactDetails = person;
}
// Turns an agent's draft into a signed letter, once the patient opens it.
export async function accept(db, draft, folder) {
  if (!draft) throw Error("This draft is gone. Reload the page.");
  if (!db.contactDetails || !db.savedSignature) throw Error("Add your details and signature first.");
  const source = Object.keys(db.sources).find((key) => db.sources[key].name.toLowerCase() === draft.hospital.toLowerCase());
  return create(db, { ...db.contactDetails, savedSignature: true, ...draft.wants, listScans: true, ...(source ? { sources: [source] } : { others: [draft.hospital] }) }, folder);
}
export async function create(db, b, folder) {
  if (db.demo) throw Error("Switch to your personal workspace to request your records.");
  const person = personFrom(b), wants = { scans: b.scans === true, chart: b.chart === true };
  if (!wants.scans && !wants.chart) throw Error("Choose what to ask for.");
  const signature = signatureFrom(db, b, folder);
  const picked = (Array.isArray(b.sources) ? b.sources : []).map((key) => {
    if (!Object.hasOwn(db.sources, key)) throw Error("Choose a hospital from your list.");
    return { source: key, hospital: db.sources[key].name };
  });
  const typed = (Array.isArray(b.others) ? b.others : []).map((name) => ({ hospital: line(name, 120) })).filter(({ hospital }) => hospital);
  const hospitals = [...new Map([...picked, ...typed].reverse().map((item) => [item.hospital.toLowerCase(), item])).values()].reverse().slice(0, 30);
  if (!hospitals.length) throw Error("Choose or type at least one hospital.");
  db.recordRequests ||= [];
  const open = hospitals.find(({ hospital }) => db.recordRequests.some((r) => !r.done && r.hospital.toLowerCase() === hospital.toLowerCase()));
  if (open) throw Error("You already have an open request for " + open.hospital + ".");
  const added = [], contacts = db.recordContacts || {};
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const { hospital, source } of hospitals) {
    const known = wants.scans && b.listScans === true && source ? reportsWithoutScans(db, source).slice(0, 45).map(({ title, date }) => ({ title: line(title, 110), date: isDay(date) ? date : "" })) : [];
    const request = { id: randomUUID(), hospital, ...(source ? { source } : {}), created: today(), person, wants, delivery: b.delivery === "disc" ? "disc" : "link", known,
      contact: contacts[hospital.toLowerCase()] || "", sent: [] };
    fs.writeFileSync(file(folder, request, "request"), await letterPdf(request, "request", signature), { mode: 0o600 });
    added.push(request);
  }
  db.recordRequests.push(...added);
  db.contactDetails = person;
  if (b.keepSignature === true) keepSignature(db, signature, folder);
  return added.map(({ id }) => id);
}
export function find(db, id, kind = "request") {
  const request = (db.recordRequests || []).find((r) => r.id === id);
  if (!request || !kinds.includes(kind)) throw Error("Request not found.");
  if (kind !== "request" && !request.sent.some((item) => item.kind === "request")) throw Error("Send the request before a follow-up.");
  if (kind === "late" && dueDate(request) >= today()) throw Error("This request is not overdue yet.");
  return request;
}
export async function letterFile(db, id, kind, folder) {
  const request = find(db, id, kind);
  return { name: pdfName(request, kind), bytes: kind === "request" ? fs.readFileSync(file(folder, request, kind)) : await letterPdf(request, kind) };
}
export function update(db, b, folder) {
  const request = find(db, b.id);
  if (b.action === "sent") {
    if (!methods.includes(b.method)) throw Error("Choose how you sent it.");
    if (!isDay(b.date) || b.date > today() || b.date < request.created) throw Error("Choose the day you sent it, between the day you wrote it and today.");
    record(db, request, b.kind || "request", b.method, b.date, line(b.to, 160));
  } else if (b.action === "extended") {
    if (!request.sent.length || request.extended) throw Error("HIPAA allows only one extension.");
    request.extended = true;
  } else if (b.action === "cancel-fax") delete request.fax;
  else if (b.action === "missing") request.missing = line(b.missing, 300);
  else if (b.action === "done") request.done = today();
  else if (b.action === "reopen") delete request.done;
  else if (b.action === "remove") {
    if (request.sent.length) throw Error("This request was sent, so it stays in your list.");
    fs.rmSync(file(folder, request, "request"), { force: true });
    db.recordRequests = db.recordRequests.filter((r) => r !== request);
  } else throw Error("Unknown request action.");
}
function record(db, request, kind, method, date, to) {
  find(db, request.id, kind);
  if (kind === "request" && request.sent.some((item) => item.kind === "request")) throw Error("This request was already sent.");
  request.sent.push({ kind, method, date, to });
  delete request.fax;
  // The next request to this hospital starts with the address that was used.
  if (method === "email" && to) (db.recordContacts ||= {})[request.hospital.toLowerCase()] = request.contact = to;
}

// Email goes out through the patient's own account. Its password stays in the environment and is never saved or shown.
export function mailAccount(env = process.env) {
  const user = env.MAIL_USER, pass = env.MAIL_PASSWORD, domain = (user || "").split("@")[1]?.toLowerCase();
  if (!user || !pass) return;
  const hosts = { "gmail.com": "smtp.gmail.com", "googlemail.com": "smtp.gmail.com", "icloud.com": "smtp.mail.me.com", "me.com": "smtp.mail.me.com", "yahoo.com": "smtp.mail.yahoo.com", "fastmail.com": "smtp.fastmail.com", "aol.com": "smtp.aol.com" };
  const host = env.MAIL_HOST || hosts[domain];
  if (!host) return;
  const port = Number(env.MAIL_PORT || (host === "smtp.mail.me.com" ? 587 : 465)), local = ["127.0.0.1", "localhost"].includes(host);
  // Anything that leaves this computer must be encrypted.
  return { user, options: { host, port, secure: port === 465, requireTLS: !local && port !== 465, auth: { user, pass }, connectionTimeout: 15000, socketTimeout: 60000 } };
}
async function message(db, id, kind, to, from, folder) {
  realPatient(db, find(db, id, kind));
  const request = find(db, id, kind), letter = await letterFile(db, id, kind, folder), { person } = request;
  const about = { request: "I am a patient asking for copies of my own health records.", late: "I am a patient following up on an overdue request for my own health records.",
    incomplete: "I am a patient following up on records that arrived incomplete." }[kind];
  // The subject and the message stay general. The private details are in the attached letter.
  return {
    from: { name: person.name, address: from }, ...(to ? { to: { name: "", address: to } } : {}), ...(from === person.email ? {} : { replyTo: { name: person.name, address: person.email } }),
    subject: { request: "Patient request for records", late: "Overdue patient request for records", incomplete: "Incomplete patient request for records" }[kind],
    text: "To the medical records office at " + request.hospital + ":\n\n" + about + (kind === "request" ? " My signed request is attached. It includes what I need and how to send it." : " My letter and my original request are attached.") +
      "\n\nPlease reply to confirm that you received this. If it belongs with another office, please forward it and tell me who has it.\n\n" + person.name + "\n" + person.phone + "\n" + person.email + "\n",
    attachments: [letter, ...(kind === "request" ? [] : [await letterFile(db, id, "request", folder)])].map(({ name, bytes }) => ({ filename: name, content: bytes, contentType: "application/pdf" })),
    disableFileAccess: true, disableUrlAccess: true,
  };
}
// Sandbox records belong to a made-up patient. A letter with that name must never reach a real hospital.
export const testPatient = (db, { person }) => Object.values(db.sources).some((source) => source.sandbox && source.lastSync) && person.name.toLowerCase() === String(db.patient || "").toLowerCase();
function realPatient(db, request) {
  if (testPatient(db, request)) throw Error("This letter has the sandbox test patient’s name. Write a new one with your own name before you send anything.");
}
export const checkedAddress = (value) => {
  const to = line(value, 160);
  if (!address.test(to)) throw Error("Enter the records office’s email address.");
  return to;
};
// A draft the patient's own email app can open. It has not been sent.
export async function draft(db, id, kind, to, folder) {
  const mail = await message(db, id, kind, to && checkedAddress(to), find(db, id).person.email, folder);
  return new MailComposer({ ...mail, headers: { "X-Unsent": "1" } }).compile().build();
}
const sending = new Set();
export async function send(db, { id, kind = "request", to }, folder) {
  const account = mailAccount(), request = find(db, id, kind), recipient = checkedAddress(to);
  if (!account) throw Error("Sending from throughline is not set up. Open the letter in your email app instead.");
  realPatient(db, request);
  if (kind === "request" && request.sent.length) throw Error("This request was already sent.");
  if (sending.has(id)) throw Error("This request is being sent now.");
  sending.add(id);
  const transport = nodemailer.createTransport(account.options);
  try {
    await transport.sendMail(await message(db, id, kind, recipient, account.user, folder));
  } catch (error) {
    throw Error(error.code === "EAUTH" ? "Your email account refused the sign-in. Check MAIL_USER and MAIL_PASSWORD. Nothing was sent."
      : error.code === "EENVELOPE" ? "Your email account refused that address. Nothing was sent."
      : "Your email account did not confirm the message. Look in your Sent folder before trying again.");
  } finally {
    transport.close();
    sending.delete(id);
  }
  return (next) => record(next, find(next, id, kind), kind, "email", today(), recipient);
}

// A free fax waits until the patient clicks the link the fax service emails them. The link works for five days.
export const faxWaiting = ({ fax }) => fax?.status === "pending" && today() <= addDays(fax.date, faxDays);
export async function sendFax(db, { id, kind = "request", to }, folder) {
  const request = find(db, id, kind), { person } = request, number = faxNumber(to);
  realPatient(db, request);
  if (kind === "request" && request.sent.length) throw Error("This request was already sent.");
  if (faxWaiting(request)) throw Error("A fax for this request is waiting for you to click the link in your email.");
  if (sending.has(id)) throw Error("This request is being sent now.");
  sending.add(id);
  try {
    const letters = [await letterFile(db, id, kind, folder), ...(kind === "request" ? [] : [await letterFile(db, id, "request", folder)])];
    const job = await submitFax({ to: number, name: person.name, email: person.email, files: letters.map(({ bytes }, i) => ({ name: i ? "Original request.pdf" : "Letter.pdf", bytes })) });
    return (next) => {
      find(next, id, kind).fax = { job, kind, to: line(to, 40), date: today(), status: "pending" };
      return { email: person.email };
    };
  } finally {
    sending.delete(id);
  }
}
export async function checkFax(db, { id }) {
  const { fax } = find(db, id);
  if (fax?.status !== "pending") return () => ({ status: fax?.status || "" });
  const { status, at, detail } = await faxStatus(fax.job);
  return (next) => {
    const request = find(next, id);
    // The patient may have cancelled, or sent it another way, while the service was answering.
    if (request.fax?.job !== fax.job || status === "pending") return { status };
    if (status === "failed") request.fax = { ...request.fax, status, detail };
    else {
      const day = Number.isNaN(Date.parse(at)) ? today() : new Date(at).toLocaleDateString("en-CA");
      record(next, request, fax.kind, "fax", day < fax.date || day > today() ? today() : day, fax.to);
      request.sent.at(-1).delivered = true;
    }
    return { status };
  };
}
