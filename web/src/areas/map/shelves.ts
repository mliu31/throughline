// Where everything goes when there are many problems: in rows, in the order they read, as even as the rows can be. Each problem keeps what
// might explain it close around it, and what several share sits in their row, between two or over more. It is worked out once, with no tries, so it is fast for any number.
import { type Box, settle, type Spot, type Tie } from "./arrange.ts";
import { tallFor } from "./webPlan.ts";

type Place = { n: Box; x: number; y: number };
interface Block { own: Place[]; left: number; right: number; up: number; down: number }
const block = (own: Place[]): Block => ({ own, left: Math.max(...own.map(({ n, x }) => n.wide / 2 - x)), right: Math.max(...own.map(({ n, x }) => x + n.wide / 2)), up: Math.max(...own.map(({ n, y }) => n.up - y)), down: Math.max(...own.map(({ n, y }) => y + n.down)) });

// One after another down a side: the first level with the problem, or above it when a line has to leave there, then the others in turn above and below.
function downSide(list: Box[], level: boolean): number[] {
  let top = level ? -list[0]!.up : 4, end = level ? list[0]!.down : -4;
  return list.map((n, i) => {
    if (level && !i) return 0;
    if (i % 2 === (level ? 1 : 0)) { const y = top - 12 - n.down; top = y - n.up; return y; }
    const y = end + 12 + n.up; end = y + n.down; return y;
  });
}
// A problem with what only it has, to its two sides, or under it where there is no room beside it.
function around(main: Box, list: Box[], tied: boolean, room: number): Block {
  const half = main.wide / 2, sides = [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2)];
  const beside = block([{ n: main, x: 0, y: 0 }, ...sides.flatMap((side, k) => { const ys = downSide(side, !tied && side.length % 2 > 0); return side.map((n, i) => ({ n, x: (k ? 1 : -1) * (half + 28 + n.wide / 2), y: ys[i]! })); })]);
  if (!list.length || beside.left + beside.right <= room) return beside;
  const own: Place[] = [{ n: main, x: 0, y: 0 }];
  let y = main.down + 18;
  for (let i = 0; i < list.length; i += 2) {
    const pair = list.slice(i, i + 2), up = Math.max(...pair.map((n) => n.up)), wide = pair.reduce((sum, n) => sum + n.wide, 0) + (pair.length - 1) * 20;
    let x = -wide / 2;
    for (const n of pair) { own.push({ n, x: x + n.wide / 2, y: y + up }); x += n.wide + 20; }
    y += up + Math.max(...pair.map((n) => n.down)) + 14;
  }
  return block(own);
}
// Problems that share something, in the order they read, with what two neighbors share between them.
interface Knot { items: Block[]; over: string[] }
const widthOf = (items: Block[], gap: number) => items.reduce((sum, b) => sum + b.left + b.right, 0) + (items.length - 1) * gap;
// Into as few rows as they fit in, with the space left over shared out evenly among the rows. A knot stays in one row.
function inRows(knots: Knot[], room: number, gap: number): Knot[][] {
  const cost: [rows: number, waste: number, start: number][] = [[0, 0, 0]];
  for (let end = 1; end <= knots.length; end++) {
    let best: [number, number, number] = [Infinity, 0, 0], used = -gap;
    for (let start = end - 1; start >= 0; start--) {
      used += gap + widthOf(knots[start]!.items, gap);
      if (used > room && start < end - 1) break;
      const [rows, waste] = cost[start]!, now: typeof best = [rows + 1, waste + Math.max(0, room - used) ** 2, start];
      if (now[0] < best[0] || now[0] === best[0] && now[1] < best[1]) best = now;
    }
    cost.push(best);
  }
  const rows: Knot[][] = [];
  for (let end = knots.length; end > 0; end = cost[end]![2]) rows.unshift(knots.slice(cost[end]![2], end));
  return rows;
}
export function shelves(nodes: Box[], ties: Tie[], W: number): { height: number; at: Map<string, Spot> } {
  const by = new Map(nodes.map((n) => [n.id, n])), holders = new Map<string, string[]>(), tight = W < 620, edge = tight ? 8 : 22, gap = tight ? 12 : 24, room = W - 2 * edge;
  for (const [p, other] of ties) holders.set(other, [...holders.get(other) || [], p]);
  const shared = [...holders].filter(([, held]) => held.length > 1), mains = nodes.filter((n) => n.main).map((n) => n.id), place = new Map(mains.map((id, i) => [id, i]));
  // Everything from the first problem something is tied to until the last is one knot. They come side by side already.
  const last = mains.map((id, i) => Math.max(i, ...shared.filter(([, held]) => held.includes(id)).flatMap(([, held]) => held.map((p) => place.get(p)!)))), knots: Knot[] = [], groups: string[][] = [];
  for (let i = 0, end = -1; i < mains.length; i++) { if (i > end) groups.push([]); end = Math.max(end, last[i]!); groups.at(-1)!.push(mains[i]!); }
  const starOf = (id: string, beside: boolean) => around(by.get(id)!, [...holders].filter(([, held]) => held.length === 1 && held[0] === id).map(([other]) => by.get(other)!), beside, room);
  for (const group of groups) {
    const all = shared.filter(([, held]) => group.includes(held[0]!)), slots = new Map<string, string>();
    for (const [id, held] of all) { const first = held.reduce((a, b) => place.get(a)! < place.get(b)! ? a : b); if (held.length === 2 && Math.abs(place.get(held[0]!)! - place.get(held[1]!)!) === 1 && !slots.has(first)) slots.set(first, id); }
    const between = new Set(slots.values()), apart = [...new Set(slots.keys())].flatMap((id) => [id, mains[place.get(id)! + 1]!]);
    const line = group.flatMap((id) => [starOf(id, apart.includes(id)), ...slots.has(id) ? [block([{ n: by.get(slots.get(id)!)!, x: 0, y: 0 }])] : []]);
    if (widthOf(line, gap) <= room) { knots.push({ items: line, over: all.filter(([id]) => !between.has(id)).map(([id]) => id) }); continue; }
    // Where they do not fit beside each other with what they share between them, it goes over them. When they need several rows, it is over the first.
    const stars = group.map((id) => starOf(id, false)), whole = widthOf(stars, gap) <= room, over = all.map(([id]) => id);
    if (whole) knots.push({ items: stars, over });
    else stars.forEach((star, i) => knots.push({ items: [star], over: over.filter((id) => holders.get(id)!.some((p) => p === group[i]) && !holders.get(id)!.some((p) => place.get(p)! < place.get(group[i]!)!)) }));
  }
  const at = new Map<string, Spot>();
  let top = 18;
  for (const row of inRows(knots, room, gap)) {
    const items = row.flatMap((knot) => knot.items), used = widthOf(items, 0), space = Math.min(tight ? 40 : 110, (W - used) / (items.length + 1)), up = Math.max(...items.map((b) => b.up)), xs = new Map<string, number>();
    let x = (W - used - space * (items.length - 1)) / 2;
    for (const b of items) { for (const { n, x: dx } of b.own) xs.set(n.id, Math.round(x + b.left + dx)); x += b.left + b.right + space; }
    // What goes over the row is above the middle of its problems there, with its name on top, so its lines come down to them freely.
    const over = row.flatMap((knot) => knot.over).map((id) => { const own = holders.get(id)!.flatMap((p) => xs.get(p) ?? []); return { n: by.get(id)!, x: own.reduce((a, b) => a + b, 0) / own.length }; }).sort((a, b) => a.x - b.x), levels: (typeof over)[] = [];
    for (const one of over) {
      const half = one.n.wide / 2;
      one.x = Math.max(edge + half, Math.min(W - edge - half, one.x));
      const fits = levels.find((level) => { const before = level.at(-1)!, from = before.x + before.n.wide / 2 + gap + half; return Math.max(from, one.x) <= W - edge - half; });
      if (fits) { const before = fits.at(-1)!; one.x = Math.max(one.x, before.x + before.n.wide / 2 + gap + half); fits.push(one); } else levels.push([one]);
    }
    for (const level of levels) {
      const tall = Math.max(...level.map(({ n }) => n.down));
      for (const { n, x } of level) at.set(n.id, { x: Math.round(x), y: Math.round(top + tall), flip: true });
      top += tall + Math.max(...level.map(({ n }) => n.up)) + (tight ? 10 : 16);
    }
    for (const b of items) for (const { n, y } of b.own) at.set(n.id, { x: xs.get(n.id)!, y: Math.round(top + up + y), flip: false });
    top += up + Math.max(...items.map((b) => b.down)) + (tight ? 16 : 26);
  }
  return { height: Math.round(top), at };
}
// A few problems that share something are placed freely, by trying, so what ties them can sit between them. Any others go in rows.
export const layout = (nodes: Box[], ties: Tie[], W: number, before: [string, string][]) =>
  nodes.length > 10 || nodes.filter((n) => n.main).length > 6 || new Set(ties.map(([, other]) => other)).size === ties.length ? shelves(nodes, ties, W) : settle(nodes, ties, W, tallFor(nodes, W), before);
