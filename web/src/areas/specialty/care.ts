// By Specialty: the same events, grouped by the kind of care. Which kind is worked out in this order: what the patient said, what the
// hospital said of the visit, the letters after the clinician's name, then the words of the visit or of the place. A clinician keeps
// their kind of care from one visit to the next, and a scan belongs with the care that asked for it.
import { specialties, specialtyByLetters, specialtyNamed } from "../../../../shared/specialty.js";
import { titleCase } from "../../../../shared/words.js";
import type { Events, EventKind, HealthEvent, RecordNode } from "../../lib/types.ts";
import { bareName, eventName, peopleOf, placesOf } from "../map/words.ts";

// One kind of care, and everything that was it.
export interface Care { id: string; name: string; events: HealthEvent[]; first: string; last: string }
// Someone seen, or one thing that names nobody, for the patient to say what kind of care it was. `evidence` is what their answer is kept by.
// Where nobody is named, the row is the place, and `what` says what it was there.
export interface Seen { key: string; name: string; what: string[]; places: string[]; events: HealthEvent[]; evidence: string; specialty: string }
export interface Sorted { groups: Care[]; open: Seen[]; mine: Seen[] }

// Care is what a clinician did or said. What happened to the patient, and their own notes, are no specialty's.
const cared = new Set<EventKind>(["visit", "treatment", "scan", "explanation"]);
// What a specialty is called in an address: never its words, which may be the patient's own.
export const careId = (name: string) => { let hash = 5381; for (const letter of name.toLowerCase()) hash = (hash * 33 ^ letter.charCodeAt(0)) >>> 0; return "c" + hash.toString(36); };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
// A name the patient chose reads as the one already there: "dental" is "Dental".
export const careName = (words: string) => specialties.map(([name]) => name as string).find((name) => same(name, words.trim())) ?? titleCase(words.trim());

export function sortedBy(events: HealthEvent[], nodes: RecordNode[]): Sorted {
  const byId = new Map(nodes.map((n) => [n.id, n])), care = events.filter((e) => cared.has(e.kind));
  // What an event says of itself. A diagnosis's words name a body part, not who gave it, and a scan's name what was pictured.
  const own = (e: HealthEvent): string => {
    for (const id of e.visits ?? []) { const visit = byId.get(id), named = visit?.specialty ? specialtyNamed(visit.specialty) || titleCase(visit.specialty) : specialtyNamed(visit?.department); if (named) return named; }
    for (const who of e.people) { const named = specialtyByLetters(who); if (named) return named; }
    return e.kind === "scan" ? "" : specialtyNamed(e.kind === "explanation" ? "" : e.title, ...placesOf(e));
  };
  const told = new Map<string, string>(), toldAt = new Map<string, string>(), ruled = new Map(care.map((e) => [e.id, own(e)])), known = new Map<string, Set<string>>();
  // What the patient says of a visit holds for everyone seen at it. Said of something that names nobody, it holds for whatever else names nobody at that place.
  for (const e of care) if (e.specialty) { for (const who of e.people) told.set(who, careName(e.specialty)); if (!e.people.length) for (const place of placesOf(e)) toldAt.set(place, careName(e.specialty)); }
  const there = (e: HealthEvent) => e.people.length ? "" : placesOf(e).map((place) => toldAt.get(place)).find(Boolean) ?? "";
  for (const e of care) if (!e.specialty && ruled.get(e.id)) for (const who of e.people) known.set(who, (known.get(who) ?? new Set()).add(ruled.get(e.id)!));
  // Someone seen for one kind of care is seen for it every time.
  const always = (who: string) => { const kinds = known.get(who); return kinds?.size === 1 ? [...kinds][0]! : ""; };
  const first = new Map(care.map((e) => [e.id, e.specialty ? careName(e.specialty) : e.people.map((who) => told.get(who)).find(Boolean) || ruled.get(e.id) || there(e) || e.people.map(always).find(Boolean) || ""]));
  const led = (e: HealthEvent) => (e.from ?? []).map((id) => first.get(id)).find(Boolean) ?? "";
  const of = (e: HealthEvent) => first.get(e.id) || led(e) || (e.kind === "scan" ? specialtyNamed(...placesOf(e)) || "Radiology" : "");

  const byName = new Map<string, HealthEvent[]>(), rest: HealthEvent[] = [];
  for (const e of care) { const name = of(e); if (name) byName.set(name, [...byName.get(name) ?? [], e]); else rest.push(e); }
  const dates = (list: HealthEvent[]) => list.flatMap((e) => e.start ? [e.start, e.end || e.start] : []).sort();
  const groups = [...byName].map(([name, list]) => ({ id: careId(name), name, events: list, first: dates(list)[0] ?? "", last: dates(list).at(-1) ?? "" }))
    .sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
  // Those the patient has still to name, the latest first, and those they named themselves, by name.
  const seen = (list: HealthEvent[], held: (e: HealthEvent) => boolean) => { const rows = new Map<string, Seen>();
    for (const e of list) { const who = peopleOf(e)[0], at = who ? "" : placesOf(e)[0], key = who ? "who " + who : at ? "at " + at : "one " + e.id, row = rows.get(key) ?? { key, name: who ?? at ?? eventName(e), what: [], places: [], events: [], evidence: "", specialty: "" };
      // A practice named for its one clinician is that name again.
      row.events.push(e); row.places = [...new Set([...row.places, ...placesOf(e)])].filter((place) => bareName(place) !== bareName(row.name));
      // What they were seen for, in a few words: never a name again, and never a whole sentence.
      const said = e.kind === "visit" && (!e.title || e.people.some((one) => e.title.includes(one) || one.includes(e.title))) ? "" : eventName(e);
      row.what = [...new Set([...row.what, said])].filter((name) => name && name.length <= 48 && name !== row.name && !row.places.includes(name)).slice(0, 2);
      if (held(e) && e.evidence[0]) { row.evidence ||= e.evidence[0].id; row.specialty ||= e.specialty ? careName(e.specialty) : ""; }
      rows.set(key, row); }
    return [...rows.values()].filter((row) => row.evidence); };
  const newest = (row: Seen) => dates(row.events).at(-1) ?? "";
  return { groups, open: seen(rest, () => true).sort((a, b) => newest(b).localeCompare(newest(a)) || a.name.localeCompare(b.name)),
    mine: seen(care.filter((e) => e.specialty || e.people.some((who) => told.has(who)) || !!there(e)), (e) => !!e.specialty).sort((a, b) => a.name.localeCompare(b.name)) };
}
// What the picker offers: the kinds of care already in these records first, then the rest there are names for.
export const offered = (groups: Care[], text: string): { name: string; add: boolean }[] => {
  const names = [...new Set([...groups.map((group) => group.name), ...specialties.map(([name]) => name as string)])], words = text.trim().toLowerCase();
  const found = names.filter((name) => name.toLowerCase().includes(words));
  return words && !found.length ? [{ name: careName(text), add: true }] : found.map((name) => ({ name, add: false }));
};
// One specialty drawn as a problem is: the same chart reads `built.charts`, so its events are filed there under its id.
export const chartedAs = (built: Events, group: Care): Events => ({ ...built, problems: [...built.problems, { id: group.id, title: group.name }],
  charts: { ...built.charts, [group.id]: { events: group.events.map((e) => e.id), suggested: [], asks: [], left: [] } } });
