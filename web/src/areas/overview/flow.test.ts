import assert from "node:assert/strict";
import { test } from "node:test";
import { bandPath, sankeyOf, type Flow } from "./flow.ts";

// Made-up patients only.
const flows: Flow[] = [{ from: "knee", kind: "visit", n: 1 }, { from: "knee", kind: "treatment", n: 3 }, { from: "back", kind: "scan", n: 2 }, { from: "back", kind: "treatment", n: 1 }];

test("each side is as high as what it holds, and every band is as thick on both sides", () => {
  const { left, right, bands } = sankeyOf(flows, 10);
  assert.deepEqual(left.map((n) => [n.id, n.n, n.high]), [["knee", 4, 40], ["back", 3, 30]]);
  assert.deepEqual(right.map((n) => [n.id, n.n, n.high]), [["visit", 1, 10], ["treatment", 4, 40], ["scan", 2, 20]]);
  for (const band of bands) assert.deepEqual([band.a[1] - band.a[0], band.b[1] - band.b[0]], [band.n * 10, band.n * 10]);
});
test("bands fill their nodes with none over another, and no node touches the next", () => {
  const { left, right, bands, high } = sankeyOf(flows, 10);
  for (const node of left) { const own = bands.filter((b) => b.from === node.id).map((b) => b.a).sort((a, b) => a[0] - b[0]); assert.equal(own[0]![0], node.top); assert.equal(own.at(-1)![1], node.top + node.high); own.slice(1).forEach((one, i) => assert.equal(one[0], own[i]![1])); }
  for (const node of right) { const own = bands.filter((b) => b.kind === node.id).map((b) => b.b).sort((a, b) => a[0] - b[0]); assert.equal(own[0]![0], node.top); assert.equal(own.at(-1)![1], node.top + node.high); own.slice(1).forEach((one, i) => assert.equal(one[0], own[i]![1])); }
  for (const side of [left, right]) side.slice(1).forEach((node, i) => assert.ok(node.top > side[i]!.top + side[i]!.high));
  assert.ok(high >= Math.max(...right.map((n) => n.top + n.high)));
});
test("a node that holds one thing still has room for its name", () => {
  const { right } = sankeyOf([{ from: "a", kind: "visit", n: 1 }, { from: "a", kind: "scan", n: 1 }], 4);
  assert.ok(right[1]!.top - right[0]!.top >= 22);
});
test("one problem of one kind is a level band, and a name on two lines has more room", () => {
  const [band] = sankeyOf([{ from: "a", kind: "visit", n: 1 }], 10).bands, [tall] = sankeyOf([{ from: "a", kind: "visit", n: 1 }], 10, () => true).bands;
  assert.deepEqual(band!.a, band!.b);
  assert.deepEqual(tall!.a, tall!.b);
  const flows: Flow[] = [{ from: "a", kind: "visit", n: 1 }, { from: "b", kind: "visit", n: 1 }], apart = (plan: ReturnType<typeof sankeyOf>) => plan.left[1]!.top - plan.left[0]!.top;
  assert.ok(apart(sankeyOf(flows, 10, (id) => id === "a")) > apart(sankeyOf(flows, 10)));
});
test("a band's outline starts and ends on its own sides", () => {
  const [band] = sankeyOf([{ from: "a", kind: "visit", n: 2 }], 10).bands;
  assert.ok(bandPath(band!, 100, 300).startsWith("M100 " + band!.a[0]) && bandPath(band!, 100, 300).includes("L300 " + band!.b[1]));
});
