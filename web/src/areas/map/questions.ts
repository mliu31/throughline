import { placeName } from "../../../../shared/words.js";
import type { Ask, Chart, Events, HealthEvent } from "../../lib/types.ts";
import { eventName, grouped, isMine, joined, placesOf, saidAbout } from "./words.ts";

// What the rules could not settle is asked once. Here is what each question says, and what each button saves.
export type Question = Ask & { also?: string[] } | { kind: "about"; suggest: string };
type Built = Pick<Events, "events" | "records">;
export interface Answer { kind: string; evidence: string; with?: string; problem?: string; value?: string | null; when?: string }
export const quoted = (list: string[]) => joined(list.map((place) => isMine(place) ? "your notes" : placeName(place) + "’s records"));
export const holding = (events: HealthEvent[], evidence: string) => events.find((e) => e.evidence.some((x) => x.id === evidence));

// Scans printed together with the same report were one exam, so their date is asked for once.
export function together(asks: Ask[], events: HealthEvent[]): Question[] {
  const groups = grouped(asks, (a): unknown => { const e = a.kind === "date" && holding(events, a.evidence), said = e && e.kind === "scan" && e.evidence.find((x) => x.said)?.said; return said && a.kind === "date" ? a.place + e.shown + said : a; });
  return [...groups.values()].map(([a, ...rest]) => rest.length ? { ...a!, also: rest.map((x) => x.evidence) } : a!);
}
export const questionsOf = ({ asks, suggested }: Pick<Chart, "asks" | "suggested">, events: HealthEvent[]): Question[] => [...together(asks, events), ...suggested.map((suggest): Question => ({ kind: "about", suggest }))];
export const keyOf = (q: Question) => q.kind === "about" ? "about " + q.suggest : q.kind + " " + q.evidence + (q.kind === "same" ? " " + q.with : "");

export const suggestion = (e: HealthEvent, records: Events["records"], problem: string) => {
  const evidence = e.evidence[0]?.id ?? "", answer = (value: string): Answer => ({ kind: "about", evidence, problem, value });
  return { name: eventName(e), when: [e.shown, placesOf(e)[0]].filter(Boolean).join(", "), words: e.kind === "injury" ? saidAbout(e, records)[0]?.[1] : undefined, yes: answer("yes"), no: answer("no") };
};
export function sameOrNot(q: Extract<Ask, { kind: "same" }>, { events, records }: Built) {
  const sides = [q.evidence, q.with].map((id) => holding(events, id)), one = sides[0], name = one?.title && one.kind !== "visit" ? one.title.toLowerCase() : "", thing = one?.kind === "injury" ? (name + " injury").trim() : name || one?.kind || "visit";
  return { thing, sides: sides.map((e, i) => ({ shown: q.shown[i]!, where: quoted(q.places[i]!), words: e && saidAbout(e, records)[0]?.[1] })) };
}
export function whenAsked(q: Extract<Ask, { kind: "date" }> & { also?: string[] }, events: HealthEvent[]) {
  const e = holding(events, q.evidence), who = q.place ? placeName(q.place) : "Your note", every = [q.evidence, ...q.also || []];
  const saved = (when: string): Answer[] => every.map((evidence) => ({ kind: "date", evidence, when }));
  if (e?.kind === "scan") return { scan: true, words: (every.length > 1 ? "When were the " : "When was the ") + joined(every.map((id) => holding(events, id)).filter((x): x is HealthEvent => !!x).map(eventName)) + "? " + who + (every.length > 1 ? "’s pages only say they were printed " : "’s page only says it was printed ") + e.shown + ".", latest: e.start, saved };
  const thing = (q.title ? q.title.toLowerCase() + " " : "") + "injury";
  return { scan: false, words: "When was the " + thing + " " + who + " wrote about?", like: q.like ? who + " wrote “" + q.wrote + "” for a " + thing + ". Is it the one in " + q.shown + "?" : "", latest: "", saved };
}
export const seasonsAndMonths = ["Spring", "Summer", "Fall", "Winter", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
