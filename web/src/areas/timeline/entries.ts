// The entries of the Timeline. They are the events the map and the reports read (schema.mjs), each with the visits and records behind it.
import { inDates, recordSourceOrder, sourceVisits, visitEntries } from "../../../../shared/history.js";
import type { EventKind, Events, HealthEvent, RecordNode, Source, State } from "../../lib/types.ts";
import { charted } from "../map/records.ts";

// A visit the source only mentions has no record of its own: `referenceOnly`, dated by the records that name it.
export interface Visit extends Partial<RecordNode> { id: string; title: string; referenceOnly?: boolean; recordsFrom?: string }
export interface HeldVisit { visit: Visit; records: RecordNode[]; source: Pick<Source, "name" | "vendor" | "refusals">; system: string; specialty: string; clinicians: string[] }
export interface Held { visits: HeldVisit[]; others: RecordNode[] }
type From = Pick<State, "nodes" | "edges" | "sources" | "visitPlacements">;
interface History { source: Source; visits: { visit: RecordNode; records: RecordNode[] }[]; referenced: { id: string; display: string; records: RecordNode[] }[] }
export const visitDay = (visit: Visit) => (visit.encounterStart || visit.date || "").slice(0, 10);

// Every saved visit with its records, the ones a source only mentions among them, then what belongs to no visit.
export function everything(db: From): Held {
  const sources: [string, Source][] = Object.entries(db.sources), has = (source: string, kind?: string) => db.nodes.some((n) => n.source === source && (!kind || n.kind === kind));
  if (has("journal", "visit")) sources.push(["journal", { name: "Added by me" }]);
  for (const key of ["paper", "imaging"]) if (has(key)) sources.push([key, { name: "Imported files" }]);
  const from: History[] = recordSourceOrder(sources.map(([key, source]) => ({ key, source, ...sourceVisits(db, key) })));
  const visits: HeldVisit[] = visitEntries(from.flatMap(({ source, visits: own, referenced }) => [...own,
    ...referenced.map(({ id, display, records }) => ({ visit: { id, title: display || "Visit", kind: "visit", referenceOnly: true }, records }))].map((entry) => ({ ...entry, source }))));
  const inVisit = new Set(visits.flatMap(({ visit, records }) => [visit.id, ...records.map((n) => n.id)]));
  return { visits, others: db.nodes.filter((n) => n.source && !inVisit.has(n.id)) };
}

// One thing that happened. Several papers can describe one visit, so `visits` can hold more than one. It is empty when no saved visit is
// behind it. `event` is missing for a visit that did not happen, and for what was saved a moment ago.
export interface Entry { id: string; kind: EventKind; event: HealthEvent | null; visits: HeldVisit[]; records: RecordNode[]; start: string; end: string }
// Something a hospital took back as a mistake never belonged to a visit. The Records page still has it.
export const mistake = (n: RecordNode) => n.facts?.some(([name, values]) => name === "Status" && values.some((value) => /entered.in.error/i.test(value)));
// A file saved more than once is one record here, as in the events. `copies` has the others, so what is done to one is done to all.
export interface Listed { entries: Entry[]; loose: RecordNode[]; copies: Map<string, string[]> }
// Always listed, whatever they are about. An explanation is listed when a problem's chart has it, or it waits for an answer about one.
const always = new Set<EventKind>(["visit", "note", "injury", "scan", "treatment"]);
export function listed(held: Held, nodes: RecordNode[], built: Events | null): Listed {
  const events = built?.events || [], byVisit = new Map(held.visits.map((one) => [one.visit.id, one])), saved = new Map(events.map((e) => [e.id, (e.visits || []).map((id) => byVisit.get(id)).filter((one) => !!one)])), byId = new Map(nodes.map((n) => [n.id, n])), nodesOf = new Map((built?.records || []).map((r) => [r.id, r.nodes]));
  // The papers in one record, and not the visits read from them.
  const papers = (ids: string[]) => ids.filter((id) => { const n = byId.get(id); return n && n.kind !== "visit"; }), fileOf = new Map<string, string>(), copies = new Map<string, string[]>();
  for (const r of built?.records || []) { const same = r.nodes.length > 1 ? papers(r.nodes) : []; if (same.length > 1) for (const id of same) { fileOf.set(id, same[0]!); copies.set(id, same); } }
  const eachOnce = (list: RecordNode[]) => { const had = new Set<string>(); return list.filter(({ id }) => { const file = fileOf.get(id) || id; return !had.has(file) && had.add(file); }); }, inOrder = (list: RecordNode[]) => oldestFirst(eachOnce(list), (n) => (n.date || "").slice(0, 10));
  const named = new Set((built?.problems || []).flatMap((p) => [...charted(built!, p.id).map((e) => e.id), ...p.found ? [] : built!.charts[p.id]?.suggested || []]));
  // One with no date yet, that the map is asking about, waits there for its answer.
  const waiting = new Set((built?.asks || []).filter((a) => a.kind === "date").map((a) => a.evidence)), seen = new Set<string>();
  const entries = events.filter((e) => (e.start || !e.evidence.some((x) => waiting.has(x.id))) && (always.has(e.kind) || named.has(e.id) || saved.get(e.id)!.length > 0)).map((event): Entry => {
    const visits = saved.get(event.id) || [], own = event.records.flatMap((id) => nodesOf.get(id) || []).map((id) => byId.get(id)).filter((n): n is RecordNode => !!n && !["visit", "problem", "system"].includes(n.kind));
    for (const { visit } of visits) seen.add(visit.id);
    return { id: visits[0]?.visit.id || event.id, kind: event.kind, event, visits, records: inOrder([...visits.flatMap((one) => one.records), ...own]).map((n) => n.placedByPatient && visits.some(({ visit }) => visit.paper === n.id) /* it was read from this, so nobody put it there */ ? { ...n, placedByPatient: false } : n), start: event.start, end: event.end };
  });
  const alone = held.visits.filter(({ visit }) => !seen.has(visit.id)).map((one): Entry => ({ id: one.visit.id, kind: "visit", event: null, visits: [one], records: inOrder(one.records), start: one.visit.recordsFrom || visitDay(one.visit), end: visitDay(one.visit) }));
  // A note with no date is nothing on a chart, and is still the patient's to find here.
  const told = new Set(events.flatMap((e) => e.records.flatMap((id) => nodesOf.get(id) || [])));
  const notes = nodes.filter((n) => n.kind === "note" && n.source === "journal" && n.title !== "Linked records" && !told.has(n.id)).map((n): Entry => ({ id: n.id, kind: "note", event: null, visits: [], records: [n], start: (n.date || "").slice(0, 10), end: (n.date || "").slice(0, 10) }));
  const shown = new Set(entries.flatMap((entry) => entry.records.flatMap((n) => [n.id, ...copies.get(n.id) || []])));
  return { copies, entries: oldestFirst([...entries, ...alone, ...notes], (entry) => entry.start), loose: oldestFirst(eachOnce(held.others.filter((n) => n.source !== "journal" && !shown.has(n.id) && !mistake(n))), (n) => n.date || "") };
}
// January to December, and what has no date at the end.
export const oldestFirst = <T>(items: T[], day: (item: T) => string): T[] => [...items].sort((a, b) => Number(!day(a)) - Number(!day(b)) || (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0));
// Something that ran over a stretch of time is in every year it touched.
export const within = ({ entries, loose, copies }: Listed, range: string[] | null): Listed => !range ? { entries, loose, copies } : { copies, entries: entries.filter((entry) => inDates(range, entry.start, entry.end)), loose: loose.filter((n) => inDates(range, n.date)) };
// Other pages know an entry by its visit, its event or one of its records. A placement can name it by its evidence.
export const entryOf = (entries: Entry[], id: string): Entry | undefined => entries.find(({ id: own, event, visits }) => own === id || event?.id === id || visits.some(({ visit }) => visit.id === id) || id.startsWith("event:") && event?.evidence.some((x) => "event:" + x.id === id))
  ?? entries.find((entry) => entry.kind === "note" && entry.records.some((n) => n.id === id));
// Where records linked to an entry are kept: its saved visit, or what a paper says of one. Nothing for anything that is no visit.
export const placeIdOf = ({ visits, event, kind }: Entry): string => visits[0]?.visit.id || (event && (kind === "visit" || kind === "treatment") && event.evidence[0] ? "event:" + event.evidence[0].id : "");
