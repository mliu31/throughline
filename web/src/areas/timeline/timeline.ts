// What the Timeline lists and what its filters offer, worked out from its entries (entries.ts).
import { dateRange, keptFromPatient, resolvedAt } from "../../../../shared/history.js";
import { placeName, recordTitle, titleCase, visitTitle } from "../../../../shared/words.js";
import { countLabel, line, sourceName } from "../../lib/text.ts";
import type { EventKind, EventRecord, HealthEvent, RecordNode, State } from "../../lib/types.ts";
import { bareName, besideKind, eventName, joined, peopleOf, placesOf, saidAbout, kindName } from "../map/words.ts";
import { sameProblem, type About, type Look, type Named } from "./about.ts";
import type { Entry, Listed } from "./entries.ts";
import { previewOf } from "./naming.ts";
import type { Mark } from "./picture.ts";

export interface Filters { dates: string; from: string; to: string; problem: string; search: string; source: string; kind: string; group: string }
export const noFilters: Filters = { dates: "", from: "", to: "", problem: "", search: "", source: "", kind: "", group: "" };
// The two days count only while they are the ones being used, and choosing them hides nothing until one is picked. Grouping hides nothing, so it is no filter.
export const isFiltered = (filters: Filters) => Object.entries(filters).some(([name, value]) => name !== "group" && value.trim() && (!["from", "to"].includes(name) || filters.dates === "choose") && (value !== "choose" || !!(filters.from || filters.to)));
// Choosing exact days starts from the year or months already picked.
export function pickDates(filters: Filters, dates: string, today: string): Partial<Filters> {
  const range: string[] | null = dateRange(filters, today);
  return dates === "choose" && range ? { dates, from: range[0]!, to: range[1]! } : { dates };
}

// What an entry is, or has a record of. One word for each, whether the map or a hospital says it.
const typeNames: Record<string, string> = { injury: "Injuries", note: "My Notes", visit: "Visits", explanation: "Explanations", imaging: "Scans", treatment: "Tried", document: "Clinical Notes", test: "Tests", condition: "Conditions", request: "Orders and Referrals", scan: "Paper Records", background: "Health History" };
const typesOf = ({ kind, records }: Entry) => [kind === "scan" ? "imaging" : kind, ...records.map((n) => n.kind).filter((own) => own !== "treatment")];
// Where an entry's records came from. What the patient wrote themselves counts only when there is nothing else.
function sourcesOf({ visits, records }: Entry): string[] {
  const all = [...new Set([...records.map((n) => n.source), ...visits.map(({ visit }) => visit.source)].filter((key) => !!key))] as string[], others = all.filter((key) => key !== "journal");
  return others.length ? others : all;
}
export interface Offers { dates: Named[]; problems: Record<Look, Named[]>; source: Named[]; kind: Named[] }
// The dates come first: the other filters offer only what is in them.
export function offers(db: State, all: Listed, held: Listed, { problems, on }: About, dated: boolean): Offers {
  const here = new Set(held.entries.flatMap(({ id }) => [...on.get(id) || []])), named = (look: Look) => problems.filter((p) => p.look === look && (!dated || here.has(p.id) || held.loose.some((n) => p.records.has(n.id)))).map(({ id, title }) => ({ id, title: titleCase(title) }));
  const pick = (ids: string[], title: (id: string) => string) => [...new Set(ids)].map((id) => ({ id, title: title(id) })).filter((one) => one.title).sort((a, b) => a.title.localeCompare(b.title));
  const years = [...new Set([...all.entries.flatMap(({ start, end }) => [start, end]), ...all.loose.map((n) => n.date || "")].map((day) => day.slice(0, 4)))].filter((year) => /^\d{4}$/.test(year)).sort().reverse();
  return { dates: [{ id: "", title: "All Dates" }, { id: "recent", title: "Last 12 Months" }, ...years.map((id) => ({ id, title: id })), { id: "choose", title: "Choose Dates" }],
    problems: { mine: named("mine"), found: named("found"), guess: named("guess") }, source: pick([...held.entries.flatMap(sourcesOf), ...held.loose.map((n) => n.source)], (id) => sourceName(db, { source: id })),
    kind: pick([...held.entries.flatMap(typesOf), ...held.loose.map((n) => n.kind)], (id) => typeNames[id] || "") };
}
// A choice the dates do not hold goes back to all.
export function offeredOnly(filters: Filters, { dates, problems, source, kind }: Offers): Filters {
  const keep = (value: string, items: Named[]) => items.some(({ id }) => id === value) ? value : "";
  return { ...filters, dates: keep(filters.dates, dates), problem: keep(filters.problem, Object.values(problems).flat()), source: keep(filters.source, source), kind: keep(filters.kind, kind) };
}

// Every word of something the search looks in. Records never change, so each is put together once.
const words = new WeakMap<object, string>();
function wordsIn(about: object, parts: () => unknown[]) {
  let all = words.get(about);
  if (all === undefined) words.set(about, all = parts().flat().filter(Boolean).join(" ").toLowerCase());
  return all;
}
const inRecord = (db: State, n: Partial<RecordNode>) => wordsIn(n, () => [n.title, n.text, n.fullText?.text, n.author, n.clinicians, n.reasons, n.diagnoses, n.source && sourceName(db, { source: n.source })]);
const inEntry = (db: State, entry: Entry) => [nameOf(entry).toLowerCase(), entry.event ? wordsIn(entry.event, () => [entry.event!.people, entry.event!.places, entry.event!.evidence.flatMap((x) => [x.said, x.quote])]) : "", ...entry.visits.map(({ visit }) => inRecord(db, visit)), ...entry.records.map((n) => inRecord(db, n))];

export interface Item { id: string; group: string; entry: Entry }
export interface Found { items: Item[]; loose: RecordNode[]; summary: string }
const noNames: Record<string, string> = { clinician: "No Clinician Named", specialty: "No Specialty Named" }, notes = "My Notes";
const groupOf = (entry: Entry, by: string) => !by ? "" : entry.kind === "note" ? notes : (by === "specialty" ? specialtyOf(entry) : whoIn(entry)[0]) || noNames[by] || "";
export function found(db: State, held: Listed, about: About, { problem: chosen, group, source, kind, search }: Filters): Found {
  const problem = chosen && sameProblem(chosen, about.problems), its = about.problems.find(({ id }) => id === problem)?.records, query = search.trim().toLowerCase();
  const entries = held.entries.filter((entry) => (!problem || about.on.get(entry.id)?.has(problem)) && (!source || sourcesOf(entry).includes(source)) && (!kind || typesOf(entry).includes(kind)) && (!query || inEntry(db, entry).some((text) => text.includes(query))));
  const loose = held.loose.filter((n) => (!problem || its?.has(n.id)) && (!source || n.source === source) && (!kind || n.kind === kind) && (!query || inRecord(db, n).includes(query)));
  const items = entries.map((entry): Item => ({ id: entry.id, group: groupOf(entry, group), entry }));
  // Groups by name, then what names none, then the patient's own notes. Each is oldest first.
  const last = (name: string) => name === notes ? 2 : name === noNames[group] ? 1 : 0;
  if (group) items.sort((a, b) => last(a.group) - last(b.group) || a.group.localeCompare(b.group));
  // The count says how many; the filters already say which. With none, the empty list says so once.
  const summary = items.length ? line(items.length === 1 ? "1 entry" : items.length.toLocaleString("en-US") + " entries", items.length > 1 && "oldest first" + (group ? " within each " + group : "")) : "";
  return { items, loose, summary };
}
// An entry as the picture draws it. A visit that did not happen is nothing in a picture of what did.
export const marksOf = (entries: Entry[]): Mark[] => entries.filter(({ event }) => event).map((entry) => ({ id: entry.id, day: entry.start.slice(0, 10), when: whenOf(entry).join(" to "), title: nameOf(entry) }));

// What an entry is called: the event's own name, as on the map.
export function nameOf({ event, kind, visits, records }: Entry): string {
  if (kind === "note") return records[0]?.title || event?.title || "";
  if (event) return eventName(event);
  const { visit, clinicians } = visits[0]!;
  return visitTitle({ title: visit.title, types: visit.visitTypes || [], reasons: visit.reasons || [], found: visit.diagnoses || [] } as never) || joined(peopleOf({ kind, people: clinicians })) || "Visit";
}
const whoIn = ({ event, kind, visits }: Entry): string[] => peopleOf({ kind, people: event ? event.people : visits.flatMap((one) => one.clinicians) });
const specialtyOf = ({ visits }: Entry) => recordTitle(visits.map((one) => one.specialty || one.visit.department || "").find(Boolean) || "");
// "Aug 24 to 27, 2018", or "Apr 10" and "Jul 17, 2024": what both days share is said once. Two years are both said.
export function shortRange([from = "", to, ...rest]: string[]): string[] {
  if (!to || rest.length) return [from, to, ...rest].filter((day) => !!day) as string[];
  const day = /^([A-Z][a-z]{2}) (\d+), (\d{4})$/, a = day.exec(from), b = day.exec(to);
  if (a && b && a[1] === b[1] && a[3] === b[3]) return [a[1] + " " + a[2] + " to " + b[2] + ", " + b[3]];
  const year = /\d{4}$/.exec(to)?.[0], short = from.replace(/,? \d{4}$/, "");
  return [year && from.endsWith(year) && short !== from ? short : from, to];
}
// Its days, as exactly as they are known: one, or the first and the last. A scan known only by the day its page was printed was done by then.
export function whenOf({ event, records, kind, start, end }: Entry): string[] {
  if (kind === "note" && records[0]?.when) return [records[0].when];
  if (event) return event.shown ? (kind === "scan" && event.dated === "written" ? ["By " + event.shown] : shortRange(event.shown.split(" to "))) : [];
  return shortRange([...new Set([start, end].map((day) => exactDay(day)?.words || "").filter(Boolean))]);
}

// What a closed entry shows. Two that say the same are drawn once, so one change never redraws the whole list.
export interface Card { id: string; kind: EventKind; word: string; title: string; status: string; when: string[]; day: string; meta: string; issues: string; preview: string; mine: boolean; unsent: string; count: string }
export const oneSource = (nodes: RecordNode[]) => new Set(nodes.map((n) => n.source).filter((key) => key && key !== "journal")).size < 2;
// A visit that did not happen says so.
const statusWords: Record<string, string> = { planned: "Planned", cancelled: "Canceled", "entered-in-error": "Entered by Mistake" };
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Each piece once, and none that the name already says.
const fresh = (parts: string[], title: string) => parts.filter((part, i) => part && !(" " + plain(title) + " ").includes(" " + plain(part) + " ") && parts.findIndex((other) => plain(other) === plain(part)) === i);
// The one line under an entry: what a hospital or clinician says of it, else the patient's own words, which are marked as theirs.
function sayingOf({ kind, event, visits, records }: Entry, title: string, from: Pick<EventRecord, "id" | "arrived">[]): { preview: string; mine: boolean } {
  if (kind === "note") return { preview: fresh([previewOf(records[0]?.text)], title)[0] || "", mine: false };
  // Words saved with a visit are the patient's, unless they were read from a paper.
  const typed = !visits.some(({ visit }) => visit.paper), own = (x: HealthEvent["evidence"][number]) => x.rule.startsWith("my-") || (["visit", "found-at-visit", "done-at-visit"].includes(x.rule) ? typed : from.find((r) => r.id === x.record)?.arrived === "me");
  for (const mine of [false, true]) { const preview = fresh(saidAbout({ title, evidence: (event?.evidence || []).filter((x) => own(x) === mine) }, []).map(([, said]) => previewOf(said)), title)[0]; if (preview) return { preview, mine }; }
  return { preview: "", mine: false };
}
// `from` is the events' records, which say who wrote what.
export function cardOf(entry: Entry, group: string, single: boolean, from: Pick<EventRecord, "id" | "arrived">[] = []): Card {
  const { id, kind, event, visits, records } = entry, title = besideKind(nameOf(entry), event), first = visits[0], visit = first?.visit, people = whoIn(entry), places = event ? placesOf(event) : first && (visit!.organization || !["journal", "paper", "imaging"].includes(visit!.source || "")) ? [placeName(first.system)] : [];
  const conditions = records.filter((n) => n.kind === "condition" && n.title !== "Condition"), reasons: [string, string[]][] = kind !== "visit" ? [] : [["Visit reason", visits.flatMap((one) => one.visit.reasons || [])], ["Visit reason", records.filter((n) => n.visitReason).map((n) => n.title)],
    ["Visit diagnosis", visits.flatMap((one) => one.visit.diagnoses || [])], ["Diagnosis", conditions.map((n) => n.title)]];
  const [label, names] = reasons.map(([label, names]): [string, string[]] => [label, fresh(names.map((name) => titleCase(recordTitle(name))), title)]).find(([, names]) => names.length) || ["", []];
  const only = !!visit && visits.every((one) => one.visit.referenceOnly), refused = visit && (first!.source.refusals as Record<string, string> | undefined)?.[visit.id], status = event ? "" : visit?.encounterStatus || "";
  return {
    id, kind, word: kind === "visit" ? "" : kindName({ kind, vaccine: event?.vaccine }), title, when: whenOf(entry), day: entry.start.slice(0, 10), status: statusWords[status] || "",
    meta: kind === "note" ? "" : line(...fresh([...single && visits.length && !visits.some((one) => one.visit.organization) ? [] : places, group === "specialty" ? "" : specialtyOf(entry), ...group === "clinician" ? people.slice(1) : people], title).filter((one) => bareName(one) !== bareName(title))),
    issues: label && label + " · " + names.join(", "),
    ...label && kind !== "note" ? { preview: "", mine: false } : sayingOf(entry, title, from),
    unsent: !only ? "" : (first!.source.vendor || "The source") + (keptFromPatient(refused) ? " refused to share this visit’s own details, but its records are here." : " didn’t send this visit, only records that mention it.") +
      (visit!.recordsFrom ? (visit!.recordsFrom !== visit!.date ? " Dates are" : " Date is") + " from " + (records.length === 1 ? "that record." : "those records.") : ""),
    count: kind !== "note" && records.length ? countLabel(records.length, "record") : "",
  };
}
// The cards of one page. One report can be about two scans of a day, and its finding is said once, on the first.
export function cardsOf(entries: Entry[], group: string, single: boolean, from?: Pick<EventRecord, "id" | "arrived">[]): Card[] {
  const cards = entries.map((entry) => cardOf(entry, group, single, from));
  return cards.map((card, i) => card.kind === "scan" && cards.slice(0, i).some((one) => one.kind === "scan" && one.day === card.day && one.preview === card.preview) ? { ...card, preview: "", mine: false } : card);
}
// A date as exactly as the source gave it: a day, a month or a year. Null when it gave none.
export function exactDay(value: string | undefined): { when: string; words: string } | null {
  const when = (value || "").slice(0, 10);
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(when) || !Number.isFinite(Date.parse(when))) return null;
  return { when, words: new Intl.DateTimeFormat("en-US", { year: "numeric", ...(when.length >= 7 && { month: "short" as const }), ...(when.length === 10 && { day: "numeric" as const }), timeZone: "UTC" }).format(new Date(when)) };
}

// The list under "Tag a Problem": the patient's problems that match, with the ones on this entry checked. Only what matches none can be added.
export interface TagRow { title: string; problem?: string; on: boolean }
export const taggable = (nodes: RecordNode[], tagged: Set<string>) => nodes.filter((n) => n.kind === "problem" && (!resolvedAt(n) || tagged.has(n.id))).sort((a, b) => a.title.localeCompare(b.title));
export function tagRows(problems: Named[], tagged: Set<string>, text: string): TagRow[] {
  const typed = text.trim(), rows: TagRow[] = problems.filter(({ title }) => title.toLowerCase().includes(typed.toLowerCase())).map(({ id, title }) => ({ title, problem: id, on: !tagged.has(id) }));
  return typed && !rows.length ? [{ title: typed, on: true }] : rows;
}
export const entryLine = (entry: Entry | undefined) => entry ? line(nameOf(entry), whenOf(entry).join(" to ")) : "";
