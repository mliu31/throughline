// What a records request letter says, who it is from, where it is kept and when the hospital must answer. These are fixed
// rules that send nothing. The right to a copy comes from 45 CFR 164.524. https://www.law.cornell.edu/cfr/text/45/164.524
import { emailAddress as address } from "./drafts.mjs";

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
const file = (request, kind) => "letter/" + request.id + "-" + kind + ".pdf";

// Who the letter is from and to, above its words.
export const letterHead = ({ person, hospital }) => ({ from: [person.name, person.address, person.phone, person.email].filter(Boolean).join("\n"), to: "To: Medical Records (Health Information Management) and Radiology\n" + hospital });
const listed = (item) => (item.date ? longDate(item.date) + " · " : "") + item.title;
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
  const ends = { date: longDate(day), closing: person.name + " (patient) · " + longDate(day), listNote: "Please send every scan you have, not only these. Patient: " + person.name + ", born " + longDate(person.birthDate) + "." };
  if (kind === "request") return {
    ...ends, title: "Request for copies of my own health records", identity,
    body: ["I am the patient. Under the HIPAA right of access (45 CFR 164.524), please send me copies of the records listed here.",
      ...asked.map((item, i) => (asked.length > 1 ? i + 1 + ". " : "") + item),
      how + " I am asking for electronic copies in the format above. If you cannot readily make that format, please contact me so we can agree on another one.",
      "Time: HIPAA gives you " + daysToAnswer(day) + " calendar days from the day you receive this. If you need the one 30-day extension, please write to me with the reason and the date you will finish.",
      "Cost: HIPAA allows only a reasonable, cost-based fee for a patient’s own copies. Please tell me the amount before you start any work you would charge for.",
      "If you need to confirm who I am, or need your own form, please contact me right away at " + reach + ". This is a request for my own records, not permission to release them to anyone else."],
    list: request.known || [],
  };
  const opening = "On " + longDate(first.date) + " I asked for copies of my own health records under the HIPAA right of access (45 CFR 164.524). A copy of that request is attached.";
  return { ...ends, title: kind === "late" ? "Second notice: my records request is overdue" : "My records request is not complete", identity, list: [],
    body: kind === "late"
      ? [opening, "The time to answer ended on " + longDate(dueDate(request)) + ". I have not received everything I asked for or a written denial.",
        "Please send the records now, or write to me with the reason for the delay and the date I will have them.", "You can reach me at " + reach + ". If this is not resolved, I can file a complaint with the Office for Civil Rights at the U.S. Department of Health and Human Services."]
      : [opening, "What I received is not complete." + (request.missing ? " Still missing: " + request.missing : ""), ...(wants.scans ? ["For imaging, I need the original DICOM files for every series. Reports, screenshots, JPEGs and PDFs are not a substitute."] : []),
        "Please send the rest, or write to me with the reason you cannot.", "You can reach me at " + reach + "."] };
}
function signatureImage(value) {
  if (!value) return;
  const bytes = Buffer.from(String(value).replace(/^data:image\/png;base64,/, ""), "base64");
  if (bytes.length > 400000 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw Error("The signature could not be read. Sign again.");
  return bytes;
}

// The patient signs each time. The drawing waits beside its letter for the review, and is deleted once the letter is sent.
const drawing = (request) => "letter/" + request.id + "-signature.png";
function discard(files, request) {
  for (const old of [file(request, "request"), drawing(request)]) files.remove(old);
}
function personFrom(b) {
  const person = { name: line(b.name, 120), birthDate: b.birthDate, otherNames: line(b.otherNames, 160), address: text(b.address, 240), phone: line(b.phone, 40),
    email: line(b.email, 160), recordNumber: "" };
  if (!person.name || !person.address || !person.phone) throw Error("Add your name, address and phone number, so the hospital can find you and reply.");
  if (!isDay(person.birthDate) || person.birthDate > today()) throw Error("Enter your date of birth.");
  if (!address.test(person.email)) throw Error("Enter your email address.");
  return person;
}
// The drawing to put on a letter, or undefined for a typed name.
function signatureFrom(b) {
  const signature = signatureImage(b.signature);
  if (!signature && b.typedSignature !== true) throw Error("Sign in the box, or type your name instead.");
  return signature;
}
// The words of the email. The review screen shows these same words before anything is sent.
export function emailWords(request, kind) {
  const { person } = request, about = { request: "I am a patient asking for copies of my own health records.", late: "I am a patient following up on an overdue request for my own health records.",
    incomplete: "I am a patient following up on records that arrived incomplete." }[kind];
  // The subject and the message stay general. The private details are in the attached letter.
  return {
    subject: { request: "Patient request for records", late: "Overdue patient request for records", incomplete: "Incomplete patient request for records" }[kind],
    text: "To the medical records office at " + request.hospital + ":\n\n" + about + (kind === "request" ? " My signed request is attached. It includes what I need and how to send it." : " My letter and my original request are attached.") +
      "\n\nPlease reply to confirm that you received this. If it belongs with another office, please forward it and tell me who has it.\n\n" + person.name + "\n" + person.phone + "\n" + person.email + "\n",
  };
}

// What the service and the PDF writer use besides the rules above.
export { discard, drawing, file, isDay, line, listed, longDate, pdfName, personFrom, signatureFrom, today };
