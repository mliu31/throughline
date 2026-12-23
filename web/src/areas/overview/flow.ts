// Where the year's things went: each problem on the left, what it was made of on the right, and a band between them as thick as how many.
import type { EventKind } from "../../lib/types.ts";

// `from` is a problem's id, or "" for what is filed under no problem.
export interface Flow { from: string; kind: EventKind; n: number }
export interface Node<Id> { id: Id; n: number; top: number; high: number }
// A band leaves its problem between `a` and arrives at its kind between `b`, top then bottom.
export interface Band { from: string; kind: EventKind; n: number; a: [number, number]; b: [number, number] }
export interface Sankey { left: Node<string>[]; right: Node<EventKind>[]; bands: Band[]; high: number }

// Both sides keep the order they first come in, so the flows are given in the order to draw. One thing is `unit` high.
// A node has at least `least` of room, so its name fits beside it however few it holds. A problem whose name takes two lines (`tall`) has more.
export function sankeyOf(flows: Flow[], unit: number, tall: (problem: string) => boolean = () => false, least = 22, gap = 6): Sankey {
  const stack = <Id>(ids: Id[], count: (id: Id) => number, least: (id: Id) => number): Node<Id>[] => { let top = 0; return ids.map((id) => { const n = count(id), high = n * unit, room = Math.max(high, least(id)), node = { id, n, top: top + (room - high) / 2, high }; top += room + gap; return node; }); };
  const roomLeft = (id: string) => tall(id) ? 38 : least;
  const sum = (list: Flow[]) => list.reduce((all, one) => all + one.n, 0);
  const left = stack([...new Set(flows.map((one) => one.from))], (id) => sum(flows.filter((one) => one.from === id)), roomLeft);
  const right = stack([...new Set(flows.map((one) => one.kind))], (id) => sum(flows.filter((one) => one.kind === id)), () => least);
  // The shorter side sits in the middle of the taller one, so one problem of one kind is a level band whatever room its name takes.
  const foot = <Id>(nodes: Node<Id>[], room: (id: Id) => number) => Math.max(0, ...nodes.map((node) => node.top + node.high / 2 + Math.max(node.high, room(node.id)) / 2));
  const high = Math.ceil(Math.max(foot(left, roomLeft), foot(right, () => least)));
  const up = Math.floor((high - foot(left, roomLeft)) / 2), down = Math.floor((high - foot(right, () => least)) / 2);
  for (const node of left) node.top += up;
  for (const node of right) node.top += down;
  // Within a problem the bands are in the order of the kinds, and within a kind in the order of the problems, so no two cross more than they must.
  const used = new Map<string, number>(), take = (key: string, node: { top: number }, n: number): [number, number] => { const at = used.get(key) ?? node.top; used.set(key, at + n * unit); return [at, at + n * unit]; };
  const ends = new Map<Flow, [number, number]>();
  for (const node of right) for (const flow of flows.filter((one) => one.kind === node.id)) ends.set(flow, take("r" + node.id, node, flow.n));
  const bands = left.flatMap((node) => right.flatMap((to) => flows.filter((one) => one.from === node.id && one.kind === to.id).map((flow) => ({ ...flow, a: take("l" + node.id, node, flow.n), b: ends.get(flow)! }))));
  return { left, right, bands, high };
}
// A band's outline between two sides, leaving and arriving level.
export const bandPath = (band: Band, x1: number, x2: number) => { const mid = (x1 + x2) / 2; return `M${x1} ${band.a[0]}C${mid} ${band.a[0]} ${mid} ${band.b[0]} ${x2} ${band.b[0]}L${x2} ${band.b[1]}C${mid} ${band.b[1]} ${mid} ${band.a[1]} ${x1} ${band.a[1]}Z`; };
