// Milestone 9: remembering picked edges and faces of the part, and finding them again after
// it was rebuilt. The rule is: find exactly what was picked, or say that it is gone. Never a
// guess.
//
// An edge is found by the two surfaces that meet in it:
//  1. If it is known what made a surface ("the end of Extrude 1", see partSources.ts), the
//     surface is looked up where it is now, so the edge is found after an earlier size changed.
//  2. A surface nobody knows the maker of (a chamfer's slant, a spun arc) must still face the
//     same way, and then the edge must still be at the very place where it was picked.
//  If the edge was cut into pieces, the pieces that were part of it are used. If it was one of
//  several edges between the same two surfaces, only the ones overlapping the old one count.
// A flat face is found the same way by its plane; of several faces on that plane only the one
// holding the picked point counts.
//
// Pure data in and out: the engine and the picking on screen use the very same code.
import { cross, dot, len3, scale3, sub3, add3, unit3 } from './sketchGeom';
import {
  SAME_MM,
  sameSurface,
  sourcesOf,
  surfacesNow,
  type SourceSurface,
  type Surface,
} from './partSources';
import { edgeRefOk, faceRefOk } from './refCheck';
import type { FaceMesh } from './meshFaces';
import type { EdgeRef, EdgeSide, FaceRef, V3 } from './teenTypes';

export interface PartFace {
  surf: Surface;
}

export interface PartEdge {
  k: EdgeRef['k'];
  /** Points along it, start to end (a closed edge ends where it starts); always an odd number. */
  pts: V3[];
  /** The circle's axis direction. */
  x?: V3;
  /** The two faces it lies between, and which way each faces at the edge's middle. */
  f: [number, number];
  n: [V3, V3];
  /** The two faces run smoothly into each other here: there is nothing to round. */
  smooth: boolean;
}

/** The part's faces and edges as they are just before a feature. Never saved. */
export interface PartTopo {
  faces: PartFace[];
  edges: PartEdge[];
  /** Triangles; `faces` runs are in the same order as `faces` above. */
  mesh: FaceMesh;
}

const round = (v: V3, digits: number): V3 => {
  const k = 10 ** digits;
  return v.map((c) => Math.round(c * k) / k + 0) as V3;
};
const near = (a: V3, b: V3, tol = SAME_MM) => len3(sub3(a, b)) <= tol;
const middle = (e: PartEdge) => e.pts[(e.pts.length - 1) / 2]!;

// --- Remembering ----------------------------------------------------------------------------

const sameFace = (topo: PartTopo, a: number, b: number) =>
  a === b || sameSurface(topo.faces[a]!.surf, topo.faces[b]!.surf) === 1;

const sameSides = (topo: PartTopo, p: PartEdge, q: PartEdge) =>
  (sameFace(topo, p.f[0], q.f[0]) && sameFace(topo, p.f[1], q.f[1])) ||
  (sameFace(topo, p.f[0], q.f[1]) && sameFace(topo, p.f[1], q.f[0]));

/**
 * The whole edge a person sees: the kernel makes a round rim out of two half circles, and may
 * leave a straight edge in touching pieces. Those pieces are always picked and changed together.
 */
export function wholeEdge(topo: PartTopo, index: number): number[] {
  const out = [index];
  for (const i of out) {
    const e = topo.edges[i]!;
    const ends = [e.pts[0]!, e.pts.at(-1)!];
    topo.edges.forEach((o, j) => {
      if (o.smooth || o.k !== e.k || o.k === 'curve' || out.includes(j)) return;
      if (!ends.some((p) => near(p, o.pts[0]!) || near(p, o.pts.at(-1)!))) return;
      if (sameSides(topo, e, o) && sameTrack(e.k, spanOf(e), spanOf(o))) out.push(j);
    });
  }
  return out;
}

export function makeEdgeRef(topo: PartTopo, index: number, sources: SourceSurface[]): EdgeRef {
  const e = topo.edges[index]!;
  const side = (j: 0 | 1): EdgeSide => {
    const s = sourcesOf(topo.faces[e.f[j]]!.surf, sources);
    return { n: round(e.n[j], 6), ...(s.length > 0 ? { s } : {}) };
  };
  const alike = topo.edges.filter((o) => !o.smooth && o.k === e.k && sameSides(topo, o, e));
  return {
    k: e.k,
    a: round(e.pts[0]!, 4),
    m: round(middle(e), 4),
    b: round(e.pts.at(-1)!, 4),
    ...(e.x ? { x: round(e.x, 6) } : {}),
    f: [side(0), side(1)],
    ...(alike.length === wholeEdge(topo, index).length ? { one: true as const } : {}),
  };
}

/** Three corners of triangle number `t`. */
function corners(m: FaceMesh, t: number): [V3, V3, V3] {
  const at = (k: number): V3 => {
    const i = m.triangles[t * 3 + k]! * 3;
    return [m.vertices[i]!, m.vertices[i + 1]!, m.vertices[i + 2]!];
  };
  return [at(0), at(1), at(2)];
}

/** The triangles of face `f`: first number and how many. */
export function faceTriangles(topo: PartTopo, f: number): [number, number] {
  const runs = topo.mesh.faces;
  return runs ? [(runs[f * 2] ?? 0) / 3, (runs[f * 2 + 1] ?? 0) / 3] : [0, 0];
}

/** Which face triangle number `t` belongs to, or −1. */
export function faceOfTriangle(topo: PartTopo, t: number): number {
  for (let f = 0; f < topo.faces.length; f++) {
    const [start, count] = faceTriangles(topo, f);
    if (t >= start && t < start + count) return f;
  }
  return -1;
}

/** Only for flat faces. */
export function makeFaceRef(
  topo: PartTopo,
  index: number,
  sources: SourceSurface[],
): FaceRef | null {
  const surf = topo.faces[index]?.surf;
  if (surf?.t !== 'plane') return null;
  // A point well inside: the middle of the biggest triangle.
  const [start, count] = faceTriangles(topo, index);
  let best: V3 | null = null;
  let size = 0;
  for (let t = start; t < start + count; t++) {
    const [a, b, c] = corners(topo.mesh, t);
    const area = len3(cross(sub3(b, a), sub3(c, a)));
    if (area > size) {
      size = area;
      best = scale3(add3(add3(a, b), c), 1 / 3);
    }
  }
  if (!best) return null;
  const s = sourcesOf(surf, sources);
  const alike = topo.faces.filter((_, i) => sameFace(topo, i, index));
  return {
    p: round(best, 4),
    n: round(surf.n, 6),
    ...(s.length > 0 ? { s } : {}),
    ...(alike.length === 1 ? { one: true as const } : {}),
  };
}

// --- Finding again --------------------------------------------------------------------------

/** 'gone': it isn't there. 'unsure': there are several and none is clearly the one. */
export type Found = { ok: true; at: number[] } | { ok: false; why: 'gone' | 'unsure' };

interface Circle {
  c: V3;
  r: number;
}
/** The circle through three points of an arc, or (a = b) through two opposite points. */
function circleOf(a: V3, m: V3, b: V3): Circle | null {
  if (near(a, b)) return { c: scale3(add3(a, m), 0.5), r: len3(sub3(a, m)) / 2 };
  const u = sub3(m, a);
  const v = sub3(b, a);
  const w = cross(u, v);
  const w2 = dot(w, w);
  if (!(w2 > 1e-12)) return null;
  const c = add3(
    a,
    scale3(add3(scale3(cross(w, u), dot(v, v)), scale3(cross(v, w), dot(u, u))), 1 / (2 * w2)),
  );
  return { c, r: len3(sub3(a, c)) };
}

interface Span {
  a: V3;
  m: V3;
  b: V3;
  x?: V3;
}
const spanOf = (e: PartEdge): Span => ({ a: e.pts[0]!, m: middle(e), b: e.pts.at(-1)!, x: e.x });

/** How much two edges overlap, as a part of the shorter one (0–1), wherever they are now. */
function overlap(k: EdgeRef['k'], old: Span, now: Span): number {
  if (k === 'line') {
    const d = unit3(sub3(now.b, now.a));
    if (!d) return 0;
    const [o0, o1] = [dot(old.a, d), dot(old.b, d)].sort((p, q) => p - q) as [number, number];
    const [n0, n1] = [dot(now.a, d), dot(now.b, d)].sort((p, q) => p - q) as [number, number];
    const short = Math.min(o1 - o0, n1 - n0);
    return short > 0 ? Math.max(0, Math.min(o1, n1) - Math.max(o0, n0)) / short : 0;
  }
  if (k === 'circle') {
    if (near(old.a, old.b) || near(now.a, now.b)) return 1; // a full circle covers any arc
    const [co, cn] = [circleOf(old.a, old.m, old.b), circleOf(now.a, now.m, now.b)];
    if (!co || !cn || !now.x) return 0;
    const u = unit3(sub3(now.a, cn.c))!;
    const v = cross(now.x, u);
    const TAU = Math.PI * 2;
    const angle = (p: V3, c: V3) => {
      const q = sub3(p, c);
      return (Math.atan2(dot(q, v), dot(q, u)) + TAU) % TAU;
    };
    // Each arc as start + sweep (counter-clockwise about the axis).
    const arc = (s: Span, c: V3): [number, number] => {
      const [a, m, b] = [angle(s.a, c), angle(s.m, c), angle(s.b, c)];
      const ab = (b - a + TAU) % TAU;
      return (m - a + TAU) % TAU <= ab ? [a, ab] : [b, TAU - ab];
    };
    const A = arc(old, co.c);
    const B = arc(now, cn.c);
    const [short, long] = A[1] < B[1] ? [A, B] : [B, A];
    const N = 24;
    let inside = 0;
    for (let i = 0; i < N; i++) {
      const t = short[0] + (short[1] * (i + 0.5)) / N;
      if ((t - long[0] + 2 * TAU) % TAU <= long[1]) inside++;
    }
    return inside / N;
  }
  const same =
    near(old.m, now.m, 0.05) &&
    ((near(old.a, now.a, 0.05) && near(old.b, now.b, 0.05)) ||
      (near(old.a, now.b, 0.05) && near(old.b, now.a, 0.05)));
  return same ? 1 : 0;
}

/** Do they lie on the same line or circle (not just side by side)? */
function sameTrack(k: EdgeRef['k'], p: Span, q: Span): boolean {
  if (k === 'line') {
    const d = unit3(sub3(q.b, q.a));
    return (
      !!d &&
      len3(cross(sub3(p.a, q.a), d)) <= SAME_MM * 2 &&
      len3(cross(sub3(p.b, q.a), d)) <= SAME_MM * 2
    );
  }
  if (k === 'circle') {
    const [a, b] = [circleOf(p.a, p.m, p.b), circleOf(q.a, q.m, q.b)];
    if (!a || !b || !p.x || !q.x) return false;
    // Three points rounded to 0.0001 mm place a short arc's middle only roughly.
    return near(a.c, b.c, 0.05) && Math.abs(a.r - b.r) <= 0.05 && Math.abs(dot(p.x, q.x)) > 0.9999;
  }
  return overlap('curve', p, q) === 1;
}

/** At least this much of the shorter edge must overlap to be (a piece of) the same edge. */
const MIN_OVERLAP = 0.5;

export function findEdge(ref: EdgeRef, topo: PartTopo, sources: SourceSurface[]): Found {
  const r = findPieces(ref, topo, sources);
  return r.ok ? { ok: true, at: [...new Set(r.at.flatMap((i) => wholeEdge(topo, i)))] } : r;
}

function findPieces(ref: EdgeRef, topo: PartTopo, sources: SourceSurface[]): Found {
  const sides = ref.f.map((s) => ({ n: s.n, now: surfacesNow(s.s, sources) }));
  const known = sides.every((s) => s.now.length > 0);
  const fits = (side: (typeof sides)[number], face: number, n: V3): boolean =>
    side.now.length > 0
      ? side.now.some((s) => sameSurface(s, topo.faces[face]!.surf) === 1)
      : dot(side.n, n) > 0.9999;
  const old: Span = ref;
  let found: number[] = [];
  topo.edges.forEach((e, i) => {
    if (e.smooth || e.k !== ref.k) return;
    const direct = fits(sides[0]!, e.f[0], e.n[0]) && fits(sides[1]!, e.f[1], e.n[1]);
    const swapped = fits(sides[0]!, e.f[1], e.n[1]) && fits(sides[1]!, e.f[0], e.n[0]);
    if (direct || swapped) found.push(i);
  });
  if (!known) found = found.filter((i) => sameTrack(ref.k, old, spanOf(topo.edges[i]!)));
  if (found.length === 0) return { ok: false, why: 'gone' };

  // It lay on several surfaces at once that have moved apart since: which one was meant?
  const apart = sides.some((s) => {
    const used = s.now.filter((surf) =>
      found.some((i) => topo.edges[i]!.f.some((f) => sameSurface(surf, topo.faces[f]!.surf) === 1)),
    );
    return used.length > 1;
  });
  if (apart) return { ok: false, why: 'unsure' };

  if (!(known && ref.one))
    found = found.filter((i) => overlap(ref.k, old, spanOf(topo.edges[i]!)) >= MIN_OVERLAP);
  if (found.length === 0) return { ok: false, why: 'gone' };

  // Several lines or circles between the same two surfaces (a flat side cut into a tube has
  // two): the one still in place, or one that is clearly the nearest.
  const tracks: number[][] = [];
  for (const i of found) {
    const t = tracks.find((g) =>
      sameTrack(ref.k, spanOf(topo.edges[i]!), spanOf(topo.edges[g[0]!]!)),
    );
    if (t) t.push(i);
    else tracks.push([i]);
  }
  if (tracks.length === 1) return { ok: true, at: found };
  const still = tracks.find((g) => sameTrack(ref.k, old, spanOf(topo.edges[g[0]!]!)));
  if (still) return { ok: true, at: still };
  const far = tracks
    .map((g) => ({ g, d: Math.min(...g.map((i) => len3(sub3(middle(topo.edges[i]!), ref.m)))) }))
    .sort((p, q) => p.d - q.d);
  return far[0]!.d * 2 < far[1]!.d ? { ok: true, at: far[0]!.g } : { ok: false, why: 'unsure' };
}

/** Is point p (on the face's plane) inside face `f`? */
export function faceHolds(topo: PartTopo, f: number, p: V3, n: V3): boolean {
  const [start, count] = faceTriangles(topo, f);
  for (let t = start; t < start + count; t++) {
    const [a, b, c] = corners(topo.mesh, t);
    const s = [
      dot(cross(sub3(b, a), sub3(p, a)), n),
      dot(cross(sub3(c, b), sub3(p, b)), n),
      dot(cross(sub3(a, c), sub3(p, c)), n),
    ];
    if (s.every((v) => v >= -1e-6) || s.every((v) => v <= 1e-6)) return true;
  }
  return false;
}

export function findFace(ref: FaceRef, topo: PartTopo, sources: SourceSurface[]): Found {
  let now = surfacesNow(ref.s, sources);
  // Nobody knows what made it: its plane must be exactly where it was.
  if (now.length === 0) now = [{ t: 'plane', n: ref.n, d: dot(ref.n, ref.p) }];
  const planes = now.filter((s) => topo.faces.some((f) => sameSurface(s, f.surf) === 1));
  if (planes.length === 0) return { ok: false, why: 'gone' };
  const plane = planes[0]!;
  if (planes.length > 1 || plane.t !== 'plane') return { ok: false, why: 'unsure' };
  const on = topo.faces.flatMap((f, i) => (sameSurface(plane, f.surf) === 1 ? [i] : []));
  if (on.length === 1 && ref.one) return { ok: true, at: on };
  const p = add3(ref.p, scale3(plane.n, plane.d - dot(plane.n, ref.p)));
  const holds = on.filter((i) => faceHolds(topo, i, p, plane.n));
  if (holds.length === 1) return { ok: true, at: holds };
  return { ok: false, why: on.length === 1 ? 'gone' : 'unsure' };
}

/** Every picked edge (or face) of a feature: where each one is now. Unreadable ones are 'gone'. */
export function findEdges(refs: unknown[], topo: PartTopo, sources: SourceSurface[]): Found[] {
  return refs.map((r) => (edgeRefOk(r) ? findEdge(r, topo, sources) : { ok: false, why: 'gone' }));
}
export function findFaces(refs: unknown[], topo: PartTopo, sources: SourceSurface[]): Found[] {
  return refs.map((r) => (faceRefOk(r) ? findFace(r, topo, sources) : { ok: false, why: 'gone' }));
}

/** The edges around a face that can be rounded. */
export const edgesOfFace = (topo: PartTopo, f: number): number[] =>
  topo.edges.flatMap((e, i) => (!e.smooth && e.f.includes(f) ? [i] : []));

/** The first triangle a ray hits (from `o` along `dir`, not necessarily unit), nearest first. */
export function rayMesh(m: FaceMesh, o: V3, dir: V3): { t: number; triangle: number } | null {
  const v = m.vertices;
  const tr = m.triangles;
  const [dx, dy, dz] = dir;
  let best = Infinity;
  let hit = -1;
  for (let i = 0; i + 2 < tr.length; i += 3) {
    const a = tr[i]! * 3;
    const b = tr[i + 1]! * 3;
    const c = tr[i + 2]! * 3;
    const ax = v[a]!;
    const ay = v[a + 1]!;
    const az = v[a + 2]!;
    const e1x = v[b]! - ax;
    const e1y = v[b + 1]! - ay;
    const e1z = v[b + 2]! - az;
    const e2x = v[c]! - ax;
    const e2y = v[c + 1]! - ay;
    const e2z = v[c + 2]! - az;
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const sx = o[0] - ax;
    const sy = o[1] - ay;
    const sz = o[2] - az;
    const u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const w = (dx * qx + dy * qy + dz * qz) / det;
    if (w < 0 || u + w > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t > 1e-9 && t < best) {
      best = t;
      hit = i / 3;
    }
  }
  return hit < 0 ? null : { t: best, triangle: hit };
}
