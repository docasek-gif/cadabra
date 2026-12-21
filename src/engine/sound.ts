// Milestone 9: is what the kernel made really a good solid? Rounding, slanting and hollowing
// can "succeed" with a broken or wrong result (tried on the real kernel: a chamfer wider than
// a tube gives a tangle; walls thicker than a tube's radius give a hollow that is inside out,
// and the kernel calls that one valid). So every result is checked before it is used.
import { getOC, measureArea, measureVolume, type Shape3D } from 'replicad';
import type { FaceMesh } from '../model/meshFaces';
import { MESH_OPTIONS } from './topo';

interface Triangles {
  vertices: ArrayLike<number>;
  triangles: ArrayLike<number>;
}

/** Closed: every side of every triangle is shared by exactly two (STL and 3MF need that). */
export function meshClosed(m: Triangles, grid = 1e-4): boolean {
  const ids = new Map<string, number>();
  const id: number[] = [];
  for (let i = 0; i < m.vertices.length; i += 3) {
    const key = `${Math.round(m.vertices[i]! / grid)},${Math.round(m.vertices[i + 1]! / grid)},${Math.round(m.vertices[i + 2]! / grid)}`;
    let n = ids.get(key);
    if (n === undefined) ids.set(key, (n = ids.size));
    id.push(n);
  }
  const uses = new Map<number, number>();
  const size = ids.size;
  for (let i = 0; i < m.triangles.length; i += 3) {
    const t = [id[m.triangles[i]!]!, id[m.triangles[i + 1]!]!, id[m.triangles[i + 2]!]!];
    if (t[0] === t[1] || t[1] === t[2] || t[2] === t[0]) continue; // squashed to nothing
    for (let e = 0; e < 3; e++) {
      const a = t[e]!;
      const b = t[(e + 1) % 3]!;
      const key = a < b ? a * size + b : b * size + a;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  for (const n of uses.values()) if (n % 2 !== 0) return false;
  return uses.size > 0;
}

export function meshVolume(m: Triangles): number {
  const v = m.vertices;
  let sum = 0;
  for (let i = 0; i < m.triangles.length; i += 3) {
    const a = m.triangles[i]! * 3;
    const b = m.triangles[i + 1]! * 3;
    const c = m.triangles[i + 2]! * 3;
    sum +=
      v[a]! * (v[b + 1]! * v[c + 2]! - v[b + 2]! * v[c + 1]!) -
      v[a + 1]! * (v[b]! * v[c + 2]! - v[b + 2]! * v[c]!) +
      v[a + 2]! * (v[b]! * v[c + 1]! - v[b + 1]! * v[c]!);
  }
  return Math.abs(sum) / 6;
}

/** Null when the shape is good; otherwise what is wrong with it (for the log). */
export function whyUnsound(shape: Shape3D): string | null {
  const volume = measureVolume(shape);
  if (!(volume > 1e-6)) return 'the result has no volume';
  const oc = getOC();
  const check = new oc.BRepCheck_Analyzer(shape.wrapped, true);
  const valid = check.IsValid();
  check.delete();
  if (!valid) return 'the kernel says the result is not a valid solid';
  const m = shape.mesh(MESH_OPTIONS);
  if (!meshClosed(m)) return "the result's surface is not closed";
  // The mesh is only a little off a round surface; far off means faces are missing or folded.
  const off = Math.abs(meshVolume(m) - volume);
  if (off > 0.01 * volume + MESH_OPTIONS.tolerance * measureArea(shape))
    return `the mesh holds ${off.toFixed(2)} mm³ more or less`;
  return null;
}

/** How far point (x, y, z) is from the nearest triangle, given as runs of `tri`. */
function distanceTo(
  m: FaceMesh,
  runs: [number, number][],
  x: number,
  y: number,
  z: number,
): number {
  let best = Infinity;
  const v = m.vertices;
  const t = m.triangles;
  for (const [start, count] of runs) {
    for (let i = start * 3; i < (start + count) * 3; i += 3) {
      const d = pointTriangle2(v, t[i]! * 3, t[i + 1]! * 3, t[i + 2]! * 3, x, y, z);
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

/** Squared distance from a point to a triangle (Ericson, Real-Time Collision Detection). */
function pointTriangle2(
  v: ArrayLike<number>,
  a: number,
  b: number,
  c: number,
  x: number,
  y: number,
  z: number,
): number {
  const ax = v[a]!;
  const ay = v[a + 1]!;
  const az = v[a + 2]!;
  const ux = v[b]! - ax;
  const uy = v[b + 1]! - ay;
  const uz = v[b + 2]! - az;
  const wx = v[c]! - ax;
  const wy = v[c + 1]! - ay;
  const wz = v[c + 2]! - az;
  const px = x - ax;
  const py = y - ay;
  const pz = z - az;
  const uu = ux * ux + uy * uy + uz * uz;
  const uw = ux * wx + uy * wy + uz * wz;
  const ww = wx * wx + wy * wy + wz * wz;
  const pu = px * ux + py * uy + pz * uz;
  const pw = px * wx + py * wy + pz * wz;
  const det = uu * ww - uw * uw;
  const at = (s: number, t: number) =>
    (px - s * ux - t * wx) ** 2 + (py - s * uy - t * wy) ** 2 + (pz - s * uz - t * wz) ** 2;
  if (det > 1e-18) {
    const s = (pu * ww - pw * uw) / det;
    const t = (pw * uu - pu * uw) / det;
    if (s >= 0 && t >= 0 && s + t <= 1) return at(s, t);
  }
  const unit = (n: number, d: number) => (d > 0 ? Math.max(0, Math.min(1, n / d)) : 0);
  const s1 = unit(pu, uu);
  const t2 = unit(pw, ww);
  const r = unit(pw - pu + uu - uw, uu - 2 * uw + ww); // along the third side
  return Math.min(at(s1, 0), at(0, t2), at(1 - r, r));
}

const MAX_WALL_POINTS = 1500;

/**
 * A shell's walls: every corner of the result must lie either on the old outside or at least
 * the wall's thickness in from it, and there must be corners that far in (the hollow's own).
 * Catches hollows that came out inside out.
 * `before`: the part's mesh; `closed`: the runs of its triangles that stay closed.
 */
export function wallsHold(
  after: Triangles,
  before: FaceMesh,
  closed: [number, number][],
  thickness: number,
): boolean {
  if (closed.length === 0) return false;
  // Both meshes cut corners on round faces by up to the mesh tolerance.
  const slack = MESH_OPTIONS.tolerance * 2 + 0.01;
  const n = after.vertices.length / 3;
  const step = Math.max(1, Math.floor(n / MAX_WALL_POINTS));
  const v = after.vertices;
  const depth = (i: number) => distanceTo(before, closed, v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!);
  let hollow = false;
  for (let i = 0; i < n; i += step) {
    const d = depth(i);
    if (d >= thickness - slack) hollow = true;
    else if (d > slack) return false;
  }
  for (let i = 0; i < n && !hollow; i++) hollow = depth(i) >= thickness - slack;
  return hollow;
}
