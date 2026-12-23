import { personShown, placeName, scanName, shorten, titleCase } from "../../../../shared/words.js";
import type { EventKind, EventRecord, HealthEvent } from "../../lib/types.ts";

export const looks: Record<EventKind, string> = { injury: "flag", note: "note", visit: "visit", explanation: "condition", scan: "imaging", treatment: "tried" };
export const kindNames: Record<EventKind, string> = { injury: "Injury", note: "My Note", visit: "Visit", explanation: "Explanation", scan: "Scan", treatment: "Tried" };
// Nobody tries a flu shot, so a vaccine says what it is.
export const kindName = (e: Pick<HealthEvent, "kind" | "vaccine">): string => e.vaccine ? "Vaccine" : kindNames[e.kind];
// Beside that word, its name need not say it again.
export const besideKind = (name: string, e: { vaccine?: boolean } | null | undefined): string => e?.vaccine ? name.replace(/ Vaccine$/, "") : name;
// The rows of a chart, top to bottom, and the order of the legend.
export const rows: [string, EventKind[]][] = [["What Happened", ["injury"]], ["My Notes", ["note"]], ["Visits", ["visit"]], ["Explanations", ["explanation"]], ["Scans", ["scan"]], ["Tried", ["treatment"]]];
export const legendOf = (events: HealthEvent[]): [string, EventKind][] => {
  const kinds = new Set(events.map((e) => e.kind));
  return rows.flatMap(([name, list]) => list.map((kind): [string, EventKind] => [name, kind])).filter(([, kind]) => kinds.has(kind));
};
// How the events name the patient's own notes as a place.
export const isMine = (place: string) => place.toLowerCase() === "my notes";
// What a problem is called that the records name and the patient has not taken as theirs.
export const foundWords = "Found in My Records";
// One no hospital named, only Jeff. It is a guess until the patient answers.
export const guessWords = "Guessed From Visit Notes";
export const isGuess = (p: { found?: boolean | undefined; by?: string | undefined }) => !!p.found && p.by === "Jeff";

// Things under what they share, in the order they first came.
export function grouped<T, K>(list: T[], of: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of list) { const key = of(item); out.set(key, [...out.get(key) || [], item]); }
  return out;
}
// Words in lines of at most `max` letters. What does not fit in `most` lines ends in "…".
export function wrapWords(text: string, max: number, most = 4): string[] {
  const out = [""];
  for (const word of String(text).split(/[ \n]+/)) {
    const i = out.length - 1;
    if (out[i] && (out[i] + " " + word).length > max) out.push(word);
    else out[i] += (out[i] ? " " : "") + word;
  }
  return out.length <= most ? out : [...out.slice(0, most - 1), out[most - 1]!.replace(/[\s,;.]+$/, "") + "…"];
}
export const joined = (list: string[]) => list.length < 3 ? list.join(" and ") : list.slice(0, -1).join(", ") + " and " + list.at(-1);
// "Dr." is for doctors. Someone who gave a treatment and has no letters after their name (a trainer, say) is written as they are.
const plainName = /^[A-Z][\w'’.-]*(?: [A-Z][\w'’.-]*)+$/;
// One person reads the same everywhere on the map: no middle initials.
const shortPerson = (name: string) => name.replace(/(\w\w) [A-Z]\.?(?= [A-Z])/g, "$1");
export const peopleOf = (e: Pick<HealthEvent, "kind" | "people">): string[] => [...new Set(e.people.map((name) => shortPerson(e.kind === "treatment" && plainName.test(name) && !/^Dr\b/.test(name) ? name : personShown(name))))];
export const placesOf = (e: Pick<HealthEvent, "places">): string[] => e.places.filter((place) => !isMine(place)).map(placeName);
// A visit comes with its name: why it was, or what was found. One that has none goes by who was seen.
export const eventName = (e: HealthEvent): string => e.kind === "visit" ? e.title || joined(peopleOf(e)) || placesOf(e)[0] || "Visit" : e.kind === "scan" ? scanName(e.title) : e.kind === "explanation" ? titleCase(e.title) : e.title;
// What fits in so many rows on the details card. Each line the person wrote starts a row of its own.
export function inRows(text: string, rows: number, wide = 38): string {
  const out: string[] = [], lines = text.trim().split(/\s*\n\s*/);
  let left = rows;
  for (const line of lines) {
    if (!left) return /[.!?…]$/.test(out.at(-1)!) ? out.join("\n") : out.join("\n").replace(/[\s,;:]+$/, "") + "…";
    const fits = shorten(line, left * wide);
    out.push(fits);
    if (fits !== line) break;
    left -= Math.ceil(line.length / wide);
  }
  return out.join("\n");
}
// A date under a year's heading leaves the year out, unless it runs into another year: then both are said. A scan known only by the day its page was printed was done by then.
export function dayIn(e: Pick<HealthEvent, "start" | "shown" | "kind" | "dated">): string {
  if (new Set(e.shown.match(/\b\d{4}\b/g)).size > 1) return e.shown.split(" to ").map((day) => day.replace(/ /g, "\u00a0")).join(" to\u00a0");
  const year = e.start.slice(0, 4), [from = "", to] = e.shown.split(" to ").map((part) => part.replace(new RegExp(",? ?" + year + "$"), "")), month = /^[A-Z][a-z]{2} (?=\d)/.exec(from)?.[0];
  const text = [from, to && month && to.startsWith(month) ? to.slice(month.length) : to].filter(Boolean).join(" to ");
  return (text && e.kind === "scan" && e.dated === "written" ? "By " + text : text).replace(/(?<=[a-z]) (?=\d)/g, "\u00a0");
}
// The words worth showing about an event, once for each place: its own conclusion, or what the patient wrote. Never one that only says
// the title again. When two records from one place speak, the one about the problem on screen does.
const plainer = (text: string) => text.toLowerCase().replace(/\b(?:dx|diagnosis)\b|^(?:saw|seeing)(?: an?)?\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export function saidAbout(e: Pick<HealthEvent, "title" | "evidence">, records: Pick<EventRecord, "id" | "place" | "arrived">[], about = ""): [string, string][] {
  const from = new Map<string, string>(), topics = about.toLowerCase().split(/[^a-z]+/).filter((word) => word.length > 3), fits = (text: string) => topics.some((word) => text.toLowerCase().includes(word));
  for (const x of e.evidence) {
    const at = records.find((r) => r.id === x.record), name = !at || at.arrived === "me" ? "My Notes" : placeName(at.place);
    const had = from.get(name) || "";
    if (x.said && plainer(x.said) !== plainer(e.title) && (fits(x.said) === fits(had) ? x.said.length > had.length : fits(x.said))) from.set(name, x.said);
  }
  // A clinician speaks first, then the patient.
  return [...from].sort(([a], [b]) => Number(isMine(a)) - Number(isMine(b)));
}
// Whether a name has every word typed so far, in any order, as the start of one of its own.
const bare = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]+/gu, "").split(/\s+/).filter(Boolean);
export const namedLike = (name: string, typed: string) => { const own = bare(name); return bare(typed).every((part) => own.some((word) => word.startsWith(part))); };
// A person's name as it is compared: "Dr. Kai Moss" and "Kai Moss, MD" are one name.
export const bareName = (name: string) => name.replace(/^Dr\.\s+/i, "").replace(/,.*$/, "").trim().toLowerCase();
