// Plain geometry of one shape (no Three.js): where it is, how big, whether a point
// is on or inside it, how its sizes can be changed. Used by the workspace for
// colors, handles and the size +/− buttons. Lengths are mm, Z is up, and
// `position` is the center of the shape's bottom.
import type { Feature, FeatureTree, OutlineShape, Vec3 } from './featureTree';
import { MM_PER_INCH, QUARTER_INCH_MM } from './units';
import { MAX_SIZE_MM } from './validate';
import { arcThrough, flatten, outlineBox, pointInOutline } from './outline';
import { IDENTITY, isRotated, mulVec, rotMatrix, rotOf, transpose, type Mat3 } from './rotation';
import { MAX_LETTER_MM, textInkBox, textWidthMm } from './text';
import type { Unit } from '../state/settings';

export interface Box3 {
  min: Vec3;
  max: Vec3;
}

export function featureHeight(f: Feature): number {
  switch (f.kind) {
    case 'box':
      return f.size.z;
    case 'sphere':
      return f.diameter;
    case 'text':
      return f.thickness;
    default:
      return f.height;
  }
}

/** How wide the shape is from left to right (letters: from their widths, no kerning). */
export function featureWidth(f: Feature): number {
  switch (f.kind) {
    case 'box':
      return f.size.x;
    case 'cylinder':
    case 'sphere':
      return f.diameter;
    case 'cone':
      return Math.max(f.bottomDiameter, f.topDiameter);
    case 'text':
      return textWidthMm(f.text, f.size);
    case 'outline': {
      const b = outlineBox(f.shape);
      return b.maxX - b.minX;
    }
  }
}

/** Half of the widest the shape gets (sideways). */
function halfWidths(f: Feature): { x: number; y: number } {
  switch (f.kind) {
    case 'text': {
      const ink = textInkBox(f.text, f.size);
      return { x: ink.halfWidth, y: Math.max(Math.abs(ink.minY), Math.abs(ink.maxY)) };
    }
    case 'outline': {
      const b = outlineBox(f.shape);
      return {
        x: Math.max(Math.abs(b.minX), Math.abs(b.maxX)),
        y: Math.max(Math.abs(b.minY), Math.abs(b.maxY)),
      };
    }
    case 'box':
      return { x: f.size.x / 2, y: f.size.y / 2 };
    case 'cylinder':
    case 'sphere':
      return { x: f.diameter / 2, y: f.diameter / 2 };
    case 'cone': {
      const r = Math.max(f.bottomDiameter, f.topDiameter) / 2;
      return { x: r, y: r };
    }
  }
}

// --- Turned shapes (Polish 1b) -----------------------------------------------------------
//
// A turned shape is turned about its own middle (the middle of its unturned box: position
// plus half its height), then moved straight up or down so its lowest point is where its
// bottom was. So a shape on the floor stays on the floor, and "Up" is always how far its
// lowest point is above the floor. A shape that is not turned takes none of these paths.
//
// Everything below is in the shape's own frame ("local"): the unturned shape with the
// middle of its bottom at (0, 0, 0). The engine, the picking stand-ins, the colors, the
// print check and the lesson checks all use `shapeFrame`, so they agree exactly.

/** Local → world: world = m · local + t. */
export interface Frame {
  m: Mat3;
  t: Vec3;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** The farthest any point of the drawn outline gets in direction (dx, dy). Exact for arcs. */
function outlineSupport(shape: OutlineShape, dx: number, dy: number): number {
  if (shape.type === 'circle') return shape.radius * Math.hypot(dx, dy);
  let best = shape.start[0] * dx + shape.start[1] * dy;
  let from = shape.start;
  const ang = Math.atan2(dy, dx);
  const len = Math.hypot(dx, dy);
  for (const seg of shape.segs) {
    best = Math.max(best, seg.to[0] * dx + seg.to[1] * dy);
    if (seg.t === 'curve') {
      const arc = arcThrough(from, seg.via, seg.to);
      if (arc) {
        // Does the arc pass the point that faces (dx, dy)?
        const TAU = Math.PI * 2;
        const along = (((ang - arc.a0) % TAU) + TAU) % TAU;
        const inside = arc.sweep >= 0 ? along <= arc.sweep : along - TAU >= arc.sweep;
        if (inside) best = Math.max(best, arc.cx * dx + arc.cy * dy + arc.r * len);
      } else best = Math.max(best, seg.via[0] * dx + seg.via[1] * dy);
    }
    from = seg.to;
  }
  return best;
}

/** The farthest the unturned shape (local frame) reaches in direction u: max of u·p. */
function localSupport(f: Feature, u: Vec3): number {
  const up = (h: number) => Math.max(0, u.z * h);
  const flat = Math.hypot(u.x, u.y);
  switch (f.kind) {
    case 'box':
      return (Math.abs(u.x) * f.size.x) / 2 + (Math.abs(u.y) * f.size.y) / 2 + up(f.size.z);
    case 'cylinder':
      return (f.diameter / 2) * flat + up(f.height);
    case 'cone':
      return Math.max((f.bottomDiameter / 2) * flat, (f.topDiameter / 2) * flat + u.z * f.height);
    case 'sphere': {
      const r = f.diameter / 2;
      return u.z * r + r * Math.hypot(u.x, u.y, u.z);
    }
    case 'text': {
      // The box around the word's ink (the letters' own outlines are only known to the engine).
      const ink = textInkBox(f.text, f.size);
      return (
        Math.abs(u.x) * ink.halfWidth + Math.max(u.y * ink.minY, u.y * ink.maxY) + up(f.thickness)
      );
    }
    case 'outline':
      return outlineSupport(f.shape, u.x, u.y) + up(f.height);
  }
}

/** Where the shape is: local → world. Not turned: just the position. */
export function shapeFrame(f: Feature): Frame {
  const rot = rotOf(f);
  const p = f.position;
  if (!rot) return { m: IDENTITY, t: { x: p.x, y: p.y, z: p.z } };
  const m = rotMatrix(rot);
  const half = featureHeight(f) / 2;
  // The turned shape around its middle: its lowest point relative to the middle.
  const down = { x: -m[6], y: -m[7], z: -m[8] }; // Rᵀ · (0, 0, −1)
  const below = localSupport(f, down) - down.z * half;
  const cz = p.z + below; // the middle, so that the lowest point is at p.z
  return { m, t: { x: p.x - m[2] * half, y: p.y - m[5] * half, z: cz - m[8] * half } };
}

/**
 * The position that puts the shape's own frame at `t` (its unturned bottom middle, in the
 * world), for the turn the shape has: the opposite of `shapeFrame(f).t` (Polish 1d).
 */
export function positionForFrame(f: Feature, t: Vec3): Vec3 {
  const rot = rotOf(f);
  if (!rot) return { x: t.x, y: t.y, z: t.z };
  const m = rotMatrix(rot);
  const half = featureHeight(f) / 2;
  const down = { x: -m[6], y: -m[7], z: -m[8] };
  const below = localSupport(f, down) - down.z * half;
  return { x: t.x + m[2] * half, y: t.y + m[5] * half, z: t.z + m[8] * half - below };
}

/**
 * `featureContains` for many points: the shape's frame (and its outline or word box) is
 * worked out once. A negative `eps` means "inside by at least that much" (drawn outlines:
 * inside the outline itself, without the margin).
 */
export function containsTest(f: Feature, eps = 0.05): (pt: Vec3) => boolean {
  const fr = shapeFrame(f);
  const mt = transpose(fr.m);
  const turned = isRotated(f);
  const local = (pt: Vec3): Vec3 => {
    const d = { x: pt.x - fr.t.x, y: pt.y - fr.t.y, z: pt.z - fr.t.z };
    return turned ? mulVec(mt, d) : d;
  };
  if (f.kind === 'text') {
    const ink = textInkBox(f.text, f.size);
    return (pt) => {
      const q = local(pt);
      return (
        Math.abs(q.x) <= ink.halfWidth + eps &&
        q.y >= ink.minY - eps &&
        q.y <= ink.maxY + eps &&
        q.z >= -eps &&
        q.z <= f.thickness + eps
      );
    };
  }
  if (f.kind === 'outline' && f.shape.type === 'path') {
    const shape = f.shape;
    const pts = flatten(shape);
    return (pt) => {
      const q = local(pt);
      if (q.z < -eps || q.z > f.height + eps) return false;
      if (eps > 0) return pointInOutline(shape, q.x, q.y, eps);
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i]!;
        const [xj, yj] = pts[j]!;
        if (yi > q.y !== yj > q.y && q.x < ((xj - xi) * (q.y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      return inside;
    };
  }
  return (pt) => {
    const q = local(pt);
    return localContains(f, q.x, q.y, q.z, eps);
  };
}

/** The middle of the shape (of its unturned box), in the world. */
export function featureCenter(f: Feature): Vec3 {
  const h = featureHeight(f);
  if (!isRotated(f)) return { x: f.position.x, y: f.position.y, z: f.position.z + h / 2 };
  const fr = shapeFrame(f);
  const c = mulVec(fr.m, { x: 0, y: 0, z: h / 2 });
  return { x: c.x + fr.t.x, y: c.y + fr.t.y, z: c.z + fr.t.z };
}

/** A world point in the shape's own frame (relative to its unturned bottom middle). */
export function toLocal(fr: Frame, pt: Vec3): Vec3 {
  const d = { x: pt.x - fr.t.x, y: pt.y - fr.t.y, z: pt.z - fr.t.z };
  return mulVec(transpose(fr.m), d);
}

function turnedBounds(f: Feature): Box3 {
  const fr = shapeFrame(f);
  const mt = transpose(fr.m);
  const axis = (e: Vec3) => {
    const u = mulVec(mt, e);
    const neg = { x: -u.x, y: -u.y, z: -u.z };
    const off = dot(e, fr.t);
    return [off - localSupport(f, neg), off + localSupport(f, u)] as const;
  };
  const [x0, x1] = axis({ x: 1, y: 0, z: 0 });
  const [y0, y1] = axis({ x: 0, y: 1, z: 0 });
  const [, z1] = axis({ x: 0, y: 0, z: 1 });
  // The lowest point is exactly where the shape stands (shapeFrame puts it there).
  return { min: { x: x0, y: y0, z: f.position.z }, max: { x: x1, y: y1, z: z1 } };
}

export function featureBounds(f: Feature): Box3 {
  if (isRotated(f)) return turnedBounds(f);
  const h = halfWidths(f);
  const p = f.position;
  return {
    min: { x: p.x - h.x, y: p.y - h.y, z: p.z },
    max: { x: p.x + h.x, y: p.y + h.y, z: p.z + featureHeight(f) },
  };
}

/** Is the point on or inside the shape, give or take `eps` mm? */
export function featureContains(f: Feature, pt: Vec3, eps = 0.05): boolean {
  if (isRotated(f)) {
    const q = toLocal(shapeFrame(f), pt);
    return localContains(f, q.x, q.y, q.z, eps);
  }
  const p = f.position;
  return localContains(f, pt.x - p.x, pt.y - p.y, pt.z - p.z, eps);
}

/** The containment test in the shape's own frame. */
function localContains(f: Feature, dx: number, dy: number, dz: number, eps: number): boolean {
  switch (f.kind) {
    case 'box':
      return (
        Math.abs(dx) <= f.size.x / 2 + eps &&
        Math.abs(dy) <= f.size.y / 2 + eps &&
        dz >= -eps &&
        dz <= f.size.z + eps
      );
    case 'cylinder':
      return Math.hypot(dx, dy) <= f.diameter / 2 + eps && dz >= -eps && dz <= f.height + eps;
    case 'sphere': {
      const r = f.diameter / 2;
      return Math.hypot(dx, dy, dz - r) <= r + eps;
    }
    case 'cone': {
      if (dz < -eps || dz > f.height + eps) return false;
      const t = Math.min(1, Math.max(0, dz / f.height));
      const r = (f.bottomDiameter + (f.topDiameter - f.bottomDiameter) * t) / 2;
      return Math.hypot(dx, dy) <= r + eps;
    }
    case 'text': {
      // The box around the word (the glyphs themselves are not tested).
      const ink = textInkBox(f.text, f.size);
      return (
        Math.abs(dx) <= ink.halfWidth + eps &&
        dy >= ink.minY - eps &&
        dy <= ink.maxY + eps &&
        dz >= -eps &&
        dz <= f.thickness + eps
      );
    }
    case 'outline':
      return dz >= -eps && dz <= f.height + eps && pointInOutline(f.shape, dx, dy, eps);
  }
}

/**
 * The last solid that reaches this point (later shapes sit on top), or null.
 * `normal` (which way the surface faces there) settles contact points: a point on an
 * up-facing surface at a shape's bottom plane can't be that shape's own surface (its bottom
 * faces down), and likewise a down-facing point at its top plane.
 */
export function solidAt(tree: FeatureTree, pt: Vec3, eps = 0.05, normal?: Vec3): Feature | null {
  for (let i = tree.features.length - 1; i >= 0; i--) {
    const f = tree.features[i]!;
    if (f.mode !== 'solid' || !featureContains(f, pt, eps)) continue;
    if (normal && f.kind !== 'sphere' && isRotated(f)) {
      // The same rule in the shape's own frame: its own bottom and top.
      const fr = shapeFrame(f);
      const q = toLocal(fr, pt);
      const n = mulVec(transpose(fr.m), normal);
      if (n.z > 0.5 && Math.abs(q.z) <= eps) continue;
      if (n.z < -0.5 && Math.abs(q.z - featureHeight(f)) <= eps) continue;
      return f;
    }
    if (normal && f.kind !== 'sphere') {
      if (normal.z > 0.5 && Math.abs(pt.z - f.position.z) <= eps) continue;
      if (normal.z < -0.5 && Math.abs(pt.z - (f.position.z + featureHeight(f))) <= eps) continue;
    }
    return f;
  }
  return null;
}

/**
 * Is this point on the shape's own surface, on a part of it that faces `normal`'s way?
 * (Polish 1d: where a stuck shape sinks into a round side, the points of the round side
 * along the join are inside the stuck shape but are not its surface.) Letters and drawn
 * shapes: their sides follow the outline, so any sideways-facing point counts.
 */
export function surfaceFacing(f: Feature, pt: Vec3, normal: Vec3, eps = 0.2): boolean {
  const fr = shapeFrame(f);
  const mt = transpose(fr.m);
  const q = mulVec(mt, { x: pt.x - fr.t.x, y: pt.y - fr.t.y, z: pt.z - fr.t.z });
  const n = mulVec(mt, normal);
  const h = featureHeight(f);
  const top = Math.abs(q.z - h) <= eps && n.z > 0.5;
  const bottom = Math.abs(q.z) <= eps && n.z < -0.5;
  const rho = Math.hypot(q.x, q.y);
  const along = (rx: number, ry: number, rz: number) => {
    const l = Math.hypot(rx, ry, rz) || 1;
    return (n.x * rx + n.y * ry + n.z * rz) / l > 0.5;
  };
  switch (f.kind) {
    case 'box': {
      const hx = f.size.x / 2;
      const hy = f.size.y / 2;
      return (
        top ||
        bottom ||
        (Math.abs(q.x - hx) <= eps && n.x > 0.5) ||
        (Math.abs(q.x + hx) <= eps && n.x < -0.5) ||
        (Math.abs(q.y - hy) <= eps && n.y > 0.5) ||
        (Math.abs(q.y + hy) <= eps && n.y < -0.5)
      );
    }
    case 'cylinder':
      return top || bottom || (Math.abs(rho - f.diameter / 2) <= eps && along(q.x, q.y, 0));
    case 'cone': {
      const rb = f.bottomDiameter / 2;
      const rt = f.topDiameter / 2;
      const r = rb + ((rt - rb) * Math.min(h, Math.max(0, q.z))) / h;
      const side =
        Math.abs(rho - r) <= 2 * eps &&
        rho > 1e-9 &&
        along((q.x / rho) * h, (q.y / rho) * h, rb - rt);
      return (rt > 0 && top) || bottom || side;
    }
    case 'sphere': {
      const r = f.diameter / 2;
      return Math.abs(Math.hypot(q.x, q.y, q.z - r) - r) <= eps && along(q.x, q.y, q.z - r);
    }
    case 'text':
    case 'outline':
      return top || bottom || Math.abs(n.z) < 0.5;
  }
}

// --- Size rows ("Wide", "Deep", "Tall", ...) -----------------------------------

export type SizeKey = 'wide' | 'deep' | 'tall' | 'size' | 'top' | 'up' | 'thick';

export interface SizeRow {
  key: SizeKey;
  label: string;
  mm: number;
}

/** The +/− rows shown for a shape. `up` (height off the floor) is for every shape. */
export function sizeRows(f: Feature): SizeRow[] {
  switch (f.kind) {
    case 'box':
      return [
        { key: 'wide', label: 'Wide', mm: f.size.x },
        { key: 'deep', label: 'Deep', mm: f.size.y },
        { key: 'tall', label: 'Tall', mm: f.size.z },
        { key: 'up', label: 'Up', mm: f.position.z },
      ];
    case 'cylinder':
      return [
        { key: 'wide', label: 'Wide', mm: f.diameter },
        { key: 'tall', label: 'Tall', mm: f.height },
        { key: 'up', label: 'Up', mm: f.position.z },
      ];
    case 'sphere':
      return [
        { key: 'size', label: 'Size', mm: f.diameter },
        { key: 'up', label: 'Up', mm: f.position.z },
      ];
    case 'cone':
      return [
        { key: 'wide', label: 'Wide', mm: f.bottomDiameter },
        { key: 'top', label: 'Top', mm: f.topDiameter },
        { key: 'tall', label: 'Tall', mm: f.height },
        { key: 'up', label: 'Up', mm: f.position.z },
      ];
    case 'text':
      return [
        { key: 'tall', label: 'Tall', mm: f.size },
        { key: 'thick', label: 'Thick', mm: f.thickness },
        { key: 'up', label: 'Up', mm: f.position.z },
      ];
    case 'outline':
      return [
        { key: 'thick', label: 'Thick', mm: f.height },
        { key: 'up', label: 'Up', mm: f.position.z },
      ];
  }
}

/** Largest/smallest value a row may have (mm). Units only change the step, not these. */
export const MAX_ROW_MM = Math.floor(MAX_SIZE_MM / QUARTER_INCH_MM) * QUARTER_INCH_MM;
export const MIN_ROW_MM = QUARTER_INCH_MM;
/** Holes may reach below the floor (to cut through a base); solids may not. */
export const MIN_UP_HOLE_MM = -10 * MM_PER_INCH;

export function rowLimits(f: Feature, key: SizeKey): { min: number; max: number } {
  if (key === 'up') return { min: f.mode === 'hole' ? MIN_UP_HOLE_MM : 0, max: MAX_ROW_MM };
  if (key === 'top') return { min: 0, max: MAX_ROW_MM };
  if (key === 'tall' && f.kind === 'text') {
    return { min: MIN_ROW_MM, max: Math.floor(MAX_LETTER_MM / QUARTER_INCH_MM) * QUARTER_INCH_MM };
  }
  return { min: MIN_ROW_MM, max: MAX_ROW_MM };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A copy of the shape with one row set to `mm` (kept inside the row's limits). */
export function withSize(f: Feature, key: SizeKey, mm: number): Feature {
  const { min, max } = rowLimits(f, key);
  const v = clamp(mm, min, max);
  if (key === 'up') return { ...f, position: { ...f.position, z: v } };
  switch (f.kind) {
    case 'box':
      if (key === 'wide') return { ...f, size: { ...f.size, x: v } };
      if (key === 'deep') return { ...f, size: { ...f.size, y: v } };
      if (key === 'tall') return { ...f, size: { ...f.size, z: v } };
      return f;
    case 'cylinder':
      if (key === 'wide') return { ...f, diameter: v };
      if (key === 'tall') return { ...f, height: v };
      return f;
    case 'sphere':
      return key === 'size' ? { ...f, diameter: v } : f;
    case 'cone':
      if (key === 'wide') return { ...f, bottomDiameter: v };
      if (key === 'top') return { ...f, topDiameter: v };
      if (key === 'tall') return { ...f, height: v };
      return f;
    case 'text':
      if (key === 'tall') return { ...f, size: v };
      if (key === 'thick') return { ...f, thickness: v };
      return f;
    case 'outline':
      return key === 'thick' ? { ...f, height: v } : f;
  }
}

/** The key a drag handle on the side / on top changes. */
export function widthKey(f: Feature): SizeKey {
  if (f.kind === 'text') return 'tall'; // dragging the side scales the letters
  return f.kind === 'sphere' ? 'size' : 'wide';
}
export function heightKey(f: Feature): SizeKey {
  if (f.kind === 'text' || f.kind === 'outline') return 'thick';
  return f.kind === 'sphere' ? 'size' : 'tall';
}
/** A drawn outline has no width to drag: its shape is fixed once it is pulled up. */
export function hasSideHandle(f: Feature): boolean {
  return f.kind !== 'outline';
}

// --- Steps and snapping -----------------------------------------------------------

/** One step of the + / − buttons: ¼ in, or 1 mm. */
export function stepMm(unit: Unit): number {
  return unit === 'in' ? QUARTER_INCH_MM : 1;
}

/** Snap a length to the grid: nearest ¼ in, or nearest whole mm. */
export function snapLength(mm: number, unit: Unit): number {
  const step = stepMm(unit);
  const n = Math.round(mm / step);
  const out = unit === 'in' ? (n * MM_PER_INCH) / 4 : n;
  return out === 0 ? 0 : out; // never -0
}

/** The next grid value above (dir 1) or below (dir -1) `mm`. Off-grid values go to the next grid line. */
export function stepValue(mm: number, dir: 1 | -1, unit: Unit): number {
  const step = stepMm(unit);
  const q = mm / step;
  const n = dir > 0 ? Math.floor(q + 1e-6) + 1 : Math.ceil(q - 1e-6) - 1;
  return unit === 'in' ? (n * MM_PER_INCH) / 4 : n;
}

/** Press + or − on a row. Returns the changed shape (limits applied). */
export function stepRow(f: Feature, key: SizeKey, dir: 1 | -1, unit: Unit): Feature {
  const row = sizeRows(f).find((r) => r.key === key);
  if (!row) return f;
  return withSize(f, key, stepValue(row.mm, dir, unit));
}

// --- Where new shapes go -------------------------------------------------------------

/**
 * A floor spot for a new shape that doesn't sit on top of an existing one:
 * the first free spot, going outwards from the middle in 1½ in steps. `also`: something else
 * to stay clear of (the locked block made in Cadabra Teen).
 */
export function findFreeSpot(
  tree: FeatureTree,
  footprint: number,
  unit: Unit,
  also?: Box3 | null,
): Vec3 {
  const gap = 1.5 * MM_PER_INCH;
  const r = footprint / 2;
  const boxes = tree.features.map(featureBounds);
  if (also) boxes.push(also);
  const free = (x: number, y: number) =>
    boxes.every(
      (b) => x + r <= b.min.x || x - r >= b.max.x || y + r <= b.min.y || y - r >= b.max.y,
    );
  for (let ring = 0; ring < 12; ring++) {
    // Closest to the middle first; on a tie, to the right, then toward the back.
    const spots: { i: number; j: number }[] = [];
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) === ring) spots.push({ i, j });
      }
    }
    spots.sort((a, b) => Math.hypot(a.i, a.j) - Math.hypot(b.i, b.j) || b.i - a.i || b.j - a.j);
    for (const { i, j } of spots) {
      const x = snapLength(i * gap, unit);
      const y = snapLength(j * gap, unit);
      if (free(x, y)) return { x, y, z: 0 };
    }
  }
  return { x: 0, y: 0, z: 0 };
}
