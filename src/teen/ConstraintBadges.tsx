// Milestone 11: small marks on the sketch that show its constraints. Marks for flat, upright,
// parallel, square and equal sit beside the line (they can't be tapped, so they never get in the
// way of drawing; the panel's list is where they are removed). Angles are tags like sizes.
import { CON_LABELS, degText, type ConKind } from '../model/sketchCons';
import { isRuleKind } from '../model/sketchRules';
import type { SketchItem, SkLine } from '../model/teenTypes';
import { conPath } from './TeenIcons';

export interface Spot {
  x: number;
  y: number;
}

interface Badge {
  key: string;
  t: ConKind;
  at: Spot;
}
export interface AngleTag {
  id: string;
  text: string;
  at: Spot;
}

/** Half the width of a mark; angle tags are as wide as their text. */
const MARK = 9;
const TAG_HALF_HEIGHT = 12;
const GAP = 4;

/**
 * Puts marks along one line, one after the other: from the size tag in the middle toward one
 * end, then toward the other end, then (a short line) stacked beside it.
 */
function spotsOn(a: Spot, b: Spot, tagHalf: number): (half: number) => Spot {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const n = u.x > 0 || (u.x === 0 && u.y > 0) ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const high = (half: number) => (half === MARK ? MARK : TAG_HALF_HEIGHT);
  /** How far along `d` two boxes must be apart not to touch (they are never turned). */
  const apart = (d: Spot, one: number, two: number) =>
    Math.min(
      (one + two + GAP) / (Math.abs(d.x) || 1e-9),
      (high(one) + high(two) + GAP) / (Math.abs(d.y) || 1e-9),
    );
  const ways = [
    { d: u, room: len / 2 },
    { d: { x: -u.x, y: -u.y }, room: len / 2 },
    { d: n, room: Infinity },
  ].map((w) => ({ ...w, at: 0, half: tagHalf }));
  return (half) => {
    if (ways[0]!.half === 0) {
      // Nothing in the middle yet.
      for (const w of ways) w.half = half;
      return mid;
    }
    for (const w of ways) {
      const at = w.at + apart(w.d, w.half, half);
      if (at + Math.abs(w.d.x) * half + Math.abs(w.d.y) * high(half) + 5 > w.room) continue;
      w.at = at;
      w.half = half;
      return { x: mid.x + w.d.x * at, y: mid.y + w.d.y * at };
    }
    return mid;
  };
}

/** Where every mark goes. `tagHalf`: half the width of the size tag on a line (0 = none). */
export function placeBadges(
  sketch: SketchItem,
  screen: (pointId: string) => Spot | null,
  tagHalf: (line: string) => number,
): { badges: Badge[]; angles: AngleTag[] } {
  const badges: Badge[] = [];
  const angles: AngleTag[] = [];
  const lines = new Map<string, SkLine>();
  for (const e of sketch.entities) if (e.t === 'line') lines.set(e.id, e);
  const rows = new Map<string, (half: number) => Spot>();
  const next = (line: SkLine, half: number): Spot | null => {
    let row = rows.get(line.id);
    if (!row) {
      const a = screen(line.a);
      const b = screen(line.b);
      if (!a || !b) return null;
      rows.set(line.id, (row = spotsOn(a, b, tagHalf(line.id))));
    }
    return row(half);
  };
  for (const c of sketch.cons) {
    if (!(c.t === 'h' || c.t === 'v' || isRuleKind(c.t))) continue;
    const e = c.e ? lines.get(c.e) : undefined;
    const f = c.f ? lines.get(c.f) : undefined;
    if (!e) continue;
    if (c.t !== 'ang') {
      for (const l of f ? [e, f] : [e]) {
        const at = next(l, MARK);
        if (at) badges.push({ key: `${c.id}-${l.id}`, t: c.t, at });
      }
      continue;
    }
    const text = degText(c.v ?? 0);
    const corner = f && [e.a, e.b].find((p) => p === f.a || p === f.b);
    if (f && corner !== undefined) {
      const o = screen(corner);
      const p = screen(e.a === corner ? e.b : e.a);
      const q = screen(f.a === corner ? f.b : f.a);
      if (!o || !p || !q) continue;
      const unit = (s: Spot) => {
        const l = Math.hypot(s.x - o.x, s.y - o.y) || 1;
        return { x: (s.x - o.x) / l, y: (s.y - o.y) / l };
      };
      const [u, w] = [unit(p), unit(q)];
      const m = { x: u.x + w.x, y: u.y + w.y };
      const l = Math.hypot(m.x, m.y) || 1;
      angles.push({ id: c.id, text, at: { x: o.x + (m.x / l) * 44, y: o.y + (m.y / l) * 34 } });
      continue;
    }
    const long = `∠ ${text}`;
    const at = next(f ?? e, (long.length * 7.4 + 16) / 2);
    if (at) angles.push({ id: c.id, text: long, at });
  }
  return { badges, angles };
}

export function Badges({ badges }: { badges: Badge[] }) {
  return (
    <>
      {badges.map((b) => (
        <g
          key={b.key}
          class="sk-badge"
          data-testid={`badge-${b.key}`}
          transform={`translate(${(b.at.x - 9).toFixed(1)} ${(b.at.y - 9).toFixed(1)})`}
        >
          <title>{CON_LABELS[b.t]}</title>
          <rect width={18} height={18} rx={4} />
          <path d={conPath(b.t)} transform="translate(2.4 2.4) scale(0.55)" />
        </g>
      ))}
    </>
  );
}
