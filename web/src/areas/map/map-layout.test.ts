import assert from "node:assert/strict";
import { test } from "node:test";
import { along, arrange, crossings, edge, lineOf, nameBox, overlaps, settle, throughNames, type Box, type Placed, type Tie, turned } from "./arrange.ts";
import { orbit, rowOf } from "./orbit.ts";
import { tallFor, webOf } from "./webPlan.ts";
import { grouped } from "./words.ts";
import type { EventKind, Events, HealthEvent } from "../../lib/types.ts";

let count = 0;
const event = (kind: EventKind, start: string, title: string = kind, more: Partial<HealthEvent> = {}): HealthEvent =>
  ({ id: "e" + ++count, kind, title, start, end: start, precision: "day", shown: start, dated: "happened", people: [], places: [], evidence: [{ id: "v" + count, record: "r", rule: "", quote: "", said: "", wrote: "" }], records: ["r"], ...more });
const built = (problems: [string, HealthEvent[]][]): Events => ({ records: [], links: [], asks: [], left: [], events: [...new Set(problems.flatMap(([, own]) => own))], problems: problems.map(([title], i) => ({ id: "p" + i, title })),
  charts: Object.fromEntries(problems.map(([, own], i) => ["p" + i, { events: own.map((e) => e.id), suggested: [], asks: [], left: [] }])) });
const many = (n: number) => Array.from({ length: n }, (_, i) => event((["visit", "scan", "treatment"] as const)[i % 3]!, "20" + (10 + i % 14) + "-05-01"));
const laid = (from: Events, W: number) => { const plan = webOf(from, []), { height, at } = settle(plan.nodes, plan.ties, W, tallFor(plan.nodes, W), plan.before); return { plan, height, all: plan.nodes.map((n): Placed => ({ ...n, ...at.get(n.id)! })) }; };
const sides = (n: Placed) => [n.x - n.wide / 2, n.y - (n.flip ? n.down : n.up), n.x + n.wide / 2, n.y + (n.flip ? n.up : n.down)] as const;

// As many problems, dots and letters as the six in .claude/stand-ins/healthmap.js.
const joints = event("explanation", "2022-05-01", "Overworking Joints"), nerves = event("explanation", "2024-04-10", "Overworked Nervous System");
const six = built([["Left Arm and Low Neck", [...many(26), joints]], ["Headaches", [...many(13), nerves]], ["Dizzy Days", [...many(14), nerves]], ["Eye Strain", [...many(3), nerves]], ["Ankle Sprains", [...many(6), joints]],
  ["A Problem With a Very Long Name That Someone Wrote in Their Own Words", many(1)]]);
const inside = ({ plan, all, height }: ReturnType<typeof laid>, W: number) => { for (const n of all) { const [l, t, r, b] = sides(n); assert.ok(l >= 0 && t >= 0 && r <= W && b <= height, n.id + " is inside at " + W + " of " + plan.nodes.length); } };

test("the same problems always land in the same places", () => { assert.deepEqual(laid(six, 800).all, laid(six, 800).all); assert.deepEqual(laid(six, 520), laid(six, 520)); });
test("at every width no line runs through a name, nothing overlaps, and problems read in the same order", () => {
  for (let W = 300; W <= 1400; W += 10) {
    const map = laid(six, W), { plan, all } = map;
    assert.deepEqual([crossings(all, plan.ties), overlaps(all)], [{ names: 0, lines: 0 }, 0], "at " + W);
    assert.deepEqual(all.filter((n) => n.main).sort((a, b) => a.x - b.x).map((n) => n.id), ["p0", "p4", "p1", "p2", "p3", "p5"], "at " + W);
    inside(map, W);
  }
});
test("on a phone, whatever the records hold, nothing overlaps and a line goes around a name it cannot miss", () => {
  const titles = ["Left Wrist and Thumb", "Headaches", "Dizziness", "Eye Strain", "Ankle Sprains", "A Problem With a Very Long Name That Someone Wrote in Their Own Words"], shared = ["Loose Joints", "Tired Nervous System", "Vitamin D Deficiency", "Inflamed Tendon Sheath"];
  let seed = 5;
  const any = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  for (let i = 0; i < 40; i++) {
    const list = titles.slice(0, 2 + any(5)).map((title): [string, HealthEvent[]] => [title, many(any(30))]);
    for (const title of shared.slice(0, 1 + any(4))) { const e = event("explanation", "2022-05-01", title), one = any(list.length), two = any(3) ? any(list.length) : one; for (const k of new Set([one, two])) list[k]![1].push(e); }
    const map = laid(built(list), 333), { plan, all, height } = map;
    assert.deepEqual([throughNames(all, plan.ties, [333, height]), overlaps(all)], [0, 0], "map " + i);
    inside(map, 333);
  }
  // Two problems that share three long names, with many dots: no places leave every line straight.
  const three = shared.slice(0, 3).map((title) => event("explanation", "2022-05-01", title)), tight = laid(built([["Left Wrist and Thumb", [...many(29), ...three]], ["Headaches", [...many(29), ...three]]]), 300);
  assert.deepEqual([throughNames(tight.all, tight.plan.ties, [300, tight.height]), overlaps(tight.all)], [0, 0]);
});
test("a problem with no ties sits level with the others where there is room", () => {
  const two = built([["Left Wrist", [...many(20), event("explanation", "2018-10-01", "Worn Cartilage"), event("explanation", "2025-04-01", "Joint Inflammation")]], ["Dizziness", many(23)]]);
  for (const W of [1148, 786]) {
    const [wrist, dizzy] = laid(two, W).all;
    assert.ok(Math.abs(wrist!.y - dizzy!.y) <= 30, "level at " + W + ": " + wrist!.y + " and " + dizzy!.y);
  }
  const { all, plan } = laid(two, 1148), [older, newer] = plan.nodes.filter((n) => !n.main).map((n) => all.find((p) => p.id === n.id)!);
  assert.ok(older!.x < all[0]!.x && all[0]!.x < newer!.x, "what might explain it sits on its two sides, oldest first");
  const alone = laid(six, 1148).all, long = alone.find((n) => n.id === "p5")!;
  assert.ok(alone.some((n) => n.main && n !== long && Math.abs(n.y - long.y) <= 30));
});
test("one problem, or none, is placed too", () => {
  assert.equal(arrange([], [], [300, 300]).size, 0);
  assert.equal(arrange([{ id: "a", main: true, wide: 110, up: 30, down: 60 }], [], [300, 300]).size, 1);
});

const deg = (x: number, y: number) => Math.atan2(x, -y) * 180 / Math.PI;
test("dots fill each row evenly from the top out to both sides", () => {
  for (const n of [1, 2, 5, 9, 12, 26, 40]) {
    const dots = orbit(Array.from({ length: n }, (_, i) => i));
    assert.deepEqual(dots.map(([i]) => i), Array.from({ length: n }, (_, i) => i), "oldest first, none lost");
    for (const row of grouped(dots, ([, x, y]) => Math.round(Math.hypot(x, y))).values()) {
      const turns = row.map(([, x, y]) => deg(x, y)), gaps = turns.slice(1).map((at, i) => at - turns[i]!);
      assert.ok(Math.abs(turns[0]! + turns.at(-1)!) < .5, "as far out on the left as on the right");
      assert.ok(Math.max(...gaps, 0) - Math.min(...gaps, 99) < .5 || !gaps.length, "equal gaps");
    }
  }
});
test("where a line comes in, the dots on its two sides are as far from it", () => {
  for (const toward of [[0], [-37], [20], [64], [-81], [-40, 35], [-12, 12], [-60, 10, 55], [180]]) for (const n of [4, 9, 26, 40]) for (let left = n, row = 0; left > 0; row++) {
    const far = 48 + row * 19, turns = rowOf(left, far, toward.map((at) => (at - 90) * Math.PI / 180));
    assert.ok(turns.length > 0 && turns.every((at) => Math.abs(at) <= 95.5));
    for (const line of toward) {
      const before = turns.filter((at) => at < line).at(-1), after = turns.find((at) => at > line), clear = (at: number) => Math.sin(Math.abs(at - line) * Math.PI / 180) * far;
      for (const at of turns) if (Math.abs(at - line) < 90) assert.ok(clear(at) > 12, "no dot under the line");
      const inRow = (at: number | undefined): at is number => at !== undefined && Math.abs(at - line) < 24;
      if (inRow(before) && inRow(after)) assert.ok(Math.abs(line - before - (after - line)) < .6, `line at ${line} of ${toward}, ${n} dots, row ${row}: ${turns.map(Math.round)}`);
    }
    const gaps = turns.slice(1).map((at, i) => at - turns[i]!), near = [...turns].sort((a, b) => Math.abs(a) - Math.abs(b));
    assert.ok(gaps.every((gap) => gap * Math.PI / 180 * far > 12.5), "dots never touch");
    if (left > turns.length) assert.ok(near.length > 2, "a row is full before the next one starts");
    left -= turns.length;
  }
});

test("a line goes around a name between its two ends, and is straight when nothing is in its way", () => {
  const p = spot("p", true, 80, 200), q = spot("q", false, 420, 200), between = spot("n", false, 250, 160), all = [p, q, between], room: [number, number] = [500, 400];
  assert.equal(lineOf(p, q, [p, q], room).path, "M106 200L403 200");
  const { line } = lineOf(p, q, all, room), points = along(line, 80), [l, t, r, b] = nameBox(between);
  assert.ok(!points.some(({ x, y }) => x > l && x < r && y > t && y < b) && points.every(({ x, y }) => x > 0 && y > 0 && x < 500 && y < 400));
  assert.ok(Math.abs(Math.hypot(line[0]!.x - p.x, line[0]!.y - p.y) - 26) < 1 && Math.abs(Math.hypot(line.at(-1)!.x - q.x, line.at(-1)!.y - q.y) - 17) < 1, "from circle to circle");
});
const spot = (id: string, main: boolean, x: number, y: number): Placed => ({ id, main, wide: 110, text: 110, up: 34, down: 76, x, y, flip: false });
test("a line starts at the edge of a circle, and bends around a name that is in its way", () => {
  assert.deepEqual(edge(26, { x: 100, y: 100 }, { x: 300, y: 100 }), [126, 100]);
  const hub = spot("p", true, 200, 100);
  assert.equal(lineOf(hub, spot("e", false, 400, 100)).path, "M226 100L383 100");
  for (const [x, y] of [[200, 400], [120, 300], [290, 260], [180, 500]] as const) {
    const { path } = lineOf(hub, spot("e", false, x, y)), [, ax, ay, cx, cy, bx, by] = /^M(\S+) (\S+)Q(\S+) (\S+) (\S+) (\S+)$/.exec(path)!.map(Number) as number[], [l, t, r, b] = nameBox(hub, 1);
    assert.ok(Math.abs(Math.hypot(ax! - 200, ay! - 100) - 26) < 1 && Math.abs(Math.hypot(bx! - x, by! - y) - 17) < 1, "from circle to circle");
    for (let i = 0; i <= 20; i++) { const u = i / 20, px = (1 - u) ** 2 * ax! + 2 * u * (1 - u) * cx! + u * u * bx!, py = (1 - u) ** 2 * ay! + 2 * u * (1 - u) * cy! + u * u * by!; assert.ok(px < l || px > r || py < t || py > b, `clear of the name on the way to ${x}, ${y}`); }
  }
});
test("a name moves to the other side when its line would run through it", () => {
  const ties: Tie[] = [["p", "e"]], all = [spot("p", true, 100, 400), spot("e", false, 100, 100)], after = turned(all, ties, "e");
  assert.deepEqual(after.map((p) => p.flip), [false, true]);
  assert.deepEqual(turned(after, ties, "e"), after, "and stays there");
});
test("something shared keeps clear of everything, whatever the records hold", () => {
  const nodes: Box[] = Array.from({ length: 9 }, (_, i) => ({ id: "n" + i, main: i < 4, wide: 110, up: 30, down: 60 })), ties: Tie[] = [["n0", "n4"], ["n1", "n4"], ["n1", "n5"], ["n2", "n6"], ["n3", "n7"], ["n3", "n8"]];
  for (const [W, H] of [[900, 640], [600, 640], [340, 1100]] as [number, number][]) { const at = arrange(nodes, ties, [W, H]); assert.deepEqual(crossings(nodes.map((n) => ({ ...n, ...at.get(n.id)! })), ties), { names: 0, lines: 0 }, "at " + W); }
});
