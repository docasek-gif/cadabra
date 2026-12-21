// Fix pass 1: which extra tags a sketch shows, so nothing orange is ever left without a way to
// act on it. Two kinds:
// - a line whose length the other sizes decide right now (through the angles the lines were
//   drawn at), but that can still get a length of its own (the shape bends at a corner). It
//   shows its length in a dashed box; tapping it lets the teen type a size.
// - a shape that has all its sizes but not its place: one "position ?" tag at its first point
//   (before, only the pill said "set how far it is from the origin").
import { canBend, shapePoints } from './sketchBend';
import type { SketchStatus } from './sketchSolve';
import { ORIGIN_ID, type SketchItem } from './teenTypes';

/** Lines tested at most per change (each test is a few quick solves). */
const MAX_LINES = 40;

export interface SketchTags {
  /** Lines whose length follows from the other sizes now, but can still be typed. */
  bendable: Set<string>;
  /** One point per shape that is only missing its place. */
  placeAt: string[];
}

export function sketchTags(sk: SketchItem, st: SketchStatus): SketchTags {
  const sized = new Set(sk.dims.map((d) => (d.t === 'len' || d.t === 'r' ? d.e : '')));
  const bendable = new Set<string>();
  let tested = 0;
  for (const e of sk.entities) {
    if (e.t !== 'line' || sized.has(e.id) || !st.lengthFixed.has(e.id)) continue;
    if (++tested > MAX_LINES) break;
    if (canBend(sk, e.id)) bendable.add(e.id);
  }

  // Shapes (entities joined at their ends) with something orange but no "?" tag of their own.
  const placeAt: string[] = [];
  const done = new Set<string>();
  const order = new Map(sk.points.map((p, i) => [p.id, i]));
  for (const e of sk.entities) {
    if (done.has(e.id) || !st.under.has(e.id)) continue;
    const pts = shapePoints(sk, e.id);
    const members = sk.entities.filter((x) =>
      (x.t === 'circle' ? [x.c] : [x.a, x.b]).some((p) => p !== ORIGIN_ID && pts.has(p)),
    );
    for (const m of members) done.add(m.id);
    const hasTag = members.some((m) => {
      if (!st.under.has(m.id)) return false;
      if (m.t !== 'line') return true; // "Ø ?", "R ?" or "position ?"
      return !sized.has(m.id) && !st.lengthFixed.has(m.id); // "length ?"
    });
    if (hasTag) continue;
    const free = [...pts]
      .filter((p) => p !== ORIGIN_ID && (!st.xFixed(p) || !st.yFixed(p)))
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    if (free[0]) placeAt.push(free[0]);
  }
  return { bendable, placeAt };
}
