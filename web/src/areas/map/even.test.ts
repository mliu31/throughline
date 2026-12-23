import assert from "node:assert/strict";
import { test } from "node:test";
import { dot, lanesOf, scaleOf, type Lanes, type Thing } from "./even.ts";

// Made-up patients only.
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + " is not " + b), wide = (name: string) => name.length * 7;
const day = (id: string, name: string, start: string, end = start): Thing => ({ id, name, start, end });
const plus = (from: string, days: number) => new Date(Date.parse(from) + days * 864e5).toISOString().slice(0, 10);
const middle = (lanes: Lanes, id: string) => { const m = lanes.marks.find((one) => one.ids.includes(id))!; return m.left + m.width / 2; };
// Nothing on a lane may lie on anything else on it.
const clear = ({ marks, labels }: Lanes) => { const all = [...marks, ...labels]; for (const a of all) for (const b of all) if (a !== b && a.lane === b.lane) assert.ok(a.left + a.width <= b.left || b.left + b.width <= a.left, "two things overlap"); };

test("equal time is equal distance, in busy years, empty years and leap years", () => {
  for (const room of [280, 640, 1100]) {
    const { x } = scaleOf("2015-06-02", "2026-12-22", room), step = x("2015-03-02") - x("2015-01-31");
    for (let from = "2015-01-01"; from < "2026-11-01"; from = plus(from, 17)) near(x(plus(from, 30)) - x(from), step);
  }
});
test("a mark stands at its day however many others are around it", () => {
  const { x } = scaleOf("2018-01-01", "2026-12-22", 640), crowd = Array.from({ length: 40 }, (_, i) => day("c" + i, "Visit " + i, plus("2024-04-01", i * 2)));
  const lanes = lanesOf([day("a", "Knee Check", "2018-05-10"), day("b", "Knee Check", "2020-05-10"), day("c", "Knee Check", "2022-05-10"), ...crowd], x, 640, wide);
  for (const [id, when] of [["a", "2018-05-10"], ["b", "2020-05-10"], ["c", "2022-05-10"]] as const) near(middle(lanes, id), (x(when) + x(when, true)) / 2);
  near((middle(lanes, "b") - middle(lanes, "a")) / 731, (middle(lanes, "c") - middle(lanes, "b")) / 730);
  assert.equal(new Set(lanes.marks.flatMap((m) => m.ids)).size, 43);
  assert.ok(lanes.count <= 7);
  clear(lanes);
});
test("something that lasted is as long as it lasted", () => {
  const { x } = scaleOf("2020-01-01", "2023-06-01", 800), { marks } = lanesOf([day("a", "Swimming", "2020-03-01", "2020-08-31"), day("b", "Yoga", "2022-03-01", "2023-03-01")], x, 800, wide);
  near(marks[0]!.width / 184, marks[1]!.width / 366);
});
test("visits of one stretch of care that touch are one mark, and those that do not stay apart", () => {
  const { x } = scaleOf("2018-01-01", "2026-12-22", 640), visit = (id: string, when: string) => ({ ...day(id, "Dr. Ana Ruiz", when), care: "one" }), { marks, labels, joins, count } = lanesOf([visit("a", "2024-04-10"), visit("b", "2024-05-29"), visit("c", "2024-07-17"), visit("d", "2025-01-10")], x, 640, wide);
  assert.deepEqual(marks.map((m) => m.ids), [["a", "b", "c"], ["d"]]);
  assert.deepEqual([labels.length, labels[0]!.of, joins.length, count], [1, "d", 1, 1]);
});
test("separate courses that touch are side by side with 1 px between, at the day one ended and the next began", () => {
  for (const room of [300, 640]) {
    const { x } = scaleOf("2018-01-01", "2026-12-22", room), lanes = lanesOf([day("a", "Massage", "2022-01-01", "2023-12-31"), day("b", "Massage", "2024-01-01", "2025-12-31")], x, room, wide), [a, b] = lanes.marks;
    assert.deepEqual([lanes.marks.map((m) => m.ids), lanes.joins], [[["a"], ["b"]], []]);
    near(b!.left - a!.left - a!.width, 1);
    near(a!.left + a!.width + .5, x("2024-01-01"));
    clear(lanes);
  }
});
test("only what overlaps in time, or would be too narrow for its circle, is counted together", () => {
  const { x } = scaleOf("2018-01-01", "2026-12-22", 640), of = (...things: Thing[]) => lanesOf(things, x, 640, wide).marks.map((m) => m.ids);
  assert.deepEqual(of(day("a", "Massage", "2024-04-01", "2024-07-10"), day("b", "Massage", "2024-07-10", "2024-09-01")), [["a", "b"]]);
  assert.ok(lanesOf(Array.from({ length: 60 }, (_, i) => day("m" + i, "Massage", plus("2024-01-01", i * 7))), x, 640, wide).marks.every((m) => m.width >= dot));
});
test("a name too long for either side of its mark is written whole on the lane above", () => {
  const { x } = scaleOf("2018-01-01", "2026-12-22", 300), name = "Dr. Ana Ruiz and Dr. Benjamin Okafor", lanes = lanesOf([day("a", name, "2024-02-01")], x, 300, wide);
  assert.deepEqual([lanes.labels[0]!.width, lanes.labels[0]!.lane, lanes.marks[0]!.lane], [wide(name), 0, 1]);
  assert.ok(lanes.labels[0]!.left >= 0 && lanes.labels[0]!.left + lanes.labels[0]!.width <= 300);
});
test("a name goes before its mark at the right end, and above one with no room on either side", () => {
  const { x } = scaleOf("2018-01-01", "2026-12-22", 640), late = lanesOf([day("a", "Shoulder Exercises", "2026-10-01")], x, 640, wide), long = lanesOf([day("b", "Shoulder Exercises", "2018-02-01", "2026-12-01")], x, 640, wide);
  assert.ok(late.labels[0]!.left + late.labels[0]!.width < late.marks[0]!.left);
  assert.deepEqual([long.labels[0]!.lane, long.marks[0]!.lane, long.count], [0, 1, 2]);
  for (const one of [late, long]) { clear(one); for (const l of one.labels) assert.ok(l.left >= 0 && l.left + l.width <= 640); }
});
test("every year has a tick, named as often as names fit, and months where there is room", () => {
  const names = (first: string, room: number) => scaleOf(first, "2026-12-22", room).ticks.map((t) => t.name).filter(Boolean);
  assert.equal(scaleOf("2018-04-01", "2026-12-22", 300).ticks.length, 9);
  assert.deepEqual(names("2018-04-01", 300), ["2018", "2020", "2022", "2024", "2026"]);
  assert.deepEqual(names("2018-04-01", 640), ["2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"]);
  assert.deepEqual(names("1986-04-01", 320), ["1986", "1996", "2006", "2016", "2026"].slice(0, names("1986-04-01", 320).length));
  assert.deepEqual(names("2026-04-01", 640), ["2026", "Apr", "Jul", "Oct"]);
  assert.ok(dot < 24);
});
