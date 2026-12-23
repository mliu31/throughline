// What one record's popup says, worked out from the record alone: its kind, its rows of details, its words, and what it is linked to.
import { fieldName, keptFileKind, names, notableStatus, paperDocument, personName, personShown, placeName, plainText, recordTitle, shorten, titleCase } from "../../../../shared/words.js";
import { receivedFiles, sourceVisits } from "../../../../shared/history.js";
import { fmt, kinds, line, sourceName, unmarked } from "../../lib/text.ts";
import type { Coverage, PaperWords, RecordNode, State } from "../../lib/types.ts";

export type Row = [name: string, values: string[]];
export interface Gap { title: string; reason: string | Coverage; absent?: boolean }
// The written words behind a record. Undefined means its file has not been read yet.
export type Written = (n: RecordNode) => string | undefined;

const typeNames: { [type: string]: string } = {
  Immunization: "Vaccine", MedicationRequest: "Medicine", MedicationDispense: "Pharmacy fill", AllergyIntolerance: "Allergy",
  FamilyMemberHistory: "Family history", CarePlan: "Care plan", CareTeam: "Care team", Goal: "Goal", Device: "Implant or device",
  QuestionnaireResponse: "Questionnaire", Appointment: "Appointment", Condition: "Health problem",
};
export function kindName(n: RecordNode): string {
  if (n.resourceType === "Procedure") return n.kind === "treatment" ? "Surgery" : "Procedure";
  if (n.reportType) return n.reportType === "imaging" ? "Imaging report" : "Test report";
  // A measurement of the body (blood pressure, pulse, weight) is what the hospital files under vital signs.
  if (n.resourceType === "Observation" && (n.searches || []).some((search) => /vital-signs$/i.test(search))) return "Vital sign";
  if (n.resourceType === "Observation" && n.kind === "test") return "Test result";
  // A 3D scan or any other kind kept as it is, is no paper. Its ending says what it is.
  if (isKept(n)) return keptFileKind(n.ending);
  return typeNames[n.resourceType || ""] || kinds[n.kind] || "Record";
}
// Each kind has a color of its own, for a record opened from anywhere but its card.
const hues: { [kind: string]: number } = { test: 225, imaging: 255, visit: 300, treatment: 75, request: 50, condition: 25, document: 165, scan: 165, note: 130 };
export const kindHue = (n: RecordNode) => hues[n.kind] || 165;

// The same rows for what the patient added. A scan's come from its own files, and a paper's from what was typed in with it.
const placeholder = "Original scanned document.";
const fileKinds: { [mime: string]: string } = { "application/pdf": "PDF", "image/png": "PNG image", "image/jpeg": "JPEG image" };
// A PDF or a picture opens as a page and has words to read. Any other kind of file the patient added is kept as it is, and opens in its own program.
export const hasPage = (n: RecordNode) => n.kind === "scan" && (!n.mime || Object.hasOwn(fileKinds, n.mime));
export const isKept = (n: RecordNode) => n.kind === "scan" && !hasPage(n);
export function addedFacts(n: RecordNode, place = ""): Row[] {
  const filled = (rows: [string, unknown][]) => rows.map(([name, value]): Row => [name, value ? [String(value)] : []]), known = (rows: Row[]) => rows.filter(([, values]) => values.length);
  if (n.kind === "imaging" && n.imaging) {
    const { images, series = [], accession, orderedBy } = n.imaging;
    // The kind of scan is said once: the title usually names it already.
    const type = n.text.split(" · ")[0]!;
    return [...known(filled([["Type", !names(n.title, type) && type], ["Images", images ? images + " in " + series.length + (series.length === 1 ? " set" : " sets") : "None in these files"], ["Order number", accession]])),
      ...filled([["When", n.date], ["Ordered by", orderedBy], ["Where", n.author !== "Imported scan" && placeName(n.author)]])];
  }
  if (n.kind === "scan") return [...known(filled([["File", fileKinds[n.mime || ""]]])),
    ...filled([["When", n.when || n.date], ["Who", n.author !== place && n.author], ["Where", n.source !== "paper" && place]])];
  return known(filled([["When", n.when || n.date], ["Who", n.author !== "Clinical record" && n.author]]));
}
// Nothing is said twice. A row that only repeats the header is left out, whatever the type of record. So is a row with nothing in it.
const plain = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export function addsToHeader(rows: Row[], n: RecordNode, header: string[]): Row[] {
  const said = new Set(header.map(plain).filter(Boolean));
  const repeats = ([name, values]: Row) => name === "When" ? values.every((value) => value.slice(0, 10) === n.date || value === n.when) : values.length > 0 && values.every((value) => said.has(plain(value)));
  return rows.filter((row) => !repeats(row)).map(([name, values]) => [name, name === "When" ? values : values.filter((value) => !said.has(plain(value)))]);
}

// The questions every type shares come first, always in this order. What only this type of record has follows.
const shared = ["When", "Who", "Where", "Why", "Visit", "Status"];
const asWritten = (value: string): string => /^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ? fmt(value.slice(0, 10), true) : plainText(value, (day: string) => fmt(day, true));
// A start and an end read as one span, or as one day. Only a person is a who, and only an unusual status is worth a line.
function said([name, values]: Row): string[] {
  if (name === "When") return [[...new Set(values.map(asWritten))].join(" to ")].filter(Boolean);
  return values.map(asWritten).filter((value) => value && (name !== "Who" || personName(value)) && (name !== "Status" || notableStatus(value)))
    .map((value) => name === "Who" ? personName(value) : value);
}
// The rows under Details. A row with no name is a person: "Dr. Megan Jones" says who they are, whatever they did.
export function detailRows(db: State, n: RecordNode): Row[] {
  const place = sourceName(db, n), has = (id: string) => db.nodes.some((other) => other.id === id);
  const facts = new Map<string, string[]>(n.facts || (n.hasRaw ? [] : addedFacts(n, place)));
  const results = n.resultReferences || [], received = results.filter(({ id }) => has(id)).length, placed = db.visitPlacements?.[n.id], visits = n.encounterReferences || [];
  if (received < results.length) facts.set("Results", [received + " of " + results.length + " received"]);
  // A visit that arrived is in the linked list. Here it is named only when it is missing: chosen by the patient, or only named by the hospital.
  if (placed && !has(placed.visitId)) facts.set("Visit", [(placed.display || "Visit") + " (placed by you)"]);
  else if (visits.length && !visits.some(({ id }) => has(id))) facts.set("Visit", [...new Set(visits.map(({ display }) => display).filter(Boolean))]);
  const header = [n.title, kindName(n), place], rows = (list: Row[]) => addsToHeader(list, n, header);
  const filled = [...rows(shared.filter((name) => facts.has(name)).map((name) => [name, facts.get(name)!])), ...rows([...facts].filter(([name]) => !shared.includes(name)))]
    .map((row): Row => [row[0], said(row)]).filter(([, values]) => values.length)
    .map(([name, values]): Row => ["Who", "Ordered by"].includes(name) ? ["", values.map((person) => personShown(person, db.patient))] : [fieldName(name), values]);
  // The person comes first, so their name never reads as the heading of what follows.
  // On something the patient wrote, "You" alone says nothing the heading does not.
  if (n.source === "journal" && filled.every(([name, values]) => !name && values.join() === "You")) return [];
  return [...filled.filter(([name]) => !name), ...filled.filter(([name]) => name)];
}

// What is missing from one record, by the same rule as its card. Undefined means nothing. An empty list is a report with no result.
export function missingFrom(db: State, n: RecordNode): Gap[] | undefined {
  // A record moved to another hospital is still judged by the source that sent it.
  const nodes = n.parent ? db.nodes.map((r) => r.id === n.id ? { ...r, parent: undefined } : r) : db.nodes;
  return receivedFiles({ ...db, nodes }, n.source).partial.get(n.id);
}
// The gaps worth listing. The Empty tag already says that a record came with nothing inside it.
export const listedGaps = (gaps: Gap[] | undefined): Gap[] => gaps?.length && !gaps.every((gap) => gap.absent) ? gaps : [];
// The hospital to ask for what is missing, unless it has been asked already.
export function askable(db: State, n: RecordNode): string {
  const source = db.sources[n.source];
  if (db.demo || !source || source.sandbox) return "";
  return (db.recordRequests || []).some((request) => !request.done && request.hospital.toLowerCase() === source.name.toLowerCase()) ? "" : source.name;
}

// What the record says in its own words. Words that already have their own line in the details are not repeated.
// Findings sent as "name: value" pairs read as rows, like Details. Anything else stays words.
export function whatItSays(n: RecordNode, text: string | undefined): { words: string; pairs: [name: string, value: string][] } | null {
  if (n.kind === "imaging" || n.text === placeholder || !text || isKept(n)) return null;
  const facts = n.facts || [], values = facts.flatMap(([, list]) => list).map(String);
  const listed = new Set([n.title, ...facts.flatMap(([name, list]) => list.flatMap((value) => [value, name + " " + value, name + ": " + value]))]);
  if (listed.has(text)) return null;
  const fresh = unmarked(text).split(" · ").filter((piece) => !listed.has(piece) && !values.some((value) => value === piece || value.startsWith(piece + " "))).join(" · ");
  if (!fresh) return null;
  const named = /^[^:]{2,60}: \S/, pieces = fresh.includes("\n") ? [] : fresh.split(" · ");
  const pairs = pieces.filter((piece) => named.test(piece)).map((piece): [string, string] => { const at = piece.indexOf(": "); return [piece.slice(0, at), piece.slice(at + 2)]; })
    // A value that only repeats its own name ("Cardiomyopathy: cardiomyopathy type") is a blank the hospital left, not a finding.
    .filter(([name, value]) => !value.toLowerCase().startsWith(name.toLowerCase()));
  if (pairs.length < 2) return { words: fresh, pairs: [] };
  return { words: pieces.filter((piece) => !named.test(piece)).join(" · "), pairs: pairs.map(([name, value]) => [name, value.replace(/^[a-z]/, (letter) => letter.toUpperCase())]) };
}
// Long words show their start first, cut between words.
export const startOf = (text: string) => text.length > 700 ? text.slice(0, 420).replace(/\s+\S*$/, "") + "…" : "";

// A paper record reads as the document it is: its headings, its rows of answers, its lists and paragraphs.
export type Block = { type: "heading" | "sub" | "para"; text: string } | { type: "lines"; lines: string[] } | { type: "list"; items: string[] } | { type: "rows"; rows: [label: string, value: string, nested?: boolean][] };
export const paperBlocks = (text: string, n: RecordNode) => paperDocument(text, { date: n.date, author: personName(n.author) || n.author }) as Block[];
// How many of its parts show first. All of them when only one would be left out.
export function paperStart(blocks: Block[]): number {
  let size = 0, start = 0;
  while (start < blocks.length && (start < 2 || size < 380)) size += JSON.stringify(blocks[start++]).length;
  // The start never ends on a heading with nothing under it.
  while (start < blocks.length && ["heading", "sub"].includes(blocks[start - 1]!.type)) start++;
  return start >= blocks.length - 1 ? blocks.length : start;
}
export const unreadable = (found: Partial<PaperWords>) => found.problem === "locked" ? "This file is locked with a password, so its words could not be read."
  : found.problem === "wordless" ? "No words could be made out in this file." : "The words could not be read this time.";
export const readingNotes = (found: Partial<PaperWords>) => [
  found.scanned && "Read from a picture, so some words may be wrong. [?] marks a word that was hard to read, and [unclear] one that could not be read. Check the page itself.",
  (found.read ?? 0) < (found.pages ?? 0) && "Only the first " + found.read + " of " + found.pages + " pages were read."].filter(Boolean).join(" ");

// What one record is linked to: the records it names or that name it, then the rest of its visit, grouped as the Timeline groups them.
// The visit itself is first. Measurements come last, as one visit can hold dozens.
const siblingLimit = 20;
export function linkedTo(db: State, n: RecordNode): { visits: string[]; records: RecordNode[] } {
  const byId = new Map(db.nodes.map((r) => [r.id, r]));
  const named = (r: RecordNode) => [...(r.resultReferences || []).map(({ id }) => id), ...(r.requestReferences || [])];
  const images = db.edges.filter((e) => e.label === "images for" && [e.from, e.to].includes(n.id)).map((e) => e.from === n.id ? e.to : e.from);
  const direct = [...named(n), ...images, ...db.nodes.filter((r) => named(r).includes(n.id)).map((r) => r.id)];
  const { visits, referenced } = sourceVisits(db, db.visitPlacements?.[n.id]?.source || n.source) as { visits: { visit: RecordNode; records: RecordNode[] }[]; referenced: { id: string; records: RecordNode[] }[] };
  const groups = [...visits.map(({ visit, records }) => ({ id: visit.id, records })), ...referenced]
    .filter(({ id, records }) => id === n.id || records.some((r) => r.id === n.id));
  // A record lists the rest of its visit only when the visit is small enough to be about one thing. From a big visit
  // (a day of tests, a long stay) it names the visit, which lists all of it.
  const ids = new Set([...direct, ...groups.flatMap(({ id, records }) => [id, ...(id === n.id || records.length <= siblingLimit ? records.map((r) => r.id) : [])])]);
  ids.delete(n.id);
  // Measurements taken at a visit (weight, pulse) belong to the visit, not to every other record from it.
  if (!groups.some(({ id }) => id === n.id)) for (const id of [...ids]) if (byId.get(id)?.resourceType === "Observation" && !direct.includes(id) && !groups.some((g) => g.id === id)) ids.delete(id);
  const visit = new Set(groups.map(({ id }) => id));
  const place = (r: RecordNode) => visit.has(r.id) ? 0 : r.resourceType === "Observation" && !direct.includes(r.id) ? 2 : 1;
  return { visits: groups.map(({ id }) => id), records: [...ids].map((id) => byId.get(id)).filter((r): r is RecordNode => !!r).sort((a, b) => place(a) - place(b)) };
}
export interface LinkRow { n: RecordNode; title: string; about: string; told: string }
// The rows under "Linked to". `unread` are the records whose files must be read to tell them apart; work the rows out again once they are.
export function linkRows(db: State, n: RecordNode, written: Written): { visits: string[]; rows: LinkRow[]; unread: RecordNode[] } {
  const { visits, records: linked } = linkedTo(db, n), unread: RecordNode[] = [];
  // Two records alike in every detail a person can see (one order filed under two lists, the same note sent twice) are one.
  const seen = new Set<string>(), records = linked.filter((r) => {
    const words = written(r), title = recordTitle(r.title);
    const keys = [JSON.stringify([title, r.kind, r.resourceType, r.date, r.text, r.facts, r.author, words || ""]), ...(words ? [JSON.stringify([title, r.date, words])] : [])], copy = keys.some((key) => seen.has(key));
    for (const key of keys) seen.add(key);
    return !copy;
  });
  const rows = records.map((r): LinkRow => ({ n: r, title: recordTitle(r.title), about: line(kindName(r), r.date && r.date !== n.date && (r.when || fmt(r.date, true))), told: "" }));
  // Rows that would read alike (three "Progress Notes" of one day) are told apart by their first words, or by who wrote them.
  const lines = (r: RecordNode) => String(written(r) || r.text || "").split(/\n|(?<=[.!?])\s+/).map((text) => text.trim()).filter((text) => text && !/:$/.test(text) && text !== r.title);
  for (const row of rows) {
    const others = rows.filter((other) => other !== row && other.title === row.title && other.about === row.about);
    if (!others.length) continue;
    if (written(row.n) === undefined) unread.push(row.n);
    // The first line that is not a heading and that the alike notes do not all share.
    const sets = others.map((other) => new Set(lines(other.n))), own = lines(row.n), first = own.find((text) => sets.some((set) => !set.has(text))) || own[0];
    row.told = first ? shorten(first, 48) : personName(row.n.author) && personShown(personName(row.n.author), db.patient);
  }
  return { visits, rows, unread };
}

// Any record can move to another hospital, such as the clinic that ordered a scan done somewhere else.
export const canMove = (db: State, n: RecordNode) => !!n.source && n.source !== "journal" && !["problem", "system"].includes(n.kind) && Object.keys(db.sources).some((id) => id !== n.source);
// The footer's picker names the health system a record is filed under. The header names the place only when it is another.
export function headerPlace(db: State, n: RecordNode): string {
  // A note of the patient's own already says so above its title.
  if (n.source === "journal" && n.kind === "note") return "";
  const place = sourceName(db, n), under = db.sources[n.source] && (db.sources[n.parent || ""] ?? db.sources[n.source]);
  return canMove(db, n) && under && titleCase(under.name).trim().toLowerCase() === place.trim().toLowerCase() ? "" : place;
}
