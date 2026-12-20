// Closed shapes ("profiles") in a teen sketch, checked before the CAD kernel sees them:
// every end joined, no lines crossing, nothing too small, and shapes inside shapes become
// holes (a shape inside a hole is solid again). Revolves also check that the shape stays on
// one side of its axis.
import { polygonArea, selfIntersects } from './outline';
import { arcGeom, arcPoint, distToSegment, pointMap, TAU, type ArcGeom } from './sketchGeom';
import { AXIS_X, AXIS_Y, type P2, type SketchItem, type SkEntity } from './teenTypes';

export type LoopSeg = { t: 'line'; to: P2 } | { t: 'arc'; to: P2; mid: P2 };
export type Loop =
  { kind: 'circle'; c: P2; r: number } | { kind: 'path'; start: P2; segs: LoopSeg[] };
export interface Region {
  outer: Loop;
  holes: Loop[];
}

export type SketchProblem =
  'empty' | 'open' | 'branch' | 'crossing' | 'tiny' | 'thin' | 'many' | 'axis' | 'bad';

export type ProfileResult =
  { ok: true; regions: Region[] } | { ok: false; problem: SketchProblem; at?: P2 };

/** Plain words for each problem (teen mode); `{s}` is the sketch's name. */
export const PROFILE_MESSAGES: Record<SketchProblem, string> = {
  empty: '{s} has no closed shape to use yet.',
  open: "{s} has loose ends, so its shape isn't closed. Join the ends of the lines.",
  branch: 'In {s} three or more lines meet at one point. Each shape must be a single loop.',
  crossing: 'Lines in {s} cross each other. Trim or move them so shapes only touch at their ends.',
  tiny: 'A shape in {s} is too small to build.',
  thin: 'A shape in {s} is too thin to build.',
  many: '{s} has too many lines in one shape.',
  axis: 'The shape in {s} crosses the line it spins around. Keep it on one side of the axis.',
  bad: "{s} can't be read.",
};

export const MAX_LOOP_SEGS = 200;
const MIN_BOX_MM = 0.2;
const MIN_AREA_MM2 = 0.05;
const MIN_WIDTH_MM = 0.05;
const TOUCH_MM = 0.005;

/** A loop as a closed polygon (no repeated end point). */
export function loopPolygon(l: Loop): P2[] {
  if (l.kind === 'circle') {
    const out: P2[] = [];
    const n = 72;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      out.push([l.c[0] + l.r * Math.cos(a), l.c[1] + l.r * Math.sin(a)]);
    }
    return out;
  }
  const out: P2[] = [l.start];
  let from = l.start;
  for (const s of l.segs) {
    if (s.t === 'arc') {
      const g = arcThroughMid(from, s.mid, s.to);
      if (g) {
        const n = Math.max(3, Math.ceil(Math.abs(g.sweep) / (Math.PI / 36)));
        for (let i = 1; i < n; i++) out.push(arcPoint(g, i / n));
      }
    }
    out.push(s.to);
    from = s.to;
  }
  out.pop(); // the last point is the start again
  return out;
}

function arcThroughMid(a: P2, mid: P2, b: P2): ArcGeom | null {
  const ax = a[0],
    ay = a[1],
    bx = mid[0],
    by = mid[1],
    cx = b[0],
    cy = b[1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  const mod = (x: number) => ((x % TAU) + TAU) % TAU;
  const a0 = Math.atan2(ay - uy, ax - ux);
  const am = Math.atan2(by - uy, bx - ux);
  const a1 = Math.atan2(cy - uy, cx - ux);
  const ccw = mod(am - a0) < mod(a1 - a0);
  const sweep = ccw ? mod(a1 - a0) : -mod(a0 - a1);
  return { c: [ux, uy], r, a0, sweep };
}

const usesPoints = (e: SkEntity): string[] => (e.t === 'circle' ? [e.c] : [e.a, e.b]);

/**
 * The closed shapes of a sketch, grouped into regions (an outside with its holes).
 * `axis`: a revolve's axis line; when it is a loose line (not part of a shape) it is left out.
 */
export function sketchRegions(sk: SketchItem, axis?: string): ProfileResult {
  try {
    const pts = pointMap(sk);
    let ents = sk.entities;
    if (axis && axis !== AXIS_X && axis !== AXIS_Y) {
      const ax = ents.find((e) => e.id === axis);
      if (ax && ax.t === 'line') {
        const deg = (id: string) =>
          ents.filter((e) => e.t !== 'circle' && (e.a === id || e.b === id)).length;
        if (deg(ax.a) < 2 || deg(ax.b) < 2) ents = ents.filter((e) => e.id !== axis);
      }
    }
    const loops: Loop[] = [];
    // Circles are shapes on their own.
    for (const e of ents) {
      if (e.t !== 'circle') continue;
      const c = pts.get(e.c);
      if (!c || !(e.r > 0)) return { ok: false, problem: 'bad' };
      loops.push({ kind: 'circle', c, r: e.r });
    }
    // Lines and arcs: every point must be used by exactly two of them.
    const edges = ents.filter((e): e is Exclude<SkEntity, { t: 'circle' }> => e.t !== 'circle');
    const byPoint = new Map<string, number[]>();
    edges.forEach((e, i) => {
      for (const p of usesPoints(e)) byPoint.set(p, [...(byPoint.get(p) ?? []), i]);
    });
    for (const [p, list] of byPoint) {
      if (list.length === 1) return { ok: false, problem: 'open', at: pts.get(p) };
      if (list.length > 2) return { ok: false, problem: 'branch', at: pts.get(p) };
    }
    const used = new Array<boolean>(edges.length).fill(false);
    for (let i = 0; i < edges.length; i++) {
      if (used[i]) continue;
      const first = edges[i]!;
      const startId = first.a;
      const start = pts.get(startId);
      if (!start) return { ok: false, problem: 'bad' };
      const segs: LoopSeg[] = [];
      let cur = i;
      let at = startId;
      for (let guard = 0; guard <= edges.length; guard++) {
        used[cur] = true;
        const e = edges[cur]!;
        const next = e.a === at ? e.b : e.a;
        const to = pts.get(next);
        if (!to) return { ok: false, problem: 'bad' };
        if (e.t === 'line') segs.push({ t: 'line', to });
        else {
          const a = pts.get(e.a)!;
          const b = pts.get(e.b)!;
          const g = arcGeom(a, b, e.r, e.ccw, e.big);
          if (!g) return { ok: false, problem: 'bad' };
          segs.push({ t: 'arc', to, mid: arcPoint(g, 0.5) });
        }
        at = next;
        if (at === startId) break;
        const nextEdge = (byPoint.get(at) ?? []).find((k) => k !== cur && !used[k]);
        if (nextEdge === undefined) return { ok: false, problem: 'open', at: pts.get(at) };
        cur = nextEdge;
      }
      if (at !== startId) return { ok: false, problem: 'open', at: pts.get(at) };
      if (segs.length > MAX_LOOP_SEGS) return { ok: false, problem: 'many' };
      loops.push({ kind: 'path', start, segs });
    }
    if (loops.length === 0) return { ok: false, problem: 'empty' };
    return regionsOf(loops);
  } catch {
    return { ok: false, problem: 'bad' };
  }
}

function bbox(p: P2[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of p) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

const orient = (a: P2, b: P2, c: P2) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function segsTouch(a: P2, b: P2, c: P2, d: P2): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0)))
    return true;
  return (
    Math.min(
      distToSegment(a, c, d),
      distToSegment(b, c, d),
      distToSegment(c, a, b),
      distToSegment(d, a, b),
    ) <= TOUCH_MM
  );
}

export function pointInPolygon(p: P2, poly: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

function regionsOf(loops: Loop[]): ProfileResult {
  const polys = loops.map(loopPolygon);
  const boxes = polys.map(bbox);
  const areas = polys.map((p) => Math.abs(polygonArea(p)));
  for (let i = 0; i < loops.length; i++) {
    const p = polys[i]!;
    const b = boxes[i]!;
    if (p.length < 3 || !p.every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])))
      return { ok: false, problem: 'bad' };
    if (loops[i]!.kind === 'path' && selfIntersects(p))
      return { ok: false, problem: 'crossing', at: p[0] };
    if (b.maxX - b.minX < MIN_BOX_MM || b.maxY - b.minY < MIN_BOX_MM || areas[i]! < MIN_AREA_MM2)
      return { ok: false, problem: 'tiny', at: p[0] };
    let perimeter = 0;
    for (let k = 0; k < p.length; k++) {
      const a = p[k]!;
      const c = p[(k + 1) % p.length]!;
      perimeter += Math.hypot(c[0] - a[0], c[1] - a[1]);
    }
    if ((2 * areas[i]!) / perimeter < MIN_WIDTH_MM) return { ok: false, problem: 'thin', at: p[0] };
  }
  // Shapes may sit inside each other but never cross or touch.
  for (let i = 0; i < loops.length; i++) {
    for (let j = i + 1; j < loops.length; j++) {
      const A = boxes[i]!;
      const B = boxes[j]!;
      if (A.maxX < B.minX - 1 || B.maxX < A.minX - 1 || A.maxY < B.minY - 1 || B.maxY < A.minY - 1)
        continue;
      const P = polys[i]!;
      const Q = polys[j]!;
      for (let a = 0; a < P.length; a++) {
        const p0 = P[a]!;
        const p1 = P[(a + 1) % P.length]!;
        for (let b = 0; b < Q.length; b++) {
          if (segsTouch(p0, p1, Q[b]!, Q[(b + 1) % Q.length]!))
            return { ok: false, problem: 'crossing', at: p0 };
        }
      }
    }
  }
  // Nesting: the smallest shape around each one is its parent; depth decides solid or hole.
  const parent = loops.map((_, i) => {
    let best = -1;
    for (let j = 0; j < loops.length; j++) {
      if (j === i || areas[j]! <= areas[i]!) continue;
      if (!pointInPolygon(polys[i]![0]!, polys[j]!)) continue;
      if (best < 0 || areas[j]! < areas[best]!) best = j;
    }
    return best;
  });
  const depth = (i: number): number => (parent[i]! < 0 ? 0 : 1 + depth(parent[i]!));
  const regions: Region[] = [];
  const regionOf = new Map<number, Region>();
  loops.forEach((l, i) => {
    if (depth(i) % 2 === 0) {
      const r = { outer: l, holes: [] as Loop[] };
      regions.push(r);
      regionOf.set(i, r);
    }
  });
  loops.forEach((l, i) => {
    if (depth(i) % 2 === 1) regionOf.get(parent[i]!)?.holes.push(l);
  });
  return { ok: true, regions };
}

/** The revolve axis in sketch coordinates: a point on it and its direction. */
export function axisLine(sk: SketchItem, axis: string): { p: P2; d: P2 } | null {
  if (axis === AXIS_X) return { p: [0, 0], d: [1, 0] };
  if (axis === AXIS_Y) return { p: [0, 0], d: [0, 1] };
  const e = sk.entities.find((x) => x.id === axis);
  if (!e || e.t !== 'line') return null;
  const pts = pointMap(sk);
  const a = pts.get(e.a);
  const b = pts.get(e.b);
  if (!a || !b) return null;
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return l > 1e-9 ? { p: a, d: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] } : null;
}

/** For a revolve: every shape must stay on one side of the axis (touching it is fine). */
export function regionsBesideAxis(regions: Region[], ax: { p: P2; d: P2 }): boolean {
  let min = Infinity;
  let max = -Infinity;
  for (const r of regions) {
    for (const l of [r.outer, ...r.holes]) {
      for (const q of loopPolygon(l)) {
        const s = (q[0] - ax.p[0]) * ax.d[1] - (q[1] - ax.p[1]) * ax.d[0];
        min = Math.min(min, s);
        max = Math.max(max, s);
      }
    }
  }
  const tol = 1e-6;
  if (min < -tol && max > tol) return false;
  return Math.max(Math.abs(min), Math.abs(max)) > MIN_BOX_MM;
}
