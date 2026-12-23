// What an open visit says, worked out from its records: the patient's own words, the source's, and what the notes say themselves.
import { noteSections, visitHighlights } from "../../../../shared/history.js";
import { titleCase } from "../../../../shared/words.js";
import { dayOf, fmt, line, orderDetails } from "../../lib/text.ts";
import type { EventRecord, HealthEvent, RecordNode } from "../../lib/types.ts";
import { saidAbout } from "../map/words.ts";
import type { HeldVisit, Visit } from "./entries.ts";
import { recordName } from "./naming.ts";

export type StoryKey = "complaint" | "diagnosis" | "treatment";
export type Written = (n: RecordNode) => string | undefined;
export interface Item { record: RecordNode; when: string; detail?: string }
export interface Some<T> { items: T[]; more: number }
export interface Quote { record: RecordNode; words: string; from: string }
// Words saved with a visit. With a `paper` they were read from it, so they are what it says and not the patient's own.
export interface Told { words: string; visitId: string; paper: RecordNode | null }
export type Story = { [K in StoryKey]?: Told[] };
export interface Section { names: string[]; listed: Some<Item>; quotes: Some<Quote>[]; note: string; told: Told[]; empty: boolean }
export interface VisitWords {
  complaint: Section; diagnosis: Section; treatment: Section; note: Item | null; moreNotes: number; happened: string; mine: Some<Item>; results: Some<Item>;
  readings: { label: string; words: string }[]; readingNote: string;
}
const most = 6;
// The paper a visit was read from is one of its records. It is no test or scan.
const highlightsOf = (records: RecordNode[]) => visitHighlights(records.filter((n) => n.kind !== "scan" || n.reportType));
// The records whose own words an open visit quotes.
export const withWords = (records: RecordNode[]): RecordNode[] => { const { notes, results } = highlightsOf(records); return [...notes, ...results]; };
// What was saved with each visit an entry stands for, each thing once.
export function storyOf(visits: HeldVisit[], stories: Record<string, { [K in StoryKey]?: string }> = {}): Story {
  const told = (key: StoryKey) => visits.flatMap(({ visit, records }): Told[] => { const words = stories[visit.id]?.[key]; return words ? [{ words, visitId: visit.id, paper: records.find((n) => n.id === visit.paper) || null }] : []; });
  // Two copies of one paper can be read a little differently. What another already says in full is left out.
  const bare = ({ words }: Told) => words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), once = (list: Told[]) => list.filter((one, i) => !list.some((other, j) => i !== j && bare(other).includes(bare(one)) && (bare(other) !== bare(one) || j < i)));
  return { complaint: once(told("complaint")), diagnosis: once(told("diagnosis")), treatment: once(told("treatment")) };
}
// One visit to read, made of every saved visit an entry stands for. None when its source only mentions it.
export function oneVisit(visits: HeldVisit[]): Visit | null {
  const own = visits.map(({ visit }) => visit).filter((visit) => !visit.referenceOnly), all = (key: "reasons" | "diagnoses") => [...new Set(own.flatMap((visit) => visit[key] || []))];
  return own[0] ? { ...own[0], reasons: all("reasons"), diagnoses: all("diagnoses") } : null;
}
// What the records say about something with no saved visit: its own conclusion, or the patient's words, once for each place.
export function quotesOf(event: HealthEvent, from: EventRecord[], records: RecordNode[]): Quote[] {
  return saidAbout(event, from).flatMap(([place, words]) => {
    const nodes = from.find((r) => r.id === event.evidence.find((x) => x.said === words)?.record)?.nodes || [], record = records.find((n) => nodes.includes(n.id));
    return record ? [{ record, words, from: place }] : [];
  });
}
export function visitWords(visit: Visit | null, records: RecordNode[], story: Story, written: Written): VisitWords {
  // What was entered by mistake says nothing about the visit.
  const held = records.filter((n) => !(n.facts || []).some(([name, values]) => name === "Status" && values.some((value) => /^entered.in.error$/i.test(String(value).trim()))));
  const found = highlightsOf(held) as { notes: RecordNode[]; results: RecordNode[]; plans: RecordNode[]; complaints: RecordNode[]; diagnoses: RecordNode[]; readings: { label: string; values: string[]; dates: string[]; noted: boolean }[] };
  const item = (record: RecordNode, detail?: string): Item => ({ record, when: record.date && record.date !== visit?.date ? dayOf(record) : "", ...(detail ? { detail } : {}) });
  const some = (items: RecordNode[], detail?: (n: RecordNode) => string): Some<Item> => ({ items: items.slice(0, most).map((n) => item(n, detail?.(n))), more: Math.max(0, items.length - most) });
  // The longest note first: it says the most about the visit.
  const documents = found.notes.filter((n) => n.kind === "document").sort((a, b) => (written(b)?.length || 0) - (written(a)?.length || 0));
  const sections = documents.map((record) => ({ record, ...noteSections(written(record) || "") as { [K in StoryKey | "both"]?: string } }));
  const quote = (key: StoryKey | "both"): Some<Quote> => {
    const said = sections.filter((entry, i) => entry[key] && !sections.slice(0, i).some((earlier) => earlier[key]?.includes(entry[key]!)));
    return { items: said.slice(0, 2).map(({ record, [key]: words }) => ({ record, words: words!, from: line(recordName(record), record.author) })), more: Math.max(0, said.length - 2) };
  };
  const others = (names: string[] | undefined, listed: RecordNode[]) => { const known = new Set([...listed.map((n) => n.title.toLowerCase()), visit?.title.toLowerCase()]); return [...new Set((names || []).filter((name) => !known.has(name.toLowerCase())))]; };
  const both = quote("both");
  const section = (key: StoryKey, names: string[], listed: Some<Item>, quotes: Some<Quote>[], note = ""): Section => {
    const told = story[key] || [];
    return { names, listed, quotes, note, told, empty: !names.length && !listed.items.length && !quotes.some((q) => q.items.length) && !note && !told.length };
  };
  const dates = [...new Set(found.readings.flatMap((reading) => reading.dates))].sort();
  return {
    complaint: section("complaint", others(visit?.reasons, found.complaints), some(found.complaints), [quote("complaint")]),
    diagnosis: section("diagnosis", others(visit?.diagnoses, found.diagnoses), some(found.diagnoses), [quote("diagnosis"), both]),
    treatment: section("treatment", [], some(found.plans, (n) => { const order = orderDetails(n, false); return order ? "Order · " + order : n.text !== n.title ? n.text : ""; }), [quote("treatment")]),
    note: documents[0] ? item(documents[0]) : null, moreNotes: Math.max(0, documents.length - 1),
    happened: !documents.length && visit?.text && visit.text !== visit.title ? visit.text : "",
    mine: some(found.notes.filter((n) => n.kind === "note")), results: some(found.results),
    readings: found.readings.map(({ label, values }) => ({ label, words: values.slice(0, 3).join(", ") + (values.length > 3 ? " and " + (values.length - 3) + " more" : "") })),
    readingNote: [dates.some((date) => date !== visit?.date) && "Dated " + [...new Set([dates[0]!, dates.at(-1)!])].map((date) => fmt(date, true)).join(" to ") + ".",
      found.readings.some((reading) => reading.noted) && "Some came with notes. Open All Records to read them."].filter(Boolean).join(" "),
  };
}

// One record's written words, cut short with a link to the whole file, or why there are none. `readable` is the file its words are in, -1 for none.
export interface Excerpt { opening?: boolean; words?: string; link?: { index: number; label: string }; missing?: string }
export function excerptOf(record: RecordNode, noun: string, text: string | undefined, readable: number, vendor: string | undefined): Excerpt {
  const files = record.attachments || [], long = (text?.length || 0) > 320, index = readable < 0 ? files.findIndex((file) => file.available) : readable;
  if (text === undefined) return { opening: true };
  const link = index < 0 ? {} : { link: { index, label: long ? "Read the Full " + titleCase(noun) : "Open the Original" } };
  if (text) return { words: long ? text.slice(0, 600) : text, ...link };
  if (index >= 0) return link;
  const blocked = files.find((file) => !file.available);
  return { missing: blocked ? "The written " + noun + " didn’t come through." + (/\b403\b/.test(blocked.reason || "") ? " " + (vendor || "The portal") + " blocked the file." : "")
    : ["scan", "imaging"].includes(record.kind) ? "Open it to see the scan." : "No written " + noun + " came with this record." };
}

const groups: [string, [string, string][]][] = [
  ["Visit and Notes", [["document", "Clinical notes"], ["scan", "Paper records"], ["condition", "Conditions"], ["other", "Other records"]]],
  ["Medications", [["treatment", "Medications, vaccines and surgeries"]]],
  ["Orders and Results", [["request", "Referrals and orders"], ["visit", "Visits linked to an order"], ["imaging", "Imaging reports"], ["report", "Other reports"], ["test", "Measurements and tests"]]],
];
export interface RecordGroup { title: string; lists: { label: string; items: RecordNode[] }[] }
// All of an entry's records by kind.
export function recordGroups(records: RecordNode[]): RecordGroup[] {
  const byKind = new Map<string, RecordNode[]>(groups.flatMap(([, kinds]) => kinds.map(([key]): [string, RecordNode[]] => [key, []])));
  for (const n of records) (byKind.get(n.reportType || n.kind) || byKind.get("other")!).push(n);
  return groups.map(([title, kinds]) => ({ title, lists: kinds.map(([key, label]) => ({ label, items: byKind.get(key)! })).filter(({ items }) => items.length) })).filter(({ lists }) => lists.length);
}
