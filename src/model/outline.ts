// Drawn outlines (the "Draw and pull up" shapes): plain maths on plain data.
// An outline is a path of straight lines and arcs that comes back to its start, or a circle.
// Everything is checked here, before the CAD kernel ever sees it.
//
// Curves are arcs of a circle through three points: where the side starts, a "via" dot the
// child can drag, and where it ends. Simple for a child to control, and exact for the kernel.
// Units are mm, X to the right, Y away from you (Z is up, so the floor is X/Y).
import type { Draft, OutlineShape, Pt, Seg } from './featureTree';
import { MAX_OUTLINE_MM, MAX_SEGMENTS, isNum, isPt, type OutlineProblem } from './outlineBasics';

export { MAX_OUTLINE_MM, MAX_SEGMENTS, OUTLINE_MESSAGES, isGoodDraft } from './outlineBasics';
export type { OutlineProblem } from './outlineBasics';

export const MIN_OUTLINE_MM = 2; // each side of the box around it
export const MIN_OUTLINE_AREA_MM2 = 4;
export const MIN_OUTLINE_WIDTH_MM = 0.5; // 2 × area / perimeter: thinner than this is a sliver
/** Dots closer than this are the same dot. */
export const SAME_POINT_MM = 0.01;
/** A curve whose middle dot is closer to the straight line than this is just a line. */
export const FLAT_CURVE_MM = 0.05;
const MAX_ARC_RADIUS_MM = 100_000;

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const samePt = (a: Pt, b: Pt, tol = SAME_POINT_MM) => dist(a, b) <= tol;

/** Distance of `p` from the infinite line through a and b. */
function distFromLine(p: Pt, a: Pt, b: Pt): number {
  const len = dist(a, b);
  if (len === 0) return dist(p, a);
  return Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
}

// --- Arcs ----------------------------------------------------------------------------

interface Arc {
  cx: number;
  cy: number;
  r: number;
  a0: number;
  /** Signed sweep in radians (negative = clockwise). */
  sweep: number;
}

/** The circle through three points, from `a` through `via` to `b`. Null if they're in a line. */
export function arcThrough(a: Pt, via: Pt, b: Pt): Arc | null {
  const [ax, ay] = a;
  const [bx, by] = via;
  const [cx, cy] = b;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (!isNum(d) || Math.abs(d) < 1e-9) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  if (!isNum(r) || r > MAX_ARC_RADIUS_MM || r < 1e-6) return null;
  const a0 = Math.atan2(ay - uy, ax - ux);
  const av = Math.atan2(by - uy, bx - ux);
  const a1 = Math.atan2(cy - uy, cx - ux);
  const TAU = Math.PI * 2;
  const mod = (x: number) => ((x % TAU) + TAU) % TAU;
  const dv = mod(av - a0);
  const d1 = mod(a1 - a0);
  const sweep = dv < d1 ? d1 : d1 - TAU; // counter-clockwise if `via` comes first
  return { cx: ux, cy: uy, r, a0, sweep };
}

const ARC_STEP = (10 * Math.PI) / 180;

/** Points along a side, not including its start, including its end. */
function flattenSeg(from: Pt, seg: Seg): Pt[] {
  if (seg.t === 'line') return [seg.to];
  const arc = arcThrough(from, seg.via, seg.to);
  if (!arc) return [seg.to];
  const n = Math.max(2, Math.ceil(Math.abs(arc.sweep) / ARC_STEP));
  const out: Pt[] = [];
  for (let i = 1; i < n; i++) {
    const a = arc.a0 + (arc.sweep * i) / n;
    out.push([arc.cx + arc.r * Math.cos(a), arc.cy + arc.r * Math.sin(a)]);
  }
  out.push(seg.to);
  return out;
}

/** A path as a closed polygon (no repeated end point). A circle is 64 points. */
export function flatten(shape: OutlineShape): Pt[] {
  if (shape.type === 'circle') {
    const pts: Pt[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      pts.push([shape.radius * Math.cos(a), shape.radius * Math.sin(a)]);
    }
    return pts;
  }
  const pts: Pt[] = [shape.start];
  let from = shape.start;
  for (const seg of shape.segs) {
    pts.push(...flattenSeg(from, seg));
    from = seg.to;
  }
  if (pts.length > 1 && samePt(pts[0]!, pts[pts.length - 1]!)) pts.pop();
  return pts;
}

/** Same as flatten but for an unfinished drawing (open: no closing side). */
export function flattenOpen(d: Draft): Pt[] {
  const pts: Pt[] = [d.start];
  let from = d.start;
  for (const seg of d.segs) {
    pts.push(...flattenSeg(from, seg));
    from = seg.to;
  }
  return pts;
}

export function polygonArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export interface Box2 {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bounds2(pts: Pt[]): Box2 {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** The box around the outline (relative to the shape's position). Never throws; zero box if broken. */
export function outlineBox(shape: OutlineShape): Box2 {
  if (typeof shape !== 'object' || shape === null) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  if (shape.type === 'circle') {
    const r = isNum(shape.radius) ? shape.radius : 0;
    return { minX: -r, minY: -r, maxX: r, maxY: r };
  }
  try {
    const b = bounds2(flatten(shape));
    return isNum(b.minX + b.maxX + b.minY + b.maxY) ? b : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  } catch {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
}

/** Is the point inside the outline (relative to its position)? */
export function pointInOutline(shape: OutlineShape, x: number, y: number, eps = 0): boolean {
  if (shape.type === 'circle') return Math.hypot(x, y) <= shape.radius + eps;
  const pts = flatten(shape);
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  if (inside || eps <= 0) return inside;
  // Close to the edge counts as on it.
  for (let i = 0; i < pts.length; i++) {
    if (distToSegment([x, y], pts[i]!, pts[(i + 1) % pts.length]!) <= eps) return true;
  }
  return false;
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

// --- Crossing test --------------------------------------------------------------------

function segDistance(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (properCross(a, b, c, d)) return 0;
  return Math.min(
    distToSegment(a, c, d),
    distToSegment(b, c, d),
    distToSegment(c, a, b),
    distToSegment(d, a, b),
  );
}

const orient = (a: Pt, b: Pt, c: Pt) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function properCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

/**
 * Does the polygon cross or touch itself (or fold back on itself)? `closed`: the last
 * point joins up with the first (an open drawing in progress is not closed).
 */
export function selfIntersects(pts: Pt[], closed = true): boolean {
  const n = pts.length;
  const edges = closed ? n : n - 1;
  const TOUCH = 0.02; // mm: closer than this counts as touching
  for (let i = 0; i < edges; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    // Next edge: only a fold back (a spike) can be wrong here.
    if (closed || i + 2 < n) {
      const c = pts[(i + 2) % n]!;
      const e1x = b[0] - a[0];
      const e1y = b[1] - a[1];
      const e2x = c[0] - b[0];
      const e2y = c[1] - b[1];
      const cr = e1x * e2y - e1y * e2x;
      const dt = e1x * e2x + e1y * e2y;
      if (dt < 0 && Math.abs(cr) <= 1e-9 * Math.hypot(e1x, e1y) * Math.hypot(e2x, e2y)) return true;
    }
    for (let j = i + 2; j < edges; j++) {
      if (closed && i === 0 && j === n - 1) continue; // they meet at the first point
      if (segDistance(a, b, pts[j]!, pts[(j + 1) % n]!) <= TOUCH) return true;
    }
  }
  return false;
}

// --- Checking ---------------------------------------------------------------------------

function structureOk(shape: unknown): shape is OutlineShape {
  if (typeof shape !== 'object' || shape === null) return false;
  const s = shape as Record<string, unknown>;
  if (s.type === 'circle') return true;
  if (s.type !== 'path') return false;
  return isPt(s.start) && Array.isArray(s.segs);
}

/** Why an outline can't be built, or null if it is fine. Never throws, trusts nothing. */
export function checkOutline(shape: unknown): OutlineProblem | null {
  try {
    if (!structureOk(shape)) return 'bad';
    if (shape.type === 'circle') {
      if (!isNum(shape.radius)) return 'bad';
      if (shape.radius * 2 < MIN_OUTLINE_MM) return 'tiny';
      if (shape.radius * 2 > MAX_OUTLINE_MM) return 'bad';
      return null;
    }
    const { start, segs } = shape;
    if (segs.length > MAX_SEGMENTS) return 'many';
    if (segs.length < 2) return 'open';
    let prev: Pt = start;
    for (const s of segs as unknown[]) {
      if (typeof s !== 'object' || s === null) return 'bad';
      const seg = s as Record<string, unknown>;
      if (!isPt(seg.to)) return 'bad';
      if (seg.t === 'curve') {
        if (!isPt(seg.via)) return 'bad';
        // A curve must bend (otherwise it should have been a line) and must have a middle.
        if (distFromLine(seg.via, prev, seg.to) < FLAT_CURVE_MM) return 'bad';
        if (!arcThrough(prev, seg.via, seg.to)) return 'bad';
      } else if (seg.t !== 'line') return 'bad';
      if (samePt(prev, seg.to)) return 'bad'; // a side that goes nowhere
      prev = seg.to;
    }
    if (!samePt(prev, start)) return 'open';
    const pts = flatten(shape);
    const box = bounds2(pts);
    if (box.maxX - box.minX < MIN_OUTLINE_MM || box.maxY - box.minY < MIN_OUTLINE_MM) return 'tiny';
    if (box.maxX - box.minX > MAX_OUTLINE_MM || box.maxY - box.minY > MAX_OUTLINE_MM) return 'bad';
    if (selfIntersects(pts)) return 'crossing';
    const area = Math.abs(polygonArea(pts));
    if (area < MIN_OUTLINE_AREA_MM2) return 'tiny';
    let perimeter = 0;
    for (let i = 0; i < pts.length; i++) perimeter += dist(pts[i]!, pts[(i + 1) % pts.length]!);
    if ((2 * area) / perimeter < MIN_OUTLINE_WIDTH_MM) return 'thin';
    return null;
  } catch {
    return 'bad';
  }
}

// --- Repairs ----------------------------------------------------------------------------

/** Sides that go nowhere are dropped; curves that don't bend become lines. Returns a new list. */
export function tidySegs(start: Pt, segs: Seg[]): Seg[] {
  const out: Seg[] = [];
  let prev = start;
  for (const s of segs) {
    if (samePt(prev, s.to)) continue;
    if (
      s.t === 'curve' &&
      (distFromLine(s.via, prev, s.to) < FLAT_CURVE_MM || !arcThrough(prev, s.via, s.to))
    ) {
      out.push({ t: 'line', to: s.to });
    } else {
      out.push(s);
    }
    prev = s.to;
  }
  return out;
}

/** Make a closed path run counter-clockwise (what the kernel wants). Circles are left alone. */
export function counterClockwise(shape: OutlineShape): OutlineShape {
  if (shape.type !== 'path') return shape;
  if (polygonArea(flatten(shape)) >= 0) return shape;
  const nodes: Pt[] = [shape.start, ...shape.segs.map((s) => s.to)];
  const segs: Seg[] = [];
  for (let k = shape.segs.length; k >= 1; k--) {
    const s = shape.segs[k - 1]!;
    const to = nodes[k - 1]!;
    segs.push(s.t === 'curve' ? { t: 'curve', to, via: s.via } : { t: 'line', to });
  }
  return { type: 'path', start: shape.start, segs };
}

/** Move a path so its box is centered on (0, 0) by `center`; returns the shape and the shift. */
export function recenter(shape: OutlineShape, center: Pt): OutlineShape {
  if (shape.type === 'circle') return shape;
  const sh = (p: Pt): Pt => [p[0] - center[0], p[1] - center[1]];
  return {
    type: 'path',
    start: sh(shape.start),
    segs: shape.segs.map((s) =>
      s.t === 'curve' ? { t: 'curve', to: sh(s.to), via: sh(s.via) } : { t: 'line', to: sh(s.to) },
    ),
  };
}

export function boxCenter(b: Box2): Pt {
  return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
}

// --- Round trip for a draft ---------------------------------------------------------------

/** The last point of a drawing in progress. */
export function lastPoint(d: Draft): Pt {
  return d.segs.length ? d.segs[d.segs.length - 1]!.to : d.start;
}

/** All dots of a drawing in progress: the start, then the end of each side. */
export function draftNodes(d: Draft): Pt[] {
  return [d.start, ...d.segs.map((s) => s.to)];
}
