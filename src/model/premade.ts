// Ready-made flat shapes: triangle, square, rectangle, pentagon, hexagon, octagon.
// Pure geometry, no screen and no engine. Kid Draw turns them into an ordinary outline
// (lines only); the teen sketch turns them into ordinary lines with joined ends.
//
// All lengths are millimeters, Y is "up" on the drawing. Every shape is flat-bottomed and
// axis-aligned: a square and a rectangle have flat sides; a regular polygon has a flat
// bottom edge (so a hexagon sits on a flat side), and a triangle is equilateral with its
// point up.
import type { OutlineShape, Pt } from './featureTree';
import { MM_PER_INCH } from './units';

export type PremadeKind = 'triangle' | 'square' | 'rectangle' | 'pentagon' | 'hexagon' | 'octagon';

/** Picker order. */
export const PREMADE_KINDS: readonly PremadeKind[] = [
  'triangle',
  'square',
  'rectangle',
  'pentagon',
  'hexagon',
  'octagon',
];

export const PREMADE_LABELS: Record<PremadeKind, string> = {
  triangle: 'Triangle',
  square: 'Square',
  rectangle: 'Rectangle',
  pentagon: 'Pentagon',
  hexagon: 'Hexagon',
  octagon: 'Octagon',
};

/** How many corners a regular polygon has (null for the square and the rectangle). */
export function cornerCount(kind: PremadeKind): number | null {
  switch (kind) {
    case 'triangle':
      return 3;
    case 'pentagon':
      return 5;
    case 'hexagon':
      return 6;
    case 'octagon':
      return 8;
    default:
      return null;
  }
}

/** Is it drawn with one size (across)? Rectangles have a width and a height. */
export const hasTwoSizes = (kind: PremadeKind): boolean => kind === 'rectangle';

/** Round off floating-point dust (0.0001 mm) so numbers stay tidy in the file. */
const tidy = (v: number): number => {
  const r = Math.round(v * 1e4) / 1e4;
  return Object.is(r, -0) ? 0 : r;
};

/**
 * Corners of a regular polygon with `n` sides around the point (0, 0), counter-clockwise,
 * starting at the bottom-left corner of its flat bottom edge. `r` = distance to a corner.
 */
export function regularCorners(n: number, r: number): Pt[] {
  const pts: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const a = ((-90 - 180 / n + (k * 360) / n) * Math.PI) / 180;
    pts.push([tidy(r * Math.cos(a)), tidy(r * Math.sin(a))]);
  }
  return pts;
}

/** How wide a regular polygon is, per 1 mm of corner distance. */
export function widthPerRadius(n: number): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < n; k++) {
    const x = Math.cos(((-90 - 180 / n + (k * 360) / n) * Math.PI) / 180);
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  return hi - lo;
}

/** The corner distance of a regular polygon that is `across` mm wide. */
export function radiusForWidth(n: number, across: number): number {
  return across / widthPerRadius(n);
}

/** The length of one side of a regular polygon with corner distance r. */
export const sideForRadius = (n: number, r: number): number => 2 * r * Math.sin(Math.PI / n);

/** Corner distance for a given side length. */
export const radiusForSide = (n: number, side: number): number =>
  side / (2 * Math.sin(Math.PI / n));

/** The size of a premade shape: how wide, and (rectangle only) how high. All mm. */
export interface PremadeSize {
  across: number;
  /** Rectangle only; the others ignore it. */
  high?: number;
}

/** The corners of a premade shape around (0, 0)'s own middle (see `centerOf`). Counter-clockwise. */
export function premadeCorners(kind: PremadeKind, size: PremadeSize): Pt[] {
  const n = cornerCount(kind);
  if (n !== null) return regularCorners(n, radiusForWidth(n, size.across));
  const w = size.across;
  const h = kind === 'square' ? size.across : (size.high ?? size.across);
  return [
    [tidy(-w / 2), tidy(-h / 2)],
    [tidy(w / 2), tidy(-h / 2)],
    [tidy(w / 2), tidy(h / 2)],
    [tidy(-w / 2), tidy(h / 2)],
  ];
}

/** Move a list of corners so that `at` is where (0, 0) was. */
export const shiftCorners = (pts: Pt[], at: Pt): Pt[] =>
  pts.map(([x, y]) => [tidy(x + at[0]), tidy(y + at[1])]);

/** A closed outline made only of lines (kid mode's ordinary outline format). */
export function cornersToOutline(pts: Pt[]): OutlineShape {
  const start = pts[0]!;
  return {
    type: 'path',
    start,
    segs: [...pts.slice(1), start].map((to) => ({ t: 'line' as const, to })),
  };
}

// --- Sizes ---------------------------------------------------------------------------------

/** Default size when a shape is tapped: 2 in across (50 mm in mm mode), a rectangle 2 × 1 in. */
export function defaultSize(kind: PremadeKind, unit: 'in' | 'mm'): PremadeSize {
  const across = unit === 'in' ? 2 * MM_PER_INCH : 50;
  return kind === 'rectangle' ? { across, high: across / 2 } : { across };
}

/** The smallest a shape may be made (kid mode drag): ¼ in, or 5 mm. */
export const minAcross = (unit: 'in' | 'mm'): number => (unit === 'in' ? MM_PER_INCH / 4 : 5);

/** The biggest the drawing box allows (7½ in, so it always stays inside the 8 in box). */
export const MAX_ACROSS_MM = 7.5 * MM_PER_INCH;

// --- Teen sketch sizes -----------------------------------------------------------------------

/** Default across-corners distance of a teen polygon: 1 in wide-ish (1 in = 25.4 mm). */
export const TEEN_DEFAULT_RADIUS_IN = 0.5 * MM_PER_INCH;
export const TEEN_DEFAULT_RADIUS_MM = 12;
