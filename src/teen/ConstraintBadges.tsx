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

const STEP = 21;

/** Beside the size tag in the middle of the line, or above it when the line is short. */
function spotOn(a: Spot, b: Spot, tagHalf: number, i: number): Spot {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const clear = tagHalf > 0 ? Math.abs(u.x) * tagHalf + Math.abs(u.y) * 12 + 14 : 0;
  const along = clear + i * STEP;
  if (along + 14 <= len / 2) return { x: mid.x + u.x * along, y: mid.y + u.y * along };
  const n = u.x > 0 || (u.x === 0 && u.y > 0) ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
  const off = tagHalf > 0 ? Math.abs(n.x) * tagHalf + Math.abs(n.y) * 12 + 14 : 0;
  return { x: mid.x + n.x * off + u.x * i * STEP, y: mid.y + n.y * off + u.y * i * STEP };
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
  const count = new Map<string, number>();
  const next = (line: SkLine): Spot | null => {
    const a = screen(line.a);
    const b = screen(line.b);
    if (!a || !b) return null;
    const i = count.get(line.id) ?? 0;
    count.set(line.id, i + 1);
    return spotOn(a, b, tagHalf(line.id), i);
  };
  for (const c of sketch.cons) {
    if (!(c.t === 'h' || c.t === 'v' || isRuleKind(c.t))) continue;
    const e = c.e ? lines.get(c.e) : undefined;
    const f = c.f ? lines.get(c.f) : undefined;
    if (!e) continue;
    if (c.t !== 'ang') {
      for (const l of f ? [e, f] : [e]) {
        const at = next(l);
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
    const at = next(f ?? e);
    if (at) angles.push({ id: c.id, text: `∠ ${text}`, at: { x: at.x, y: at.y } });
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
