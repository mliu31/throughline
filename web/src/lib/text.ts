import { placeName, statusWords, titleCase } from "../../../shared/words.js";
import type { Kind, RecordNode, State } from "./types.ts";

// Text as shown. Pieces of one line ("Jun 3, 2021 · UW Health") are set apart by space, not dots. A short piece is kept whole, so a
// line breaks between pieces and never inside one, and a count in brackets stays with the word before it.
// Any words that can hold " · " or "(3)" go through this or <Pieces>. What a person edits never does.
export function shown(text: unknown): string {
  const pieces = String(text ?? "").replace(/^·\s+|\s+·$/g, "").replace(/ (\(\d[\d,]*\))/g, "\u00a0$1").split(/\s+·\s+/);
  return pieces.length < 2 ? pieces[0]! : pieces.map((piece) => piece.length <= 44 ? piece.replace(/ /g, "\u00a0") : piece).join("\u2003 ");
}
export const piecesOf = (text: unknown): string[] => String(text ?? "").replace(/^·\s+|\s+·$/g, "").split(/\s+·\s+/).filter(Boolean).map((piece) => piece.replace(/ (\(\d[\d,]*\))/g, "\u00a0$1"));
// A note's own marks (## headings, **bold**, [links](address)) left out of a one-line preview.
export const unmarked = (text: unknown): string => String(text ?? "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(?:#{1,6}|>)\s+/gm, "").replace(/(\*\*|__)(?=\S)([^]*?\S)\1/g, "$2");
// Words a hospital sent all in capitals, written the way a person would.
export const calm = (text: string | undefined): string => !text || /[a-z]/.test(text) ? text || "" : placeName(text);
export const line = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ");

// Making a formatter is slow, and a page can show a thousand dates.
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }), dayAndYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const fmt = (date: string | undefined | null, year = false) => date ? (year ? dayAndYear : day).format(new Date(date.length === 10 ? date + "T12:00:00Z" : date)) : "Date unavailable";
// A record is dated as exactly as it was known: "Spring 2019" stays that.
export const dayOf = (n: Pick<RecordNode, "when" | "date">) => n.when ? n.when : n.date ? fmt(n.date, true) : "";
// The days something ran, from "Dec 7, 2026" to "Dec 18, 2026", said once: "Dec 7–18, 2026". Over more than a year the months are enough.
export function span(from: string, to: string): string {
  const day = /^([A-Z][a-z]{2}) (\d+), (\d{4})$/, start = day.exec(from), end = day.exec(to);
  if (!start || !end) return from + " – " + to;
  if (start[3] !== end[3]) return start[1] + " " + start[3] + " – " + end[1] + " " + end[3];
  return start[1] + " " + start[2] + (start[1] === end[1] ? "–" + end[2] : " – " + end[1] + " " + end[2]) + ", " + end[3];
}
export const today = () => new Date().toLocaleDateString("en-CA");
export const countLabel = (count: number, noun: string) => count.toLocaleString("en-US") + " " + noun + (count === 1 ? "" : "s");

export const kinds: Record<Kind, string> = {
  document: "Clinical note", problem: "Problem", system: "Body system", visit: "Visit", test: "Test", treatment: "Treatment", request: "Order or referral", note: "My note",
  condition: "Condition", scan: "Paper record", imaging: "Scan", background: "Health history",
};
export const sourceName = (db: State, n: Pick<RecordNode, "source">) =>
  titleCase(db.sources[n.source]?.name || ({ journal: "My Notes", paper: "Imported files", imaging: "Imported files" } as Record<string, string>)[n.source] || "") || "Atlas";
export function orderDetails(n: RecordNode, withIntent = true) {
  if (n.resourceType !== "ServiceRequest") return "";
  const requestedFor = n.requestedFor?.slice(0, 10), label = requestedFor?.length === 10 ? fmt(requestedFor, true) : requestedFor;
  return line(withIntent && n.requestIntent, n.requestStatus && statusWords(n.requestStatus), label && "Requested for " + label);
}
// A problem named the same in several records ("Ischemic chest pain" from three visits) is one.
export function problemNames(problems: RecordNode[]): RecordNode[][] {
  const byName = new Map<string, RecordNode[]>();
  for (const n of problems) { const key = n.title.trim().toLowerCase(); byName.set(key, [...byName.get(key) || [], n]); }
  return [...byName.values()];
}
export const workspaceNames = { personal: "Personal", test: "Test Patient", demo: "Sample" };
