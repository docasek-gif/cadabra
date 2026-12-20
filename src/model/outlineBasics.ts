// The small, shared pieces of the drawing code that the home screen also needs (checking a
// saved drawing in progress, the child-safe messages). The heavy maths is in outline.ts,
// which only the build screen and the engine load.
import type { Draft, Pt } from './featureTree';

export const MAX_SEGMENTS = 60;
export const MAX_OUTLINE_MM = 2000;

export type OutlineProblem = 'open' | 'crossing' | 'tiny' | 'thin' | 'many' | 'bad';

/** Child-safe messages (they are also used as engine error messages). */
export const OUTLINE_MESSAGES: Record<OutlineProblem, string> = {
  open: "The shape isn't closed yet. Tap the first dot to close it.",
  crossing: 'Some lines in this drawing cross each other. Draw it again so they don’t cross.',
  tiny: 'That shape is too small. Draw it bigger.',
  thin: 'That shape is too thin. Make it wider.',
  many: 'That’s a lot of dots! Try fewer.',
  bad: "This drawing is broken and can't be built.",
};

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const isPt = (v: unknown): v is Pt =>
  Array.isArray(v) &&
  v.length === 2 &&
  isNum(v[0]) &&
  isNum(v[1]) &&
  Math.abs(v[0]) <= MAX_OUTLINE_MM &&
  Math.abs(v[1]) <= MAX_OUTLINE_MM;

/** Checks a drawing in progress that was read back from disk. Anything odd = unusable. */
export function isGoodDraft(d: unknown): d is Draft {
  if (typeof d !== 'object' || d === null) return false;
  const r = d as Record<string, unknown>;
  if (!isPt(r.start) || !Array.isArray(r.segs) || r.segs.length > MAX_SEGMENTS) return false;
  return (r.segs as unknown[]).every((s) => {
    if (typeof s !== 'object' || s === null) return false;
    const seg = s as Record<string, unknown>;
    if (!isPt(seg.to)) return false;
    return seg.t === 'line' || (seg.t === 'curve' && isPt(seg.via));
  });
}
