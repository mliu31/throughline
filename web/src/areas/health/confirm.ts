// Problem Suggestions: everything that happened as rows, the oldest first, each with what is known of its problem and its kind of care,
// and which of them still wait for the patient's answer. Nothing here is saved.
import type { Seen, Sorted } from "../specialty/care.ts";
import { untagged, type Guess, type Tags } from "../timeline/about.ts";
import { oldestFirst, type Entry } from "../timeline/entries.ts";
import { cardOf, whoIn, type Card } from "../timeline/timeline.ts";

// `care`: the kind of care, where the rules or the patient named one. `seen`: who was seen, where nobody has named their kind of care yet.
// `told`: who was seen, where the patient named it themselves, so they can change it.
export interface Row { entry: Entry; card: Card; tags: Tags; care: string; seen?: Seen; told?: Seen }

// A suggestion can be answered on something with a saved visit, or when it is a problem the patient has or the records name outright.
export const usable = (entry: Pick<Entry, "visits">, guess: Pick<Guess, "look">) => guess.look !== "guess" || entry.visits.length > 0;
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Every entry as a row. What has no date is last.
export function rowsOf(entries: Entry[], about: Map<string, Tags>, sorted: Sorted, single: boolean): Row[] {
  const care = new Map(sorted.groups.flatMap((group) => group.events.map((e) => [e.id, group.name] as const))), by = (list: Seen[]) => new Map(list.flatMap((one) => one.events.map((e) => [e.id, one] as const))), open = by(sorted.open), mine = by(sorted.mine);
  return oldestFirst(entries.map((entry): Row => { const id = entry.event?.id ?? "", seen = open.get(id), told = mine.get(id), tags = about.get(entry.id) ?? untagged;
    return { entry, card: cardOf(entry, "", single), tags: { tags: tags.tags, guesses: tags.guesses.filter((guess) => usable(entry, guess)) }, care: care.get(id) ?? "", ...(seen ? { seen } : {}), ...(told ? { told } : {}) }; }), (row) => row.entry.start);
}
// One answer names a person's kind of care for every time they were seen, so it is asked, and changed, on their first row only.
export function firstsOf(rows: Row[], of: (row: Row) => Seen | undefined): Set<Row> {
  const met = new Set<Seen>(), firsts = new Set<Row>();
  for (const row of rows) { const one = of(row); if (one && !met.has(one)) { met.add(one); firsts.add(row); } }
  return firsts;
}
// What waits is what has an answer to give. A suggestion to take or turn down is one, on every row that has one: those are what the page counts.
// A kind of care nobody named is the other, asked once for each person, on the first of their rows as the list is read: a row with only that to ask waits apart.
// Something with no suggestion and a kind of care waits for nothing.
export const waitingOf = (rows: Row[]): { suggested: Row[]; unnamed: Row[] } => { const firsts = firstsOf(rows, (row) => row.seen);
  return { suggested: rows.filter((row) => row.tags.guesses.length > 0), unnamed: rows.filter((row) => !row.tags.guesses.length && firsts.has(row)) }; };
// Who and where, beside the name: each piece once, who was seen before the place, as a stop says it, and never the kind of care, which has its own line.
export const placesOf = (row: Pick<Row, "card" | "care"> & { entry?: Entry }): string[] => { const who = new Set(row.entry ? whoIn(row.entry) : []), pieces = [...new Set(row.card.meta.split(/\s+·\s+/))].filter((one) => one && !same(one, row.care));
  return [...pieces.filter((one) => who.has(one)), ...pieces.filter((one) => !who.has(one))]; };
// The year a row is under, and "No Date" for what has none.
export const yearOf = (row: Pick<Row, "card">) => row.card.day.slice(0, 4) || "No Date";
