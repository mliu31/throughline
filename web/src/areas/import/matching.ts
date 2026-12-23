import type { RecordNode, State } from "../../lib/types.ts";

// Telling whether two names mean the same place, person or visit. Nothing here guesses: when unsure, it says no.
export interface Place { name: string; detail?: string }
// Every place the patient has records from, and every place they named on a visit of their own. One spelling each.
export function placesOf(db: Pick<State, "nodes" | "sources">): Place[] {
  const places = new Map<string, Place>();
  for (const [id, source] of Object.entries(db.sources)) {
    const name = source.name?.trim(), count = db.nodes.filter((n) => n.source === id).length;
    if (name) places.set(name.toLowerCase(), { name, detail: source.manual ? count + (count === 1 ? " record" : " records") : "Connected" });
  }
  for (const n of db.nodes) {
    const name = n.kind === "visit" && n.source === "journal" ? n.title?.trim() : "";
    if (name && !places.has(name.toLowerCase())) places.set(name.toLowerCase(), { name, detail: "Your visits" });
  }
  return [...places.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export const words = (text: string) => text.toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const small = new Set(["of", "the", "and", "at", "for", "in", "a"]);
// The place the page means, among the ones the patient already has: the same name, the name inside a longer one
// ("UW Health 1 Main St Orthopedics"), or an acronym ("MHMC" for "Mercy-Hillcrest Medical Center"). Nothing when unsure.
export function matchPlace(text: string, places: Place[]): string {
  const said = words(text), initials = (list: string[]) => list.filter((w) => !small.has(w)).map((w) => w[0]).join("");
  let best = "", score = 0;
  for (const { name } of places) {
    const own = words(name), acronym = own.length === 1 && name === name.toUpperCase() && /^[a-z]{2,6}$/.test(own[0]!);
    const s = !own.length || !said.length ? 0
      : own.join(" ") === said.join(" ") ? 100
      : (" " + said.join(" ") + " ").includes(" " + own.join(" ") + " ") ? 50 + own.length
      : acronym && initials(said).includes(own[0]!) ? 20
      : said.length === 1 && text === text.toUpperCase() && initials(own) === said[0] ? 20 : 0;
    if (s > score) [best, score] = [name, s];
  }
  return best;
}
// What typing in a picker finds, beyond the same letters in a row: "womens" finds "Women's health".
export const sameLetters = (typed: string, name: string) => words(name).join(" ").includes(words(typed).join(" "));
// Two place names mean the same place when either is inside the other, or one is the other's acronym.
export const samePlace = (a?: string, b?: string) => !!(a && b && (matchPlace(a, [{ name: b }]) || matchPlace(b, [{ name: a }])));

// A person's name without credentials, punctuation or order: "Vale, Robin PA-C" and "Robin Vale, PA" are the same.
// A role alone, like "Physician", is not a name.
const credentials = new Set(["md", "do", "pa", "pac", "c", "np", "aprn", "rn", "dpt", "pt", "ot", "dc", "dds", "dmd", "od", "phd", "fnp", "bc", "msn", "mph", "cnm", "crna", "lcsw", "dr", "mr", "ms", "mrs", "jr", "sr", "ii", "iii"]);
export const personOf = (name = "") => words(name).filter((w) => !credentials.has(w) && w.length > 1);
export function samePerson(a?: string, b?: string) {
  const [one, two] = [personOf(a), personOf(b)].sort((x, y) => x.length - y.length) as [string[], string[]];
  return one.length >= 2 && one.every((w) => two.includes(w));
}

const dayApart = (a: string | undefined, b: string) => Math.abs(Date.parse(a ?? "") - Date.parse(b)) / 86400000;
export interface Same { visit: RecordNode; why: ("place" | "clinician")[] }
// Visits already saved that may be this one: the same day, and the same place or the same clinician.
// A portal can store an evening visit as the next day, so its visits count a day either side.
export function sameVisits(db: Pick<State, "nodes" | "sources">, { date, place, clinician }: { date: string; place: string; clinician: string }): Same[] {
  if (!date) return [];
  return db.nodes.filter((v) => v.kind === "visit" && dayApart(v.date, date) <= (v.source === "journal" ? 0 : 1)).flatMap((visit) => {
    const places = [visit.title, visit.department, visit.organization, db.sources[visit.source]?.name].filter(Boolean), why: Same["why"] = [];
    if (places.some((name) => samePlace(place, name))) why.push("place");
    if ((visit.clinicians || []).some((name) => samePerson(clinician, name))) why.push("clinician");
    return why.length ? [{ visit, why }] : [];
  });
}
