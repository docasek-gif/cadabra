// Milestone 9b: where the copies of a pattern, circular pattern or mirror go. Each copy is a
// "move" (turned and shifted, or mirrored) with a name that stays the same when the number of
// copies changes ("the third one across" stays that), so later picks on a copy keep finding it.
// Pure maths; the engine moves solids and partSources.ts moves surfaces with the same moves.
import { add3, cross, dot, scale3 } from './sketchGeom';
import type { Surface } from './partSources';
import type { CircularItem, PatternItem, RowStep, Toward, V3 } from './teenTypes';

/** p → m·p + t. The rows of m are three directions; a mirror's m turns left into right. */
export interface Move {
  m: [V3, V3, V3];
  t: V3;
}

export interface NamedMove {
  key: string;
  move: Move;
}

export const STAY: Move = {
  m: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  t: [0, 0, 0],
};

export const moveDir = (k: Move, v: V3): V3 => [dot(k.m[0], v), dot(k.m[1], v), dot(k.m[2], v)];
export const movePoint = (k: Move, p: V3): V3 => add3(moveDir(k, p), k.t);

/** 1, or −1 when it turns left into right (a mirror). */
export const movesDet = (k: Move): number => dot(cross(k.m[0], k.m[1]), k.m[2]);

/** First `b`, then `a`. */
export function after(a: Move, b: Move): Move {
  const col = (j: 0 | 1 | 2): V3 => [b.m[0][j], b.m[1][j], b.m[2][j]];
  const row = (r: V3): V3 => [dot(r, col(0)), dot(r, col(1)), dot(r, col(2))];
  return { m: [row(a.m[0]), row(a.m[1]), row(a.m[2])], t: movePoint(a, b.t) };
}

export const sameMove = (a: Move, b: Move): boolean =>
  a.t.every((v, i) => Math.abs(v - b.t[i]!) < 1e-6) &&
  a.m.every((r, i) => r.every((v, j) => Math.abs(v - b.m[i]![j]!) < 1e-9));

export function moveSurface(k: Move, s: Surface): Surface {
  if (s.t === 'plane') {
    const n = moveDir(k, s.n);
    return { t: 'plane', n, d: dot(n, movePoint(k, scale3(s.n, s.d))) };
  }
  if (s.t === 'tube') return { ...s, c: movePoint(k, s.c), x: moveDir(k, s.x) };
  return s;
}

export const TOWARD: Record<Toward, V3> = {
  right: [1, 0, 0],
  left: [-1, 0, 0],
  back: [0, 1, 0],
  front: [0, -1, 0],
  up: [0, 0, 1],
  down: [0, 0, -1],
};

/** The copies of a line or grid (without the one that is there already). */
export function rowMoves(f: Pick<PatternItem, 'a' | 'b'>): NamedMove[] {
  const out: NamedMove[] = [];
  const go = (r: RowStep, i: number): V3 => scale3(TOWARD[r.to], r.gap * i);
  const rows = f.b?.n ?? 1;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < f.a.n; i++) {
      if (i === 0 && j === 0) continue;
      const t = f.b ? add3(go(f.a, i), go(f.b, j)) : go(f.a, i);
      out.push({ key: `${i},${j}`, move: { ...STAY, t } });
    }
  return out;
}

/** Degrees from each copy to the next. */
export const circularStep = (f: Pick<CircularItem, 'n' | 'angle'>): number =>
  f.angle >= 360 ? 360 / f.n : f.angle / (f.n - 1);

/** Turned about the line through `o` along the unit direction `x`. */
export function turnMove(o: V3, x: V3, degrees: number): Move {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // Where the three world directions go; the rows of m are read across them.
  const turned = (
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as V3[]
  ).map((v) =>
    add3(add3(scale3(v, c), scale3(cross(x, v), s)), scale3(x, dot(x, v) * (1 - c))),
  ) as [V3, V3, V3];
  const row = (i: 0 | 1 | 2): V3 => [turned[0][i], turned[1][i], turned[2][i]];
  const m: Move['m'] = [row(0), row(1), row(2)];
  const back = moveDir({ m, t: [0, 0, 0] }, o);
  return { m, t: [o[0] - back[0], o[1] - back[1], o[2] - back[2]] };
}

export function circularMoves(o: V3, x: V3, f: Pick<CircularItem, 'n' | 'angle'>): NamedMove[] {
  const step = circularStep(f);
  const out: NamedMove[] = [];
  for (let k = 1; k < f.n; k++) out.push({ key: `${k}`, move: turnMove(o, x, step * k) });
  return out;
}

/** Mirrored in the plane n·p = d (n a unit direction). */
export function mirrorMove(n: V3, d: number): NamedMove {
  const row = (i: 0 | 1 | 2): V3 =>
    [0, 1, 2].map((j) => (i === j ? 1 : 0) - 2 * n[i] * n[j]!) as V3;
  return { key: 'm', move: { m: [row(0), row(1), row(2)], t: scale3(n, 2 * d) } };
}
