// Turning a shape (Polish 1b). Plain numbers and plain maths, no Three.js and no kernel,
// so the home screen's file reader, the engine and the 3D view all share it.
//
// A shape's turn is `rot: { x, y, z }` in whole degrees, each a multiple of 15 kept in
// (−180, 180]. Missing means not turned (old files and shapes never turned look exactly
// as before; a turn back to 0, 0, 0 removes the field again).
//   x = tip forward/back (about the X axis; + tips the top toward the front, −Y)
//   y = roll left/right  (about the Y axis; + tips the top to the right, +X)
//   z = spin             (about the Z axis, the up axis; + is counter-clockwise from above)
// They are applied in that order (first x, then y, then z, all about fixed world axes), so
// a spin never changes what touches the floor.

export interface Rot {
  x: number;
  y: number;
  z: number;
}
export type RotAxis = keyof Rot;
export const ROT_AXES: readonly RotAxis[] = ['x', 'y', 'z'];

/** One tap of − or +, in degrees. */
export const ROT_STEP = 15;

/** Row-major 3×3 matrix: [m00, m01, m02, m10, m11, m12, m20, m21, m22]. */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** An angle in degrees brought into (−180, 180]. Never −0. */
export function normalizeDeg(d: number): number {
  let a = d % 360;
  if (a <= -180) a += 360;
  else if (a > 180) a -= 360;
  return a === 0 ? 0 : a;
}

/** The nearest 15° step, in (−180, 180]. */
export function snapDeg(d: number): number {
  return normalizeDeg(Math.round(d / ROT_STEP) * ROT_STEP);
}

/** The shape's turn, or null when it is not turned (missing, damaged or all zero). */
export function rotOf(v: { rot?: unknown } | null | undefined): Rot | null {
  const r = v?.rot;
  if (typeof r !== 'object' || r === null) return null;
  const { x, y, z } = r as Record<string, unknown>;
  if (!isNum(x) || !isNum(y) || !isNum(z)) return null;
  if (x === 0 && y === 0 && z === 0) return null;
  return { x, y, z };
}

export function isRotated(v: { rot?: unknown } | null | undefined): boolean {
  return rotOf(v) !== null;
}

/** A copy with this turn; an all-zero turn removes the field (so it is stored as before). */
export function withRot<T extends { rot?: Rot }>(v: T, rot: Rot): T {
  const clean = { x: normalizeDeg(rot.x), y: normalizeDeg(rot.y), z: normalizeDeg(rot.z) };
  const out = { ...v };
  if (clean.x === 0 && clean.y === 0 && clean.z === 0) delete out.rot;
  else out.rot = clean;
  return out;
}

/** One tap of − (dir −1) or + (dir 1) on a row: the next 15° step. */
export function stepRot<T extends { rot?: Rot }>(v: T, axis: RotAxis, dir: 1 | -1): T {
  const r = rotOf(v) ?? { x: 0, y: 0, z: 0 };
  const now = r[axis];
  // Off-grid angles (only from a hand-edited file) go to the next grid line.
  const q = now / ROT_STEP;
  const n = dir > 0 ? Math.floor(q + 1e-6) + 1 : Math.ceil(q - 1e-6) - 1;
  return withRot(v, { ...r, [axis]: n * ROT_STEP });
}

/** The next quarter turn forward: the next multiple of 90° above the tip angle. */
export function nextQuarter(deg: number): number {
  return normalizeDeg((Math.floor(deg / 90 + 1e-6) + 1) * 90);
}

/** "Lay it down": tip forward to the next quarter turn (pressed again, the next one). */
export function layDown<T extends { rot?: Rot }>(v: T): T {
  const r = rotOf(v) ?? { x: 0, y: 0, z: 0 };
  return withRot(v, { ...r, x: nextQuarter(r.x) });
}

/** Back to not turned at all. */
export function straighten<T extends { rot?: Rot }>(v: T): T {
  return withRot(v, { x: 0, y: 0, z: 0 });
}

/**
 * Repair for a turn read from a file: damaged → null (drop it), otherwise snapped to the
 * 15° grid and kept in range; all zero → null.
 */
export function cleanRot(raw: unknown): Rot | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: Rot = { x: 0, y: 0, z: 0 };
  for (const a of ROT_AXES) {
    const v = r[a];
    if (v === undefined) continue;
    if (!isNum(v)) return null;
    out[a] = snapDeg(v);
  }
  return out.x === 0 && out.y === 0 && out.z === 0 ? null : out;
}

/** Is this a turn the engine can build (finite numbers in a sane range)? */
export function rotIsValid(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return ROT_AXES.every((a) => isNum(r[a]) && Math.abs(r[a] as number) <= 360);
}

/** cos and sin of whole degrees, exact at quarter turns (no 6e-17 left-overs). */
export function cosSinDeg(deg: number): [number, number] {
  const a = ((deg % 360) + 360) % 360;
  if (a === 0) return [1, 0];
  if (a === 90) return [0, 1];
  if (a === 180) return [-1, 0];
  if (a === 270) return [0, -1];
  const r = (a * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r)];
}

/** The turn as a matrix: R = Rz · Ry · Rx (x first, then y, then z). */
export function rotMatrix(rot: Rot): Mat3 {
  const [cx, sx] = cosSinDeg(rot.x);
  const [cy, sy] = cosSinDeg(rot.y);
  const [cz, sz] = cosSinDeg(rot.z);
  // Rz·Ry·Rx written out.
  return [
    cz * cy,
    cz * sy * sx - sz * cx,
    cz * sy * cx + sz * sx,
    sz * cy,
    sz * sy * sx + cz * cx,
    sz * sy * cx - cz * sx,
    -sy,
    cy * sx,
    cy * cx,
  ];
}

export function mulVec(m: Mat3, v: { x: number; y: number; z: number }) {
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
  };
}

/** The transpose (= the inverse, for a turn). */
export function transpose(m: Mat3): Mat3 {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

/** Which way the shape's own "up" points after the turn. */
export function upAfter(rot: Rot): { x: number; y: number; z: number } {
  const m = rotMatrix(rot);
  return { x: m[2], y: m[5], z: m[8] };
}

/**
 * The tree without teen mode's "Turn part" (the same object when there is none). The 3D
 * views build this, so picking, handles and sketch faces stay in the part's own frame;
 * the print check and the files use the whole tree.
 */
export function withoutTurn<T extends { turn?: Rot }>(tree: T): T {
  if (!('turn' in tree)) return tree;
  const out = { ...tree };
  delete out.turn;
  return out;
}

/**
 * Teen mode's "Turn part": the same turn operations on the tree's `turn` field
 * (e.g. `turnTree(tree, (v) => stepRot(v, 'x', 1))`). All zero removes the field.
 */
export function turnTree<T extends { turn?: Rot }>(
  tree: T,
  op: (v: { rot?: Rot }) => { rot?: Rot },
): T {
  const now = rotOf({ rot: tree.turn });
  const next = rotOf(op(now ? { rot: now } : {}));
  const out = { ...tree };
  if (next) out.turn = next;
  else delete out.turn;
  return out;
}

/** How an angle is shown: "45°", "−90°". */
export function formatDeg(deg: number): string {
  const d = Math.round(deg);
  return d < 0 ? `−${-d}°` : `${d}°`;
}
