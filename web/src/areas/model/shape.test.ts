import assert from "node:assert/strict";
import test from "node:test";
import { shaped } from "./shape.ts";

// A made-up scan: a square sheet of `side` by `side` squares, each cut into two triangles, away from zero.
function sheet(side: number): ArrayBuffer {
  const triangles: number[][][] = [], at = (i: number, j: number) => [10 + i, 20 + j, 5];
  for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) triangles.push([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]);
  const bytes = new ArrayBuffer(84 + triangles.length * 50), view = new DataView(bytes);
  view.setUint32(80, triangles.length, true);
  triangles.forEach((corners, n) => corners.forEach((corner, k) => corner.forEach((value, m) => view.setFloat32(84 + n * 50 + 12 + k * 12 + m * 4, value, true))));
  return bytes;
}

test("a scan's file is made ready to draw: corners joined, around its own middle", () => {
  const made = shaped(sheet(4))!;
  assert.equal(made.points.length / 3, 25, "the 96 corners in the file are the sheet's 25, each once");
  assert.equal(made.corners.length, 4 * 4 * 2 * 3, "and every triangle is still there");
  assert.equal(made.facings.length, made.points.length);
  const middle = [0, 1, 2].map((axis) => { let low = Infinity, high = -Infinity; for (let i = axis; i < made.points.length; i += 3) { low = Math.min(low, made.points[i]!); high = Math.max(high, made.points[i]!); } return (low + high) / 2; });
  assert.deepEqual(middle.map((v) => Math.round(v * 1e6) / 1e6 + 0), [0, 0, 0]);
  assert.ok(Math.abs(made.size - Math.hypot(2, 2)) < 1e-6, "it reaches as far as its corners");
  assert.ok(Math.abs(Math.hypot(...made.view.toward) - 1) < 1e-9);
});

test("a file that is no scan, or has no shape, gives nothing", () => {
  assert.equal(shaped(new TextEncoder().encode("just some words in a file with this ending").buffer as ArrayBuffer), null);
  assert.equal(shaped(new ArrayBuffer(84)), null);
});
