import { personShown, recordTitle, shorten, titleCase } from "../../../../shared/words.js";
import { shown } from "../../lib/text.ts";
import type { Events, EventKind, HealthEvent } from "../../lib/types.ts";
import { charted } from "../map/records.ts";
import { eventName, grouped, isGuess, joined, peopleOf, placesOf } from "../map/words.ts";
import { advised, judgeOf, type Judge } from "./about.ts";

// One problem's report, worked out from its events by fixed rules: the same records give the same report every time. Nothing here is
// written by anyone but the patient, their clinicians or their hospitals, and what they wrote stands in quotes.
export interface Row { id: string; start: string; when: string; name: string; words: string; by: string; went: string; records: string[]; count: number; rank: number; need: Need }
// An injury is never left out. The patient's own notes, which tell of nothing that happened, are the first to go.
export type Need = 0 | 1 | 2;
export interface Part { id: "happened" | "results" | "thought" | "tried" | "visits"; title: string; one: string; many: string; rows: Row[] }
// `doubt` says so when nobody has confirmed the patient has this problem.
export interface Sheet { title: string; doubt: string; parts: Part[] }

const written = new Set(["my-history", "my-words", "my-note", "my-appointment", "found-at-visit", "done-at-visit"]);
const ended = /\b(?:stopped|ended|quit|discontinued|no longer|switched|plateau\w*|discharged|moved away|when I moved|ran out|side effects?)\b/i;
const went = { yes: "Helped.", little: "Helped a little.", no: "Didn’t help." };
const stop = (text: string) => /[.!?…]$/.test(text) ? text : text.replace(/[\s,;:]+$/, "") + ".";
const plain = (text: string) => text.toLowerCase().replace(/\b(?:dx|diagnosis)\b|^(?:saw|seeing)(?: an?)?\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const sentences = (text: string) => text.split(/\n+/).flatMap((line) => line.replace(/\b(Dr|Mr|Ms|Mrs|vs|St)\. /g, "$1.\u00a0").split(/(?<=[.!?][”"’')]?)\s+(?=["“(]?[A-Z0-9])/)).map((one) => one.replace(/\u00a0/g, " ").trim()).filter((one) => /[a-z]{2}/i.test(one));
const inQuotes = (text: string) => "“" + text.replace(/^[a-z]/, (letter) => letter.toUpperCase()).replace(/[“”"]/g, (mark, at: number) => at && !/[\s(]/.test(text[at - 1]!) ? "’" : mark === "”" ? "’" : "‘") + "”";

// What a report of pictures came to: the words under its own conclusion, or all of a report that is only a line or two.
export function conclusionOf(text: string): string {
  const head = /^[ \t#*]*(?:impressions?|conclusions?|interpretation|overall impression)\b[ \t]*(?::|-|$)[ \t*]*/im.exec(text);
  const own = (head ? text.slice(head.index + head[0].length) : text.length <= 320 ? text : "").trimStart().split(/\n\s*\n|\n(?=[ \t]*(?:[A-Z][A-Z &/]{5,}:?[ \t]*(?:\n|$)|[A-Z][\w /&]{2,40}:(?:[ \t]|\n|$)|(?:narrative|findings|technique|comparison|history|recommendations?)[ \t]*(?:\n|$)))/i)[0]!;
  const lines = own.split("\n").map((line) => line.replace(/^\s*(?:\d{1,2}[.)]|[-•*])\s+/, "").trim()).filter((line) => line && !/\b(?:electronically|dictated|signed|transcribed|read|interpreted|reviewed) (?:and \w+ )?(?:by|on)\b/i.test(line));
  return lines.reduce((all, line) => !all ? line : all + (/[.!?:;,]$/.test(all) || /^[a-z]/.test(line) ? " " : ". ") + line, "").replace(/\s+/g, " ").trim();
}

// The words of one event's records that are about this problem, whole sentences only. "…" stands where others were left out.
// What was already said on another row is not said again, whatever date it was written down with. "No findings." can be true of two scans.
const gist = (text: string) => plain(text.replace(/\b\d{1,4}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ")), heard = (one: string, once: Map<string, string>, scan: boolean) => { const own = gist(one); return once.get(own.length > 24 ? [...once.keys()].find((had) => had.includes(own) || had.length > 24 && own.includes(had)) ?? "" : scan ? "" : own); };
function quoteOf(e: HealthEvent, judge: Judge, most: number, extra: string, once: Map<string, string>): { text: string; mine: boolean; same: string } {
  let best: { text: string; mine: boolean; score: number; used: string[] } | null = null, same = "";
  for (const x of [...e.evidence, ...(extra ? [{ said: extra, rule: "scan" }] : [])]) {
    const mine = written.has(x.rule), all = x.said ? sentences(x.said.replace(/^\s*dx:\s*/i, "")) : [], kept = all.map((one) => plain(one) !== plain(e.title) && plain(one) && judge.fits(one, e, mine) ? one : "").map((one) => { const at = one && heard(one, once, e.kind === "scan"); same ||= at || ""; return at ? "" : one; });
    // Why a treatment ended matters more than how it began, and what was advised at a visit more than the rest of it.
    const telling = { treatment: ended, visit: advised }[e.kind as string], first = telling ? kept.findIndex((one) => telling.test(one)) : -1, last = first >= 0 ? kept[first]! : "";
    let text = "", gap = false;
    const used: string[] = [];
    for (const [i, one] of kept.entries()) {
      if (!one) { gap ||= !!text; continue; }
      const next = text ? text + (gap ? " … " : /[.!?:;,]["”’')\]]?$/.test(text) ? " " : "; ") + one : one;
      if (next.length + (last && i < first ? last.length + 3 : 0) > most) { if (!text && !last) { text = shorten(one, most); used.push(one); } else if (last && i <= first) { text = text ? text + " … " + last : shorten(last, most); used.push(last); } break; }
      [text, gap] = [next, false];
      used.push(one);
    }
    if (!text) continue;
    const score = (judge.names(text) ? 1000 : 0) + (last ? 500 : 0) + (e.kind === "visit" && !mine ? 300 : 0) + Math.min(text.length, 400);
    if (!best || score > best.score) best = { text, mine, score, used };
  }
  for (const one of best?.used ?? []) once.set(gist(one), e.id);
  return best ? { text: inQuotes(best.text), mine: best.mine, same: "" } : { text: "", mine: false, same };
}

// "Apr 10 to Jul 17, 2024": a year both days share is said once, and a date never breaks in the middle.
function datedAs(e: HealthEvent): string {
  const [from = "", to] = e.shown.split(" to "), year = /, (\d{4})$/.exec(from)?.[1], short = to && year && to.endsWith(", " + year) ? from.slice(0, -6) : from;
  return (e.kind === "scan" && e.dated === "written" && e.shown ? "By " : "") + [short, to].filter(Boolean).map((day) => day!.replace(/ /g, "\u00a0")).join(" to ");
}
// Who says so, and whether it was prescribed, listed on a chart, or the patient's own account.
function byOf(e: HealthEvent, built: Events, name: string, quotedMine: boolean): string {
  const rules = e.evidence.map((x) => x.rule), mine = rules.every((rule) => written.has(rule)), places = placesOf(e).filter((place) => !name.includes(place) && !/^my notes$/i.test(place)), types = new Set(e.evidence.map((x) => built.records.find((r) => r.id === x.record)?.type));
  const medicine = rules.some((rule) => rule === "prescription" || rule === "order"), listed = e.kind === "explanation" && rules.some((rule) => rule === "diagnosis" || rule === "labeled-diagnosis");
  const at = places.length > 2 ? places.slice(0, 2).join(", ") + " and " + (places.length - 2) + " more" : joined(places);
  // An explanation written down at a visit came from whoever that visit was with.
  const visits = e.kind === "explanation" && !e.people.length && mine ? built.events.filter((x) => e.from?.includes(x.id)) : [];
  const people = e.kind === "scan" || e.kind === "injury" || e.kind === "note" ? [] : medicine ? [...new Set(e.people.map((who) => personShown(who)))] : visits.length === 1 ? peopleOf(visits[0]!) : peopleOf(e);
  const who = joined(people.filter((one) => !name.includes(one))), from = [who, at].filter(Boolean).join(", "), notes = mine || quotedMine;
  if (medicine) return [who ? "Prescribed by " + from : at ? "Prescribed at " + at : "Prescribed", notes && "My Notes"].filter(Boolean).join(", ");
  if (listed) return [at ? "Diagnosis listed at " + at : "Diagnosis listed", notes && "My Notes"].filter(Boolean).join(", ");
  if (e.kind === "treatment" && types.has("Immunization")) return ["Vaccine given", from].filter(Boolean).join(", ");
  if (e.kind === "treatment" && types.has("Procedure")) return ["Procedure", from].filter(Boolean).join(", ");
  return notes ? from ? from + ", from My Notes" : "My Notes" : from;
}
const nameOf = (e: HealthEvent) => e.kind === "visit" ? e.title : e.kind === "treatment" && !/[a-z]/.test(e.title) ? recordTitle(e.title) : eventName(e);
const newest = <T extends { start: string; id: string }>(a: T, b: T) => b.start.localeCompare(a.start) || a.id.localeCompare(b.id);
const ranked = (rows: { row: Row; tell: number }[]) => { [...rows].sort((a, b) => b.tell - a.tell || newest(a.row, b.row)).forEach(({ row }, i) => { row.rank = i; }); return rows.map(({ row }) => row).sort(newest); };

const layout: [Part["id"], string, EventKind[], string, string][] = [["happened", "What Happened", ["injury", "note"], "note", "notes"], ["results", "Key Results", ["scan"], "scan", "scans"], ["thought", "What Others Have Thought", ["explanation"], "explanation", "explanations"],
  ["tried", "What I’ve Tried", ["treatment"], "treatment", "treatments"], ["visits", "Visits", ["visit"], "visit", "visits"]];
// What a report of a guess says under its title, for a doctor who would otherwise take it as a diagnosis.
export const guessed = "Not a confirmed diagnosis. It is a guess from what the visit notes say.";
// `conclusion` is what a scan's own report came to, for a report that arrived as a file and not in the event's words.
export function sheetOf(built: Events, id: string, conclusion: (e: HealthEvent) => string = () => ""): Sheet {
  const problem = built.problems.find((p) => p.id === id), events = charted(built, id), judge = judgeOf(built, id), once = new Map<string, string>(), nodes = (e: HealthEvent) => e.records.flatMap((r) => built.records.find((x) => x.id === r)?.nodes ?? []);
  const row = (e: HealthEvent, most: number): Row & { same: string } => {
    const name = shown(nameOf(e)), quote = quoteOf(e, judge, most, e.kind === "scan" ? conclusion(e) : "", once);
    // A name that is only the start of the words beside it says them twice.
    const cut = name.endsWith("…") && plain(quote.text).startsWith(plain(name));
    return { id: e.id, start: e.start, when: datedAs(e), name: cut ? "" : name, words: shown(quote.text), by: shown(byOf(e, built, name, quote.mine)).replace(/(from )?My Notes$/, (words) => words.replace(/ /g, "\u00a0")), went: e.helped && (e.kind === "treatment" || e.kind === "visit") ? went[e.helped] : "",
      records: nodes(e), count: 1, rank: 0, need: e.kind === "injury" ? 0 : e.kind === "note" ? 2 : 1, same: quote.same };
  };
  const parts = new Map<string, Row[]>(), first = events.find((e) => e.kind === "injury" && e.start)?.id;
  // The newest of two records with the same words is the one that keeps them, and an injury or explanation before the visit it was told at.
  for (const part of ["results", "thought", "tried", "happened", "visits"]) {
    const [, , kinds] = layout.find(([one]) => one === part)!, own = events.filter((e) => kinds.includes(e.kind)).sort(newest);
    const rows = own.map((e) => { const { same, ...made } = row(e, part === "results" ? 300 : part === "visits" ? 200 : 220), patient = /My\sNotes/.test(made.by);
      return { row: made, kind: e.kind, same, silent: silent(e, made), who: e.people.length > 0, tell: (e.id === first ? 9 : 0) + (made.words ? 4 : 0) + (made.went ? 3 : 0) + (e.kind === "injury" ? 2 : 0) + (part === "thought" && !made.by.startsWith("Diagnosis listed") ? 2 : 0) + (part === "tried" && !made.by.startsWith("Prescribed") ? 1 : 0) + (patient ? 1 : 0) }; });
    parts.set(part, ranked(together(rows)));
  }
  return { title: shown(titleCase(problem?.title ?? "")), doubt: problem && isGuess(problem) ? guessed : "", parts: layout.map(([part, title, , one, many]) => ({ id: part, title, one, many, rows: parts.get(part)! })).filter((part) => part.rows.length) };
}
// A row that is only a name tells a doctor nothing: therapy with nothing said of it, pictures without their conclusion, a visit to nobody,
// a note with only a title. A medicine, a diagnosis, an injury or the reason for a visit says something by its name.
// `same` is the row that already has its words.
interface Told { row: Row; kind: EventKind; same: string; silent: boolean; who: boolean; tell: number }
const bare = new Set(["visit", "note-heading", "you-saw", "signed-plan", "labeled-visit", "my-history", "my-appointment"]);
const silent = (e: HealthEvent, row: Row) => !row.words && !row.went && (e.kind === "scan" || e.kind === "note" || e.kind === "visit" && (!row.name || /^(?:office |outpatient )?visit$/i.test(row.name) || /^My\sNotes$/.test(row.by)) || e.kind === "treatment" && e.evidence.every((x) => bare.has(x.rule)));
const datesOf = (rows: Row[], not = "") => { const dates = [...new Set(rows.map((row) => row.when))].filter((day) => day && day !== not); return dates.length < 5 ? joined(dates) : dates.slice(0, 3).join(", ") + " and " + (dates.length - 3) + " more since " + dates.at(-1); };
const merged = (top: Row, rest: Row[]): Row => ({ ...top, count: rest.reduce((sum, row) => sum + row.count, top.count), records: [...new Set([top, ...rest].flatMap((row) => row.records))] });
function together(all: Told[]): Told[] {
  let told = all.filter((one) => !one.silent), left = all.filter((one) => one.silent && one.row.need < 2);
  const join = (into: Told, some: Told[], words = "") => { told = told.map((one) => one === into ? { ...one, row: { ...merged(one.row, some.map(({ row }) => row)), words: [one.row.words, words].filter(Boolean).join(" ") } } : one); left = left.filter((one) => !some.includes(one)); };
  // More of one person goes on the row that has their words, with the dates.
  for (const same of grouped(left.filter((one) => one.who), ({ row }) => row.by).values()) { const at = told.find((one) => one.who && one.row.by === same[0]!.row.by && (one.row.name === same[0]!.row.name || /visit$/i.test(same[0]!.row.name))), dates = at && datesOf(same.map(({ row }) => row), at.row.when); if (at) join(at, same, dates ? stop("Also " + dates) : ""); }
  // One report of two kinds of pictures is one row with both names.
  for (const one of left.filter((one) => one.kind === "scan" && one.same)) { const at = told.find(({ row }) => row.id === one.same && row.when === one.row.when); if (at) { join(at, [one]); told = told.map((had) => had.row.id === one.same && had.row.name !== one.row.name ? { ...had, row: { ...had.row, name: had.row.name + " and " + one.row.name } } : had); } }
  // Visits to the same kind of clinic, with nobody named.
  for (const one of left.filter((one) => one.kind === "visit" && !one.who && one.row.when)) { const at = told.find(({ row }) => row.name && row.name === one.row.name && row.by === one.row.by); if (at) join(at, [one], stop("Also " + one.row.when)); }
  // One with no person, on a day and at a place another row has told of, is that same thing.
  for (const one of left.filter((one) => !one.who && one.row.when && one.kind !== "scan")) { const at = told.find(({ row }) => row.when === one.row.when && row.by.endsWith(one.row.by)); if (at) join(at, [one]); }
  // Visits to one person and place are one row, with their dates.
  for (const same of grouped(left.filter((one) => one.who && /visit$/i.test(one.row.name)), ({ row }) => row.by).values()) { const [top, ...rest] = same, dates = datesOf(rest.map(({ row }) => row), top!.row.when); told.push({ ...top!, row: { ...merged(top!.row, rest.map(({ row }) => row)), words: dates ? stop("Also " + dates) : "" } }); left = left.filter((one) => !same.includes(one)); }
  if (left.length < 2) return [...told, ...left.filter((one) => one.who || !told.length || one.row.by && !/^My\sNotes$/.test(one.row.by))];
  const by = left.every(({ row }) => row.by === left[0]!.row.by) ? left[0]!.row.by : "", listed = [...grouped(left, ({ row }) => row.name + "|" + row.by).values()].map((same) => [same[0]!.row.name, !by && same[0]!.row.by, datesOf(same.map(({ row }) => row))].filter(Boolean).join(", "));
  return [...told, { ...left[0]!, silent: false, who: false, tell: -1, row: { ...merged(left[0]!.row, left.slice(1).map(({ row }) => row)), start: "", when: "", name: told.length ? "Also" : "", words: stop(listed.join("; ")), by } }];
}
