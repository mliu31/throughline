import { titleCase } from "../../../../shared/words.js";
import type { EventKind, EventProblem, Events, HealthEvent } from "../../lib/types.ts";
import { type Box, hub, rowsFor, small, type Tie } from "./arrange.ts";
import { orbit } from "./orbit.ts";
import { charted } from "./records.ts";
import { eventName, isGuess, wrapWords } from "./words.ts";

// Several problems together: the problems, and what might explain one or is shared by two. `found` is one the records name and the patient
// has not taken as theirs. `lines` is its name and what is under it, as they are drawn.
export interface WebNode extends Box { kind: EventKind | "problem"; full: string; sub: string; found?: boolean; guess?: boolean; lines: { name: string[]; sub: string[] } }
export interface WebPlan { nodes: WebNode[]; ties: Tie[]; before: [string, string][]; dots: Map<string, HealthEvent[]>; events: HealthEvent[] }
type Built = Pick<Events, "events" | "charts" | "problems">;

const size = (name: string, sub: string, r: number, aside: number, up: number, most: number) => {
  const lines = { name: wrapWords(name, most, most < 17 ? 6 : 4), sub: sub ? wrapWords(sub, most + 2) : [] }, text = Math.max(...lines.name.map((line) => line.length * 7.6));
  return { lines, text, wide: Math.max(aside * 2, text), up, down: Math.max(r + 8, r + 12 + (lines.name.length + lines.sub.length) * 16) };
};
// When something found in the records was named there, which is not when it began.
const years = (events: HealthEvent[]) => { const all = events.flatMap((e) => e.start ? [e.start.slice(0, 4)] : []).sort(); return [...new Set([all[0], all.at(-1)])].filter(Boolean).join(" to "); };
// Which events stand on the map by themselves, each with the problems it belongs to. An explanation does when one of the patient's own
// problems has it, or when it ties problems together. So does a scan, an injury or something tried that two share. A visit about several
// problems is only one long day at the doctor, and a map of those is a tangle. It stays a dot over each of them.
export function standing(problems: EventProblem[], on: Map<string, HealthEvent[]>, most: number): [HealthEvent, string[]][] {
  const holders = new Map<HealthEvent, string[]>(), mine = new Set(problems.filter((p) => !p.found).map((p) => p.id));
  for (const { id } of problems) for (const e of on.get(id)!) holders.set(e, [...holders.get(e) || [], id]);
  const all = [...holders].filter(([e, held]) => held.length > 1 ? e.kind !== "visit" : e.kind === "explanation" && mine.has(held[0]!));
  // The newest few of what only one problem has. Any more are dots too.
  const newest = new Set(problems.flatMap(({ id }) => all.filter(([, held]) => held.length === 1 && held[0] === id).map(([e]) => e).sort((a, b) => a.start < b.start ? 1 : -1).slice(0, most)));
  return all.filter(([e, held]) => held.length > 1 || newest.has(e));
}
// The order problems read in: as they come, with the ones that share something side by side.
function inOrder(ids: string[], shared: string[][]): string[][] {
  const left = new Set(ids), groups: string[][] = [];
  for (const id of ids) {
    if (!left.delete(id)) continue;
    const group = [id];
    for (const at of group) for (const held of shared) if (held.includes(at)) for (const other of held) if (left.delete(other)) group.push(other);
    groups.push(group);
  }
  return groups;
}
// The patient's own problems lead, in their order. Then those found in the records, the ones with the most on their chart first.
export function webOf(built: Built, selected: string[], W = 1000): WebPlan {
  const tight = W < 620, some = built.problems.filter((p) => !selected.length || selected.includes(p.id)), on = new Map(some.map((p) => [p.id, charted(built, p.id)])), byId = new Map(built.events.map((e) => [e.id, e]));
  const shown = [...some.filter((p) => !p.found), ...some.filter((p) => p.found).sort((a, b) => Number(isGuess(a)) - Number(isGuess(b)) || on.get(b.id)!.length - on.get(a.id)!.length || (a.title < b.title ? -1 : 1))];
  // With many on a phone, names take narrower lines, so more problems fit beside each other.
  const letters = tight && shown.length > 6 ? 13 : 17;
  const between = standing(shown, on, tight ? 2 : 6).map(([e, held]) => [e.id, held] as const), ties = between.flatMap(([id, held]) => held.map((p): Tie => [p, id])), tying = new Set(between.map(([id]) => id));
  const dots = new Map(shown.map((p) => [p.id, on.get(p.id)!.filter((e) => !tying.has(e.id))]));

  const groups = [0, 1, 2].flatMap((kind) => inOrder(shown.filter((p) => Number(!!p.found) + Number(isGuess(p)) === kind).map((p) => p.id), between.map(([, held]) => held))), order = groups.flat(), place = new Map(order.map((id, i) => [id, i]));
  const before: [string, string][] = order.slice(1).map((id, i) => [order[i]!, id]);
  for (const [id, held] of between) if (held.length > 1) {
    const across = [...held].sort((a, b) => place.get(a)! - place.get(b)!);
    before.push([across[0]!, id], [id, across.at(-1)!]);
  }
  // What only one problem has goes to its two sides, oldest first, leaving the side toward the next problem it shares something with.
  for (const group of groups) group.forEach((p, i) => {
    const own = between.filter(([, held]) => held.length === 1 && held[0] === p).map(([id]) => byId.get(id)!).sort((a, b) => (a.start || "9") < (b.start || "9") ? -1 : 1), left = i < group.length - 1 ? Math.ceil(own.length / 2) : Math.floor(own.length / 2);
    own.forEach((e, k) => before.push(k < left ? [e.id, p] : [p, e.id]));
  });

  const problems = order.map((id): WebNode => {
    const p = shown.find((one) => one.id === id)!, first = on.get(id)!.find((e) => e.start), name = titleCase(p.title), sub = p.resolvedOn ? "Resolved" : p.found ? years(on.get(id)!) : first ? "Since " + first.start.slice(0, 4) : "";
    const own = dots.get(id)!, around = [...orbit(own), ...(ties.some((t) => t[0] === id) ? orbit(own, [-Math.PI / 2]) : [])];
    const aside = Math.max(hub + 6, ...around.map(([, x]) => 10 + Math.abs(x))), up = Math.max(hub + 6, ...around.map(([, , y]) => 10 - y));
    return { id, kind: "problem", main: true, full: name, sub, ...(p.found ? { found: true } : {}), ...(isGuess(p) ? { guess: true } : {}), ...size(name, sub, hub, aside, up, letters) };
  });
  const others = between.map(([id]): WebNode => { const e = byId.get(id)!, name = eventName(e), sub = e.shown.replace(/ to .*/, ""); return { id, kind: e.kind, main: false, full: name, sub, ...size(name, sub, small, 17, 24, letters) }; });
  return { nodes: [...problems, ...others], ties, before, dots, events: [...new Set([...on.values()].flat())] };
}
// Two rows of problems on a screen that is not wide need more height, so the lines have a way between the names.
export const tallFor = (nodes: Box[], W: number) => Math.max(W < 620 ? 400 : rowsFor(nodes, W) > 1 && W < 900 ? (W < 720 ? 660 : 580) : 480, Math.ceil(nodes.reduce((sum, n) => sum + (n.wide + 26) * (n.up + n.down + 26), 0) * 1.7 / W));
