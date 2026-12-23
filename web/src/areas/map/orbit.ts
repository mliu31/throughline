import { hub } from "./arrange.ts";

// Dots in rows over a problem, filled evenly from the top out to both sides, as many to a row as fit. Where a line comes in, the dots
// on its two sides are the same distance from it. Angles are in degrees from the top: left is less than 0, right is more.
const reach = 95.4, rad = Math.PI / 180, close = 18, room = 12.5;
const fromTop = (turn: number) => { const a = turn / rad + 90; return a > 180 ? a - 360 : a <= -180 ? a + 360 : a; };
const nearest = (all: number[], count: number) => [...all].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b).slice(0, count).sort((a, b) => a - b);
const spread = (count: number, step: number) => Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * step);

// Every place in a row where the dots are `step` apart and each line runs down the middle of a gap.
function around(lines: number[], step: number, clear: number): number[] {
  const between = lines.slice(1).map((line, i) => [lines[i]!, line] as const);
  let gap = Math.max(clear, step / 2);
  // Two lines with space for one dot between them: it goes in the middle, and the dots outside them keep the same distance.
  const one = between.map(([a, b]) => (b - a) / 2).find((half) => half >= clear && half < gap + step / 2);
  if (one !== undefined) gap = one;
  const out: number[] = [];
  for (let at = lines[0]! - gap; at >= -reach; at -= step) out.push(at);
  for (let at = lines.at(-1)! + gap; at <= reach; at += step) out.push(at);
  for (const [a, b] of between) {
    const span = b - a - 2 * gap, count = Math.floor(span / step + 1e-6) + 1;
    if (span > -1e-6 && (count > 1 || span < 1e-6)) for (let i = 0; i < count; i++) out.push(a + gap + (count > 1 ? span / (count - 1) * i : 0));
  }
  return out.filter((at) => Math.abs(at) <= reach && lines.every((line) => Math.abs(at - line) >= clear - 1e-6));
}
export function rowOf(left: number, far: number, toward: number[]): number[] {
  const fits = Math.floor(Math.PI * 1.06 * far / close) + 1, tightest = 2 * reach / (fits - 1), clear = Math.asin(room / far) / rad, step = (count: number) => Math.min(24, 2 * reach / Math.max(1, count - 1));
  const even = spread(Math.min(left, fits), step(Math.min(left, fits))), lines = [...new Set(toward.map(fromTop))].sort((a, b) => a - b).filter((line) => Math.abs(line) < reach + clear);
  // Lines that miss the dots change nothing.
  const misses = lines.filter((line) => line > even[0]! - clear && line < even.at(-1)! + clear);
  if (!misses.length) return even;
  for (let apart = 24; ; apart = Math.max(tightest, apart - .5)) {
    const places = around(lines, apart, clear);
    if (places.length >= left || apart <= tightest) return nearest(places, left);
  }
}
export function orbit<T>(list: T[], toward: number[] = []): [item: T, x: number, y: number][] {
  const out: [T, number, number][] = [];
  for (let row = 0, rest = list; rest.length && row < 60; row++) {
    const far = hub + 22 + row * 19, places = rowOf(rest.length, far, toward);
    places.forEach((at, i) => out.push([rest[i]!, +(Math.sin(at * rad) * far).toFixed(1), +(-Math.cos(at * rad) * far).toFixed(1)]));
    rest = rest.slice(places.length);
  }
  return out;
}
