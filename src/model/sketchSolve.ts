// Sizes ("dimensions") in a teen sketch, without a general constraint solver.
//
// How it works: every point has an x and a y. Horizontal / vertical lines, line lengths
// and across / up-down distances are all simple "this x minus that x is so much" rules,
// one axis at a time. Rules on one axis join points into groups whose positions are
// fixed relative to each other (a weighted union-find). A group that holds the sketch
// origin is fully placed; any other group can still slide, and each such group is one
// size the teen has not set yet ("1 size missing"). Circles and arcs also need a radius.
//
// Typing a size adds one rule and moves the points that rule frees up: the group that was
// drawn first stays put and the rest moves (so a rectangle grows away from its first
// corner). A size that is already fixed by the others is refused (no over-sizing), so the
// rules never fight. A slanted line keeps its angle when its length is typed.
//
// Milestone 11: a sketch with parallel, perpendicular, equal or angle constraints is placed by
// the small solver in `sketchRules.ts` instead (`needsSolver`); everything else stays here.
import { dist2, pointMap, type PointMap } from './sketchGeom';
import { Decided, needsSolver, placeByRules } from './sketchRules';
import {
  ORIGIN_ID,
  type P2,
  type SketchItem,
  type SkDim,
  type SkEntity,
  type SkLine,
} from './teenTypes';

const TOL = 1e-6;
/** Shortest line a size may make. */
export const MIN_SKETCH_LEN = 0.01;
/** Farthest a sketch point may be from the sketch origin (mm). */
export const MAX_SKETCH_COORD = 5000;

type Axis = 'x' | 'y';

/** A weighted union-find: value(id) = value(root) + off(id). */
class Groups {
  private parent = new Map<string, string>();
  private off = new Map<string, number>();

  find(id: string): [string, number] {
    let root = id;
    let total = 0;
    const path: string[] = [];
    while (this.parent.has(root) && this.parent.get(root) !== root) {
      path.push(root);
      total += this.off.get(root) ?? 0;
      root = this.parent.get(root)!;
    }
    // Compress the path.
    let acc = total;
    for (const p of path) {
      const o = this.off.get(p) ?? 0;
      this.parent.set(p, root);
      this.off.set(p, acc);
      acc -= o;
    }
    return [root, total];
  }

  same(a: string, b: string): boolean {
    return this.find(a)[0] === this.find(b)[0];
  }

  /** value(b) − value(a) as fixed so far, or null when they are in different groups. */
  gap(a: string, b: string): number | null {
    const [ra, oa] = this.find(a);
    const [rb, ob] = this.find(b);
    return ra === rb ? ob - oa : null;
  }

  /** Make value(b) − value(a) = d. 'same' = already joined (consistent), 'conflict' = joined differently. */
  link(a: string, b: string, d: number): 'ok' | 'same' | 'conflict' {
    const [ra, oa] = this.find(a);
    const [rb, ob] = this.find(b);
    if (ra === rb)
      return Math.abs(ob - oa - d) <= 1e-6 * Math.max(1, Math.abs(d)) ? 'same' : 'conflict';
    this.parent.set(rb, ra);
    this.off.set(rb, oa + d - ob);
    if (!this.parent.has(ra)) this.parent.set(ra, ra);
    return 'ok';
  }
}

const sign = (v: number) => (v < 0 ? -1 : 1);

export interface AxisState {
  x: Groups;
  y: Groups;
  /** Per dimension id: did it join something new ('ok'), was it already fixed ('same'), or does it clash. */
  status: Map<string, 'ok' | 'same' | 'conflict'>;
}

function lineOf(sk: SketchItem, id: string): SkLine | null {
  const e = sk.entities.find((x) => x.id === id);
  return e && e.t === 'line' ? e : null;
}

function hvOf(sk: SketchItem, lineId: string): 'h' | 'v' | null {
  for (const c of sk.cons) {
    if (c.e === lineId && (c.t === 'h' || c.t === 'v')) return c.t;
  }
  return null;
}

/** Build the groups from the constraints and sizes (in order). Positions decide signs and angles. */
export function buildGroups(sk: SketchItem, pts: PointMap = pointMap(sk)): AxisState {
  const s: AxisState = { x: new Groups(), y: new Groups(), status: new Map() };
  const at = (id: string): P2 | undefined => pts.get(id);
  for (const c of sk.cons) {
    if (c.t !== 'h' && c.t !== 'v') continue; // the other kinds: sketchRules.ts
    const l = c.e ? lineOf(sk, c.e) : null;
    if (!l || !at(l.a) || !at(l.b)) continue;
    (c.t === 'h' ? s.y : s.x).link(l.a, l.b, 0);
  }
  for (const d of sk.dims) {
    s.status.set(d.id, applyDimRule(sk, s, d, at));
  }
  return s;
}

function applyDimRule(
  sk: SketchItem,
  s: AxisState,
  d: SkDim,
  at: (id: string) => P2 | undefined,
): 'ok' | 'same' | 'conflict' {
  if (d.t === 'r') return 'ok';
  if (d.t === 'dx' || d.t === 'dy') {
    const a = at(d.a);
    const b = at(d.b);
    if (!a || !b) return 'same';
    const k = d.t === 'dx' ? 0 : 1;
    const g = d.t === 'dx' ? s.x : s.y;
    return g.link(d.a, d.b, sign(b[k] - a[k]) * d.v);
  }
  const l = lineOf(sk, d.e);
  const a = l ? at(l.a) : undefined;
  const b = l ? at(l.b) : undefined;
  if (!l || !a || !b) return 'same';
  const hv = hvOf(sk, l.id);
  if (hv === 'h') return s.x.link(l.a, l.b, sign(b[0] - a[0]) * d.v);
  if (hv === 'v') return s.y.link(l.a, l.b, sign(b[1] - a[1]) * d.v);
  // A slanted line: if one axis is already fixed, the length fixes the other one.
  const gx = s.x.gap(l.a, l.b);
  const gy = s.y.gap(l.a, l.b);
  if (gx !== null && gy !== null) {
    return Math.abs(Math.hypot(gx, gy) - d.v) <= 1e-6 * Math.max(1, d.v) ? 'same' : 'conflict';
  }
  if (gx !== null) {
    if (Math.abs(gx) > d.v) return 'conflict';
    return s.y.link(l.a, l.b, sign(b[1] - a[1]) * Math.sqrt(d.v * d.v - gx * gx));
  }
  if (gy !== null) {
    if (Math.abs(gy) > d.v) return 'conflict';
    return s.x.link(l.a, l.b, sign(b[0] - a[0]) * Math.sqrt(d.v * d.v - gy * gy));
  }
  // Neither: keep the angle it was drawn at.
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  s.x.link(l.a, l.b, d.v * Math.cos(ang));
  s.y.link(l.a, l.b, d.v * Math.sin(ang));
  return 'ok';
}

/** Points that some entity uses (loose points don't count as missing sizes). */
export function usedPoints(sk: SketchItem): string[] {
  const used = new Set<string>();
  for (const e of sk.entities) {
    if (e.t === 'circle') used.add(e.c);
    else {
      used.add(e.a);
      used.add(e.b);
    }
  }
  used.delete(ORIGIN_ID);
  return sk.points.map((p) => p.id).filter((id) => used.has(id));
}

export type SolveFailure = 'conflict' | 'arc' | 'short' | 'far' | 'bad' | 'spoiled';

export const SOLVE_MESSAGES: Record<SolveFailure, string> = {
  conflict: "That size doesn't fit with the sizes you already set.",
  arc: 'An arc would be too small to reach both of its ends. Make its radius bigger first.',
  short: 'That would shrink a line to nothing.',
  far: 'That would put part of the sketch too far away.',
  bad: "That size can't be used.",
  spoiled:
    'That would make the shape fold over or cross itself. Drag its corners closer to the shape you want, then try again.',
};

export type SolveResult = { ok: true; sketch: SketchItem } | { ok: false; reason: SolveFailure };

/**
 * Move the points so every size and horizontal/vertical line holds. Points the rules leave
 * free stay where they are (each free group keeps its earliest-drawn point in place).
 */
export function solveSketch(sk: SketchItem): SolveResult {
  if (needsSolver(sk)) return solveByRules(sk);
  const pts = pointMap(sk);
  const g = buildGroups(sk, pts);
  for (const st of g.status.values())
    if (st === 'conflict') return { ok: false, reason: 'conflict' };

  const ids = [ORIGIN_ID, ...sk.points.map((p) => p.id)];
  const order = new Map(ids.map((id, i) => [id, i]));
  const next = new Map<string, P2>();
  for (const id of ids) next.set(id, [...(pts.get(id) ?? [0, 0])] as P2);

  for (const [axis, groups] of [
    ['x', g.x],
    ['y', g.y],
  ] as [Axis, Groups][]) {
    const k = axis === 'x' ? 0 : 1;
    // Each group's reference: the origin if it holds it, else its earliest point.
    const ref = new Map<string, string>();
    for (const id of ids) {
      const [root] = groups.find(id);
      const cur = ref.get(root);
      if (cur === undefined || (order.get(id) ?? 0) < (order.get(cur) ?? 0)) ref.set(root, id);
    }
    for (const id of ids) {
      if (id === ORIGIN_ID) continue;
      const [root, off] = groups.find(id);
      const r = ref.get(root)!;
      if (r === id) continue;
      const [, roff] = groups.find(r);
      const base = r === ORIGIN_ID ? 0 : pts.get(r)![k];
      next.get(id)![k] = base + off - roff;
    }
  }

  return finish(sk, next);
}

/** The same, always with the Milestone 11 solver (it can turn lines that have a size). */
export function solveByRules(sk: SketchItem, strict = false): SolveResult {
  const r = placeByRules(sk, strict);
  return r.ok ? finish(sk, r.points) : r;
}

/** Put the points in their new places and check that every line, arc and circle still works. */
export function finish(sk: SketchItem, next: PointMap): SolveResult {
  const radius = new Map<string, number>();
  for (const d of sk.dims) if (d.t === 'r') radius.set(d.e, d.v);

  const entities: SkEntity[] = [];
  for (const e of sk.entities) {
    if (e.t === 'circle') {
      entities.push(radius.has(e.id) ? { ...e, r: radius.get(e.id)! } : e);
      continue;
    }
    const a = next.get(e.a);
    const b = next.get(e.b);
    if (!a || !b) return { ok: false, reason: 'bad' };
    const len = dist2(a, b);
    if (len < MIN_SKETCH_LEN) return { ok: false, reason: 'short' };
    if (e.t === 'arc') {
      let r = radius.get(e.id) ?? e.r;
      if (r < len / 2 - TOL) {
        if (radius.has(e.id)) return { ok: false, reason: 'arc' };
        r = len / 2 + TOL; // an arc with no size of its own just becomes a half circle
      }
      entities.push({ ...e, r });
      continue;
    }
    entities.push(e);
  }

  const points = sk.points.map((p) => {
    const [x, y] = next.get(p.id)!;
    return { id: p.id, x: clean(x), y: clean(y) };
  });
  if (points.some((p) => !(Math.abs(p.x) <= MAX_SKETCH_COORD && Math.abs(p.y) <= MAX_SKETCH_COORD)))
    return { ok: false, reason: 'far' };
  for (const e of entities) {
    if (e.t !== 'line' && !(e.r > MIN_SKETCH_LEN / 2 && e.r < MAX_SKETCH_COORD))
      return { ok: false, reason: 'bad' };
  }
  return { ok: true, sketch: { ...sk, points, entities } };
}

/** Round off floating-point dust (1e-9 mm) so sizes stay tidy in the file. */
function clean(v: number): number {
  const r = Math.round(v * 1e9) / 1e9;
  return Object.is(r, -0) ? 0 : r;
}

// --- What is still missing ----------------------------------------------------------------

export interface SketchStatus {
  /** Sizes still missing (each free group on each axis, plus every circle/arc without a radius). */
  missing: number;
  /** One plain sentence about what to set next ('' when nothing is missing). */
  hint: string;
  /** Entities that are not fully sized (shown in orange). */
  under: Set<string>;
  /** Lines whose length is already fixed by the sizes (no "?" on them). */
  lengthFixed: Set<string>;
  /** Circles and arcs with a radius size. */
  radiusSet: Set<string>;
  /** Is this point's x / y pinned to the origin by the sizes? */
  xFixed: (id: string) => boolean;
  yFixed: (id: string) => boolean;
  /** Is the distance between two points decided, across (0) or up/down (1)? */
  gapFixed: (a: string, b: string, axis: 0 | 1) => boolean;
}

/** What the rules decide: the same questions for both ways of solving. */
interface Known {
  gap: (a: string, b: string, axis: 0 | 1) => boolean;
  length: (e: SkLine) => boolean;
  /** Free groups on each axis (or free numbers) among these points. */
  free: (used: string[]) => number;
}

function knownByGroups(sk: SketchItem): Known {
  const g = buildGroups(sk);
  const of = (axis: 0 | 1) => (axis === 0 ? g.x : g.y);
  const gap: Known['gap'] = (a, b, axis) => a === b || of(axis).same(a, b);
  return {
    gap,
    length: (e) => gap(e.a, e.b, 0) && gap(e.a, e.b, 1),
    free: (used) => {
      let n = 0;
      for (const axis of [0, 1] as const) {
        const roots = new Set<string>();
        for (const id of used) if (!gap(id, ORIGIN_ID, axis)) roots.add(of(axis).find(id)[0]);
        n += roots.size;
      }
      return n;
    },
  };
}

function knownByRules(sk: SketchItem): Known {
  const d = new Decided(sk, true);
  return {
    gap: (a, b, axis) => d.gap(a, b, axis),
    length: (e) => d.length(e.id),
    free: (used) => d.free(used),
  };
}

export function sketchStatus(sk: SketchItem): SketchStatus {
  const known = needsSolver(sk) ? knownByRules(sk) : knownByGroups(sk);
  const xFixed = (id: string) => known.gap(id, ORIGIN_ID, 0);
  const yFixed = (id: string) => known.gap(id, ORIGIN_ID, 1);
  const radiusSet = new Set(sk.dims.filter((d) => d.t === 'r').map((d) => d.e));
  const lengthFixed = new Set<string>();
  const under = new Set<string>();
  let lines = 0;
  let circles = 0;
  let arcs = 0;
  for (const e of sk.entities) {
    if (e.t === 'line') {
      if (known.length(e)) lengthFixed.add(e.id);
      else lines++;
    }
    const ends = e.t === 'circle' ? [e.c] : [e.a, e.b];
    const placed = ends.every((p) => xFixed(p) && yFixed(p));
    const sized = e.t === 'line' || radiusSet.has(e.id);
    if (e.t === 'circle' && !sized) circles++;
    if (e.t === 'arc' && !sized) arcs++;
    if (!placed || !sized) under.add(e.id);
  }
  const missing = known.free(usedPoints(sk)) + circles + arcs;
  let hint = '';
  if (missing > 0) {
    if (lines > 0) hint = lines === 1 ? "set the line's length" : 'set the lengths of the lines';
    else if (circles > 0) hint = circles === 1 ? "set the circle's diameter" : 'set the diameters';
    else if (arcs > 0) hint = arcs === 1 ? "set the arc's radius" : "set the arcs' radii";
    else hint = 'set how far it is from the origin';
  }
  return { missing, hint, under, lengthFixed, radiusSet, xFixed, yFixed, gapFixed: known.gap };
}
