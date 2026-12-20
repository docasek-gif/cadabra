// Plain geometry of one shape (no Three.js): where it is, how big, whether a point
// is on or inside it, how its sizes can be changed. Used by the workspace for
// colors, handles and the size +/− buttons. Lengths are mm, Z is up, and
// `position` is the center of the shape's bottom.
import type { Feature, FeatureTree, Vec3 } from './featureTree';
import { MM_PER_INCH, QUARTER_INCH_MM } from './units';
import { MAX_SIZE_MM } from './validate';
import { outlineBox, pointInOutline } from './outline';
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

export function featureBounds(f: Feature): Box3 {
  const h = halfWidths(f);
  const p = f.position;
  return {
    min: { x: p.x - h.x, y: p.y - h.y, z: p.z },
    max: { x: p.x + h.x, y: p.y + h.y, z: p.z + featureHeight(f) },
  };
}

/** Is the point on or inside the shape, give or take `eps` mm? */
export function featureContains(f: Feature, pt: Vec3, eps = 0.05): boolean {
  const p = f.position;
  const dx = pt.x - p.x;
  const dy = pt.y - p.y;
  const dz = pt.z - p.z;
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
    if (normal && f.kind !== 'sphere') {
      if (normal.z > 0.5 && Math.abs(pt.z - f.position.z) <= eps) continue;
      if (normal.z < -0.5 && Math.abs(pt.z - (f.position.z + featureHeight(f))) <= eps) continue;
    }
    return f;
  }
  return null;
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
 * the first free spot, going outwards from the middle in 1½ in steps.
 */
export function findFreeSpot(tree: FeatureTree, footprint: number, unit: Unit): Vec3 {
  const gap = 1.5 * MM_PER_INCH;
  const r = footprint / 2;
  const boxes = tree.features.map(featureBounds);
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
