import { useEffect, useSyncExternalStore } from "react";
import { db, nodeOf } from "./store.ts";
import type { RecordNode } from "./types.ts";

export const attachmentUrl = (id: string, index: number) => "/api/attachment?id=" + encodeURIComponent(id) + "&index=" + index;
const hasWords = (type: string) => /^text\/(html|plain)/.test(type);
// When a system could not send a record's own copy of a document, the same document (by its number) may have come with another
// record. Its words are read from there.
export function copyOf(record: RecordNode): RecordNode {
  const files = record.attachments || [], own = files.some((file) => file.available && hasWords(file.contentType));
  if (own || !record.documentNumbers?.length || !files.some((file) => !file.available)) return record;
  return db().nodes.find((n) => n.id !== record.id && n.documentNumbers?.some((number) => record.documentNumbers!.includes(number)) &&
    (n.attachments || []).some((file) => file.available && hasWords(file.contentType))) || record;
}
export function readableFile(record: RecordNode): number {
  const files = record.attachments || [], readable = files.flatMap((file, i) => file.available && hasWords(file.contentType) ? [i] : []);
  return readable.find((i) => /impression/i.test(files[i]!.title)) ?? readable[0] ?? -1;
}
// The words of files already opened, by record. A record's file never changes, so each is read once.
const read = new Map<string, string>(), reading = new Map<string, Promise<void>>(), heard = new Set<() => void>();
let version = 0;
// The written words behind a record. Undefined means its file has not been read yet.
export function writtenText(record: RecordNode): string | undefined {
  if (record.text && record.text !== record.title) return record.text;
  const copy = copyOf(record), text = readableFile(copy) < 0 ? "" : read.get(copy.id);
  return text === "" ? linkedResults(record) : text;
}
// Some reports hold no words of their own. The source keeps them in the results the report links to.
function linkedResults(record: RecordNode) {
  const found = (record.resultReferences || []).map(({ id }) => nodeOf(id)).filter((n): n is RecordNode => !!n?.text && n.text !== n.title);
  return found.length === 1 ? found[0]!.text : found.map((n) => n.title + ": " + n.text).join("\n");
}
export function readFile(record: RecordNode): Promise<void> {
  const from = copyOf(record), index = readableFile(from);
  if (index < 0 || read.has(from.id)) return Promise.resolve();
  let job = reading.get(from.id);
  if (!job) reading.set(from.id, job = open(from, index).then((text) => { read.set(from.id, text); reading.delete(from.id); version++; for (const listener of heard) listener(); }));
  return job;
}
async function open(record: RecordNode, index: number) {
  try {
    const res = await fetch(attachmentUrl(record.id, index));
    if (!res.ok) return "";
    const text = await res.text();
    return (record.attachments![index]!.contentType.startsWith("text/html") ? wordsOf(text) : text).trim();
  } catch { return ""; /* The link to the original stays available. */ }
}
function wordsOf(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, title").forEach((el) => el.remove());
  const words = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) { const at = words.currentNode as Text; at.data = at.data.replace(/\s+/g, " "); }
  doc.querySelectorAll("td, th").forEach((el) => el.after(" "));
  doc.querySelectorAll("br, p, div, li, tr, h1, h2, h3, h4, h5, h6").forEach((el) => el.after("\n"));
  return doc.documentElement.textContent || "";
}
// The words behind several records. Their files are opened when the piece that shows them is, and it is drawn again as each one is read.
export function useWrittenText(records: RecordNode[]): (record: RecordNode) => string | undefined {
  useSyncExternalStore((listener) => { heard.add(listener); return () => { heard.delete(listener); }; }, () => version);
  const ids = records.map((n) => n.id).join("\n");
  useEffect(() => { for (const record of records) if (writtenText(record) === undefined) void readFile(record); }, [ids]); // eslint-disable-line
  return writtenText;
}
// The report for a scan, and the scans for a report.
export const scansFor = (id: string) => db().edges.filter((e) => e.label === "images for" && e.to === id).map((e) => nodeOf(e.from)).filter((n): n is RecordNode => !!n);
export const viewerUrl = (uid: string) => location.protocol + "//" + location.hostname + ":" + db().viewer.port + "/viewer?url=" + encodeURIComponent("/scans/" + encodeURIComponent(uid) + ".json");
