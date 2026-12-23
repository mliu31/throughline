// What each request to the app may carry. The server parses every body and query against this before a route sees it, and the
// pages are type-checked against the same shapes, so the two can never drift apart. A route's own rules (a date in the past,
// a record that exists) stay with the route. This only says what shape the words come in.
import { z } from "zod";

const id = z.string().min(1).max(2000);
// Words a person typed. The route trims and shortens them.
const text = z.string().nullish();
const yes = z.boolean().optional();
// Where a file came from: a health system already listed, or "new" with its name.
const place = { site: z.string().optional(), siteName: text };
// A day, or as much of one as the patient remembers ("Spring 2019").
const day = z.string().max(40).optional();
const story = { complaint: text, diagnosis: text, treatment: text };
// An entry the patient writes: a note, a problem or a visit.
const entry = {
  kind: z.string().optional(), title: text, text, date: day, specialty: text, mode: text, clinician: text, ...story,
  problem: z.string().optional(), encounter: z.string().optional(), outcome: text, feedback: text,
};
// A file sent inside a JSON body, as base64.
const file = z.string().min(1);

export const bodies = {
  workspace: z.object({ open: z.string() }),
  connect: z.object({ source: z.string() }),
  "connect-athenahealth": z.object({}),
  "gather-start": z.object({ sources: z.array(z.string()) }),
  "gather-next": z.object({ skip: text }),
  "gather-stop": z.object({}),
  "gather-clear": z.object({}),
  "show-file": z.object({ id }),
  "imaging-start": z.object({}),
  "imaging-cancel": z.object({ id }),
  // The scans the patient ticked, each with the report it goes with, if any.
  "imaging-save": z.object({ id, ...place, studies: z.array(z.object({ uid: z.string(), report: z.string().optional() })) }),
  confirm: z.object({ key: z.string() }),
  "request-find": z.object({ id, website: text }),
  // `digest` is what Review and Send showed (requests.mjs reviewDigest). Nothing goes out without it, or if it no longer matches.
  "request-send": z.object({ id, kind: z.string().optional(), to: text, digest: z.string().max(128).optional() }),
  "request-fax": z.object({ id, kind: z.string().optional(), to: text, digest: z.string().max(128).optional() }),
  "request-fax-check": z.object({ id }),
  // The patient's details, their signature (a PNG drawing, or their typed name) and where to ask. server/requests/letters.mjs checks each.
  "request-create": z.object({
    name: text, birthDate: day, otherNames: text, address: text, phone: text, email: text,
    signature: z.string().max(600000).optional(), typedSignature: yes,
    sources: z.array(z.string()).max(100).optional(), others: z.array(z.string()).max(100).optional(),
    scans: yes, chart: yes, listScans: yes, delivery: z.enum(["link", "disc"]).optional(),
  }),
  // One thing the patient did to a request (update in server/requests/service.mjs). `method`, `date` and `to` say how a letter went, or is to go.
  "request-update": z.object({
    id, action: z.enum(["sent", "extended", "way", "cancel-fax", "missing", "done", "reopen", "remove"]), kind: z.enum(["request", "late", "incomplete"]).optional(),
    method: z.string().max(40).optional(), date: day, to: text, missing: text,
  }),
  "request-draft-remove": z.object({ id }),
  "paper-text": z.object({ id }),
  "record-move": z.object({ id, ...place, everyOrder: z.enum(["yes", "no"]).optional() }),
  "health-system": z.object({ id, name: text }),
  "health-system-remove": z.object({ id }),
  integration: z.object({ name: text }),
  entries: z.object(entry),
  answer: z.object({ kind: z.string(), evidence: z.unknown().optional(), with: z.unknown().optional(), when: z.unknown().optional(), problem: z.string().optional(), value: z.unknown().optional() }),
  "visit-story": z.object({ visitId: id, ...story }),
  "visit-tag": z.object({ visitId: id, problem: z.string().optional(), title: text, on: yes }),
  suggestion: z.object({ visitId: id, title: text, yes }),
  "found-problem": z.object({ id, yes }),
  "visit-placement": z.object({ recordId: id, visitId: z.string() }),
  resolution: z.object({ id, date: z.string().nullish() }),
  link: z.object({ from: id, to: id, label: z.string(), reason: text, evidence: z.string().optional() }),
  "paper-visit": z.object({ ...entry, data: file, fileName: text }),
  scan: z.object({ data: file, ...place, practice: text, date: day, text, title: text, problem: z.string().optional() }),
  drafts: z.object({ consent: yes }),
  "draft-action": z.object({ ...entry, id, action: z.enum(["save", "approve", "discard"]) }),
  // What the patient wrote on a problem's report (web/src/areas/report/own.ts), and the report as the page showed it
  // (share.ts). report.mjs trims and shortens each part, and keeps only these, whatever else is sent.
  "report-words": z.object({ problem: z.string(), words: z.object({ doctor: text, why: text, short: text, questions: text }) }),
  share: z.object({
    problem: z.string(), days: z.union([z.number(), z.string().regex(/^\d+$/)]).optional(),
    report: z.object({
      title: text, name: text, prepared: text, doubt: text, doctor: text, why: text, short: text, questions: z.array(z.string()).optional(),
      parts: z.array(z.object({ title: text, rows: z.array(z.object({ when: text, name: text, words: text, by: text, went: text })).optional(), more: text, next: yes })).optional(),
    }),
  }),
  revoke: z.object({ id }),
};

// What each question by address may carry.
export const queries = {
  source: z.object({ id }),
  scan: z.object({ id }),
  attachment: z.object({ id, index: z.coerce.number().int().min(0) }),
  imaging: z.object({ id }),
  "request-signature": z.object({ id }),
  "request-letter": z.object({ id, kind: z.string().optional() }),
  "request-email": z.object({ id, kind: z.string().optional(), to: text }),
  "health-systems": z.object({ q: text, platform: z.string().optional() }),
  preview: z.object({ key: z.string() }),
  "imaging-file": z.object({ id }),
};

// The first thing wrong with a body, in words a person can act on. Field names never reach them.
export function problemWith(error) {
  const issue = error.issues?.[0];
  return issue?.code === "too_big" ? "That is too long." : "Invalid request.";
}
