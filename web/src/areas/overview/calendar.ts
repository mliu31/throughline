// The last twelve months as a calendar of days: which day holds what, by fixed rules, from the same events as My Health.
import type { EventKind, HealthEvent } from "../../lib/types.ts";
import { eventName, peopleOf, placesOf } from "../map/words.ts";
import type { Flow } from "./flow.ts";

// One thing that happened. `kind` is what it is, as My Health draws it, and it is counted as that: a therapy session is a treatment.
// `sub` is where it was and who was there. `count` is how many of that name are meant. `of` is the problems they are filed under, "" for none.
export interface Mark { id: string; open: string; kind: EventKind; name: string; sub: string[]; count: number; of: string[] }
export interface Day { key: string; marks: Mark[] }
// `pad` is how many empty places come before the 1st, so every day falls under its weekday.
export interface Month { key: string; pad: number; days: Day[] }
// `counts` is how many of each kind are on the days, so a number on top is always the squares of its color.
// `flows` is the same things by problem and kind, each counted once, in the order the problems are given.
export interface Calendar { months: Month[]; counts: [EventKind, number][]; flows: Flow[] }

// What matters most, first: it leads its day, and gives the day its first color.
const order: EventKind[] = ["visit", "scan", "injury", "treatment", "note"];
const rank = (one: { kind: EventKind }) => order.indexOf(one.kind);
const unique = (items: string[]) => [...new Set(items.filter(Boolean))];

// The months to draw, the days they run between, and the visits that count as having happened.
export interface Within { from: string; to: string; appointments: { id: string }[]; months: { key: string }[] }
// `problemOf` says which problem a thing is filed under, "" for none. `problems` is the order to draw them in.
export function calendarOf(events: HealthEvent[], span: Within, problemOf: (id: string) => string = () => "", problems: string[] = []): Calendar {
  const held = new Set(span.appointments.map((a) => a.id));
  // Only what is known to its day is here. What is known only to a month, a season or a year is never put on a day it may not have been, and neither is
  // a scan known only by the day its page was written: My Health has those. An explanation is what a visit found, and the visit is already here.
  // A visit that is not counted did not happen.
  const kept = events.filter((e) => e.precision === "day" && e.start >= span.from && e.start <= span.to && e.kind !== "explanation" && !(e.kind === "scan" && e.dated === "written") && !(e.kind === "visit" && !held.has(e.id)))
    .map((e) => { const name = eventName(e); return { at: e.start.slice(0, 10), mark: { id: e.id, open: e.visits?.[0] ?? e.id, kind: e.kind, name, sub: unique([...placesOf(e), ...peopleOf(e)]).filter((one) => one !== name), count: 1, of: [problemOf(e.id)] } }; })
    .sort((a, b) => a.at.localeCompare(b.at) || rank(a.mark) - rank(b.mark));
  // The same thing twice at once is one line that says how many.
  const together = (list: typeof kept) => { const out = new Map<string, Mark>();
    for (const { mark } of list) { const key = mark.kind + "|" + mark.name.toLowerCase(), had = out.get(key); if (had) { had.count++; had.sub = unique([...had.sub, ...mark.sub]); had.of = [...new Set([...had.of, ...mark.of])]; } else out.set(key, { ...mark }); }
    return [...out.values()].sort((a, b) => rank(a) - rank(b)); };
  return {
    months: span.months.map(({ key }) => { const [year, month] = [+key.slice(0, 4), +key.slice(5, 7)], length = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return { key, pad: new Date(Date.UTC(year, month - 1, 1)).getUTCDay(), days: Array.from({ length }, (_, i) => { const day = key + "-" + String(i + 1).padStart(2, "0"); return { key: day, marks: together(kept.filter((one) => one.at === day)) }; }) }; }),
    counts: order.map((kind): [EventKind, number] => [kind, kept.filter((one) => one.mark.kind === kind).length]).filter(([, n]) => n),
    // What is filed under no problem comes last.
    flows: [...problems.filter(Boolean), ""].flatMap((from) => order.map((kind) => ({ from, kind, n: kept.filter((one) => one.mark.of[0] === from && one.mark.kind === kind).length }))).filter((flow) => flow.n),
  };
}
export const monthName = (key: string, month: "short" | "long") => new Date(key.slice(0, 7) + "-15T12:00:00Z").toLocaleDateString("en-US", { month, timeZone: "UTC" });
export const dayName = (key: string) => new Date(key + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
// The same twelve months with nothing on them: what is drawn while the records are still opening.
export const blankYear = (today: string): Month[] => Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 12 + i, 1)).toISOString().slice(0, 7)).map((key) => { const [year, month] = [+key.slice(0, 4), +key.slice(5, 7)];
  return { key, pad: new Date(Date.UTC(year, month - 1, 1)).getUTCDay(), days: Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, n) => ({ key: key + "-" + String(n + 1).padStart(2, "0"), marks: [] })) }; });

// How many months go across in the room there is, and how wide a day is with the space after it, in whole pixels.
// As many across as leave a day `small` wide: 17 where the room is a phone's, so a day can be pressed, else 12. All twelve go in one row only where a day is 14 wide or more,
// so a little more width never swaps two rows of big days for one row of small ones.
// Where the window has height to spare, `roomy` lets a day be 22 wide, and `rows` puts the months in two rows or more.
// Where it is too short for two rows, `one` puts all twelve in one row, so long as a day is still 8 wide: fitting the window comes before big days.
export function fitOf(room: number, between = 16, roomy = false, rows = false, one = false): { across: number; pitch: number } {
  const phone = room < 480, small = phone ? 17 : 12, most = phone ? 20 : roomy ? 22 : 18, wide = (across: number) => Math.floor((room - (across - 1) * between) / (across * 7));
  const across = one && !phone && wide(12) >= 8 ? 12 : [12, 6, 4, 3, 2].find((n) => wide(n) >= (n === 12 ? 14 : small) && !(rows && n === 12)) ?? 1;
  return { across, pitch: Math.max(8, Math.min(most, wide(across))) };
}
