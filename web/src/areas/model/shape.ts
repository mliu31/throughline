import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { facing, isStl, startingView, type Vec } from "./fit.ts";

// A 3D scan made ready to draw: its corners, which of them make each triangle, the way the surface faces at each corner,
// how far it reaches from its own middle, and the side it is first seen from.
export type Shape = { points: Float32Array; corners: Uint32Array; facings: Float32Array; size: number; view: { toward: Vec; up: Vec } };

// Reads a scan's file. The file gives every triangle its own corners. Joined where they meet, the surface is lit as one
// smooth shape, and it is moved so its middle is at zero. A file that is no scan, or has no shape, gives nothing.
// This is slow for a large scan, so the viewer runs it away from the page, in `shape.worker.ts`.
export function shaped(bytes: ArrayBuffer): Shape | null {
  if (!isStl(bytes)) return null;
  const loose = new STLLoader().parse(bytes), faces = facing(loose.getAttribute("position").array);
  loose.deleteAttribute("normal");
  const joined = mergeVertices(loose);
  joined.computeVertexNormals();
  joined.center();
  joined.computeBoundingSphere();
  const size = joined.boundingSphere?.radius ?? 0, points = new Float32Array(joined.getAttribute("position").array), index = joined.getIndex();
  if (!(size > 0) || !Number.isFinite(size) || !index) return null;
  return { points, corners: new Uint32Array(index.array), facings: new Float32Array(joined.getAttribute("normal").array), size, view: startingView(points, faces) };
}
