import { incomplete, refusedBySource } from "../../../../shared/coverage.js";
import { keptFromPatient, lastSeenYear, receivedFiles, recordSourceOrder, recordSpan, sourceVisits } from "../../../../shared/history.js";
import { recordTitle, refusal, titleCase } from "../../../../shared/words.js";
import { countLabel } from "../../lib/text.ts";
import type { Coverage, RecordNode, Source, State } from "../../lib/types.ts";
import { cardLine } from "./card.ts";
import { apiName, searchLabel } from "./labels.ts";

// What shared/history.js says each search of a health system brought.
export interface Gap { title: string; reason: string | Coverage; absent?: boolean }
interface Missing { id: string; display: string; mentions: number; reason: string }
interface Call { name: string; type: string; result: Coverage | null; reason: string; group?: string; files: RecordNode[]; missing: Missing[] }
interface Kept { type: string; display?: string; mentions: number; count?: number; search?: string; reason: string }
interface Received { total: number; partial: Map<string, Gap[]>; unshared: Kept[]; calls: Call[] }

export interface Color { depth: number; hue: string }
// One search as the page shows it. `rest` is what "Expand all" opens. `line` is the short line under a card's title.
export interface CallRow {
  id: string; group: string; title: string; api: string; color: Color; note: string; refused: boolean; tag?: { state: "missing" | "partial"; label: string };
  total: number; first: RecordNode[]; rest: RecordNode[]; gaps: Map<string, Gap[]>; line: (file: RecordNode) => string; missing: { id: string; title: string; detail: string }[];
}
// What a health system keeps from its patients, all in one place.
export interface KeptRow { id: string; group: string; title: string; why: string; kept: { title: string; detail: string }[] }
export interface System {
  key: string; name: string; title: string; place: string; about: string[]; refreshed: string; waits: boolean; removable: boolean; year: string; groups: { name: string; rows: (CallRow | KeptRow)[] }[];
}

const cardLimit = 8;
// Every row gets a color no other row on the page has. Even steps around the color wheel keep them apart,
// three depths separate the closest hues, and the stride puts unlike colors next to each other.
export function rowColors(total: number): () => Color {
  const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
  let stride = Math.max(1, Math.round(total * 0.38)), row = 0;
  while (gcd(stride, total) > 1) stride++;
  return () => {
    const slot = row++ * stride % total;
    // The wheel wraps, so its last step must not share a depth with its first.
    return { depth: total % 3 === 1 && slot === total - 1 ? 1 : slot % 3, hue: (slot * 360 / total).toFixed(1) };
  };
}

const syncDay = (at: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(at));
// The page is only as fresh as its stalest health system.
// Only a health system signed in to at its portal can be refreshed, so only those have a date. Records added by hand are as new as the day they were added.
export function oldestRefresh({ refreshedAt, sources }: Pick<State, "refreshedAt" | "sources">) {
  const oldest = Object.entries(refreshedAt || {}).filter(([id]) => sources[id]?.lastSync).map(([, at]) => at).filter((at): at is string => !!at).sort()[0];
  return oldest ? syncDay(oldest) : "";
}

// Access denied can mean the whole record type was never granted, or that the source refused these particular records.
function whyRefused(source: Source | undefined, { type, result, reason, missing }: Call): string {
  const vendor = source?.vendor || "The source", granted = source?.granted as string[] | undefined;
  const said = reason || missing.find((item) => item.reason)?.reason, quote = said ? " " + vendor + "’s answer: “" + said + "”" : "";
  if (!refusedBySource(result) || !granted) return refusal(result) + quote;
  return (granted.includes(type) ? vendor + " gave Throughline access to " + type + " records, but refused " + (missing.length ? "these." : "this search.")
    : vendor + " didn’t give Throughline access to " + type + " records when you signed in.") + quote;
}

const addedByHand = (file: RecordNode) => ["scan", "imaging"].includes(file.kind);
function callRow(db: State, key: string, call: Call, gaps: Map<string, Gap[]>, color: Color, group: string): CallRow {
  const { name, type, missing, result } = call, source = db.sources[key];
  // An order carried out from another order of the same name is that order, not a second one.
  const byId = new Map(call.files.map((file) => [file.id, file]));
  const files = call.files.filter((file) => !((file.fromRequest || []) as string[]).some((id) => byId.has(id) && recordTitle(byId.get(id)!.title) === recordTitle(file.title)));
  // Incomplete records come first, so a gap is never behind "Expand all".
  const ordered = [...files.filter((file) => gaps.has(file.id)), ...files.filter((file) => !gaps.has(file.id))];
  // The last card opens the rest. It would save nothing in place of a single record.
  const limit = ordered.length > cardLimit + 1 ? cardLimit : ordered.length, refused = incomplete(result);
  return {
    id: "files-" + key + "-" + name, group, color, refused, gaps, total: files.length, first: ordered.slice(0, limit), rest: ordered.slice(limit), line: (file) => cardLine(file, gaps.get(file.id), db),
    title: searchLabel(name) + (files.length ? "\u00a0(" + files.length + ")" : ""),
    api: source && (!files.length || files.some((file) => !addedByHand(file) && file.parent !== key)) ? apiName(source.platform || key, call) : "",
    note: refused ? whyRefused(source, call) : "",
    tag: missing.length ? { state: "missing", label: missing.length + " not received" } : !refused ? undefined : files.length ? { state: "partial", label: "Partial" } : { state: "missing", label: "Not received" },
    missing: missing.map(({ id, display, mentions }) => ({ id, title: display || (type === "Encounter" ? "Visit" : "Order or referral"), detail: countLabel(mentions, "record") + (mentions === 1 ? " mentions it" : " mention it") })),
  };
}

const keptNouns: Record<string, string> = { Encounter: "Visit", ServiceRequest: "Order" };
// The source refused these to the patient's login. Say so once, with what did arrive in their place.
function keptRow(key: string, source: Source, unshared: Kept[], group: string): KeptRow {
  const vendor = source.vendor || "The source", total = unshared.reduce((sum, { count = 1 }) => sum + count, 0), { reason } = unshared[0]!;
  return {
    id: "kept-" + key, group, title: "Refused by " + vendor + "\u00a0(" + total + ")",
    why: keptFromPatient(reason) ? vendor + " doesn’t release these to patients online." : vendor + " refused to share these, saying “" + reason + "”",
    kept: unshared.map(({ type, display, mentions, count, search }) => {
      const noun = keptNouns[type] || "Record";
      return search ? { title: searchLabel(search), detail: "All of it" } : count ? { title: countLabel(count, "detailed finding"), detail: "The result they belong to is here and names each one" }
        : { title: recordTitle(display) || noun, detail: noun + " details. " + countLabel(mentions, "record") + " from it " + (mentions === 1 ? "is" : "are") + " here" };
    }),
  };
}

const received = (db: State, key: string) => receivedFiles(db, key) as unknown as Received;
// What the patient added by hand, in one place: scans, then everything else.
function importedFiles(db: State): Received {
  const imaging = received(db, "imaging"), paper = received(db, "paper");
  const part = (name: string, { calls }: Received): Call => ({ name, type: "Other", result: null, reason: "", files: calls.flatMap(({ files }) => files), missing: calls.flatMap(({ missing }) => missing) });
  return { total: imaging.total + paper.total, partial: new Map([...imaging.partial, ...paper.partial]), unshared: [], calls: [part("Imaging", imaging), part("Records", paper)] };
}
const month = (date: string) => date.length < 7 ? date : new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(date.slice(0, 7) + "-01"));

// The whole page: one card for each health system, the one seen last first, then what was added by hand.
export function recordSystems(db: State, today: string): System[] {
  const histories = Object.entries(db.sources).map(([key, source]) => ({ key, source, ...sourceVisits(db, key) }));
  // The order reads the same files as each card's dates, so the two never disagree.
  const gots = new Map(histories.map(({ key }) => [key, received(db, key)]));
  const files = (history: { key: string }) => gots.get(history.key)!.calls.flatMap(({ files }) => files);
  // The year the person was last at each place heads its part of the list of sources.
  const years = new Map(histories.map((history) => [history.key, lastSeenYear(history, today, files) as string]));
  const all = (recordSourceOrder(histories, today, files) as { key: string; source: Source }[]).map(({ key, source }) => ({ key, source, got: gots.get(key)! })).filter(({ source, got }) => !source.manual || got.total);
  const imported = importedFiles(db);
  if (imported.total) all.push({ key: "files", source: { name: "Imported files" }, got: imported });
  const nextColor = rowColors(all.reduce((sum, { got }) => sum + got.calls.length, 0));
  return all.map(({ key, source, got: { partial, calls, unshared } }) => {
    // A short list reads fine without headings.
    const grouped = calls.length > 4, groups = new Map<string, (CallRow | KeptRow)[]>();
    const place = (row: CallRow | KeptRow) => groups.set(row.group, [...groups.get(row.group) || [], row]);
    for (const call of calls) place(callRow(db, key, call, partial, nextColor(), grouped ? call.group || "" : ""));
    if (unshared.length) place(keptRow(key, source, unshared, grouped ? "Not shared" : ""));
    const span = key === "files" ? null : recordSpan(calls.flatMap(({ files }) => files), today) as string[] | null, at = db.refreshedAt?.[key];
    return {
      key, name: source.name, title: titleCase(source.name), place: db.places?.[key] || "",
      about: key === "files" ? ["Open a file to choose where it is filed"] : span ? [[...new Set(span.map(month))].join(" – ")] : [],
      refreshed: !db.demo && at && source.lastSync ? syncDay(at) : "", waits: !!source.vendor && !source.lastSync, removable: !!source.platform, year: years.get(key) || "", groups: [...groups].map(([name, rows]) => ({ name, rows })),
    };
  });
}

// A record is under every search that returned it, so a card is known by its row and its record.
export const spotOf = (row: string, id: string) => row + " " + id;
// Where records just added are: the first card of each, in the order given. When none of them shows yet, `unfold` is the rows to open.
export function landing(systems: System[], ids: string[], isOpen: (row: string) => boolean): { unfold: string[]; spots: string[] } {
  const rows = systems.flatMap(({ groups }) => groups.flatMap((group) => group.rows)).filter((row) => "rest" in row);
  const find = (open: (row: string) => boolean) => ids.flatMap((id) => {
    const row = rows.find(({ id: at, first, rest }) => [...first, ...open(at) ? rest : []].some((file) => file.id === id));
    return row ? [spotOf(row.id, id)] : [];
  });
  const showing = find(isOpen);
  if (showing.length) return { unfold: [], spots: showing };
  const unfold = rows.filter(({ rest }) => rest.some(({ id }) => ids.includes(id))).map(({ id }) => id);
  return { unfold, spots: find((row) => isOpen(row) || unfold.includes(row)) };
}
