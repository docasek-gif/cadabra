// The light part of turning a shape (Polish 1b): the stored numbers, snapping, and the
// repair/validation used when a file is read. Kept apart from rotation.ts (matrices, steps)
// so the home screen's file reader does not carry the rest. See rotation.ts for the axes.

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

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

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
