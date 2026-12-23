import type { EventProblem, EventRecord, Events, HealthEvent, RecordNode } from "../../lib/types.ts";

type Built = Pick<Events, "events" | "charts" | "records" | "problems">;
// Something still waiting for an answer about when it happened is asked below the chart, not drawn on a date it does not have.
export function charted({ events, charts }: Pick<Events, "events" | "charts">, problem: string): HealthEvent[] {
  const chart = charts[problem];
  if (!chart) return [];
  const waiting = new Set(chart.asks.filter((a) => a.kind === "date").map((a) => a.evidence)), byId = new Map(events.map((e) => [e.id, e]));
  return chart.events.map((id) => byId.get(id)).filter((e): e is HealthEvent => !!e && (!!e.start || !e.evidence.some((x) => waiting.has(x.id))));
}
// The saved records behind some of the events' records, each once.
export const nodesOf = ({ records }: Pick<Events, "records">, ids: string[]) => [...new Set(ids.flatMap((id) => records.find((r) => r.id === id)?.nodes ?? []))];
// Where a found problem was named: the hospital's own diagnoses, else the visits whose words are about it.
export const namedIn = (built: Pick<Events, "records">, { records = [], visits = [] }: Pick<EventProblem, "records" | "visits">) => { const own = nodesOf(built, records); return own.length ? own : visits; };
export const recordOf = ({ records }: Pick<Events, "records">, node: string) => records.find((r) => r.nodes.includes(node));
// One file saved more than once, and the visit filled in from it, are one record to open: the file itself.
export function oneEach(built: Pick<Events, "records">, ids: string[], nodeOf: (id: string) => RecordNode | undefined): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const id of ids) {
    const r = recordOf(built, id), n = nodeOf(id);
    // A hospital lists one diagnosis again at every visit of a day. That is one line to open.
    const key = n?.kind === "condition" ? [n.title.toLowerCase(), n.source, (n.date || "").slice(0, 10)].join("|") : r?.id ?? id;
    if (seen.has(key) || !n) continue;
    seen.add(key);
    out.push(r?.nodes.find((one) => { const n = nodeOf(one); return n && n.kind !== "visit"; }) ?? id);
  }
  return out;
}
const mentions = (e: HealthEvent) => Number(["injury", "explanation"].includes(e.kind));
const off = (e: HealthEvent, r: EventRecord) => e.start && r.date ? Math.abs(Date.parse(e.start) - Date.parse(r.date)) : Infinity;
// What a record is itself about: the visit, scan or treatment it was written for, before anything older it only mentions.
export const about = (built: Built, problem: string, r: EventRecord): HealthEvent | undefined => charted(built, problem).filter((e) => e.records.includes(r.id))
  .sort((a, b) => mentions(a) - mentions(b) || (off(a, r) < off(b, r) ? -1 : off(a, r) > off(b, r) ? 1 : 0))[0];
// A record that only tells of injuries that were over before it was written is their source, and has no place of its own on the map.
const pastInjury = (e: HealthEvent, r: EventRecord) => e.kind === "injury" && !!e.end && !!r.date && e.end.slice(0, 10) < r.date.slice(0, 10);
export function drawnOnMap(built: Built, node: string): boolean {
  const r = recordOf(built, node);
  return !!r && built.problems.some((p) => charted(built, p.id).some((e) => e.records.includes(r.id) && !pastInjury(e, r)));
}
// Where "Show on Map" goes: the problem whose chart has the record, else one it is suggested for, else one that left it out.
export interface Place { problem: string; pick: string | null; all: boolean; left: boolean }
export function placeOnMap(built: Built, id: string): Place | null {
  const r = recordOf(built, id), byId = new Map(built.events.map((e) => [e.id, e]));
  const has = (p: string) => r && about(built, p, r)?.id, asked = new Set(built.problems.filter((p) => !p.found).map((p) => p.id)), maybe = (p: string) => !!r && asked.has(p) && !!built.charts[p]?.suggested.some((e) => byId.get(e)?.records.includes(r.id)), out = (p: string) => !!r && !!built.charts[p]?.left.some((l) => l.record === r.id);
  const ids = built.problems.map((p) => p.id), problem = ids.find((p) => p === id) ?? ids.find(has) ?? ids.find(maybe) ?? ids.find(out);
  return problem === undefined ? null : { problem, pick: has(problem) || null, all: maybe(problem), left: !!r && !has(problem) && !maybe(problem) };
}
