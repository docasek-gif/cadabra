// Small 2D maths for teen sketches: where a sketch's points are, arc centers, points
// along entities, and turning a sketch plane's 2D coordinates into world points.
import {
  ORIGIN_ID,
  type P2,
  type SketchItem,
  type SketchPlane,
  type SkEntity,
  type V3,
} from './teenTypes';

export const TAU = Math.PI * 2;
const mod = (x: number) => ((x % TAU) + TAU) % TAU;

export type PointMap = Map<string, P2>;

/** Every point of the sketch by id, plus the origin. */
export function pointMap(sk: Pick<SketchItem, 'points'>): PointMap {
  const m: PointMap = new Map([[ORIGIN_ID, [0, 0]]]);
  for (const p of sk.points) m.set(p.id, [p.x, p.y]);
  return m;
}

export const dist2 = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export interface ArcGeom {
  c: P2;
  r: number;
  /** Start angle (radians) and signed sweep (positive = counter-clockwise). */
  a0: number;
  sweep: number;
}

/** The circle an arc lies on. Null when the radius is too small for the gap between its ends. */
export function arcGeom(a: P2, b: P2, r: number, ccw: boolean, big: boolean): ArcGeom | null {
  const chord = dist2(a, b);
  if (!(chord > 1e-9) || !(r > 0) || r < chord / 2 - 1e-7) return null;
  const h = chord / 2;
  const d = Math.sqrt(Math.max(0, r * r - h * h));
  const m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const left: P2 = [-(b[1] - a[1]) / chord, (b[0] - a[0]) / chord];
  const s = ccw === !big ? 1 : -1;
  const c: P2 = [m[0] + s * d * left[0], m[1] + s * d * left[1]];
  const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
  const a1 = Math.atan2(b[1] - c[1], b[0] - c[0]);
  const sweep = ccw ? mod(a1 - a0) || TAU : -(mod(a0 - a1) || TAU);
  return { c, r, a0, sweep };
}

/** The arc through three points: start a, through `via`, to b. Null if they are in a line. */
export function arcFromThree(
  a: P2,
  via: P2,
  b: P2,
): { r: number; ccw: boolean; big: boolean } | null {
  const [ax, ay] = a;
  const [bx, by] = via;
  const [cx, cy] = b;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (!Number.isFinite(d) || Math.abs(d) < 1e-9) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  if (!Number.isFinite(r) || r > 100_000 || r < 1e-6) return null;
  const a0 = Math.atan2(ay - uy, ax - ux);
  const av = Math.atan2(by - uy, bx - ux);
  const a1 = Math.atan2(cy - uy, cx - ux);
  const ccw = mod(av - a0) < mod(a1 - a0);
  const sweep = ccw ? mod(a1 - a0) : mod(a0 - a1);
  return { r, ccw, big: sweep > Math.PI };
}

export function arcPoint(g: ArcGeom, t: number): P2 {
  const ang = g.a0 + g.sweep * t;
  return [g.c[0] + g.r * Math.cos(ang), g.c[1] + g.r * Math.sin(ang)];
}

/** Points along an entity (for drawing and hit tests). Arcs: about every 6°, circles: 72 points (closed). */
export function entityPolyline(e: SkEntity, pts: PointMap): P2[] {
  if (e.t === 'line') {
    const a = pts.get(e.a);
    const b = pts.get(e.b);
    return a && b ? [a, b] : [];
  }
  if (e.t === 'circle') {
    const c = pts.get(e.c);
    if (!c) return [];
    const out: P2[] = [];
    for (let i = 0; i <= 72; i++) {
      const ang = (i / 72) * TAU;
      out.push([c[0] + e.r * Math.cos(ang), c[1] + e.r * Math.sin(ang)]);
    }
    return out;
  }
  const a = pts.get(e.a);
  const b = pts.get(e.b);
  if (!a || !b) return [];
  const g = arcGeom(a, b, e.r, e.ccw, e.big);
  if (!g) return [a, b];
  const n = Math.max(4, Math.ceil(Math.abs(g.sweep) / (Math.PI / 30)));
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) out.push(arcPoint(g, i / n));
  return out;
}

/** The middle of an entity (where its size label goes). */
export function entityMiddle(e: SkEntity, pts: PointMap): P2 | null {
  if (e.t === 'circle') {
    const c = pts.get(e.c);
    return c ? [c[0] + e.r * Math.cos(Math.PI / 4), c[1] + e.r * Math.sin(Math.PI / 4)] : null;
  }
  const a = pts.get(e.a);
  const b = pts.get(e.b);
  if (!a || !b) return null;
  if (e.t === 'line') return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const g = arcGeom(a, b, e.r, e.ccw, e.big);
  return g ? arcPoint(g, 0.5) : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

export function distToSegment(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return dist2(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return dist2(p, [a[0] + t * dx, a[1] + t * dy]);
}

// --- Planes ------------------------------------------------------------------------------

export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const scale3 = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export function unit3(a: V3): V3 | null {
  const l = len3(a);
  return l > 1e-12 && Number.isFinite(l) ? scale3(a, 1 / l) : null;
}

/** The sketch's own "up" direction on its plane. */
export const planeY = (pl: SketchPlane): V3 => cross(pl.n, pl.x);

export function toWorld(pl: SketchPlane, p: P2): V3 {
  const y = planeY(pl);
  return [
    pl.o[0] + p[0] * pl.x[0] + p[1] * y[0],
    pl.o[1] + p[0] * pl.x[1] + p[1] * y[1],
    pl.o[2] + p[0] * pl.x[2] + p[1] * y[2],
  ];
}

export function toPlane(pl: SketchPlane, w: V3): P2 {
  const d = sub3(w, pl.o);
  return [dot(d, pl.x), dot(d, planeY(pl))];
}

/** The three base planes (like SolidWorks' Top, Front and Right, with Z up). */
export const BASE_PLANES: Record<'top' | 'front' | 'right', SketchPlane> = {
  top: { o: [0, 0, 0], n: [0, 0, 1], x: [1, 0, 0] },
  front: { o: [0, 0, 0], n: [0, -1, 0], x: [1, 0, 0] },
  right: { o: [0, 0, 0], n: [1, 0, 0], x: [0, 1, 0] },
};

/**
 * A sketch plane on a flat face, captured when the face is picked: the face's normal, the
 * world origin dropped onto it, and an x direction chosen so that "up" on the sketch is up in
 * the world for upright faces (and world X for flat ones).
 */
export function planeOnFace(point: V3, normal: V3): SketchPlane | null {
  const n = unit3(normal);
  if (!n || !point.every(Number.isFinite)) return null;
  const o = scale3(n, dot(n, point));
  const x =
    Math.abs(n[2]) > 0.9 ? unit3(sub3([1, 0, 0], scale3(n, n[0]))) : unit3(cross([0, 0, 1], n));
  if (!x) return null;
  const clean = (v: V3): V3 => v.map((c) => (Math.abs(c) < 1e-12 ? 0 : c)) as V3;
  return { o: clean(o), n: clean(n), x: clean(x) };
}

/** Which way a face points, in words (for "Sketching on a top face"). */
export function faceSide(
  n: V3,
): 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' | 'slanted' {
  const c = 0.999;
  if (n[2] > c) return 'top';
  if (n[2] < -c) return 'bottom';
  if (n[1] < -c) return 'front';
  if (n[1] > c) return 'back';
  if (n[0] > c) return 'right';
  if (n[0] < -c) return 'left';
  return 'slanted';
}
