// Where things stand: the stretches of care for a problem, what was advised and never followed, and the last twelve months.
// All of it is worked out from the same events as My Health, by fixed rules. Nothing here is saved, and nothing is a guess:
// every line can be opened to the words it came from.
import type { Events, HealthEvent, RecordNode } from "../../lib/types.ts";
import { appointmentsIn, type Appointment } from "../journal/year.ts";
import { charted } from "../map/records.ts";
import { eventName, peopleOf, placesOf } from "../map/words.ts";

const DAY = 864e5;
const at = (day: string) => Date.parse(day.slice(0, 10) + "T12:00:00Z");
export const plus = (day: string, days: number) => new Date(at(day) + days * DAY).toISOString().slice(0, 10);
const apart = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);
const byStart = (a: HealthEvent, b: HealthEvent) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id);
const dayWords = (day: string, year = true) => new Date(at(day)).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year && { year: "numeric" }), timeZone: "UTC" });
// "Apr 10 to Jul 17, 2024": a year both days share is said once.
export const rangeWords = (from: string, to: string) => from === to ? dayWords(from) : dayWords(from, from.slice(0, 4) !== to.slice(0, 4)) + " to " + dayWords(to);
const mine = new Set(["my-history", "my-words", "my-note", "my-appointment"]);
// The patient telling what happened, as against what they jotted down in the room.
const account = new Set(["my-history", "my-words"]);
export const sentences = (text: string) => text.split(/\n+/).flatMap((line) => line.replace(/\b(Dr|Mr|Ms|Mrs|vs|St)\. /g, "$1.\u0001").split(/(?<=[.!?])\s+(?=["“(]?[A-Z0-9])/)).map((one) => one.replace(/\u0001/g, " ").replace(/^[\s•*\-–]+/, "").replace(/[ \t\u00a0]+/g, " ").trim()).filter((one) => /[a-z]{2}/i.test(one));

// A stretch of care: one clinician or place looking after one problem, from the first time to the last. Visits and treatments
// join when they share a person or a place and no more than three months lie between them. What the patient wrote with no
// name and no place stands alone, because nothing says it was the same people.
export interface Episode { id: string; name: string; what: string[]; who: string[]; where: string[]; start: string; end: string; when: string; events: HealthEvent[]; said: string; thought: string; mine: boolean; helped: HealthEvent["helped"]; back: HealthEvent["back"]; ongoing: boolean; open: string }
const near = 92;
const ended = /\b(?:stopped|ended|quit|discontinued|no longer|switched|plateau\w*|discharged|moved|didn['’]t (?:help|matter)|no improvement|improv\w+|progress|best|worst|fixed|helped|can['’]t|couldn['’]t|disagree\w*|not recommended|no additional|no increase|resolved|better|worse)\b/i;
// Why someone came, or the start of a list, is not how it went.
const finding = /\b(?:concerning for|consistent with|suspicious for|diagnos\w+|impression)\b/i;
const reason = /\b(?:presents? (?:to|with)|is concerned about|c\/o|complain\w* of)\b|\bthe following\b[^.]*[.:]?$/i;
const outcome = (line: string) => ended.test(line) && !reason.test(line);
const still = /\b(?:pres(?:ent)?|ongoing|current(?:ly)?|now)\b/i;
const endOf = (e: HealthEvent) => e.end || e.start;
// `fuller` gives what the patient went on to say about a stretch, right after the words the event was found by.
export function episodesOf(built: Pick<Events, "events" | "charts">, problem: string, today: string, fuller: (e: HealthEvent) => string[] = () => []): Episode[] {
  const all = charted(built, problem).filter((e) => e.start && !e.vaccine).sort(byStart), groups: HealthEvent[][] = [];
  const shares = (a: HealthEvent, b: HealthEvent) => placesOf(a).some((place) => placesOf(b).includes(place)) || peopleOf(a).some((who) => peopleOf(b).includes(who));
  const last = (group: HealthEvent[]) => group.map(endOf).sort().at(-1)!;
  for (const e of all.filter((one) => one.kind === "visit" || one.kind === "treatment")) {
    const into = groups.find((group) => apart(last(group), e.start) <= near && group.some((one) => shares(one, e)));
    if (into) into.push(e); else groups.push([e]);
  }
  // A scan belongs to the stretch at the same place that was going on when it was taken.
  for (const scan of all.filter((one) => one.kind === "scan")) groups.find((group) => group.some((one) => placesOf(one).some((place) => placesOf(scan).includes(place))) && scan.start >= plus(group[0]!.start, -31) && scan.start <= plus(last(group), near))?.push(scan);
  return groups.map((group): Episode => {
    const cared = group.filter((e) => e.kind !== "scan"), first = cared[0]!, start = first.start, end = last(cared), exact = cared.every((e) => e.precision === "day");
    // Whoever was seen most often leads.
    const counts = new Map<string, number>();
    for (const e of cared) for (const who of peopleOf(e)) counts.set(who, (counts.get(who) || 0) + (e.kind === "visit" ? 2 : 1));
    const who = [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name), where = [...new Set(cared.flatMap(placesOf))], what = [...new Set(cared.filter((e) => e.kind === "treatment").map(eventName))];
    const ongoing = end >= today || cared.some((e) => e.kind === "treatment" && e.evidence.length > 0 && e.evidence.every((x) => still.test(x.wrote)));
    // What a clinician thought it was is kept apart, for the page to show where no explanation is on the problem.
    // How it went: what a clinician said of how it ended, else what the patient said of it (the first such thing and the last). While it is still going on, what
    // the patient says they are doing. Never a guess: with none of those, nothing is said.
    const said = (e: HealthEvent, own: boolean) => e.evidence.filter((x) => (own ? account.has(x.rule) : !mine.has(x.rule)) && x.said && x.said.trim().toLowerCase() !== e.title.trim().toLowerCase()).flatMap((x) => sentences(x.said));
    const theirs = [...cared].reverse().flatMap((e) => said(e, false)).find(outcome), thought = cared.flatMap((e) => said(e, false)).find((line) => finding.test(line) && !reason.test(line)) ?? "", told = [...new Set(cared.flatMap((e) => [...said(e, true), ...fuller(e)]))], telling = told.filter(outcome), doing = ongoing ? told.slice(1).find((line) => !reason.test(line)) : undefined;
    const pick = theirs ? { own: false, line: theirs } : telling.length ? { own: true, line: [...new Set([telling[0]!, telling.at(-1)!])].join(" ") } : doing ? { own: true, line: doing } : undefined;
    const once = what.filter((one, _, kinds) => !kinds.some((other) => other !== one && new RegExp("\\b" + one.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(other)));
    const lead = who[0] ?? eventName(first);
    const from = first.shown.split(" to ")[0]!;
    return { id: first.id, name: lead, what: once.filter((one) => one !== lead), who, where, start, end, when: ongoing ? "Since " + from : cared.length === 1 ? first.shown : exact ? rangeWords(start, end) : first.shown.split(" to ")[0]! + (end > endOf(first) ? " to " + dayWords(end) : ""), events: group,
      said: pick?.line ?? "", thought, mine: !!pick?.own, helped: [...cared].reverse().find((e) => e.helped)?.helped, back: [...cared].reverse().find((e) => e.back)?.back,
      ongoing, open: [...cared].reverse().find((e) => e.kind === "visit")?.visits?.[0] ?? cared.at(-1)!.id };
  }).sort((a, b) => b.start.localeCompare(a.start));
}

// Something a clinician said to do next that the records never show being done. It closes itself when the records show it.
// One the patient wrote down themself points at their note (`own`), where the words are.
// A follow-up needs a time ("in 4 to 6 weeks") or a condition ("after the MRI"), and a test needs a clinician's own words:
// looser wording than that points at too many things that were never advice.
export interface Loop { id: string; problem: string; title: string; day: string; when: string; from: string[]; quote: string; due: string; late: boolean; open: string; own: boolean }
const timed = /\b(?:follow[- ]?up|return|recheck|telemedicine|telehealth|see (?:me|us|you) (?:again|back)|come back)\b[^.\n]{0,40}?\b(\d+)(?:\s*(?:-|–|to)\s*(\d+))?\s*(day|week|month)s?\b/i;
const afterTest = /\b(?:follow[- ]?up|return)\b[^.\n]{0,30}\bafter (?:the |an? )?(MRI|CT|x-?ray|ultrasound|scan)\b/i;
const advised = /\b(?:recommend\w*|consider(?: further evaluation with)?|will (?:order|get|obtain|schedule))\b[^.\n]{0,70}?\b(MRI|CT|x-?ray|ultrasound|EMG|bone scan)\b/i;
const lengths: Record<string, number> = { day: 1, week: 7, month: 30 };
const testName = (found: string) => /^x/i.test(found) ? "X-Ray" : /^(?:mri|ct|emg)$/i.test(found) ? found.toUpperCase() : found.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
const get = (test: string) => "Get " + (/^(?:MRI|X-Ray|EMG|Ultrasound)$/.test(test) ? "an " : "a ") + test;
type Texts = (e: HealthEvent) => { text: string; own: boolean }[];
export function loopsOf(built: Pick<Events, "events" | "charts" | "problems">, texts: Texts, today: string): Loop[] {
  const out: Loop[] = [], byId = new Map(built.events.map((e) => [e.id, e]));
  for (const { id: problem } of built.problems) {
    const chart = built.charts[problem], all = [...new Set([...chart?.events ?? [], ...chart?.suggested ?? []])].map((id) => byId.get(id)).filter((e): e is HealthEvent => !!e && !!e.start).sort(byStart);
    const seen = new Set<string>();
    for (const e of all.filter((one) => one.kind !== "injury")) {
      // A note of the patient's own about an appointment speaks for the visit it was written at.
      const visit = e.kind === "note" ? all.filter((one) => one.kind === "visit" && one.start >= e.start && one.start <= endOf(e)).at(-1) ?? e : e;
      const who = peopleOf(visit)[0] ?? "", where = placesOf(visit)[0] ?? "", base = visit.precision === "day" ? visit.start : endOf(visit);
      const later = (kinds: string[], fits: (one: HealthEvent) => boolean) => all.some((one) => kinds.includes(one.kind) && one.start > base && fits(one));
      const back = () => later(["visit", "treatment"], (one) => !!(who && peopleOf(one).includes(who)) || !!(where && placesOf(one).includes(where)));
      const add = (kind: string, title: string, quote: string, own: boolean, due = "", late = false) => { const key = [kind, base, who || where].join("|"); if (seen.has(key)) return; seen.add(key);
        out.push({ id: problem + "|" + key, problem, title, day: base, when: visit.shown, from: own ? ["My Notes"] : [who, where].filter(Boolean), quote, due, late, open: own && e.kind === "note" ? e.id : visit.visits?.[0] ?? visit.id, own: own && e.kind === "note" }); };
      for (const { text, own } of texts(e)) for (const line of sentences(text)) {
        if (line.length > 260) continue;
        const wait = timed.exec(line), then = afterTest.exec(line), test = !own && e.kind !== "note" ? advised.exec(line) : null;
        if (wait && (who || where) && !back()) { const size = lengths[wait[3]!.toLowerCase()]!, from = plus(base, +wait[1]! * size), to = plus(base, +(wait[2] ?? wait[1])! * size); add("back", "Follow Up With " + (who || where), line, own, rangeWords(from, to), today > to); }
        const name = then?.[1] ?? test?.[1];
        if (name && !later(["scan"], (one) => new RegExp("\\b" + name.replace(/-?ray/i, "-?ray") + "\\b", "i").test(one.title)) && !(then && back())) add("test", get(testName(name)) + (then && (who || where) ? ", Then Follow Up With " + (who || where) : ""), line, own);
      }
    }
  }
  // What is late comes first, then what has a day, then the rest, newest first.
  return out.sort((a, b) => Number(b.late) - Number(a.late) || Number(!!b.due) - Number(!!a.due) || b.day.localeCompare(a.day));
}

// Of two things on one day, the visit is what happened: the rest came of it.
const rank = (e: HealthEvent) => e.kind === "visit" ? 2 : e.kind === "scan" ? 1 : 0;
// One problem at a glance: how long, the last thing that happened, who is looking after it now. `quiet` is the days since anyone was seen, or -1.
export interface Standing { id: string; title: string; found: boolean; since: string; years: number; last: { name: string; when: string; where: string[]; start: string; scan: boolean } | null; quiet: number; episodes: Episode[]; seeing: Episode[]; people: number }
export function standingOf(built: Pick<Events, "events" | "charts" | "problems">, problem: string, today: string, fuller?: (e: HealthEvent) => string[]): Standing {
  const p = built.problems.find((one) => one.id === problem), all = charted(built, problem).filter((e) => e.start && e.start <= today).sort(byStart), newest = [...all].sort((a, b) => a.start.localeCompare(b.start) || rank(a) - rank(b)).reverse().find((e) => e.kind !== "note" && e.kind !== "explanation") ?? all.at(-1), episodes = episodesOf(built, problem, today, fuller), seen = [...all].reverse().find((e) => e.kind === "visit" || e.kind === "treatment");
  const since = (p?.date ?? all[0]?.start ?? "").slice(0, 4);
  return { id: problem, title: p?.title ?? "", found: !!p?.found, since, years: since ? +today.slice(0, 4) - +since : 0,
    last: newest ? { name: eventName(newest), when: newest.shown, where: [...(newest.kind === "scan" ? [] : peopleOf(newest).slice(0, 1)), ...placesOf(newest).slice(0, 1)].filter((one) => one !== eventName(newest)), start: newest.start, scan: newest.kind === "scan" } : null, quiet: seen ? apart(seen.precision === "day" ? seen.start : endOf(seen) > today ? today : endOf(seen), today) : -1,
    episodes, seeing: episodes.filter((one) => one.ongoing), people: new Set(episodes.flatMap((one) => one.who.length ? one.who : [one.id])).size };
}
// "3 Weeks", "8 Months", "2 Years": how long since something happened.
export const agoWords = (days: number) => days < 14 ? days + (days === 1 ? " Day" : " Days") : days < 61 ? Math.round(days / 7) + " Weeks" : days < 730 ? Math.round(days / 30.4) + " Months" : Math.floor(days / 365.25) + " Years";

// The last twelve months, counted back from today: the appointments the records can count, month by month.
export interface Span { from: string; to: string; appointments: Appointment[]; days: number; scans: number; months: { key: string; name: string; count: number }[] }
export function spanOf(built: Events, nodes: RecordNode[], today: string): Span {
  const year = +today.slice(0, 4), first = new Date(Date.UTC(year, +today.slice(5, 7) - 12, 1)).toISOString().slice(0, 7), from = first + "-01";
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(+first.slice(0, 4), +first.slice(5, 7) - 1 + i, 1)).toISOString().slice(0, 7));
  const appointments = [...new Set(months.map((month) => +month.slice(0, 4)))].flatMap((one) => appointmentsIn(built, nodes, one)).filter((a) => a.day >= from && a.day <= today);
  return { from, to: today, appointments, days: new Set(appointments.map((a) => a.day)).size, scans: built.events.filter((e) => e.kind === "scan" && e.start >= from && e.start <= today).length,
    months: months.map((key) => ({ key, name: new Date(at(key + "-15")).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), count: appointments.filter((a) => a.day.startsWith(key)).length })) };
}

// What the patient asked, from their own notes: only what they filed under "Questions", with the answer written after or under each.
// A question mark anywhere else in a note is thinking aloud, and is left where it is.
export interface Asked { question: string; answer: string }
const questions = /^(?:(?:my|other|post-appt) )?questions:?$/i;
export function askedIn(text: string): Asked[] {
  const lines = text.split(/\r?\n/).map((line) => ({ head: /^\s*#+\s/.test(line), depth: /^\s*/.exec(line)![0].replace(/\t/g, "    ").length, words: line.replace(/^[\s•*\-–◦#]+/, "").trim() })).filter((line) => line.words), out: Asked[] = [];
  for (let i = 0; i < lines.length; i++) {
    const top = lines[i]!;
    if (!questions.test(top.words)) continue;
    let end = i + 1;
    while (end < lines.length && (top.head ? !lines[end]!.head : lines[end]!.depth > top.depth)) end++;
    const part = lines.slice(i + 1, end), base = Math.min(...part.map((line) => line.depth));
    for (const [k, { depth, words }] of part.entries()) {
      const cut = words.lastIndexOf("?");
      if (depth !== base || cut < 3 || words.length > 220 || /https?:|\]\(/.test(words)) continue;
      const next = part[k + 1], under = next && next.depth > depth && !next.words.includes("?") ? next.words : "";
      out.push({ question: words.slice(0, cut + 1).replace(/^\d+[.)]\s*/, "").replace(/^[a-z]/, (letter) => letter.toUpperCase()), answer: (words.slice(cut + 1).trim() || under).replace(/^[\s:\-–]+/, "") });
    }
    i = end - 1;
  }
  return out;
}

// The lines of a note around the words something was found in, for showing them where they are.
export function passageOf(text: string, quote: string, before = 2, after = 2): { lines: string[]; at: number } | null {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/^[\s•*\-–◦#]+/, "").trim()).filter(Boolean), at = lines.findIndex((line) => line.includes(quote.trim()));
  return at < 0 ? null : { lines: lines.slice(Math.max(0, at - before), at + after + 1), at: Math.min(at, before) };
}
