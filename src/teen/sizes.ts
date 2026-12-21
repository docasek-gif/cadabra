// Sizes in the teen sketch screen: which rows to show when the teen picks something to
// size, their state (set by you / fixed by other sizes / still free), and plain labels.
import { canBend, whyFixed } from '../model/sketchBend';
import { measure, type NewDim } from '../model/sketchEdit';
import { buildGroups, sketchStatus } from '../model/sketchSolve';
import { ORIGIN_ID, type SketchItem, type SkDim } from '../model/teenTypes';
import { formatLength } from '../model/units';
import type { Unit } from '../state/settings';
import type { DimAsk } from './SketchInteraction';

export interface DimRow {
  label: string;
  target: NewDim;
  /** Shown value = stored mm × factor (a circle shows its diameter). */
  factor: number;
  state: 'set' | 'fixed' | 'free';
  /** The value now (mm, already × factor). */
  value: number;
  dimId?: string;
  /** Fix 1: one plain sentence under the row (why it is fixed, or that the shape will bend). */
  why?: string;
}

/** Shown under a line's Length when the other sizes decide it now but it can still be typed. */
export const BEND_NOTE =
  'The other sizes decide this length right now. Type a length and the shape bends at one corner to fit; your other sizes stay as they are.';

function sameTarget(d: SkDim, t: NewDim): boolean {
  if (d.t !== t.t) return false;
  if (d.t === 'len' || d.t === 'r') return d.e === (t as { e: string }).e;
  const o = t as { a: string; b: string };
  return (d.a === o.a && d.b === o.b) || (d.a === o.b && d.b === o.a);
}

/** Short names: "Line 2", "Circle 1", "Arc 1" (numbered by kind, in drawing order). */
export function entityName(sk: SketchItem, id: string): string {
  const e = sk.entities.find((x) => x.id === id);
  if (!e) return 'Shape';
  const same = sk.entities.filter((x) => x.t === e.t);
  const n = same.indexOf(e) + 1;
  return `${e.t === 'line' ? 'Line' : e.t === 'arc' ? 'Arc' : 'Circle'} ${n}`;
}

export function pointName(sk: SketchItem, id: string): string {
  if (id === ORIGIN_ID) return 'origin';
  const c = sk.entities.find((e) => e.t === 'circle' && e.c === id);
  if (c) return `${entityName(sk, c.id)} center`;
  const e = sk.entities.find((x) => x.t !== 'circle' && (x.a === id || x.b === id));
  return e ? `${entityName(sk, e.id)} end` : 'point';
}

export function dimRows(sk: SketchItem, ask: DimAsk): DimRow[] {
  const g = buildGroups(sk);
  const st = sketchStatus(sk);
  const row = (label: string, target: NewDim, factor: number, fixed: boolean): DimRow => {
    const d = sk.dims.find((x) => sameTarget(x, target));
    return {
      label,
      target,
      factor,
      state: d ? 'set' : fixed ? 'fixed' : 'free',
      value: (measure(sk, target) ?? 0) * factor,
      ...(d ? { dimId: d.id } : {}),
    };
  };
  if (ask.kind === 'entity') {
    const e = sk.entities.find((x) => x.id === ask.id);
    if (!e) return [];
    if (e.t === 'line') {
      const r = row('Length', { t: 'len', e: e.id }, 1, st.lengthFixed.has(e.id));
      // Fix 1: a line whose length only follows from the drawn angles can still be sized.
      if (r.state === 'fixed' && canBend(sk, e.id))
        return [{ ...r, state: 'free', why: BEND_NOTE }];
      if (r.state === 'fixed') return [{ ...r, why: whyFixed(sk, e.id) }];
      return [r];
    }
    if (e.t === 'circle') return [row('Diameter', { t: 'r', e: e.id }, 2, false)];
    return [row('Radius', { t: 'r', e: e.id }, 1, false)];
  }
  return [
    row('Across (↔)', { t: 'dx', a: ask.a, b: ask.b }, 1, g.x.same(ask.a, ask.b)),
    row('Up / down (↕)', { t: 'dy', a: ask.a, b: ask.b }, 1, g.y.same(ask.a, ask.b)),
  ];
}

/** "Ø 0.875 in", "R 0.25 in", "1.5 in", "↔ 1 in". */
export function dimText(sk: SketchItem, d: SkDim, unit: Unit): string {
  const f = (mm: number) => formatLength(mm, unit, 'teen');
  if (d.t === 'len') return f(d.v);
  if (d.t === 'r') {
    const e = sk.entities.find((x) => x.id === d.e);
    return e?.t === 'circle' ? `Ø ${f(d.v * 2)}` : `R ${f(d.v)}`;
  }
  return `${d.t === 'dx' ? '↔' : '↕'} ${f(d.v)}`;
}

/** What a size in the list is about, in words. */
export function dimAbout(sk: SketchItem, d: SkDim): string {
  if (d.t === 'len') return entityName(sk, d.e);
  if (d.t === 'r') return entityName(sk, d.e);
  if (d.a === ORIGIN_ID) return pointName(sk, d.b);
  if (d.b === ORIGIN_ID) return pointName(sk, d.a);
  return `${pointName(sk, d.a)} → ${pointName(sk, d.b)}`;
}
