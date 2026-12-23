import type { Sent as Body } from "../../lib/api.ts";
// Which problems each entry is about. The picture and the Problem filter go by each problem's own chart, the same one the map draws, and by
// what is suggested for it, as the tag line does.
import type { Events, State } from "../../lib/types.ts";
import { charted } from "../map/records.ts";
import { isGuess } from "../map/words.ts";
import type { Entry } from "./entries.ts";

export interface Named { id: string; title: string }
// The map's three looks: the patient's own, one their records name, and one no hospital named, only Jeff.
export type Look = "mine" | "found" | "guess";
export const looksInOrder: Look[] = ["mine", "found", "guess"];
// `records` have to do with this problem and are on no chart.
export interface Problem extends Named { look: Look; records: Set<string> }
export interface Guess extends Named { look: Look }
// What is on an entry's tag line: the tags, then the suggestions still to answer.
export interface Tags { tags: Named[]; guesses: Guess[] }
// `on` is every problem an entry is listed under. `maybe` is the ones among them that still wait for the patient's answer.
export interface About { problems: Problem[]; on: Map<string, Set<string>>; maybe: Map<string, Set<string>>; of: Map<string, Tags> }
export const untagged: Tags = { tags: [], guesses: [] };

const plain = (text: string) => text.trim().toLowerCase();
// What each problem was called, kept only while the app is open, so a filter by one the patient takes as theirs still holds when its id changes.
const called = new Map<string, string>();

// The problems the patient tied to each saved visit and each note, read as schema.mjs reads them. A note with no date is no event, so its
// tag is found only here.
export function tagsByNode({ nodes, edges }: Pick<State, "nodes" | "edges">): Map<string, Named[]> {
  const problems = new Map(nodes.filter((n) => n.kind === "problem").map((n) => [n.id, n])), tags = new Map<string, Named[]>();
  for (const { from, to, label } of edges) {
    const problem = label === "images for" ? undefined : problems.get(from) || problems.get(to), node = problem?.id === from ? to : from, had = tags.get(node) || [];
    if (problem && !had.some(({ id }) => id === problem.id)) tags.set(node, [...had, { id: problem.id, title: problem.title }]);
  }
  return tags;
}
export function aboutEntries(db: Pick<State, "nodes" | "edges">, entries: Entry[], built: Events | null): About {
  const nodesOf = new Map((built?.records || []).map((r) => [r.id, r.nodes])), recordNodes = (ids: string[]) => new Set(ids.flatMap((id) => nodesOf.get(id) || []));
  const problems = (built?.problems || []).map((p): Problem => ({ id: p.id, title: p.title, look: isGuess(p) ? "guess" : p.found ? "found" : "mine", records: recordNodes(p.found ? p.records || [] : (built!.charts[p.id]?.left || []).map((l) => l.record)) }))
    .sort((a, b) => looksInOrder.indexOf(a.look) - looksInOrder.indexOf(b.look) || a.title.localeCompare(b.title));
  const charts = new Map<string, Problem[]>(), waits = new Map<string, Problem[]>(), add = (to: Map<string, Problem[]>, id: string, p: Problem) => to.set(id, [...to.get(id) || [], p]);
  for (const p of problems) {
    called.set(p.id, plain(p.title));
    for (const e of charted(built!, p.id)) add(charts, e.id, p);
    if (p.look === "mine") for (const id of built!.charts[p.id]?.suggested || []) add(waits, id, p);
  }
  const edges = tagsByNode(db), on = new Map<string, Set<string>>(), maybe = new Map<string, Set<string>>(), of = new Map<string, Tags>(), name = ({ id, title }: Named): Named => ({ id, title });
  for (const { id, event, kind, visits, records } of entries) {
    if (!event) {
      const tags = [...new Map([...visits.map(({ visit }) => visit.id), ...kind === "note" ? records.map((n) => n.id) : []].flatMap((node) => edges.get(node) || []).map((tag) => [tag.id, tag])).values()];
      on.set(id, new Set(tags.map((tag) => tag.id)));
      of.set(id, { tags, guesses: [] });
      continue;
    }
    const here = charts.get(event.id) || [], asked = waits.get(event.id) || [];
    on.set(id, new Set([...here, ...asked].map((p) => p.id)));
    if (asked.length) maybe.set(id, new Set(asked.map((p) => p.id)));
    of.set(id, { tags: here.filter((p) => p.look === "mine").map(name), guesses: [...asked, ...here.filter((p) => p.look !== "mine")].map((p) => ({ ...name(p), look: p.look })) });
  }
  return { problems, on, maybe, of };
}
// A problem the records named that the patient has since taken as theirs is the same filter under its new id.
export const sameProblem = (problem: string, problems: Problem[]) => problems.some(({ id }) => id === problem) ? problem : problems.find(({ title }) => plain(title) === called.get(problem))?.id ?? problem;

// An answer shows at once, before the records come back with it.
export interface Answer { on?: string; off?: string; guess?: string }
export function tagsShown(tags: Named[], guesses: Guess[], answers: Answer[]): Tags {
  const same = (a: string, b = "") => plain(a) === plain(b);
  const added = answers.flatMap(({ on }) => on && !tags.some(({ title }) => same(title, on)) ? [{ id: "new " + on, title: on }] : []);
  return { tags: [...tags.filter(({ id }) => !answers.some(({ off }) => off === id)), ...added], guesses: guesses.filter(({ title }) => !answers.some(({ on, guess }) => same(title, guess) || same(title, on))) };
}

// What to send for one answer. A tag goes on every visit an entry stands for. One with no saved visit, such as an injury or a visit known
// only from a paper, keeps the answer with what its record says, as the map does.
type Asked = "visit-tag" | "suggestion" | "answer";
export type Sent = { [P in Asked]: [path: P, body: Body<P>] }[Asked];
export type Reply = { suggested: string; yes: boolean } | { title: string; problem?: string; on: boolean };
export function answersFor({ event, visits }: Pick<Entry, "event" | "visits">, reply: Reply, problem: string, links: Events["links"]): Sent[] {
  const yes = "suggested" in reply ? reply.yes : reply.on, evidence = event?.evidence[0]?.id, link = links.find((l) => l.event === event?.id && l.problem === problem);
  const said: Sent[] = evidence && problem ? [["answer", { kind: "about", evidence, problem, value: yes ? "yes" : "no" }]] : [];
  if (!visits.length) return said;
  const each = visits.map(({ visit }): Sent => "suggested" in reply ? ["suggestion", { visitId: visit.id, title: reply.suggested, yes }] : ["visit-tag", { visitId: visit.id, ...(reply.problem ? { problem: reply.problem } : { title: reply.title }), on: reply.on }]);
  // Other records can still tie it to the problem, and an answer on the map speaks louder than a tag. So a no is said there too, and a yes
  // takes back an earlier no.
  return !yes || link?.status === "refused" ? [...each, ...said] : each;
}
