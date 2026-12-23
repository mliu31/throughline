// Linking a record to a visit, from either end: what to offer, in what order, and how to tell two apart.
import { canPlaceRecord } from "../../../../shared/history.js";
import { countLabel, fmt, line, sourceName } from "../../lib/text.ts";
import type { RecordNode, State } from "../../lib/types.ts";
import { grouped } from "../map/words.ts";
import { mistake, placeIdOf, type Entry, type Held, type Listed } from "./entries.ts";
import { recordName } from "./naming.ts";
import { cardOf } from "./timeline.ts";

const at = (date: string | undefined) => Date.parse((date || "").slice(0, 10));
const months = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
// Nearest to one day first (anything that was going on that day is as near as can be), and what has no date last. Every word typed has to be somewhere in its words or its date.
function nearest<T>(items: T[], day: string, typed: string, about: (item: T) => { date: string; last?: string; title: string; words: string }): T[] {
  const asked = typed.toLowerCase().split(/[\s,]+/).filter(Boolean), from = at(day);
  return items.map((item) => ({ item, ...about(item) })).filter(({ date, words }) => {
    if (!asked.length) return true;
    const all = [words, date.slice(0, 10), ...Number.isFinite(at(date)) ? [fmt(date.slice(0, 10), true), months.format(at(date))] : []].join(" ").toLowerCase();
    return asked.every((word) => all.includes(word));
  }).map((one) => { const first = at(one.date), last = Math.max(first, at(one.last || one.date)); return { ...one, far: !Number.isFinite(first) ? Infinity : Number.isFinite(from) ? Math.max(0, first - from, from - last) : -first }; })
    .sort((a, b) => a.far === b.far ? a.title.localeCompare(b.title) : a.far - b.far).map(({ item }) => item);
}

// The records that belong to no visit yet. One shown as a scan of its own can still be put with the visit it was done at.
export function linkable(held: Held, { entries, copies }: Listed): RecordNode[] {
  const placed = new Set(entries.filter(placeIdOf).flatMap((entry) => entry.records.flatMap((n) => [n.id, ...copies.get(n.id) || []])));
  return held.others.filter((n) => canPlaceRecord(n) && !mistake(n) && !placed.has(n.id) && (copies.get(n.id)?.[0] ?? n.id) === n.id);
}
export const offeredRecords = (db: State, records: RecordNode[], day: string, typed: string): RecordNode[] =>
  nearest(records, day, typed, (n) => ({ date: n.date || "", title: recordName(n), words: [recordName(n), n.title, n.author, sourceName(db, n), n.when].join(" ") }));

// The visits a record can be linked to: the ones in the list, a course of therapy among them. A prescription is no visit.
const ordered = new Set(["order", "prescription", "given", "done-at-visit"]);
export const visitsIn = (entries: Entry[]) => entries.filter((entry) => placeIdOf(entry) && (entry.kind === "visit" || entry.event!.evidence.every((x) => !ordered.has(x.rule))));
// `id` is what saving it needs. `when` and `about` tell two with one name apart.
export interface Place { id: string; title: string; when: string; about: string }
export function offeredVisits(entries: Entry[], day: string, typed: string): Place[] {
  const cards = visitsIn(entries).map((entry) => ({ entry, card: cardOf(entry, "", false) })), key = ({ card }: typeof cards[number]) => [card.title, card.when, card.meta].join("\n"), same = grouped(cards, key);
  return nearest(cards, day, typed, ({ entry, card }) => ({ date: entry.start, last: entry.end, title: card.title, words: [card.title, card.meta, card.issues, ...card.when].join(" ") })).map((one) => {
    const { entry, card } = one, alike = same.get(key(one))!, count = entry.records.length;
    // Two on one day with the same name and the same people are told apart by what they hold, then by number.
    const apart = alike.length < 2 ? "" : alike.filter((other) => other.entry.records.length === count).length < 2 ? count ? countLabel(count, "record") : "No records yet" : alike.indexOf(one) + 1 + " of " + alike.length + " that day";
    return { id: placeIdOf(entry), title: card.title, when: card.when.join(" to "), about: line(card.meta, apart) };
  });
}
