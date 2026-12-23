import assert from "node:assert/strict";
import { test } from "node:test";
import { along, lineOf, overlaps, type Placed, throughNames } from "./arrange.ts";
import { namedIn, oneEach, placeOnMap } from "./records.ts";
import { layout } from "./shelves.ts";
import { standing, webOf } from "./webPlan.ts";
import { namedLike } from "./words.ts";
import type { EventKind, EventProblem, Events, HealthEvent } from "../../lib/types.ts";

let count = 0;
const event = (kind: EventKind, start: string, title: string = kind): HealthEvent =>
  ({ id: "e" + ++count, kind, title, start, end: start, precision: "day", shown: start, dated: "happened", people: [], places: [], evidence: [{ id: "v" + count, record: "r", rule: "", quote: "", said: "", wrote: "" }], records: ["r"] });
const many = (n: number) => Array.from({ length: n }, (_, i) => event((["visit", "scan", "treatment"] as const)[i % 3]!, "20" + (10 + i % 14) + "-05-01"));
const names = ["High blood pressure", "Diabetes", "Pain aggravated by activities of daily living", "Asthma", "Gastroesophageal reflux disease", "Mole or skin spot", "Knee problem"];
// The first `own` are the patient's, with much on them. The others are found, with less and less. Some own ones share what explains them.
function records(total: number, own: number, explained = 2, shared = 0): Events {
  const problems: EventProblem[] = [], charts: Events["charts"] = {}, events: HealthEvent[] = [], both = Array.from({ length: shared }, (_, i) => event("explanation", "2022-05-01", "Shared Finding " + i));
  for (let i = 0; i < total; i++) {
    const mine = i < own, list = [...many(mine ? 26 - i : Math.max(0, 8 - Math.floor(i / 3))), ...Array.from({ length: mine ? explained : i % 3 }, (_, k) => event("explanation", "20" + (10 + k) + "-06-01", "What May Explain It")), ...both.filter((_, k) => mine && (i === k % own || i === (k + 1 + k % 2) % own))];
    problems.push({ id: "p" + i, title: names[i % names.length]! + (i < names.length ? "" : " " + i), ...(mine ? {} : { found: true }) });
    charts["p" + i] = { events: list.map((e) => e.id), suggested: [], asks: [], left: [] };
    events.push(...list);
  }
  return { records: [], links: [], asks: [], left: [], events: [...new Set([...events, ...both])], problems, charts };
}
const laid = (from: Events, W: number) => { const plan = webOf(from, [], W), { height, at } = layout(plan.nodes, plan.ties, W, plan.before); return { plan, height, all: plan.nodes.map((n): Placed => ({ ...n, ...at.get(n.id)! })) }; };

test("with 1, 3, 21 or 40 problems nothing overlaps, no line runs through a name, all is inside, and it is the same every time", () => {
  for (const [total, own] of [[1, 1], [1, 0], [3, 1], [21, 2], [21, 0], [40, 5], [40, 40]] as const) for (const W of total < 7 ? [996, 333] : [1148, 996, 816, 692, 333, 300]) {
    const from = records(total, own), { plan, all, height } = laid(from, W), what = total + " problems, " + own + " own, at " + W;
    assert.equal(all.filter((n) => n.main).length, total);
    assert.deepEqual([overlaps(all), throughNames(all, plan.ties, [W, height])], [0, 0], what);
    for (const n of all) assert.ok(n.x - n.wide / 2 >= 0 && n.x + n.wide / 2 <= W && n.y - n.up >= 0 && n.y + n.down <= height, n.id + " is inside, " + what);
    if (total > 6) assert.deepEqual(laid(from, W).all, all, "the same twice, " + what);
  }
});
test("what several of the patient's own problems share overlaps nothing, however many share it", () => {
  for (const [total, own, shared] of [[21, 4, 3], [21, 8, 7], [40, 12, 12]] as const) for (const W of [1148, 816, 333]) {
    const { plan, all, height } = laid(records(total, own, 1, shared), W);
    assert.ok(plan.ties.length > own);
    assert.deepEqual([overlaps(all), throughNames(all, plan.ties, [W, height])], [0, 0], [total, own, shared, W].join(" "));
  }
});
test("40 problems are placed, with their lines, in well under a third of a second", () => {
  const from = records(40, 5, 2, 4);
  laid(from, 1148);
  // The fastest of three, so a computer busy with other work measures the layout, not the load.
  const once = () => {
    const start = performance.now(), { plan, all, height } = laid(from, 1140), by = new Map(all.map((p) => [p.id, p]));
    for (const [a, b] of plan.ties) lineOf(by.get(a)!, by.get(b)!, all, [1140, height]);
    return performance.now() - start;
  };
  const took = Math.min(once(), once(), once());
  assert.ok(took < 300, "took " + Math.round(took) + " ms");
});
test("the patient's own problems come first, then the found ones with the most on their chart", () => {
  const from = records(9, 2), mixed = { ...from, problems: [...from.problems].reverse() }, order = webOf(mixed, []).nodes.filter((n) => n.main);
  assert.deepEqual(order.map((n) => !!n.found), [false, false, ...Array(7).fill(true)]);
  const sizes = order.slice(2).map((n) => from.charts[n.id]!.events.length);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  const { all } = laid(mixed, 1148), rows = all.filter((n) => n.main);
  assert.deepEqual([...rows].sort((a, b) => a.y - b.y || a.x - b.x).map((n) => n.id), rows.map((n) => n.id), "and they read that way, row by row");
});
test("what a hospital named comes before what is only a guess, whatever is on their charts", () => {
  const e = event("visit", "2020-01-01"), chart = (events: HealthEvent[]) => ({ events, suggested: [], asks: [], left: [] });
  const built = { records: [], events: [e], problems: [{ id: "g", title: "A guess", found: true, by: "Jeff" }, { id: "h", title: "Named", found: true, by: "record" }, { id: "o", title: "Own" }], charts: { g: chart([e]), h: chart([]), o: chart([]) } } as unknown as Events;
  assert.deepEqual(webOf(built, []).nodes.filter((n) => n.main).map((n) => [n.id, !!n.found, !!n.guess]), [["o", false, false], ["h", true, false], ["g", true, true]]);
});

test("an explanation stands by itself for the patient's own problem, or when it ties problems together", () => {
  const mine = event("explanation", "2020-01-01"), theirs = event("explanation", "2020-01-01"), tie = event("explanation", "2020-01-01"), day = event("visit", "2020-01-01"), scan = event("scan", "2020-01-01"), alone = event("scan", "2020-01-01");
  const shown = standing([{ id: "a", title: "A" }, { id: "b", title: "B", found: true }, { id: "c", title: "C", found: true }], new Map([["a", [mine, day, alone]], ["b", [theirs, tie, day, scan]], ["c", [tie, day, scan]]]), 6);
  assert.deepEqual(new Map(shown.map(([e, held]) => [e.id, held])), new Map([[mine.id, ["a"]], [tie.id, ["b", "c"]], [scan.id, ["b", "c"]]]), "and a visit about several problems never does");
  const list = Array.from({ length: 9 }, (_, i) => event("explanation", 2010 + i + "-01-01"));
  assert.deepEqual(standing([{ id: "a", title: "A" }], new Map([["a", list]]), 2).map(([e]) => e.start.slice(0, 4)).sort(), ["2017", "2018"], "the newest few");
});
test("what does not stand by itself is a dot over its problem, so nothing is lost", () => {
  const from = records(21, 2, 9), { nodes, dots } = webOf(from, [], 1000);
  for (const p of from.problems) assert.equal(dots.get(p.id)!.length + nodes.filter((n) => !n.main && from.charts[p.id]!.events.includes(n.id)).length, from.charts[p.id]!.events.length);
});
test("a found problem says the years it was named in, and every name is in Title Case", () => {
  const from = records(2, 1), nodes = webOf(from, []).nodes.filter((n) => n.main);
  assert.deepEqual(nodes.map((n) => n.full), ["High Blood Pressure", "Diabetes"]);
  assert.deepEqual(nodes.map((n) => n.sub), ["Since 2010", "2010 to 2017"]);
});
test("a found problem opens the records that name it, else its visits", () => {
  const from = { records: [{ id: "r", nodes: ["a", "b"] }, { id: "s", nodes: ["b", "c"] }] } as unknown as Events;
  assert.deepEqual(namedIn(from, { records: ["r", "s"], visits: ["v"] }), ["a", "b", "c"]);
  assert.deepEqual(namedIn(from, { records: [], visits: ["v"] }), ["v"]);
});
test("a medicine from a visit about several problems never leads to a found one", () => {
  const e = event("treatment", "2020-01-01"), from = { records: [{ id: "r", nodes: ["n"], date: "" }], events: [e], problems: [{ id: "f", title: "F", found: true }], charts: { f: { events: [], suggested: [e.id], asks: [], left: [] } } } as unknown as Events;
  assert.equal(placeOnMap(from, "n"), null);
});
test("the list of problems filters by the start of any word", () => {
  assert.ok(namedLike("High blood pressure", "pre") && namedLike("High blood pressure", "Blood high") && namedLike("Asthma", " ") && namedLike("Crohn’s", "crohns"));
  assert.ok(!namedLike("High blood pressure", "sure"));
});
test("what ties problems together sits in their row, so its lines reach them without passing another problem", () => {
  const share = (title: string) => event("explanation", "2022-05-01", title), [two, three] = [share("Hypermobile Joints"), share("Overactive Nervous System")], from = records(40, 5, 0);
  from.events.push(two, three);
  for (const [id, e] of [["p0", two], ["p4", two], ["p1", three], ["p2", three], ["p3", three]] as const) from.charts[id]!.events.push(e.id);
  for (const W of [1148, 996, 786]) {
    const { plan, all, height } = laid(from, W), by = new Map(all.map((n) => [n.id, n]));
    for (const e of [two, three]) {
      const own = plan.ties.filter(([, other]) => other === e.id).map(([p]) => by.get(p)!), one = by.get(e.id)!, others = all.filter((n) => n.main && !own.includes(n));
      assert.equal(new Set(own.map((n) => n.y)).size, 1, "its problems are in one row at " + W);
      assert.ok(one.y <= own[0]!.y && !others.some((n) => n.y > one.y && n.y < own[0]!.y), "and it is in that row at " + W);
      for (const p of own) { const { line } = lineOf(p, one, all, [W, height]); assert.ok(!along(line, 60).some(({ x, y }) => others.some((n) => Math.abs(x - n.x) < n.wide / 2 && y > n.y - n.up && y < n.y + n.down)), "its lines at " + W); }
    }
  }
});

test("one file saved three times is one record to open, and it opens the file, not the visit made from it", () => {
  const kinds: Record<string, string> = { v1: "visit", v2: "visit", p1: "scan", p2: "scan", lab: "test", lone: "visit" }, from = { records: [{ id: "file", nodes: ["v1", "p1", "v2", "p2"] }, { id: "lab", nodes: ["lab"] }, { id: "lone", nodes: ["lone"] }] } as unknown as Parameters<typeof oneEach>[0];
  const nodeOf = (id: string) => kinds[id] ? { id, kind: kinds[id] } as unknown as ReturnType<Parameters<typeof oneEach>[2]> : undefined;
  assert.deepEqual(oneEach(from, ["v1", "v2", "lab", "lone", "gone"], nodeOf), ["p1", "lab", "lone"]);
});

test("a diagnosis listed again on one day is one line to open, and two notes of one day are two", () => {
  const nodes: Record<string, object> = Object.fromEntries([["d1", "condition"], ["d2", "condition"], ["n1", "document"], ["n2", "document"]].map(([id, kind]) => [id, { id, kind, title: kind, source: "s", date: "2021-05-18" }]));
  const from = { records: Object.keys(nodes).map((id) => ({ id, nodes: [id] })) } as unknown as Parameters<typeof oneEach>[0];
  assert.deepEqual(oneEach(from, ["d1", "d2", "n1", "n2"], (id) => nodes[id] as ReturnType<Parameters<typeof oneEach>[2]>), ["d1", "n1", "n2"]);
});
