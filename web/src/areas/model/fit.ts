// The 3D viewer's rules: which files it can draw, whether a file is one, and where the camera stands to see all of it.

// The kinds the viewer draws, by a file's ending. A 3D scan from a dentist or a lab is most often an STL.
export const drawn = (ending: string | undefined): boolean => ending?.toLowerCase() === "stl";
export const endingOf = (name: string): string | undefined => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]!.toLowerCase();

// An STL is either a count of triangles and that many of them, 50 bytes each after an 84 byte start, or words that begin
// "solid" and name each "facet". Anything else only has the ending, and is not drawn.
export function isStl(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength >= 84) {
    const triangles = new DataView(bytes).getUint32(80, true);
    if (triangles > 0 && 84 + triangles * 50 === bytes.byteLength) return true;
  }
  const start = new TextDecoder().decode(bytes.slice(0, 1024));
  return /^\s*solid\b/.test(start) && /\bfacet\b/.test(start);
}

export type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => { const long = Math.hypot(...a) || 1; return [a[0] / long, a[1] / long, a[2] / long]; };
const mixed = (parts: [number, Vec][]): Vec => unit(parts.reduce<Vec>((sum, [much, of]) => [sum[0] + much * of[0], sum[1] + much * of[1], sum[2] + much * of[2]], [0, 0, 0]));
// Points come as one long row of numbers, three for each. A scan has hundreds of thousands, and a few thousand say as much about its shape.
function each(points: ArrayLike<number>, most: number, see: (x: number, y: number, z: number) => void) {
  const count = Math.floor(points.length / 3), step = Math.max(1, Math.ceil(count / most));
  for (let i = 0; i < count; i += step) see(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!);
}

// The way a scan's surface faces: its triangles' own directions, added up. A scan of teeth is an open skin, seen from one
// side, so they add up to that side. A closed shape adds up to nothing. `corners` is three points for each triangle.
export function facing(corners: ArrayLike<number>): Vec {
  const sum: Vec = [0, 0, 0];
  for (let i = 0; i + 8 < corners.length; i += 9) {
    const a: Vec = [corners[i]!, corners[i + 1]!, corners[i + 2]!], side = cross([corners[i + 3]! - a[0], corners[i + 4]! - a[1], corners[i + 5]! - a[2]], [corners[i + 6]! - a[0], corners[i + 7]! - a[1], corners[i + 8]! - a[2]]);
    sum[0] += side[0]; sum[1] += side[1]; sum[2] += side[2];
  }
  return sum;
}

// The three directions a shape lies along, the longest first, with how far it spreads along each.
export function lie(points: ArrayLike<number>): { along: [Vec, Vec, Vec]; spread: Vec } {
  let n = 0;
  const mean: Vec = [0, 0, 0], c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]] as [Vec, Vec, Vec];
  each(points, 20000, (x, y, z) => { n++; mean[0] += x; mean[1] += y; mean[2] += z; });
  for (let i = 0; i < 3; i++) mean[i]! /= n || 1;
  each(points, 20000, (x, y, z) => { const d: Vec = [x - mean[0], y - mean[1], z - mean[2]]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) c[i]![j]! += d[i]! * d[j]! / (n || 1); });
  // The spread in every pair of directions is turned, a pair at a time, until each direction's spread stands alone.
  const turn = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as [Vec, Vec, Vec];
  for (let sweep = 0; sweep < 24; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
    if (Math.abs(c[p][q]) < 1e-15) continue;
    const angle = 0.5 * Math.atan2(2 * c[p][q], c[q][q] - c[p][p]), cos = Math.cos(angle), sin = Math.sin(angle);
    for (let k = 0; k < 3; k++) { const a = c[k]![p], b = c[k]![q]; c[k]![p] = cos * a - sin * b; c[k]![q] = sin * a + cos * b; }
    for (let k = 0; k < 3; k++) { const a = c[p][k]!, b = c[q][k]!; c[p][k] = cos * a - sin * b; c[q][k] = sin * a + cos * b; }
    for (let k = 0; k < 3; k++) { const a = turn[k]![p], b = turn[k]![q]; turn[k]![p] = cos * a - sin * b; turn[k]![q] = sin * a + cos * b; }
  }
  const found = [0, 1, 2].map((i) => ({ way: unit([turn[0][i]!, turn[1][i]!, turn[2][i]!]), far: Math.sqrt(Math.max(0, c[i]![i]!)) })).sort((a, b) => b.far - a.far);
  return { along: [found[0]!.way, found[1]!.way, found[2]!.way], spread: [found[0]!.far, found[1]!.far, found[2]!.far] };
}

// Where the eye starts: `toward` is the way from the scan to the eye, and `up` the way that is up on screen.
// The usual side is from the front, a little above and to the right. A scan that would show little more than its edge from
// there, such as one side of a bite, is seen on its broad side instead, tilted a little, from the side its surface faces.
const usual: Vec = unit([0.35, 0.45, 1]);
export function startingView(points: ArrayLike<number>, faces: Vec = [0, 0, 0]): { toward: Vec; up: Vec } {
  const { along: [long, mid, thin], spread: [a, b, c] } = lie(points);
  const seen = (from: Vec) => Math.abs(dot(from, thin)) * a * b + Math.abs(dot(from, mid)) * a * c + Math.abs(dot(from, long)) * b * c;
  if (!(a * b > 0) || seen(usual) >= 0.6 * a * b) return { toward: usual, up: [0, 1, 0] };
  const side = dot(faces, thin) < 0 ? -1 : 1;
  return { toward: mixed([[side, thin], [0.3, mid], [0.12, long]]), up: mid };
}

// Where the camera stands to show all of a scan, in the middle of the frame, with a little room on every side. From the
// side it is seen from, the points are measured across, up and toward the eye. The camera starts by looking at the middle
// of them, from just far enough back for the point that needs the most room. What is nearer the eye is drawn larger, so the
// picture is then measured as it will be drawn and the camera moved until the room left and right, and above and below, is
// the same. `fov` is the camera's angle top to bottom, in degrees, `aspect` the frame's width over its height, `spare` the
// part of the frame left empty on each side, and `most` how many points are enough to measure by.
export function framed(points: ArrayLike<number>, toward: Vec, up: Vec, fov: number, aspect: number, spare = 0.08, most = Infinity): { target: Vec; distance: number } {
  const [nx, ny, nz] = unit(toward), [ax, ay, az] = unit(cross(up, [nx, ny, nz])), [tx, ty, tz] = cross([nx, ny, nz], [ax, ay, az]);
  const upward = Math.tan(fov * Math.PI / 360) * (1 - 2 * spare), sideways = upward * aspect, low: Vec = [Infinity, Infinity, Infinity], high: Vec = [-Infinity, -Infinity, -Infinity];
  const measure = (see: (h: number, v: number, d: number) => void) => each(points, most, (x, y, z) => see(x * ax + y * ay + z * az, x * tx + y * ty + z * tz, x * nx + y * ny + z * nz));
  measure((h, v, d) => { if (h < low[0]) low[0] = h; if (h > high[0]) high[0] = h; if (v < low[1]) low[1] = v; if (v > high[1]) high[1] = v; if (d < low[2]) low[2] = d; if (d > high[2]) high[2] = d; });
  let across = (low[0] + high[0]) / 2, tall = (low[1] + high[1]) / 2, distance = 0;
  const deep = (low[2] + high[2]) / 2;
  const stand = () => { distance = 0; measure((h, v, d) => { distance = Math.max(distance, d - deep + Math.abs(h - across) / sideways, d - deep + Math.abs(v - tall) / upward); }); };
  stand();
  for (let pass = 0; pass < 4; pass++) {
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    measure((h, v, d) => { const far = distance - (d - deep), x = (h - across) / far, y = (v - tall) / far; if (x < left) left = x; if (x > right) right = x; if (y < bottom) bottom = y; if (y > top) top = y; });
    across += (left + right) / 2 * distance;
    tall += (bottom + top) / 2 * distance;
    stand();
  }
  return { target: [across * ax + tall * tx + deep * nx, across * ay + tall * ty + deep * ny, across * az + tall * tz + deep * nz], distance };
}
