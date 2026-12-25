// One thread told as stops down a line. Every stop is the same shape: when, what kind of thing, what, who, and the words that came of it.
// The Whole Story tells all of it, and the look beside the rows is its first three stops in the order the person reads in.
// They are cut from the events and stretches of care by the rules here, and nothing is saved.
import { titleCase } from "../../../../shared/words.js";
import { shown } from "../../lib/text.ts";
import type { HealthEvent } from "../../lib/types.ts";
import { eventName, kindNames, once, peopleOf, placesOf, whenShown } from "../map/words.ts";
import type { Asked, Episode } from "../overview/standing.ts";
import type { Row } from "../report/sheet.ts";
import type { Thread } from "./threads.ts";

// What is known of one thread before it is drawn. `called` and `results` are the newest first, as are `events`, which leave out what a problem is called.
// `asking` is the patient's own questions for a report, and `asked` the ones in their newest note that nobody has answered.
export interface Parts { day: string; called: Row[]; results: Row[]; events: HealthEvent[]; asking: string[]; asked: { when: string; open: Asked[] } | null }
// `days`: the first and last day a stop covers. `also`: a diagnosis made the same day. `whole`: the words are never cut short.
// `from`: which year the words are from, when the stop is many times. `on`: still going on. `open`: the visit or event a press shows.
// `ep`: the stretch of care a stop is, where it is one.
export interface Stop { key: string; start: string; days?: [string, string]; kind: string; when: string; what: string; who: string[]; also?: string; words?: string; quoted?: boolean; whole?: boolean; from?: string; on?: boolean; open?: string; ep?: Episode }

// The kind beside each date: a treatment is one whether it is over or not, and what a problem is called is a diagnosis.
export const kindWords: Record<string, string> = { ...kindNames, treatment: "Treatment", explanation: "Diagnosis" };
export const dayWords = (day: string) => new Date(day.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
// A finding is shown only whole: in the hospital's words, when one sentence of them fits. A longer one waits in the record.
// "Dr." ends no sentence.
const titles = "Dr|Mr|Ms|Mrs|vs|St";
export const fits = (words: string) => { const first = words.replace(/^[“"]+|[”"]+$/g, "").split(new RegExp(" … |(?<!\\b(?:" + titles + ")\\.)(?<=[.!?])\\s+(?=[A-Z])"))[0]!.trim(); return first.length > 0 && first.length <= 240 && /[.!?]$/.test(first) ? first : ""; };
// Long words stop at the end of a sentence when one ends in time, and else at the end of a word. The rest is read where the stop opens.
export const cut = (words: string, most = 170) => { if (words.length <= most) return words; const head = words.slice(0, most), end = [...words.slice(0, most + 1).matchAll(new RegExp("(?<!\\b(?:" + titles + "))[.!?](?= )", "g"))].at(-1)?.index ?? -1;
  return end > 60 ? head.slice(0, end + 1) : head.slice(0, head.lastIndexOf(" ")).replace(/[,;:(]+$/, "") + "…"; };
export const and = (names: string[]) => names.length < 2 ? names[0] ?? "" : names.slice(0, -1).join(", ") + " and " + names.at(-1);
const who = (by: string) => by.replace(/,?\s*(?:from\s+)?My\s+Notes\s*$/i, "").replace(/^Diagnosis listed at\s+/i, "");
const opens = (e: HealthEvent) => e.visits?.[0] ?? e.id;
const until = (when: string, day: string) => when.replace(/^Since\s+/, "") + " to " + dayWords(day);
// Care left open on a problem that is over ends the day it was resolved. Care that began after that day is told by the day it began.
const ended = (ep: Episode, over: string) => over > ep.start.slice(0, 10) ? until(ep.when, over) : ep.when.replace(/^Since\s+/, "");

// A diagnosis's name is cut to fit a card. On a line of stops it is said in full, as its record says it, when that is one line.
export const fullName = (e: Pick<HealthEvent, "title" | "evidence">) => { const head = e.title.replace(/…$/, "").toLowerCase(); if (head.length === e.title.length) return "";
  return e.evidence.map((x) => x.quote.trim().replace(/[.;]$/, "")).find((quote) => quote.length <= 160 && quote.toLowerCase().startsWith(head)) ?? ""; };
// Something with no name of its own is called by its kind, so every day with something on it has a stop.
const called = (e: HealthEvent) => (e.kind === "explanation" && fullName(e) ? titleCase(fullName(e)) : eventName(e)) || kindWords[e.kind] || "";
// Which stops fit in a height. As many stops as it can hold come first, counted without their words. Then the room left over gives words back, from the top,
// to each stop whose words fit in it. `high` is each stop whole and `less` what its words take. At least one always shows. `bare` is the stops shown without their words.
export function fitted(high: number[], less: number[], gap: number, room: number): { fits: number; bare: number[]; height: number } {
  let fits = 0, height = 0;
  for (; fits < high.length; fits++) { const next = height + (fits ? gap : 0) + high[fits]! - less[fits]!; if (next > room && fits) break; height = next; }
  const bare: number[] = [];
  for (let n = 0; n < fits; n++) if (less[n]! > 0) { if (height + less[n]! <= room) height += less[n]!; else bare.push(n); }
  return { fits, bare, height };
}
// A date is never broken over two lines: a range breaks after "to", and "Since" before its date.
export const unbroken = (when: string) => when.replace(/\b([A-Z][a-z]{2,8}) (\d)/g, "$1\u00a0$2").replace(/(\d,) (\d{4})/g, "$1\u00a0$2");
const stopOf = (e: HealthEvent, more: Partial<Stop> = {}): Stop => ({ key: e.id, start: e.start, kind: e.kind, when: whenShown(e), what: called(e), who: e.kind === "injury" ? [] : [...new Set([...peopleOf(e), ...placesOf(e)])].filter((one) => one !== called(e)).slice(0, 2), open: opens(e), ...more });
// A diagnosis held over a span stands where the span ends, as every other span on the line does.
const named = (row: Row, thread: Thread): Stop => { const e = thread.events.find((one) => one.id === row.id), end = e?.end && e.end > row.start ? e.end : row.start;
  return { key: row.id, start: end, days: [row.start, end], kind: "explanation", when: row.when, what: row.name, who: [who(row.by)].filter(Boolean), ...(e ? { open: opens(e) } : {}) }; };
// How a stretch of care went is said only in the patient's own words.
const stretch = (ep: Episode): Stop => ({ key: ep.id, start: ep.start, kind: "treatment", when: ep.when, what: ep.what[0] ?? ep.name, who: [ep.what[0] ? ep.who[0] ?? ep.where[0] ?? "" : ""].filter(Boolean), words: ep.mine ? shown(ep.said) : "", quoted: true, ...(ep.open ? { open: ep.open } : {}) });
// Scans read together on one day by the same people are one stop that names them all, as the hospital's report does.
const together = (events: HealthEvent[]) => { const groups = new Map<string, HealthEvent[]>();
  for (const e of events) { const key = e.kind === "scan" ? [e.start, ...peopleOf(e), ...placesOf(e)].join("|") : e.id; groups.set(key, [...(groups.get(key) ?? []), e]); }
  return [...groups.values()]; };
// Each of those stops, with what was found. A finding belongs to its own scan: where scans read together each have one, each is a stop of its own,
// so no finding ever stands under another scan's name.
const scanned = (events: HealthEvent[], results: Row[]): Stop[] => together(events).flatMap((list) => {
  const found = (of: HealthEvent[]) => [...new Set(results.filter((row) => of.some((e) => e.id === row.id)).map((row) => fits(row.words)).filter(Boolean))];
  return (found(list).length > 1 ? list.map((e) => [e]) : [list]).map((of) => stopOf(of[0]!, { what: and(of.map(called)), words: found(of)[0] ?? "", quoted: true, whole: true })); });

// Something tried: a stretch of care that names what was done, or holds a treatment.
export const isTried = (ep: Episode) => !!ep.what[0] || ep.events.some((e) => e.kind === "treatment");
// The visit or treatment in a stretch of care that the answer to "Did it help?" is saved on.
export const caredOf = (ep: Episode) => [...ep.events].reverse().find((e) => (e.kind === "visit" || e.kind === "treatment") && e.evidence[0]);

// The Whole Story's line: everything that happened, the oldest first. Every stretch of care is its own stop, scans read together are one with what they found,
// whether or not they came in a stretch of care, and every injury, note and name the problem was given is its own. A kind of care has no sheet, so its diagnoses are its events. On a problem the patient said is over, nothing is still going on:
// care left open ends the day it was resolved.
export function wholeOf(thread: Thread, p: Parts): Stop[] {
  const eps = thread.s.episodes, held = new Set(eps.flatMap((ep) => ep.events.filter((e) => e.kind !== "scan").map((e) => e.id))), over = thread.resolved, stops: Stop[] = [];
  for (const ep of eps) { const what = ep.what[0] ?? ep.name;
    stops.push({ ...stretch(ep), kind: isTried(ep) ? "treatment" : "visit", who: [ep.who[0], ep.where[0]].filter((one): one is string => !!one && one !== what).slice(0, 2), words: shown(ep.said), quoted: ep.mine, on: ep.ongoing && !over, when: over && ep.ongoing ? ended(ep, over) : ep.when, ep }); }
  stops.push(...scanned(thread.events.filter((e) => !held.has(e.id) && (e.kind !== "explanation" || thread.kind === "care")), p.results));
  for (const row of p.called) stops.push({ ...named(row, thread), start: row.start });
  return stops.filter((one) => one.what && one.start).sort((x, y) => x.start.localeCompare(y.start));
}
// What was tried, beside the story, the newest first: what is going on now, what helped and what did not. Each says the patient's own answer and nothing else.
// On a problem that is over, nothing is being tried now, and what was left open counts with the rest.
export function triedOf(thread: Thread): { trying: Episode[]; helped: Episode[]; not: Episode[] } {
  const over = !!thread.resolved, tried = [...thread.s.episodes].filter(isTried).sort((x, y) => y.start.localeCompare(x.start)), past = tried.filter((ep) => over || !ep.ongoing);
  return { trying: over ? [] : tried.filter((ep) => ep.ongoing), helped: past.filter((ep) => ep.helped === "yes" || ep.helped === "little"), not: past.filter((ep) => ep.helped === "no") };
}
// When one of them was, in a list: care left open on a problem that is over ends the day it was resolved.
export const triedWhen = (ep: Episode, resolved: string) => once(resolved && ep.ongoing ? ended(ep, resolved) : ep.when);

// Whether something that happened, known by its own id or a visit's, is part of a thread.
export const holds = (thread: Thread, id: string) => thread.events.some((e) => e.id === id || !!e.visits?.includes(id));
// Who was seen on a thread: each person once, the one seen last first, with where they were last seen, on how many days, and the event that was.
// A day known only to its season or year is worded as the event words it.
export interface SeenOne { name: string; place: string; times: number; last: string; when: string; at: string }
const monthOf = (e: Pick<HealthEvent, "start" | "precision" | "shown">) => e.precision === "day" || e.precision === "month" ? new Date(e.start.slice(0, 7) + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : e.shown;
export function seenOf(events: HealthEvent[]): SeenOne[] {
  const by = new Map<string, SeenOne & { days: Set<string> }>();
  for (const e of events) for (const name of peopleOf(e)) { const one = by.get(name) ?? { name, place: "", times: 0, last: "", when: "", at: "", days: new Set<string>() }, place = placesOf(e)[0] ?? "";
    one.days.add(e.start.slice(0, 10)); if (e.start >= one.last) { one.last = e.start; one.when = monthOf(e); one.at = e.id; one.place = place || one.place; } else one.place ||= place; by.set(name, one); }
  return [...by.values()].map(({ days, ...one }) => ({ ...one, times: days.size })).sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
}
// How often, beside a person: nothing for once, where the date says it all.
export const timesWords = (one: Pick<SeenOne, "times" | "when">) => one.times > 1 ? one.times + " Times, Last " + one.when : one.when;
// The stop of a story that something is on: the one that opens it, or the stretch of care it happened in.
export const stopAt = (stops: Stop[], id: string) => stops.find((one) => one.open === id || one.key === id) ?? stops.find((one) => one.ep?.events.some((e) => e.id === id || !!e.visits?.includes(id)));
