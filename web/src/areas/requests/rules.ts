import { sameNamed } from "../../../../shared/words.js";
import { fmt } from "../../lib/text.ts";
import type { Contact, LetterKind, Person, RecordRequest, SendMethod, State } from "../../lib/types.ts";

// What is known about a request to a hospital, and how a letter reaches it. The letters and deadlines themselves come from the server.
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const days = (count: number) => count + (count === 1 ? " day" : " days");
// A date is compared as one thing, so it never breaks over two lines.
export const whole = (date: string) => fmt(date, true).replace(/ /g, "\u00a0");

export type Step = "done" | "fax" | "write" | "late" | "wait";
export function requestStatus(request: Pick<RecordRequest, "sent" | "due"> & Partial<RecordRequest>, today: string): { step: Step; text: string } {
  if (request.done) return { step: "done", text: "Finished" };
  if (request.fax?.waiting) return { step: "fax", text: "" };
  if (!request.sent.some((item) => item.kind === "request")) return { step: "write", text: request.practice ? "Practice letter, not a real hospital" : request.testPatient ? "Has the test patient’s name" : "" };
  const left = Math.round((Date.parse(request.due) - Date.parse(today)) / 86400000);
  return left < 0 ? { step: "late", text: "Overdue by " + days(-left) } : { step: "wait", text: left ? "Answer due in " + days(left) : "Answer due today" };
}
// A letter that can still go out, to a real hospital, in the patient's own name.
export const ready = (request: RecordRequest, today: string) => requestStatus(request, today).step === "write" && !request.practice && !request.testPatient;

const names: Record<LetterKind, string> = { request: "Request", late: "Overdue notice", incomplete: "Missing records notice" };
const methods: Record<SendMethod, string> = { email: "email", fax: "fax", mail: "mail", "online form": "online form", "portal message": "a portal message", "in person": "hand, in person" };
export const sentLine = (item: RecordRequest["sent"][number]) => (item.kind === "request" ? "Sent " : names[item.kind] + " sent ") + fmt(item.date, true) + " by " + methods[item.method] +
  (item.to && item.method !== "online form" ? " to " + item.to : "") + (item.delivered ? ". Delivered." : "");

// A request as it stands once a letter has gone, for when the records cannot be read again to say so. It must never be offered twice.
export function asSent(request: RecordRequest, { kind, method, to, date }: RecordRequest["sent"][number]): RecordRequest {
  if (method === "fax") return { ...request, fax: { status: "pending", waiting: true, to, date, kind } };
  const { fax: _, ...rest } = request;
  return { ...rest, sent: [...request.sent, { kind, method, to, date }] };
}
// What to say about letters that did not go, when the popup that would have said it is gone. Nothing when all of them went.
export const notSent = (failed: { hospital: string; why: string }[]) => !failed.length ? "" : failed.length > 1 ? failed.length + " Letters Did Not Go Out" : "The letter to " + failed[0]!.hospital + " did not go out. " + failed[0]!.why;

// What the patient has to do stands out, most urgent first. What a hospital has to do, and what is over, is kept apart.
export function inOrder(requests: RecordRequest[], today: string) {
  const order: Record<Step, number> = { fax: 0, late: 1, write: 2, wait: 3, done: 4 }, step = (request: RecordRequest) => requestStatus(request, today).step;
  const open = requests.filter((request) => !request.done).sort((a, b) => order[step(a)] - order[step(b)] || (a.due || "").localeCompare(b.due || ""));
  const yours = open.filter((request) => step(request) !== "wait"), unsent = yours.filter((request) => ready(request, today));
  // The first thing to do gets the one solid button, unless one button does them all.
  const lead = unsent.length > 1 ? undefined : yours.find((request) => step(request) === "late" || ready(request, today));
  return { yours, unsent, lead, waiting: open.filter((request) => step(request) === "wait"), done: requests.filter((request) => request.done) };
}

export interface Place { name: string; why: string; on: boolean }
// Every place that can be asked: the hospitals the patient's records are from, what an agent drafted, and letters not sent yet.
// `only` is what is ticked, as names or source ids. Without it, everything is.
export function placesFor(db: Pick<State, "sources" | "agentDrafts" | "recordRequests">, only: string[] | undefined, today: string): Place[] {
  const all = db.recordRequests || [], picked = only && new Set(only.map((item) => (db.sources[item]?.name || item).toLowerCase()));
  const found = [...Object.values(db.sources).filter((source) => !source.sandbox).map(({ name }) => name), ...(db.agentDrafts || []).map(({ hospital }) => hospital), ...all.filter((request) => ready(request, today)).map(({ hospital }) => hospital)];
  const going = (name: string) => all.some((request) => !request.done && same(request.hospital, name) && requestStatus(request, today).step !== "write");
  return found.filter((name, i) => found.findIndex((other) => same(other, name)) === i).map((name) => going(name) ? { name, why: "Already requested", on: false } : { name, why: "", on: !picked || picked.has(name.toLowerCase()) });
}
// Adds a place, or ticks the one that is already there.
export const withPlace = (places: Place[], name: string): Place[] => places.some((place) => same(place.name, name))
  ? places.map((place) => same(place.name, name) ? { ...place, on: !place.why } : place) : [...places, { name, why: "", on: true }];

// Sandbox records belong to a made-up patient, whose name must not go on a real letter.
export const practicing = (db: Pick<State, "sources">) => Object.values(db.sources).some((source) => source.sandbox && source.lastSync);
export type Details = Pick<Person, "name" | "birthDate" | "otherNames" | "address" | "phone" | "email">;
export function knownDetails(db: Pick<State, "sources" | "patient" | "birthDate" | "contactDetails" | "portalReach" | "onRecord">): { details: Details; complete: boolean } {
  const made = practicing(db) && same(db.contactDetails?.name || db.patient, db.patient), known = { ...db.portalReach, ...db.contactDetails };
  if (made) known.name = known.birthDate = "";
  known.name ||= db.onRecord?.name || (made || db.patient === "My workspace" ? "" : db.patient);
  known.birthDate ||= db.onRecord?.birthDate || (made ? "" : db.birthDate || "");
  const { name = "", birthDate = "", otherNames = "", address = "", phone = "", email = "" } = known;
  return { details: { name, birthDate, otherNames, address, phone, email }, complete: !!(name && birthDate && address && phone && email) };
}

export interface Identity { name: string; birthDate: string }
// What a letter says that the patient's own records do not: name and birth date as the records have them, or undefined when they agree.
export function mismatch(person: { name?: string; birthDate?: string; otherNames?: string }, record: { name?: string; birthDate?: string } = {}): Identity | undefined {
  const name = record.name && person.name?.trim() && !sameNamed(person.name + " " + (person.otherNames || ""), record.name) ? record.name : "";
  const birthDate = record.birthDate && person.birthDate && person.birthDate !== record.birthDate ? record.birthDate : "";
  return name || birthDate ? { name, birthDate } : undefined;
}
// "Jane Doe, born Jan 2, 1980", or just the part that differs.
export const whoIs = ({ name, birthDate }: Identity) => name ? name + (birthDate ? ", born " + whole(birthDate) : "") : "you were born " + whole(birthDate);
// The letters about to go out that do not match the records, and what to say about them. When only some are wrong, it says which.
export function wrongLetters(rows: RecordRequest[], record: State["onRecord"], today: string) {
  const wrong = rows.filter((request) => ready(request, today) && mismatch(request.person, record)), off = wrong[0] && mismatch(wrong[0].person, record);
  if (!off) return undefined;
  const { person } = wrong[0]!, many = wrong.length > 1, hospitals = wrong.map(({ hospital }) => hospital);
  const those = wrong.length === rows.length ? (many ? "These letters say " : "This letter says ") : "Your " + (many ? "letters" : "letter") + " to " + new Intl.ListFormat("en").format(hospitals) + (many ? " say " : " says ");
  return { words: those + whoIs({ name: off.name && person.name, birthDate: off.birthDate && person.birthDate }) + ". Your records say " + whoIs(off) + ".", fix: many ? "Fix These Letters" : "Fix This Letter", hospitals };
}

// A town and state from the words around an address: "1 Main St Madison, WI 53703" is "Madison, WI".
// Words after the address are the next office's name, so that address is not this one's.
const town = (quote = "") => {
  const [, before = "", state, after = ""] = quote.match(/([A-Za-z.’' -]+), ([A-Z]{2}) \d{5}(.*)/) || [];
  return state && !/\b(records|hospital|center|clinics?|medical)\b/i.test(after) ? { state, name: before.trim().split(/\b(?:St|Street|Dr|Drive|Ave|Avenue|Rd|Road|Blvd|Ln|Lane|Way|Pkwy|Hwy|Ct|Pl|Suite)\b\.?/).at(-1)!.trim() + ", " + state } : undefined;
};
export const place = (quote = "") => town(quote)?.name || quote.replace(/^.*, [A-Z]{2} \d{5}(-\d{4})?( Google Maps)?( directions)?/, "").trim().split(/\s+/).slice(-7).join(" ");

export interface Way { method: SendMethod; to: string; quote?: string; here?: boolean; from?: Contact; many?: boolean }
type Reach = Partial<Pick<RecordRequest, "contacts" | "contact" | "way" | "sent">> & { person?: { address?: string } };
// Every way to reach a records office, one choice each. A page that lists several locations gives one choice for each.
export function waysFor({ contacts = [], contact = "", way, sent = [] }: Reach): Way[] {
  const listed: Way[] = contacts.flatMap((from): Way[] => from.options && from.options.length > 1 ? from.options.map((option) => ({ method: from.method, ...option, from, many: true })) : [{ method: from.method, to: from.to, from }]);
  const known = [way, sent.findLast((item) => item.to && ["email", "fax"].includes(item.method)), contact ? { method: "email" as const, to: contact } : undefined].filter((item) => !!item?.to)
    .map((item): Way => ({ method: item!.method, to: item!.to })).filter((item) => !listed.some((other) => other.method === item.method && other.to === item.to));
  return [...known.filter((item, i) => known.findIndex((other) => other.to === item.to) === i), ...listed, { method: "mail", to: "" }];
}
// The hospital's own online form comes first, then an email or a fax that is surely the right office, and paper only when the patient picks it.
// With several locations, that is the one the patient's records point to, or the only one in their own state. Otherwise the patient picks.
// A notice about a late answer goes by email or fax, because their form only takes new requests.
export function bestWay(request: Reach, { mail = false, faxes = 2, kind = "request" as LetterKind } = {}): Way | undefined {
  const ways = waysFor(request), last = (request.sent || []).at(-1);
  const pick = (item: { method: SendMethod; to: string }) => ways.find((way) => way.method === item.method && (way.to === item.to || item.method === "mail"));
  const chosen = (request.way && pick(request.way)) || (last && pick(last));
  if (chosen) return chosen;
  const home = request.person?.address?.match(/\b([A-Z]{2})[ ,]+\d{5}/)?.[1];
  const sure = (method: SendMethod) => {
    const found = ways.filter((way) => way.method === method), near = found.filter((way) => way.many && home && town(way.quote)?.state === home);
    return found.find((way) => way.here) || found.find((way) => !way.many && !way.from?.note) || (near.length === 1 ? near[0] : undefined);
  };
  const direct = (mail ? ["email", "fax"] as const : ["fax", "email"] as const).filter((method) => method !== "fax" || faxes > 0).map(sure).find(Boolean);
  const form = ways.find((way) => way.method === "online form");
  return kind === "request" ? form || direct : direct || form;
}
export const wayKey = (way?: { method: string; to: string }) => way ? way.method + "|" + way.to : "";
export const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");
// The number comes before the town, so a narrow screen never cuts it off.
const said = (way: Way) => ({ email: "Email", fax: "Fax", "online form": "Online form", mail: "Print and mail it" } as Record<string, string>)[way.method] + (way.to && way.method !== "online form" ? " " + way.to : "") + (way.many ? " · " + place(way.quote) : "");
export const other = "other";
// What "how to send it" offers, with the addresses of one town together. Nothing is chosen for the patient when it is not sure.
export function wayChoices(ways: Way[], chosen: boolean) {
  const many = ways.filter((way) => way.many), towns = [...new Set(many.map(({ quote }) => place(quote)))];
  return [...(chosen ? [] : [{ id: "", title: many.length ? "Choose your location" : "Choose how to send it" }]),
    ...[...towns.flatMap((name) => many.filter(({ quote }) => place(quote) === name)), ...ways.filter((way) => !way.many)].map((way) => ({ id: wayKey(way), title: said(way) })), { id: other, title: "Another address…" }];
}
// The computer tells a website, an email address and a fax number apart.
export function readAddress(text: string): { method: "email" | "fax"; to: string } | { website: string } {
  const typed = text.trim();
  if (/^\S+@\S+\.\S+$/.test(typed)) return { method: "email", to: typed };
  const digits = typed.replace(/\D/g, "");
  if (/^[\d\s().+-]+$/.test(typed) && digits.length > 9) return { method: "fax", to: digits.replace(/^1?(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3") };
  if (!/^\S+\.\S{2,}$/.test(typed)) throw Error("Enter a website, an email address, or a fax number with its area code.");
  return { website: typed };
}

export interface Card { request: RecordRequest; state: "waiting" | "sent" | "looking" | "open"; ways: Way[]; way?: Way; typing: boolean; spent: boolean; terms: boolean }
// The whole review: how each letter goes out, and which of them the app can send by itself once the patient presses Send.
export function reviewOf(rows: RecordRequest[], { kind, all, mailFrom, typing, today }: { kind: LetterKind; all: RecordRequest[]; mailFrom: string; typing: ReadonlySet<string>; today: string }) {
  // Only two free faxes go out in a day. After those, a hospital with an email address gets an email.
  let faxes = 2 - all.filter(({ fax, sent }) => fax?.date === today || sent.some((item) => item.method === "fax" && item.date === today)).length;
  const alone = (way?: Way) => way?.method === "fax" || (way?.method === "email" && !!mailFrom);
  const cards = rows.map((request): Card => {
    const base = { request, ways: [], typing: false, spent: false, terms: false };
    if (request.fax?.waiting) return { ...base, state: "waiting" };
    if (request.sent.some((item) => item.kind === kind && (kind === "request" || item.date === today))) return { ...base, state: "sent" };
    if (request.lookup?.looking) return { ...base, state: "looking" };
    const ways = waysFor(request), writing = typing.has(request.id), way = writing ? undefined : bestWay(request, { mail: !!mailFrom, faxes, kind });
    const card = { ...base, state: "open" as const, ways, way, typing: writing, spent: !way && !writing && faxes < 1 && ways.some((item) => item.method === "fax") };
    if (way?.method === "fax") faxes--;
    return card;
  });
  const sendable = cards.filter(({ way }) => alone(way)), faxing = sendable.filter(({ way }) => way!.method === "fax").length, single = rows.length === 1;
  // One fax among other ways has no shared Send button, so what the fax service does is said beside it.
  if (!single && faxing === 1 && sendable.length === 1) sendable[0]!.terms = true;
  return { cards, sendable, single, finished: cards.every(({ state }) => state === "waiting" || state === "sent"), terms: !!faxing && (single || sendable.length > 1),
    send: !single && sendable.length > 1 ? "Send " + sendable.length + (faxing === sendable.length ? " Faxes" : faxing ? " Requests" : " Emails") : "" };
}
