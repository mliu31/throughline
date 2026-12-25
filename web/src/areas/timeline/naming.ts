// What a record is called on the Timeline, and the one line shown under an entry.
import { recordTitle, scanName, shorten, titleCase } from "../../../../shared/words.js";
import { dayOf, kinds, line, orderDetails, unmarked } from "../../lib/text.ts";
import type { RecordNode } from "../../lib/types.ts";
import { grouped } from "../map/words.ts";

const dated = /^\s*\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\s*(?:[-–:]\s*)?/, letters = "PA(?:-C)?|MD|DO|NP|RN|PT|DPT|OTR?|PhD|PsyD|DC|LMT|ATC?|SLP";
const person = new RegExp(`^([A-Za-z][A-Za-z .'’-]*?,? (?:${letters}))(?: at .+)?$`), shortForms: [RegExp, string][] = [[/\bhw\b/gi, "homework"], [/\bappts\b/gi, "appointments"], [/\bappt\b/gi, "appointment"]];
// The name a camera, phone or scanner gives a picture ("IMG_2325", "Scan 12", "PXL_20240102_1234") says nothing of what it is.
const fromCamera = /^(?:img|dsc[nf]?|pxl|mvimg|pict|p|scan(?:ned)?(?: ?doc(?:ument)?)?|image|photo|picture|screen ?shot|camscanner|doc(?:ument)?|untitled|file)?[\s_.()\-\d]*$/i;
// A paper is named by what it is. Its file name often starts with the day and ends with who signed it, and the row says both of those itself.
function paperName(title: string): string {
  const parts = title.replace(dated, "").split(/\s+[-–]\s+/).map((part) => part.trim()).filter(Boolean), own = parts.filter((part) => !person.test(part) && !fromCamera.test(part)), by = parts.find((part) => person.test(part));
  if (!own.length) return by ? "Notes From " + person.exec(by)![1] : "Paper Record";
  const text = shortForms.reduce((said, [short, whole]) => said.replace(short, whole), own.join(": "));
  return titleCase(/\bviews?\b|\bunilateral\b|\bbilateral\b|\bcontrast\b/i.test(text) ? scanName(text) : recordTitle(text));
}
export function recordName(n: Pick<RecordNode, "title" | "kind" | "source" | "reportType">): string {
  if (n.source === "journal") return n.title;
  return n.kind === "scan" ? paperName(n.title) : n.kind === "imaging" || n.reportType === "imaging" ? scanName(n.title) : n.kind === "condition" ? titleCase(recordTitle(n.title)) : recordTitle(n.title);
}

// What a row says under a record's name.
export const underOf = (n: RecordNode) => orderDetails(n) || (!n.reportType && ["test", "treatment", "background"].includes(n.kind) && n.text !== n.title ? n.text : "") || n.author;
// Two in one list with the same name, day and words get one thing more that tells them apart: what each one is, that its file never came,
// or the first of its details that differs. When nothing does, they are numbered.
export function apartIn(records: RecordNode[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const same of grouped(records, (n) => [recordName(n), dayOf(n), underOf(n)].join("\n")).values()) {
    if (same.length < 2) continue;
    const details = [...new Set(["Status", ...same.flatMap((n) => (n.facts || []).map(([name]) => name))])];
    const ways: ((n: RecordNode) => string)[] = [(n) => kinds[n.kind], (n) => n.attachments?.length && !n.attachments.some((file) => file.available) ? "No file came with it" : "",
      ...details.map((name) => (n: RecordNode) => { const words = n.facts?.find(([own]) => own === name)?.[1].join(", ") || ""; return !words || /\d{4}-\d\d-\d\dT/.test(words) ? "" : shorten(name === "Status" ? words : name + ": " + words, 60); })];
    let said = same.map(() => "");
    for (const way of ways) { const more = same.map((n, i) => line(said[i], way(n))); if (new Set(more).size > new Set(said).size) said = more; }
    const numbers = new Map<string, number>(), all = grouped(said, (words) => words);
    for (const [i, n] of same.entries()) { const words = said[i]!, of = all.get(words)!.length, at = (numbers.get(words) || 0) + 1; numbers.set(words, at); out.set(n.id, line(words, of > 1 && at + " of " + of)); }
  }
  return out;
}

// The first line of some words that says something, with no bullets, headings or web addresses. Nothing when there is none. Words the
// patient or a clinician jotted down start like a sentence, without a "Dx:" in front.
export function previewOf(text: string | undefined): string {
  for (const line of unmarked(text).split(/\n|\s*[•●▪]\s*/)) {
    const words = line.replace(/\S*(?:https?:\/\/|www\.)\S*/gi, " ").replace(/^\s*(?:(?:[-–—*+>#]+|\d{1,2}[.)]|[a-z][.)])\s+)+/i, "").replace(/\s+/g, " ").trim().replace(/^dx:\s*/i, "").replace(/[\s:;,–—-]+$/, "").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
    if (words.split(" ").filter((word) => /\p{L}{2}/u.test(word)).length > 2) return shorten(words, 150);
  }
  return "";
}
