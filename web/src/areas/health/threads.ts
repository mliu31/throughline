// My Health's threads: everything about one problem, or one kind of care, as one line through the years. Both are cut from the same
// events, by the same fixed rules (`map/records.ts`, `specialty/care.ts`). Nothing here is saved.
import { titleCase } from "../../../../shared/words.js";
import type { Events, HealthEvent, RecordNode } from "../../lib/types.ts";
import { charted } from "../map/records.ts";
import { agoWords, standingOf, type Loop, type Standing } from "../overview/standing.ts";
import { chartedAs, sortedBy } from "../specialty/care.ts";

// `mine`: a problem the patient has taken as theirs. `care`: a kind of care, every time it was seen.
// `found`: a problem the records name and the patient has not taken as theirs.
export type Kind = "mine" | "care" | "found";
// `state`: someone is looking after it now, something happened in the last twelve months, or neither.
// `resolved`: the day the patient said it was over, as they marked it on the problem's Whole Story. "" while it is not.
// `key`: what the address holds when it is picked. A problem's is its own id, so anything that knows a problem can pick it.
export interface Thread { key: string; id: string; kind: Kind; name: string; events: HealthEvent[]; days: string[]; first: string; last: string; s: Standing; next: Loop[]; state: "now" | "year" | "quiet"; resolved: string }
export interface Threads { mine: Thread[]; care: Thread[]; found: Thread[]; loose: number; from: number; today: string }

const DAY = 864e5, at = (day: string) => Date.parse(day.slice(0, 10) + "T12:00:00Z");
const yearAgo = (today: string) => new Date(at(today) - 365 * DAY).toISOString().slice(0, 10);

export function threadsOf(built: Events, nodes: RecordNode[], standings: Standing[], loops: Loop[], today: string): Threads {
  const past = built.events.filter((e) => e.start && e.start <= today);
  const over = new Map(built.problems.map((p) => [p.id, p.resolvedOn ?? ""]));
  const thread = (id: string, kind: Kind, name: string, list: HealthEvent[], s: Standing): Thread => {
    const events = list.filter((e) => e.start && e.start <= today), days = [...new Set(events.map((e) => e.start.slice(0, 10)))].sort(), ends = events.map((e) => e.end && e.end > e.start ? e.end : e.start).sort();
    const last = (ends.at(-1) ?? "") > today ? today : ends.at(-1) ?? "", done = kind === "mine" ? over.get(id) ?? "" : "", state = s.seeing.length && !done ? "now" : last >= yearAgo(today) ? "year" : "quiet";
    return { key: kind === "care" ? "care:" + id : id, id, kind, name, events, days, first: days[0] ?? "", last, s, next: loops.filter((loop) => kind !== "care" && loop.problem === id), state, resolved: done };
  };
  const rank = { now: 0, year: 1, quiet: 2 }, byNow = (a: Thread, b: Thread) => rank[a.state] - rank[b.state] || b.last.localeCompare(a.last) || a.name.localeCompare(b.name);
  const problems = standings.map((s) => thread(s.id, s.found ? "found" : "mine", titleCase(s.title), charted(built, s.id), s));
  const mine = problems.filter((one) => one.kind === "mine").sort((a, b) => Number(!!a.resolved) - Number(!!b.resolved) || byNow(a, b)), own = new Set(mine.flatMap((one) => one.events.map((e) => e.id)));
  // A kind of care is a line of every time it was seen, whatever it was for: the same visit can be on a problem's line and on its care's.
  const sorted = sortedBy(past, nodes), care = sorted.groups.filter((group) => group.events.length)
    .map((group) => thread(group.id, "care", group.name, group.events, standingOf(chartedAs(built, group), group.id, today))).sort(byNow);
  // What is on no line: about none of the patient's problems, and of no kind of care that has a name.
  const named = new Set(sorted.groups.flatMap((group) => group.events.map((e) => e.id)));
  return { mine, care, found: problems.filter((one) => one.kind === "found").sort(byNow), loose: past.filter((e) => !own.has(e.id) && !named.has(e.id)).length,
    from: +(past.map((e) => e.start).sort()[0] ?? today).slice(0, 4), today };
}
export const everyOf = (threads: Threads) => [...threads.mine, ...threads.care, ...threads.found];

// Where a day is on one even line of time, as a part of the whole: every year the same width, from the first year to today.
const yearPart = (day: string) => +day.slice(0, 4) + ((+day.slice(5, 7) || 1) - 1) / 12 + ((+day.slice(8, 10) || 1) - 1) / 372;
export const partOf = (day: string, { from, today }: Pick<Threads, "from" | "today">) => Math.max(0, Math.min(1, (yearPart(day) - from) / (yearPart(today) - from || 1)));
// The years under the lines, quiet: the first year stands at the left end and "Today" at the right, and a few years between say their number at even steps,
// each standing where it begins. Every other year has a faint mark where it begins, or every few where the years are narrow. Every year is as wide as every other.
// A number is given room, and there are never more than seven: none stands where it would touch "Today", which also stands for this year.
const numberWide = 34, todayWide = 42;
export const yearsOf = (wide: number, { from, today }: Pick<Threads, "from" | "today">) => { const count = +today.slice(0, 4) - from + 1, at = (n: number) => partOf(from + n + "-01-01", { from, today }) * wide, each = count > 1 ? at(1) : wide;
  const step = [1, 2, 3, 4, 5, 10, 20, 25, 50].find((n) => each * n >= 96 && Math.ceil(count / n) <= 7) ?? 100, marks = [1, 2, 3, 4, 5, 10, 20, 25, 50].find((n) => step % n === 0 && each * n >= numberWide + 8) ?? 0, last = wide - todayWide;
  const fits = (n: number) => n === 0 || n < count - 1 && at(n) + numberWide + 28 <= last;
  return Array.from({ length: count }, (_, n) => { const x = at(n), said = n % step === 0 && fits(n);
    return { year: from + n, part: wide ? x / wide : 0, said, mark: !said && marks > 0 && n % marks === 0 && x <= last - 8 }; }); };
// The month a place on the line is in, as "2022-03": `part` is how far along the line it is.
export const monthAt = (part: number, { from, today }: Pick<Threads, "from" | "today">) => { const at = Math.min(yearPart(today), from + Math.max(0, part) * (yearPart(today) - from)), year = Math.floor(at);
  return year + "-" + String(Math.min(12, Math.floor((at - year) * 12 + 1e-9) + 1)).padStart(2, "0"); };

// How long ago something last happened on a thread, counted from where its line ends: "Today", "7 Days Ago". "" for one with nothing on it.
export function agoOf(thread: Thread, today: string): string {
  const days = Math.round((at(today) - at(thread.last)) / DAY);
  return !thread.last ? "" : days < 1 ? "Today" : agoWords(days) + " Ago";
}
