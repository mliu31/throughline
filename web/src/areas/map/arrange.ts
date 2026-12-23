// Where everything goes when several problems are shown. The same problems always land in the same places. No two overlap, and every
// line runs from circle to circle without crossing a name, another problem or another line. Many placements are tried, always the
// same ones, and the one that breaks the fewest of those rules is kept. What ties problems together can have its name above it.
export const hub = 26, small = 17;
export interface Box { id: string; main: boolean; wide: number; text?: number; up: number; down: number }
export interface Spot { x: number; y: number; flip: boolean }
export type Placed = Box & Spot;
export type Tie = [problem: string, other: string];
type Sides = [left: number, top: number, right: number, bottom: number];
type Point = { x: number; y: number };

export const nameBox = (p: Placed, pad = 0): Sides => {
  const r = p.main ? hub : small, half = (p.text || p.wide) / 2 + pad;
  return p.flip ? [p.x - half, p.y - p.down - pad, p.x + half, p.y - r - 4 + pad] : [p.x - half, p.y + r + 4 - pad, p.x + half, p.y + p.down + pad];
};
// The part of a line from p to q that is inside a box, from 0 (at p) to 1 (at q).
function inside(p: Point, q: Point, [l, t, r, b]: Sides): [number, number] | null {
  let from = 0, to = 1;
  for (const [start, by, low, high] of [[p.x, q.x - p.x, l, r], [p.y, q.y - p.y, t, b]] as const) {
    if (!by) { if (start < low || start > high) return null; continue; }
    const one = (low - start) / by, two = (high - start) / by;
    from = Math.max(from, Math.min(one, two)); to = Math.min(to, Math.max(one, two));
  }
  return from <= to ? [from, to] : null;
}
const turns = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const ends = (all: Placed[], ties: Tie[]) => { const by = new Map(all.map((p) => [p.id, p])); return ties.map(([a, b]) => [by.get(a)!, by.get(b)!] as const); };
type Ends = ReturnType<typeof ends>;
// Whether the line from p to q touches a box. Asked hundreds of thousands of times, so it makes nothing new.
function touches(px: number, py: number, qx: number, qy: number, l: number, t: number, r: number, b: number) {
  if (Math.max(px, qx) < l || Math.min(px, qx) > r || Math.max(py, qy) < t || Math.min(py, qy) > b) return false;
  const dx = qx - px, dy = qy - py, side = (x: number, y: number) => dx * (y - py) - dy * (x - px), one = side(l, t), two = side(r, t), three = side(l, b), four = side(r, b);
  return !(one > 0 && two > 0 && three > 0 && four > 0 || one < 0 && two < 0 && three < 0 && four < 0);
}
const broken = (all: Placed[], drawn: Ends, pad: number) => {
  let names = 0, lines = 0;
  for (let i = 0; i < drawn.length; i++) {
    const p = drawn[i]![0], q = drawn[i]![1];
    for (let k = 0; k < all.length; k++) {
      const n = all[k]!, r = n.main ? hub : small, half = (n.text || n.wide) / 2 + pad, near = r + 4 - pad;
      if (n.flip ? touches(p.x, p.y, q.x, q.y, n.x - half, n.y - n.down - pad, n.x + half, n.y - near) : touches(p.x, p.y, q.x, q.y, n.x - half, n.y + near, n.x + half, n.y + n.down + pad)) names++;
      else if (n !== p && n !== q && touches(p.x, p.y, q.x, q.y, n.x - n.wide / 2, n.y - (n.flip ? n.down : n.up), n.x + n.wide / 2, n.y + (n.flip ? n.up : n.down))) names++;
    }
    for (let k = i + 1; k < drawn.length; k++) { const s = drawn[k]![0], e = drawn[k]![1]; if (p !== s && p !== e && q !== s && q !== e && turns(p, q, s) !== turns(p, q, e) && turns(s, e, p) !== turns(s, e, q)) lines++; }
  }
  return { names, lines };
};
export const crossings = (all: Placed[], ties: Tie[]) => broken(all, ends(all, ties), 4);

// Problems read left to right in the same order at every width, at one level where there is room. Where there is not, every other one
// steps down a row, and on a phone each has its own.
const narrow = (W: number) => W < 620;
export function rowsFor(nodes: Box[], W: number): number {
  const count = nodes.filter((n) => n.main).length;
  return narrow(W) ? count : nodes.reduce((sum, n) => sum + n.wide + 30, 0) <= W * .9 || count < 2 ? 1 : 2;
}
interface Rules { before: Ends; level: Map<Placed, number>; weight: number; W: number; H: number }
function strain(all: Placed[], drawn: Ends, { before, level, weight, W, H }: Rules) {
  const { names, lines } = broken(all, drawn, 6), tight = narrow(W);
  let sum = names * 700 + lines * 300, l = W, r = 0, t = H, b = 0;
  for (let i = 0; i < all.length; i++) {
    const p = all[i]!, up = p.flip ? p.down : p.up, down = p.flip ? p.up : p.down;
    l = Math.min(l, p.x - p.wide / 2); r = Math.max(r, p.x + p.wide / 2); t = Math.min(t, p.y - up); b = Math.max(b, p.y + down);
    if (p.flip) sum += 6;
    sum += Math.max(0, 34 - Math.min(p.x - p.wide / 2, W - p.x - p.wide / 2, p.y - up, H - p.y - down)) * (tight ? .4 : 1.5);
    for (let k = i + 1; k < all.length; k++) {
      const q = all[k]!, dx = Math.abs(p.x - q.x), dy = q.y - p.y, overX = (p.wide + q.wide) / 2 + 16 - dx, overY = (dy >= 0 ? down + (q.flip ? q.down : q.up) : up + (q.flip ? q.up : q.down)) + 14 - Math.abs(dy);
      if (overX > 0 && overY > 0) sum += 300 + Math.min(overX, overY) * 12;
      sum += 5000 / Math.max(60, Math.sqrt(dx * dx + dy * dy));
    }
  }
  for (const [p, q] of drawn) {
    const dx = p.x - q.x, dy = p.y - q.y, far = Math.sqrt(dx * dx + dy * dy);
    sum += Math.abs(far - 165) * .35 + Math.max(0, 105 - far) * 8;
    if (q.y < p.y + 10) sum += 70;
  }
  // On a phone nothing fits beside a problem and its name, so what ties problems together only leans toward its place.
  for (const [p, q] of before) {
    const short = p.x + 14 - q.x, both = p.main && q.main;
    if (short > 0) sum += tight && !both ? 60 : (both ? 400 : 150) + short * 4;
    if (tight && both && p.y + 40 > q.y) sum += 300 + (p.y + 40 - q.y) * 2;
  }
  for (const [p, y] of level) sum += Math.abs(p.y - y) * weight;
  return sum + Math.abs((l + r) / 2 - W / 2) * .6 + Math.abs((t + b) / 2 - H / 2) * .4;
}
export const held = <P extends Placed>(p: P, W: number, H: number): P => {
  p.x = Math.max(p.wide / 2 + 6, Math.min(W - p.wide / 2 - 6, p.x));
  p.y = Math.max((p.flip ? p.down : p.up) + 8, Math.min(H - (p.flip ? p.up : p.down) - 8, p.y));
  return p;
};
const sides = (p: Placed): Sides => [p.x - p.wide / 2, p.y - (p.flip ? p.down : p.up), p.x + p.wide / 2, p.y + (p.flip ? p.up : p.down)];
const meet = (a: Sides, b: Sides) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
export const overlaps = (all: Placed[]) => all.reduce((sum, p, i) => sum + all.slice(i + 1).filter((q) => meet(sides(p), sides(q))).length, 0);

// `nodes` come in the order they read. `before` are the pairs where the first stays left of the second. Each round tries other
// placements, and every round after the first is done as soon as one breaks no rule.
export function arrange(nodes: Box[], ties: Tie[], [W, H]: [number, number], before: [string, string][] = [], round = 0): Map<string, Spot> {
  let best: Placed[] = [], least = Infinity, clean = false;
  const mains = nodes.filter((n) => n.main), deep = rowsFor(nodes, W), tallest = Math.max(0, ...mains.map((n) => n.up)), lowest = Math.max(0, ...mains.map((n) => n.down)), room = H - tallest - lowest - 40;
  // With two rows, the first problem starts on the top one or the lower one, whichever leaves the lines freer.
  const weight = deep < 2 ? 1.4 : narrow(W) ? .25 : .9, levelOf = (i: number, go: number) => deep < 2 ? H / 2 + (tallest - lowest) / 2 : tallest + 20 + room * ((i + (deep === 2 ? go - 1 : 0)) % deep) / (deep - 1);
  // How far left and right each problem can go with room for the ones before and after it.
  const low = mains.map((n) => n.wide / 2 + 6), high = mains.map((n) => W - n.wide / 2 - 6);
  mains.forEach((_, i) => { if (i) low[i] = Math.max(low[i]!, low[i - 1]! + 14); });
  mains.forEach((_, i) => { const k = mains.length - 1 - i; if (i) high[k] = Math.min(high[k]!, high[k + 1]! - 14); });
  const fits = low.every((l, i) => l <= high[i]!), spanOf = new Map(mains.map((n, i) => [n.id, [low[i]!, high[i]!] as const])), keep = (p: Placed) => {
    held(p, W, H);
    const span = fits && p.main && spanOf.get(p.id);
    if (span) p.x = Math.max(span[0], Math.min(span[1], p.x));
    return p;
  };
  // When the rows leave no clear way for the lines, the last tries hold to them less.
  for (let go = 1; go <= (round ? 9 : 18) && !(clean && (round || go > 11)); go++) {
    let seed = (go + round * 18) * 7919;
    const chance = () => { seed = seed + 0x6d2b79f5 | 0; let n = Math.imul(seed ^ seed >>> 15, 1 | seed); n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n; return ((n ^ n >>> 14) >>> 0) / 4294967296; };
    const level = new Map<Placed, number>();
    let k = 0;
    const all = nodes.map((n): Placed => {
      if (!n.main) return keep({ ...n, flip: false, x: chance() * W, y: chance() * H });
      const p = keep({ ...n, flip: false, x: W * (k + .5) / mains.length, y: levelOf(k, go) });
      level.set(p, levelOf(k++, go));
      return p;
    });
    const drawn = ends(all, ties), rules: Rules = { before: ends(all, before), level, weight: go > (round ? 6 : 12) ? weight * .3 : weight, W, H };
    let now = strain(all, drawn, rules);
    const tries = Math.min(12000, 1200 + nodes.length * 900);
    for (let i = 0; i < tries && all.length; i++) {
      const cool = 1 - i / tries, p = all[Math.floor(chance() * all.length)]!, q = all[Math.floor(chance() * all.length)]!, x = p.x, y = p.y, flip = p.flip, qx = q.x, qy = q.y, how = chance();
      if (how < .08 && !p.main) p.flip = !p.flip;
      else if (how < .14) { p.x = qx; p.y = qy; q.x = x; q.y = y; keep(q); }
      else {
        const step = how < .2 ? W / 2 : 8 + cool * 110, dx = (chance() - .5) * step * 2, dy = (chance() - .5) * step * 2;
        p.x += dx; p.y += dy;
        // Two at once, for places that only open up when both make room.
        if (how > .9 && p !== q) { q.x += dx; q.y += dy; keep(q); }
      }
      keep(p);
      const then = strain(all, drawn, rules);
      if (then <= now || chance() < Math.exp((now - then) / (cool * cool * 45 + .01))) now = then;
      else { q.x = qx; q.y = qy; p.x = x; p.y = y; p.flip = flip; }
    }
    // A line through a name is worse than anything else a placement can do.
    const { names, lines } = broken(all, drawn, 5), astray = rules.before.filter(([p, q]) => p.x >= q.x && !(narrow(W) && !(p.main && q.main))).length, bad = strain(all, drawn, { ...rules, weight }) + (names + lines) * 3000 + astray * 2000;
    if (bad < least) { least = bad; best = all; clean = !names && !lines && !astray && !(round && overlaps(all)); }
  }
  return new Map(best.map((p) => [p.id, { x: Math.round(p.x), y: Math.round(p.y), flip: p.flip }]));
}

// The places for a map this wide, and how tall it is. Where a straight line would still run through a name, or two things overlap,
// a few other placements are tried in a fixed order, with a little more height each time. What no placement can free, lineOf bends around.
export function settle(nodes: Box[], ties: Tie[], W: number, tall: number, before: [string, string][] = []): { height: number; at: Map<string, Spot> } {
  let best = { height: tall, at: new Map<string, Spot>() }, least = Infinity;
  for (let round = 0; round < (least < 100 ? 6 : 9); round++) {
    const height = Math.round(tall * (1 + Math.min(round, 4) * .08)), at = arrange(nodes, ties, [W, height], before, round), all = nodes.map((n): Placed => ({ ...n, ...at.get(n.id)! })), { names, lines } = crossings(all, ties);
    const over = overlaps(all), bad = (over + (names && throughNames(all, ties, [W, height]))) * 100 + names * 3 + lines;
    if (bad < least) { least = bad; best = { height, at }; }
    if (!names && !over) break;
  }
  return best;
}

// What can sit above or below its name does so on the side its own lines leave free, after something was pulled aside.
export function turned(all: Placed[], ties: Tie[], moved: string): Placed[] {
  const near = new Set([moved, ...ties.filter((t) => t.includes(moved)).flat()]), own = (p: Placed) => ties.filter((t) => t.includes(p.id));
  const hits = (p: Placed) => ends(all.map((q) => q.id === p.id ? p : q), own(p)).filter(([a, b]) => inside(a, b, nameBox(p, 4))).length;
  return all.map((p) => { if (p.main || !near.has(p.id)) return p; const other = { ...p, flip: !p.flip }; return hits(other) < hits(p) ? other : p; });
}
// A line starts and ends at the edge of a circle.
export const edge = (r: number, from: Point, to: Point): [number, number] => {
  const far = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return [Math.round(from.x + (to.x - from.x) / far * r), Math.round(from.y + (to.y - from.y) / far * r)];
};
const bent = (p: Point, c: Point, q: Point, t: number): Point => ({ x: (1 - t) ** 2 * p.x + 2 * t * (1 - t) * c.x + t * t * q.x, y: (1 - t) ** 2 * p.y + 2 * t * (1 - t) * c.y + t * t * q.y });
// With its own name in the way, a line leaves by the side of the circle and bends around it.
function around(p: Placed, q: Point): Point | null {
  const box = nameBox(p, 3), r = p.main ? hub : small, side = q.x < p.x ? -1 : 1, y = p.y + (p.flip ? -.3 : .3) * r;
  if (!inside(p, q, box)) return null;
  for (let off = 10; ; off += 12) {
    const c = { x: side < 0 ? box[0] - off : box[2] + off, y };
    if (off > 200 || Array.from({ length: 24 }, (_, i) => bent(p, c, q, i / 24)).every(({ x, y }) => x < box[0] || x > box[2] || y < box[1] || y > box[3])) return c;
  }
}
// A line as it is drawn: its start, the points it bends toward, and its end.
const drawnLine = (p: Placed, q: Placed, by: Point[]): Point[] => {
  const at = ([x, y]: [number, number]) => ({ x, y });
  return [at(edge(p.main ? hub : small, p, by[0] ?? q)), ...by.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })), at(edge(q.main ? hub : small, q, by.at(-1) ?? p))];
};
export function along(line: Point[], steps = 32): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    let left = line;
    while (left.length > 1) left = left.slice(1).map((b, k) => ({ x: left[k]!.x + (b.x - left[k]!.x) * i / steps, y: left[k]!.y + (b.y - left[k]!.y) * i / steps }));
    return left[0]!;
  });
}
const inAny = (boxes: Sides[], points: Point[]) => boxes.some(([l, t, r, b]) => points.some(({ x, y }) => x > l && x < r && y > t && y < b));
// Every way out of p and into q, for a line that has to go around something.
const leans = [50, 100, 170].flatMap((far) => Array.from({ length: 16 }, (_, i): Point => ({ x: Math.cos(i * Math.PI / 8) * far, y: Math.sin(i * Math.PI / 8) * far })));
// The shortest bend that stays inside the map and clear of the boxes.
function detour(p: Placed, q: Placed, boxes: Sides[], [W, H]: [number, number]): Point[] | null {
  let best: Point[] | null = null, least = Infinity;
  for (const a of leans) for (const b of leans) {
    const by = [{ x: p.x + a.x, y: p.y + a.y }, { x: q.x + b.x, y: q.y + b.y }], points = along(drawnLine(p, q, by), 16), far = points.reduce((sum, at, i) => i ? sum + Math.hypot(at.x - points[i - 1]!.x, at.y - points[i - 1]!.y) : 0, 0);
    if (far >= least || points.some(({ x, y }) => x < 4 || y < 4 || x > W - 4 || y > H - 4) || inAny(boxes, points) || inAny(boxes, along(drawnLine(p, q, by), 60))) continue;
    best = by; least = far;
  }
  return best;
}
// For a line with no such bend, because many things are between its ends: the shortest way through the space they leave, over a fine grid,
// pulled tight like a string.
const cell = 8, steps = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]] as const;
function threaded(p: Placed, q: Placed, boxes: Sides[], [W, H]: [number, number]): Point[] | null {
  const wide = Math.floor(W / cell), tall = Math.floor(H / cell), near = ({ x, y }: Point) => Math.min(tall - 1, Math.max(0, Math.round(y / cell))) * wide + Math.min(wide - 1, Math.max(0, Math.round(x / cell)));
  const point = (i: number): Point => ({ x: i % wide * cell, y: Math.floor(i / wide) * cell }), start = near(p), end = near(q);
  const shut = new Uint8Array(wide * tall);
  for (const [l, t, r, b] of boxes) for (let y = Math.max(0, Math.ceil(t / cell)); y <= Math.min(tall - 1, b / cell); y++) for (let x = Math.max(0, Math.ceil(l / cell)); x <= Math.min(wide - 1, r / cell); x++) shut[y * wide + x] = 1;
  const far = new Int32Array(wide * tall).fill(1e9), from = new Int32Array(wide * tall).fill(-1), waiting: number[][] = [[start]];
  far[start] = 0;
  for (let d = 0; d < waiting.length && far[end] === 1e9; d++) for (const i of waiting[d] ?? []) if (far[i] === d) for (const [dx, dy, cost] of steps) {
    const x = i % wide + dx, y = Math.floor(i / wide) + dy, k = y * wide + x;
    if (x < 1 || y < 1 || x >= wide || y >= tall || shut[k] || far[k]! <= d + cost) continue;
    far[k] = d + cost; from[k] = i; (waiting[d + cost] ??= []).push(k);
  }
  if (far[end] === 1e9) return null;
  const way: Point[] = [{ x: q.x, y: q.y }];
  for (let i = from[end]!; i !== start && i >= 0; i = from[i]!) way.unshift(point(i));
  way.unshift({ x: p.x, y: p.y });
  const free = (a: Point, b: Point) => !boxes.some(([l, t, r, b2]) => touches(a.x, a.y, b.x, b.y, l, t, r, b2)), tight = [way[0]!];
  for (let i = 0; i < way.length - 1;) { let k = way.length - 1; while (k > i + 1 && !free(way[i]!, way[k]!)) k--; tight.push(way[i = k]!); }
  return tight;
}
// Through those points, with each corner rounded a little.
function rounded(points: Point[]): string {
  return points.map((p, i) => {
    const before = points[i - 1], after = points[i + 1];
    if (!before) return `M${p.x} ${p.y}`;
    if (!after) return `L${p.x} ${p.y}`;
    const cut = (to: Point) => edge(Math.min(10, Math.hypot(to.x - p.x, to.y - p.y) / 2), p, to).join(" ");
    return `L${cut(before)}Q${p.x} ${p.y} ${cut(after)}`;
  }).join("");
}
export interface Way { line: Point[]; path: string; toward: number; points?: Point[] }
// The line between two circles, and which way it leaves the first one, so the dots there can make room. It is straight unless a name is in its way.
export function lineOf(p: Placed, q: Placed, all: Placed[] = [], room: [number, number] = [0, 0]): Way {
  let by = [around(p, q), around(q, p)].filter((c) => c !== null);
  const others = all.filter((n) => n.id !== p.id && n.id !== q.id), hit = others.some((n) => inside(p, q, nameBox(n, 4)) || inside(p, q, sides(n)));
  if (all.length && (by.length ? inAny([...all.map((n) => nameBox(n)), ...others.map(sides)], along(drawnLine(p, q, by), 60)) : hit)) {
    const names = all.map((n) => nameBox(n, 4)), circles = others.map((n): Sides => { const r = (n.main ? hub : small) + 4; return [n.x - r, n.y - r, n.x + r, n.y + r]; });
    let bend: Point[] | null = null, tight: Point[] | null = null;
    // Clear of every name, and of the dots over other problems too if there is a way.
    for (const boxes of [[...names, ...others.map(sides)], [...names, ...circles]]) if (!bend && !tight) { bend = detour(p, q, boxes, room); if (!bend) tight = threaded(p, q, boxes, room); }
    by = bend ?? by;
    if (tight) {
      const [first, last] = [tight[1]!, tight.at(-2)!], [ax, ay] = edge(p.main ? hub : small, p, first), [bx, by] = edge(q.main ? hub : small, q, last), points = [{ x: ax, y: ay }, ...tight.slice(1, -1), { x: bx, y: by }];
      return { line: points, points, path: rounded(points), toward: Math.atan2(first.y - p.y, first.x - p.x) };
    }
  }
  const line = drawnLine(p, q, by), [start, ...rest] = line.map(({ x, y }) => x + " " + y), aim = by[0] ?? q;
  return { line, path: "M" + start + ["", "L", "Q", "C"][rest.length] + rest.join(" "), toward: Math.atan2(aim.y - p.y, aim.x - p.x) };
}
// How many lines, as they are drawn, still run through a name.
export function throughNames(all: Placed[], ties: Tie[], room: [number, number]): number {
  return ends(all, ties).filter(([p, q]) => {
    const { line, points } = lineOf(p, q, all, room);
    return points ? points.slice(1).some((to, i) => all.some((n) => inside(points[i]!, to, nameBox(n)))) : inAny(all.map((n) => nameBox(n)), along(line, 60));
  }).length;
}
