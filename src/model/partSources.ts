// Milestone 9: which drawn thing made a surface of the part. Every flat or round surface an
// extrude, cut, revolve or kid shape makes can be worked out from its sketch and sizes alone:
// "the end of Extrude 1", "the side drawn as line e2 of Extrude 1". A picked edge remembers
// the two surfaces it lies between this way, so when an earlier size is edited the same edge
// is found again at its new place. Pure geometry: no kernel, no kernel face numbers.
import type { FeatureTree } from './featureTree';
import { circularMoves, mirrorMove, moveSurface, rowMoves, TOWARD, type NamedMove } from './copies';
import { shapeFrame } from './geometry';
import { mulVec } from './rotation';
import {
  add3,
  arcGeom,
  BASE_PLANES,
  cross,
  dot,
  len3,
  planeOnFace,
  pointMap,
  scale3,
  sub3,
  toWorld,
  unit3,
} from './sketchGeom';
import { axisLine } from './sketchProfile';
import {
  activeItems,
  copiedIds,
  findSketch,
  isCopyFeature,
  isFeature,
  teenItems,
} from './teenTree';
import type {
  AxisRef,
  ChamferItem,
  CopyFeature,
  FaceRef,
  FilletItem,
  HoleItem,
  RowStep,
  SketchFeature,
  SketchItem,
  SketchPlane,
  SurfaceSource,
  TextItem,
  V3,
} from './teenTypes';
import { MAX_COPIES } from './teenTypes';
import { edgeRefOk, faceRefOk } from './refCheck';

/** A surface: a flat plane (n·x = d, n = the way it faces), or a round tube side (a point on
 * its axis, the axis direction, the radius; o = 1 facing away from the axis, −1 toward it). */
export type Surface =
  | { t: 'plane'; n: V3; d: number }
  | { t: 'tube'; c: V3; x: V3; r: number; o: 1 | -1 }
  | { t: 'other' };

export interface SourceSurface {
  i: string;
  p: string;
  surf: Surface;
}

/** Closer than this (mm) is the same place. */
export const SAME_MM = 0.01;
const SAME_DIR = 1 - 1e-6;
/** Never more surfaces than this (a guard for huge parts; the rest just isn't known). */
const MAX_SOURCES = 4000;

const planeAt = (p: V3, n: V3): Surface => ({ t: 'plane', n, d: dot(n, p) });

/** The same surface: 1 facing the same way, −1 the opposite way, 0 not the same. */
export function sameSurface(a: Surface, b: Surface): 1 | -1 | 0 {
  if (a.t === 'plane' && b.t === 'plane') {
    const c = dot(a.n, b.n);
    if (Math.abs(c) < SAME_DIR) return 0;
    const o = c > 0 ? 1 : -1;
    return Math.abs(a.d - o * b.d) <= SAME_MM ? o : 0;
  }
  if (a.t === 'tube' && b.t === 'tube') {
    if (Math.abs(a.r - b.r) > SAME_MM || Math.abs(dot(a.x, b.x)) < SAME_DIR) return 0;
    if (len3(cross(sub3(b.c, a.c), a.x)) > SAME_MM) return 0;
    return a.o === b.o ? 1 : -1;
  }
  return 0;
}

/** The surface facing the other way. */
export function flipSurface(s: Surface): Surface {
  if (s.t === 'plane') return { t: 'plane', n: scale3(s.n, -1), d: -s.d };
  if (s.t === 'tube') return { ...s, o: s.o === 1 ? -1 : 1 };
  return s;
}

function turnAbout(v: V3, x: V3, rad: number): V3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return add3(add3(scale3(v, c), scale3(cross(x, v), s)), scale3(x, dot(x, v) * (1 - c)));
}

function sketchPlane(sk: SketchItem): SketchPlane | null {
  const n = unit3(sk.plane.n);
  const x = unit3(sk.plane.x);
  return n && x ? { o: sk.plane.o, n, x } : null;
}

/** The sides an extrude or cut pulls out of a sketch's lines, arcs and circles. */
function sideSurfaces(sk: SketchItem, pl: SketchPlane): [string, Surface][] {
  const pts = pointMap(sk);
  const out: [string, Surface][] = [];
  for (const e of sk.entities) {
    if (e.t === 'circle') {
      const c = pts.get(e.c);
      if (c) out.push([e.id, { t: 'tube', c: toWorld(pl, c), x: pl.n, r: e.r, o: 1 }]);
      continue;
    }
    const a = pts.get(e.a);
    const b = pts.get(e.b);
    if (!a || !b) continue;
    if (e.t === 'arc') {
      const g = arcGeom(a, b, e.r, e.ccw, e.big);
      if (g) out.push([e.id, { t: 'tube', c: toWorld(pl, g.c), x: pl.n, r: g.r, o: 1 }]);
      continue;
    }
    const wa = toWorld(pl, a);
    const n = unit3(cross(sub3(toWorld(pl, b), wa), pl.n));
    if (n) out.push([e.id, planeAt(wa, n)]);
  }
  return out;
}

function spunSurfaces(sk: SketchItem, pl: SketchPlane, f: SketchFeature): [string, Surface][] {
  if (f.kind !== 'revolve') return [];
  const ax = axisLine(sk, f.axis);
  if (!ax) return [];
  const c = toWorld(pl, ax.p);
  const x = unit3(sub3(toWorld(pl, [ax.p[0] + ax.d[0], ax.p[1] + ax.d[1]]), c));
  if (!x) return [];
  const pts = pointMap(sk);
  const out: [string, Surface][] = [];
  for (const e of sk.entities) {
    if (e.t !== 'line') continue; // spun arcs make balls and rings: not a flat or tube side
    const a = pts.get(e.a);
    const b = pts.get(e.b);
    if (!a || !b) continue;
    const wa = toWorld(pl, a);
    const d = unit3(sub3(toWorld(pl, b), wa));
    if (!d) continue;
    const along = Math.abs(dot(d, x));
    if (along < 1e-6) out.push([e.id, planeAt(wa, x)]);
    else if (along > SAME_DIR) {
      const r = len3(cross(sub3(wa, c), x));
      if (r > 1e-6) out.push([e.id, { t: 'tube', c, x, r, o: 1 }]);
    }
  }
  if (f.angle < 360) {
    out.push(['start', planeAt(c, scale3(pl.n, -1))]);
    out.push(['end', planeAt(c, turnAbout(pl.n, x, (f.angle * Math.PI) / 180))]);
  }
  return out;
}

/** The surfaces a feature made from a sketch gives the part. */
function featureSurfaces(tree: FeatureTree, f: SketchFeature): SourceSurface[] {
  const sk = findSketch(tree, f.sketch);
  const pl = sk && sketchPlane(sk);
  if (!sk || !pl) return [];
  let list: [string, Surface][];
  if (f.kind === 'revolve') list = spunSurfaces(sk, pl, f);
  else {
    list = sideSurfaces(sk, pl);
    const at = (h: number) => add3(pl.o, scale3(pl.n, h));
    const neg = scale3(pl.n, -1);
    if (f.kind === 'extrude') {
      if (f.both) {
        list.push(['end', planeAt(at(f.depth / 2), pl.n)]);
        list.push(['start', planeAt(at(-f.depth / 2), neg)]);
      } else {
        list.push(['end', planeAt(at(f.flip ? -f.depth : f.depth), f.flip ? neg : pl.n)]);
        list.push(['start', planeAt(pl.o, f.flip ? pl.n : neg)]);
      }
    } else if (!f.through) {
      // Only the cut's floor. Its start lies on the sketch's face, which something else made.
      list.push(['end', planeAt(at(f.flip ? f.depth : -f.depth), f.flip ? neg : pl.n)]);
    }
  }
  return list.map(([p, surf]) => ({ i: f.id, p, surf }));
}

/** Flat and tube surfaces of the kid shapes in a mixed part (they are joined first). */
function kidSurfaces(tree: FeatureTree): SourceSurface[] {
  const out: SourceSurface[] = [];
  for (const f of tree.features) {
    if (f.mode !== 'solid') continue;
    const fr = shapeFrame(f);
    const dir = (x: number, y: number, z: number): V3 => {
      const v = mulVec(fr.m, { x, y, z });
      return [v.x, v.y, v.z];
    };
    const at = (x: number, y: number, z: number): V3 =>
      add3(dir(x, y, z), [fr.t.x, fr.t.y, fr.t.z]);
    const add = (p: string, surf: Surface) => out.push({ i: f.id, p, surf });
    const height =
      f.kind === 'box'
        ? f.size.z
        : f.kind === 'text'
          ? f.thickness
          : f.kind === 'sphere'
            ? null
            : f.height;
    if (height !== null) {
      add('start', planeAt(at(0, 0, 0), dir(0, 0, -1)));
      add('end', planeAt(at(0, 0, height), dir(0, 0, 1)));
    }
    if (f.kind === 'box') {
      const { x, y } = f.size;
      add('x+', planeAt(at(x / 2, 0, 0), dir(1, 0, 0)));
      add('x-', planeAt(at(-x / 2, 0, 0), dir(-1, 0, 0)));
      add('y+', planeAt(at(0, y / 2, 0), dir(0, 1, 0)));
      add('y-', planeAt(at(0, -y / 2, 0), dir(0, -1, 0)));
    } else if (f.kind === 'cylinder') {
      add('side', { t: 'tube', c: at(0, 0, 0), x: dir(0, 0, 1), r: f.diameter / 2, o: 1 });
    }
  }
  return out;
}

/** The insides a shell adds: every surface so far, moved in by the wall's thickness (both
 * ways, because which side has the material isn't known here). */
function shellSurfaces(id: string, t: number, sofar: SourceSurface[]): SourceSurface[] {
  const out: SourceSurface[] = [];
  for (const s of sofar) {
    for (const [sign, by] of [
      ['+', t],
      ['-', -t],
    ] as const) {
      const p = `${s.i}/${s.p}${sign}`;
      if (s.surf.t === 'plane') out.push({ i: id, p, surf: { ...s.surf, d: s.surf.d + by } });
      else if (s.surf.t === 'tube' && s.surf.r + by > 0)
        out.push({ i: id, p, surf: { ...s.surf, r: s.surf.r + by } });
    }
  }
  return out;
}

/** The point where three planes meet, or null when two of them are parallel. */
function meet(a: V3, da: number, b: V3, db: number, c: V3, dc: number): V3 | null {
  const bc = cross(b, c);
  const det = dot(a, bc);
  if (Math.abs(det) < 1e-9) return null;
  return scale3(
    add3(add3(scale3(bc, da), scale3(cross(c, a), db)), scale3(cross(a, b), dc)),
    1 / det,
  );
}

/**
 * The rounding (or slant) a fillet or chamfer leaves on a straight edge between two flat
 * sides. Both ways round, because an outside and an inside corner look the same from here.
 * It is named after the picked edge's middle, never its number in the list: unpicking another
 * edge must not make this name mean a different one.
 */
function dressedSurfaces(f: FilletItem | ChamferItem, sofar: SourceSurface[]): SourceSurface[] {
  const out: SourceSurface[] = [];
  for (const e of f.edges) {
    if (!edgeRefOk(e) || e.k !== 'line') continue;
    const [p, q] = e.f.map((side): Surface => {
      const now = surfacesNow(side.s, sofar);
      return now[0] ?? planeAt(e.m, side.n);
    }) as [Surface, Surface];
    if (p.t !== 'plane' || q.t !== 'plane') continue;
    const x = unit3(cross(p.n, q.n));
    if (!x) continue;
    for (const [sign, by] of [
      ['+', -1],
      ['-', 1],
    ] as const) {
      const name = `${e.m.join(',')}${sign}`;
      if (f.kind === 'fillet') {
        const c = meet(p.n, p.d + by * f.r, q.n, q.d + by * f.r, x, 0);
        if (c)
          out.push({ i: f.id, p: name, surf: { t: 'tube', c, x, r: f.r, o: by < 0 ? 1 : -1 } });
        continue;
      }
      const corner = meet(p.n, p.d, q.n, q.d, x, 0);
      const n = unit3(add3(p.n, q.n));
      const along = unit3(sub3(q.n, scale3(p.n, dot(p.n, q.n)))); // in side p, across the edge
      if (corner && n && along)
        out.push({ i: f.id, p: name, surf: planeAt(add3(corner, scale3(along, by * f.d)), n) });
    }
  }
  return out;
}

// --- Holes and copies (Milestone 9b) --------------------------------------------------------

/** The plane a picked flat face lies on now, going by what made it. */
export function facePlaneNow(ref: FaceRef, sofar: SourceSurface[]): { n: V3; d: number } {
  const now = surfacesNow(ref.s, sofar).find((s) => s.t === 'plane');
  return now?.t === 'plane' ? { n: now.n, d: now.d } : { n: ref.n, d: dot(ref.n, ref.p) };
}

/** Across and up on a face, for the holes in it: like a sketch started on that face. */
export const holePlane = (f: { n: V3; d: number }): SketchPlane | null =>
  planeOnFace(scale3(f.n, f.d), f.n);

/** Each hole's round side, its floor, and the pocket for a screw head. (A slope is a cone:
 * not a flat or tube side.) */
function holeSurfaces(f: HoleItem, sofar: SourceSurface[]): SourceSurface[] {
  const pl = faceRefOk(f.face) ? holePlane(facePlaneNow(f.face, sofar)) : null;
  if (!pl) return [];
  const out: SourceSurface[] = [];
  for (const s of f.at) {
    const c = toWorld(pl, [s.x, s.y]);
    const add = (p: string, surf: Surface) => out.push({ i: f.id, p: `${s.id}${p}`, surf });
    add('', { t: 'tube', c, x: pl.n, r: f.d / 2, o: 1 });
    if (!f.through) add('/end', planeAt(add3(c, scale3(pl.n, -f.depth)), pl.n));
    if (f.top?.t !== 'bore') continue;
    add('/top', { t: 'tube', c, x: pl.n, r: f.top.d / 2, o: 1 });
    add('/step', planeAt(add3(c, scale3(pl.n, -f.top.h)), pl.n));
  }
  return out;
}

/** The flat fronts of raised letters, or the floor of cut ones. (Their sides aren't known here.) */
function textSurfaces(f: TextItem, sofar: SourceSurface[]): SourceSurface[] {
  if (!f.on) return [];
  let pl: { n: V3; d: number };
  if ('base' in f.on) pl = { n: BASE_PLANES[f.on.base].n, d: 0 };
  else if (faceRefOk(f.on.face)) pl = facePlaneNow(f.on.face, sofar);
  else return [];
  const at = (h: number) => scale3(pl.n, pl.d + h);
  const end = planeAt(at(f.cut ? -f.depth : f.depth), pl.n);
  const out: SourceSurface[] = [{ i: f.id, p: 'end', surf: end }];
  if ('base' in f.on && !f.cut)
    out.push({ i: f.id, p: 'start', surf: planeAt(at(0), scale3(pl.n, -1)) });
  return out;
}

/** The line a circular pattern turns around now, or null when the round side it was picked
 * from isn't made any more. */
export function axisNow(a: AxisRef, sofar: SourceSurface[]): { o: V3; x: V3 } | null {
  if (a.s && a.s.length > 0) {
    const now = surfacesNow(a.s, sofar).find((s) => s.t === 'tube');
    // The surface may point along its axis either way: keep turning the way it did.
    return now?.t === 'tube'
      ? { o: now.c, x: dot(now.x, a.x) < 0 ? scale3(now.x, -1) : now.x }
      : null;
  }
  const x = unit3(a.x);
  return x && { o: a.o, x };
}

/** Where every copy goes. Null: what it turns around is gone. The numbers must be checked. */
export function movesOf(f: CopyFeature, sofar: SourceSurface[]): NamedMove[] | null {
  if (f.kind === 'pattern') return rowMoves(f);
  if (f.kind === 'circular') {
    const a = axisNow(f.axis, sofar);
    return a && circularMoves(a.o, a.x, f);
  }
  if ('base' in f.plane) return [mirrorMove(BASE_PLANES[f.plane.base].n, 0)];
  const face = facePlaneNow(f.plane.face, sofar);
  return [mirrorMove(face.n, face.d)];
}

/** The copies' surfaces: "the side drawn as line e2 of Extrude 1, in the third copy". */
function copySurfaces(tree: FeatureTree, f: CopyFeature, sofar: SourceSurface[]): SourceSurface[] {
  const from = f.kind === 'mirror' && f.whole ? null : copiedIds(teenItems(tree), f.of);
  const copied = sofar.filter((s) => !from || from.has(s.i));
  const out: SourceSurface[] = [];
  for (const { key, move } of movesOf(f, sofar) ?? []) {
    if (out.length > MAX_SOURCES) break;
    for (const s of copied)
      out.push({ i: f.id, p: `${key}/${s.i}/${s.p}`, surf: moveSurface(move, s.surf) });
  }
  return out;
}

/** Can its copies be worked out at all? (A damaged one is explained by the engine.) */
function copyReadable(f: CopyFeature): boolean {
  const row = (r: RowStep) => r.to in TOWARD && r.n <= MAX_COPIES + 1 && Number.isFinite(r.gap);
  if (f.kind === 'pattern') return row(f.a) && (!f.b || row(f.b));
  if (f.kind === 'circular') return f.n <= MAX_COPIES + 1 && Number.isFinite(f.angle);
  return 'base' in f.plane || faceRefOk(f.plane.face);
}

/** Every known surface of the part made by the items of this tree that are built. */
export function sourceSurfaces(tree: FeatureTree): SourceSurface[] {
  const out = kidSurfaces(tree);
  for (const x of activeItems(tree)) {
    if (out.length > MAX_SOURCES) break;
    if (!isFeature(x) || x.suppressed) continue;
    if (x.kind === 'shell') out.push(...shellSurfaces(x.id, x.t, out));
    else if (x.kind === 'fillet' || x.kind === 'chamfer') out.push(...dressedSurfaces(x, out));
    else if (x.kind === 'hole') out.push(...holeSurfaces(x, out));
    else if (x.kind === 'text') out.push(...textSurfaces(x, out));
    else if (isCopyFeature(x)) out.push(...(copyReadable(x) ? copySurfaces(tree, x, out) : []));
    else out.push(...featureSurfaces(tree, x));
  }
  return out;
}

const MAX_NAMES = 4;

/** What made this surface (several when they lie on top of each other). */
export function sourcesOf(surf: Surface, all: SourceSurface[]): SurfaceSource[] {
  const out: SurfaceSource[] = [];
  for (const s of all) {
    const o = sameSurface(surf, s.surf);
    if (o !== 0) out.push({ i: s.i, p: s.p, o });
    if (out.length >= MAX_NAMES) break;
  }
  return out;
}

/** Where those sources' surfaces are now (each different one once). Empty = none is left. */
export function surfacesNow(src: SurfaceSource[] | undefined, all: SourceSurface[]): Surface[] {
  const out: Surface[] = [];
  for (const s of src ?? []) {
    const hit = all.find((x) => x.i === s.i && x.p === s.p);
    if (!hit) continue;
    const surf = s.o === 1 ? hit.surf : flipSurface(hit.surf);
    if (!out.some((x) => sameSurface(x, surf) === 1)) out.push(surf);
  }
  return out;
}
