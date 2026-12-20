// Finding the flat face of the model under a click: the engine's mesh carries the kernel's
// faces as runs of triangles. A face is flat when every point normal in it agrees.
import type { V3 } from './teenTypes';

export interface FaceMesh {
  vertices: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
  faces?: Uint32Array;
}

/** The kernel face (start, count into `triangles`) holding triangle number `tri`. */
function faceRun(m: FaceMesh, tri: number): [number, number] | null {
  const f = m.faces;
  if (!f) return null;
  const idx = tri * 3;
  for (let i = 0; i + 1 < f.length; i += 2) {
    const start = f[i]!;
    const count = f[i + 1]!;
    if (idx >= start && idx < start + count) return [start, count];
  }
  return null;
}

/** The plane of the flat face holding triangle `tri` (a point on it and its outward normal), or null. */
export function flatFaceAt(m: FaceMesh, tri: number): { point: V3; normal: V3 } | null {
  const run = faceRun(m, tri);
  if (!run) return null;
  const [start, count] = run;
  const t = m.triangles;
  const v = m.vertices;
  const nrm = m.normals;
  const first = t[start]! * 3;
  const n: V3 = [nrm[first]!, nrm[first + 1]!, nrm[first + 2]!];
  const len = Math.hypot(...n);
  if (!(len > 0)) return null;
  const u: V3 = [n[0] / len, n[1] / len, n[2] / len];
  const p0: V3 = [v[first]!, v[first + 1]!, v[first + 2]!];
  for (let k = start; k < start + count; k++) {
    const i = t[k]! * 3;
    const d = nrm[i]! * u[0] + nrm[i + 1]! * u[1] + nrm[i + 2]! * u[2];
    if (d < 0.9999 * Math.hypot(nrm[i]!, nrm[i + 1]!, nrm[i + 2]!)) return null;
    // Every point on the same plane, too (a curved face can't sneak through with equal normals).
    const off = (v[i]! - p0[0]) * u[0] + (v[i + 1]! - p0[1]) * u[1] + (v[i + 2]! - p0[2]) * u[2];
    if (Math.abs(off) > 1e-3) return null;
  }
  return { point: p0, normal: u };
}

/**
 * Polish 1c: the triangles (their corners' vertex numbers, three per triangle) of every flat
 * face that lies on a sketch plane and faces the same way, so a face sketch can show the face
 * it sits on. Empty when no face matches (for example after an earlier feature moved it), or
 * when the matching faces have more than `maxTriangles` triangles (kept cheap to draw).
 */
export function facesOnPlane(m: FaceMesh, plane: { o: V3; n: V3 }, maxTriangles = 2000): number[] {
  const f = m.faces;
  if (!f) return [];
  const n = plane.n;
  const nl = Math.hypot(n[0], n[1], n[2]);
  if (!(nl > 0)) return [];
  const u: V3 = [n[0] / nl, n[1] / nl, n[2] / nl];
  const off = plane.o[0] * u[0] + plane.o[1] * u[1] + plane.o[2] * u[2];
  const out: number[] = [];
  for (let i = 0; i + 1 < f.length; i += 2) {
    const start = f[i]!;
    const count = f[i + 1]!;
    if (count < 3) continue;
    const face = flatFaceAt(m, start / 3);
    if (!face) continue;
    const d = face.normal[0] * u[0] + face.normal[1] * u[1] + face.normal[2] * u[2];
    const p = face.point;
    const at = p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
    // Same direction and on the plane (the mesh is single precision: 0.01 mm is plenty).
    if (d < 0.9999 || Math.abs(at - off) > 0.01) continue;
    for (let k = start; k < start + count; k++) out.push(m.triangles[k]!);
    if (out.length / 3 > maxTriangles) return [];
  }
  return out;
}
