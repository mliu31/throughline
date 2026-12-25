// How one entry reads where everything is listed: its name, its dates and its card, worked out from its entries (entries.ts).
import { keptFromPatient, resolvedAt } from "../../../../shared/history.js";
import { placeName, recordTitle, titleCase, visitTitle } from "../../../../shared/words.js";
import { countLabel, line } from "../../lib/text.ts";
import type { EventKind, EventRecord, HealthEvent, RecordNode } from "../../lib/types.ts";
import { bareName, besideKind, eventName, joined, peopleOf, placesOf, saidAbout, kindName } from "../map/words.ts";
import type { Named } from "./about.ts";
import type { Entry } from "./entries.ts";
import { previewOf } from "./naming.ts";

// What an entry is called: the event's own name, as on the map.
export function nameOf({ event, kind, visits, records }: Entry): string {
  if (kind === "note") return records[0]?.title || event?.title || "";
  if (event) return eventName(event);
  const { visit, clinicians } = visits[0]!;
  return visitTitle({ title: visit.title, types: visit.visitTypes || [], reasons: visit.reasons || [], found: visit.diagnoses || [] } as never) || joined(peopleOf({ kind, people: clinicians })) || "Visit";
}
export const whoIn = ({ event, kind, visits }: Entry): string[] => peopleOf({ kind, people: event ? event.people : visits.flatMap((one) => one.clinicians) });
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
  // Capitals and how many spaces were typed tell no two problems apart.
  const flat = (words: string) => words.trim().replace(/\s+/g, " ").toLowerCase(), typed = text.trim().replace(/\s+/g, " ");
  const rows: TagRow[] = problems.filter(({ title }) => flat(title).includes(flat(typed))).map(({ id, title }) => ({ title, problem: id, on: !tagged.has(id) }));
  return typed && !rows.length ? [{ title: typed, on: true }] : rows;
}
export const entryLine = (entry: Entry | undefined) => entry ? line(nameOf(entry), whenOf(entry).join(" to ")) : "";
