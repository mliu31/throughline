// Tests which files the 3D viewer draws and where its camera stands.
import test from "node:test";
import assert from "node:assert/strict";
import { drawn, endingOf, facing, framed, isStl, lie, startingView } from "./fit.ts";

test("a 3D scan is told by its ending, and checked by what is inside", () => {
  assert.deepEqual([drawn(endingOf("upper jaw.STL")), drawn(endingOf("letter.pdf")), drawn(endingOf("jaw")), drawn(undefined)], [true, false, false, false]);
  const packed = new ArrayBuffer(84 + 2 * 50);
  new DataView(packed).setUint32(80, 2, true);
  assert.equal(isStl(packed), true, "a count of triangles and that many of them");
  assert.equal(isStl(packed.slice(0, 120)), false, "a file cut short is not drawn");
  assert.equal(isStl(new ArrayBuffer(84)), false, "nor one with no triangles");
  const written = (words: string) => new TextEncoder().encode(words).buffer as ArrayBuffer;
  assert.equal(isStl(written("solid jaw\n facet normal 0 0 1\n  outer loop\n")), true);
  assert.equal(isStl(written("solid ground, nothing more")), false, "words that only start like one");
});

// A flat plate of points, `wide` by `high` by `thick`, along x, y and z.
function plate(wide: number, high: number, thick: number): number[] {
  const points: number[] = [];
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) for (let k = 0; k <= 2; k++) points.push(wide * (i / 20 - 0.5), high * (j / 20 - 0.5), thick * (k / 2 - 0.5));
  return points;
}
const near = (a: number, b: number, by = 1e-6) => Math.abs(a - b) < by;

test("a shape's longest, middle and thinnest ways are found, whichever way it lies", () => {
  const { along, spread } = lie(plate(2, 10, 0.5));
  assert.deepEqual(along.map((way) => way.map((v) => Math.round(Math.abs(v)))), [[0, 1, 0], [1, 0, 0], [0, 0, 1]]);
  assert.ok(spread[0] > spread[1] && spread[1] > spread[2]);
  // Turned a quarter of the way round the y axis, the long way stays and the other two follow.
  const turned = plate(2, 10, 0.5).flatMap((_, i, all) => i % 3 ? [] : [(all[i]! + all[i + 2]!) * Math.SQRT1_2, all[i + 1]!, (all[i + 2]! - all[i]!) * Math.SQRT1_2]);
  const thin = lie(turned).along[2];
  assert.ok(near(Math.abs(thin[0]), Math.SQRT1_2, 1e-3) && near(Math.abs(thin[2]), Math.SQRT1_2, 1e-3) && near(thin[1], 0, 1e-3));
});

test("a scan seen edge-on from the usual side opens on its broad side, from the way it faces", () => {
  assert.deepEqual(startingView(plate(10, 6, 1)).up, [0, 1, 0], "one that already shows its broad side keeps the usual view");
  // A thin plate standing with its edge to the eye.
  const edge = plate(0.4, 6, 10), view = startingView(edge, [-5, 0, 0]);
  assert.ok(view.toward[0] < -0.8, "seen from the side its surface faces: " + view.toward);
  assert.ok(startingView(edge, [5, 0, 0]).toward[0] > 0.8);
  assert.ok(near(Math.hypot(...view.toward), 1) && Math.abs(view.up[1]) + Math.abs(view.up[2]) > 0.99, "and upright along its own middle way");
});

test("the way an open surface faces is its triangles added up", () => {
  const up = [0, 0, 0, 1, 0, 0, 0, 1, 0], down = [0, 0, 0, 0, 1, 0, 1, 0, 0];
  assert.deepEqual(facing([...up, ...up]), [0, 0, 2]);
  assert.deepEqual(facing([...up, ...down]), [0, 0, 0], "a closed shape faces no way");
});

test("the camera is placed to show the whole scan in the middle of its frame", () => {
  const fov = 32, half = Math.tan(fov * Math.PI / 360);
  // A plate that is not around the middle of its own numbers, seen straight on.
  const off = plate(10, 4, 0).map((v, i) => v + [30, -7, 2][i % 3]!);
  for (const aspect of [2, 1, 0.5]) {
    const { target, distance } = framed(off, [0, 0, 1], [0, 1, 0], fov, aspect);
    assert.deepEqual(target.map((v) => Math.round(v * 1e6) / 1e6), [30, -7, 2], "it looks at the middle of what is drawn");
    // How much of the frame's half-width and half-height the plate's far corner takes.
    const across = 5 / distance / (half * aspect), upward = 2 / distance / half;
    assert.ok(near(Math.max(across, upward), 0.84), "the tighter way leaves 8% on each side at " + aspect + ": " + across + ", " + upward);
    assert.ok(across <= 0.84 + 1e-9 && upward <= 0.84 + 1e-9, "and nothing is cut off");
  }
  // A plate leaning toward the eye: its near edge is drawn larger and lower than its far one. The room left on screen is
  // still the same on opposite sides, and the tighter way still leaves 8%.
  const leaning = plate(10, 6, 0).flatMap((_, i, all) => i % 3 ? [] : [all[i]! + all[i + 1]! * 0.3, all[i + 1]! * 0.5, -all[i + 1]! * 0.9 + all[i]! * 0.4]);
  for (const aspect of [2.2, 1.4]) {
    const { target, distance } = framed(leaning, [0, 0, 1], [0, 1, 0], fov, aspect);
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (let i = 0; i < leaning.length; i += 3) {
      const far = distance - (leaning[i + 2]! - target[2]), x = (leaning[i]! - target[0]) / far / (half * aspect), y = (leaning[i + 1]! - target[1]) / far / half;
      left = Math.min(left, x); right = Math.max(right, x); bottom = Math.min(bottom, y); top = Math.max(top, y);
    }
    assert.ok(near(left, -right, 0.004) && near(bottom, -top, 0.004), "the same room on opposite sides at " + aspect + ": " + [left, right, bottom, top]);
    assert.ok(near(Math.max(right, top), 0.84, 0.004), "and 8% to spare the tighter way: " + [right, top]);
  }
  // A point nearer the eye looks larger, so it needs more room than its place across says.
  const deep = framed([...plate(10, 4, 0), 5, 2, 8, -5, -2, 8], [0, 0, 1], [0, 1, 0], fov, 2);
  assert.ok(deep.distance > framed(plate(10, 4, 0), [0, 0, 1], [0, 1, 0], fov, 2).distance + 3);
});

