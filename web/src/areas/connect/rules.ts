import { importGaps } from "../../../../shared/history.js";
import { countLabel, line } from "../../lib/text.ts";
import type { GatherItem, Source, State } from "../../lib/types.ts";

export type Run = NonNullable<State["gather"]>;
// Where a refresh is: the system being worked on, or else the next one.
export const current = ({ items }: Run): GatherItem | undefined => items.find(({ status }) => ["signing", "importing", "confirm"].includes(status)) || items.find(({ status }) => status === "waiting");
// What a refresh does next by itself. Something that would take the person away from an open popup waits until they close it.
export function nextMove(run: State["gather"], busy: boolean): "stop" | "hold" | "show" | "open" | "ask" {
  const at = run && (run.finished ? "finished" : current(run)?.status);
  if (at === "importing") return "ask";
  if (at !== "finished" && at !== "waiting") return "stop";
  return busy ? "hold" : at === "finished" ? "show" : "open";
}
// How long to wait before trying again, after this many failures in a row.
export const pauseAfter = (failures: number) => Math.min(15000, 2000 * 2 ** failures);
export interface Progress { words: string; done: number; of: number; filled: number; moving: boolean }
// The line across the top. Nothing once the refresh is over.
export function progress(run: State["gather"]): Progress | null {
  const at = run && !run.finished && current(run);
  if (!at) return null;
  const done = run.items.filter(({ status }) => ["done", "failed", "skipped"].includes(status)).length, of = run.items.length;
  const words = { waiting: "Opening " + at.name, signing: "Sign-in to " + at.name + " is not finished", importing: "Importing from " + at.name, confirm: "Waiting for you to check the patient name from " + at.name }[at.status as "waiting"];
  return { words: words + ". " + done + " of " + of + " done.", done, of, filled: Math.max(12, Math.round(100 * done / of)), moving: ["waiting", "importing"].includes(at.status) };
}

// What a finished import brought in, one fact on each line.
export function arrivedLines({ added = 0, records = 0 }: GatherItem): string[] {
  return [countLabel(added, "new record"), ...(records - added ? [countLabel(records - added, "record") + " refreshed"] : [])];
}
// What did not come, how much of it and why. Each opens its list on the Records page.
export function gapLines(db: State, item: GatherItem): { words: string; refused: boolean }[] {
  const source = db.sources[item.id];
  if (!item.incomplete || !source) return [];
  const { refused, missing, uncounted, why } = importGaps(db, item.id) as { refused: number; missing: number; uncounted: number; why: string };
  // A search that stopped partway gives no count of records, so it is counted as a search, with the reason it stopped.
  return [...(refused ? [{ words: countLabel(refused, "record") + " " + (source.vendor || item.name) + " doesn’t release to patients online", refused: true }] : []),
    ...(missing ? [{ words: countLabel(missing, "record") + " didn’t arrive", refused: false }] : []),
    ...(uncounted ? [{ words: (uncounted === 1 ? "1 search" : uncounted + " searches") + " didn’t finish. " + why, refused: false }] : [])];
}
export const statusWords = (item: GatherItem): string => ({ waiting: "Waiting", signing: "Sign-in not finished", importing: "Importing…", confirm: "Needs your check", skipped: "Skipped", failed: item.message || "", done: "" })[item.status];

const requested = (db: State, name: string) => db.recordRequests.some((r) => !r.done && r.hospital.toLowerCase() === name.toLowerCase());
// What the person can do after an import: ask for what a portal kept back, and try again where it failed.
export function nextSteps(db: State, items: GatherItem[]) {
  const scans = (item: GatherItem) => db.missingScans?.[item.id] || 0;
  return {
    ask: items.filter((item) => item.status !== "skipped" && !requested(db, item.name) && (scans(item) || item.incomplete || item.status !== "done")),
    again: items.filter((item) => item.status !== "done").map(({ id }) => id),
    scans: items.reduce((sum, item) => sum + scans(item), 0),
  };
}
export const scansWords = (count: number) => countLabel(count, "imaging report") + " arrived without " + (count === 1 ? "its images" : "their images") + ". ";

export interface Refreshable { id: string; name: string; portal: string; ready: boolean; check: boolean; again: boolean; about: string }
// The patient's own calendar day, as on the Records page. A refresh late in the evening is not tomorrow.
const day = (time: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(time));
// Only a health system with a portal can refresh. One added by hand has nothing to fetch.
export function refreshable(db: State): Refreshable[] {
  const run = db.gather, going = run && !run.finished ? run.items : [];
  const listed = Object.entries(db.sources).filter(([id, source]) => db.configured[id] || source.vendor), some = listed.some(([id]) => db.configured[id]);
  return listed.map(([id, source]) => {
    const check = going.some((item) => item.id === id && item.status === "confirm"), last = source.lastSync && (db.refreshedAt?.[id] || source.lastSync);
    return { id, name: source.name, portal: source.vendor || "", ready: !!db.configured[id], check, again: !!source.lastSync, about: check ? "Waiting for you to check the patient name" : some && !db.configured[id] ? "Not set up on this computer" : last ? "Last refreshed " + day(last) : "Not connected yet" };
  });
}
// The list by portal, Epic first. athenahealth is one account for every practice: the password is asked once, then each chart is chosen. So it has one button for all of them.
// Every Epic hospital has its own sign-in, so each has only its own button.
const first = ["Epic", "athenahealth"], oneSignIn = ["athenahealth"];
export function byPortal(systems: Refreshable[]) {
  const groups = new Map<string, Refreshable[]>(), rank = (portal: string) => (first.indexOf(portal) + 1 || first.length + 1);
  for (const system of systems) groups.set(system.portal, [...(groups.get(system.portal) || []), system]);
  return [...groups].sort(([a], [b]) => rank(a) - rank(b)).map(([name, rows]) => ({ name, systems: rows, together: oneSignIn.includes(name) ? rows.filter((system) => system.ready).map(({ id }) => id) : [] }));
}

export interface Match { id: string; name: string; place?: string; locations?: number; match?: string }
export const enough = (typed: string) => typed.trim().length > 1;
export const matchAbout = ({ match, place, locations = 0 }: Match) => line(match, place, locations > 1 && locations.toLocaleString("en-US") + " locations");
export function searchWords(typed: string, found: Match[]): string {
  if (!enough(typed)) return typed.trim() ? "Type at least two letters." : "";
  return found.length ? found.length.toLocaleString("en-US") + (found.length === 1 ? " match" : " matches") : "No matches. Try fewer words, or the name on your portal.";
}

// Why a health system cannot be signed in to here.
export function setUpWords(db: State, what: string): { title: string; kind: "athena" | "practice" | "vendor"; name: string; vendor: string; variable: string } {
  const source: Source | undefined = db.sources[what], name = source?.name || "This health system";
  if (what === "practiceOnly" || (db.sandbox && (source?.platform || db.workspace !== "test"))) return { title: "Test Systems Only", kind: "practice", name, vendor: "", variable: "" };
  if (what === "athenahealth") return { title: "Set Up athenahealth", kind: "athena", name, vendor: "athenahealth", variable: "ATHENA_CLIENT_ID" };
  return { title: "Set Up " + name, kind: "vendor", name, vendor: source?.vendor || "", variable: (source?.platform || what).toUpperCase() + "_CLIENT_ID" };
}
