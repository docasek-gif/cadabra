// An independent check of a sketch's sizes and constraints: plain geometry, none of the
// solver's own code. Used by the Milestone 11 tests.
import type { SketchItem } from '../../src/model/teenTypes';

type V = [number, number];
const RAD = 180 / Math.PI;

export function pos(sk: SketchItem, id: string): V {
  if (id === 'O') return [0, 0];
  const p = sk.points.find((q) => q.id === id)!;
  return [p.x, p.y];
}
export function vec(sk: SketchItem, line: string): V {
  const e = sk.entities.find((x) => x.id === line)!;
  if (e.t === 'circle') throw new Error('not a line');
  const [a, b] = [pos(sk, e.a), pos(sk, e.b)];
  return [b[0] - a[0], b[1] - a[1]];
}
export const len = (sk: SketchItem, line: string) => Math.hypot(...vec(sk, line));
/** Angle between two lines read a→b, 0–180. */
export function between(sk: SketchItem, e: string, f: string): number {
  const [u, w] = [vec(sk, e), vec(sk, f)];
  return Math.abs(Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1])) * RAD;
}

/** Everything that doesn't hold, in words (empty = all good). */
export function broken(sk: SketchItem, tol = 1e-5): string[] {
  const out: string[] = [];
  const say = (what: string, off: number) => {
    if (!(Math.abs(off) <= tol)) out.push(`${what} is off by ${off}`);
  };
  for (const p of sk.points)
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) out.push(`${p.id} is not a number`);
  for (const e of sk.entities) {
    if (e.t === 'line' && !(len(sk, e.id) >= 0.0099)) out.push(`${e.id} shrank to nothing`);
    if (e.t !== 'line' && !(e.r > 0)) out.push(`${e.id} has no radius`);
  }
  for (const d of sk.dims) {
    if (d.t === 'len') say(d.id, len(sk, d.e) - d.v);
    else if (d.t === 'r') {
      const e = sk.entities.find((x) => x.id === d.e)!;
      say(d.id, (e.t === 'line' ? 0 : e.r) - d.v);
    } else {
      const k = d.t === 'dx' ? 0 : 1;
      say(d.id, Math.abs(pos(sk, d.b)[k] - pos(sk, d.a)[k]) - d.v);
    }
  }
  for (const c of sk.cons) {
    const e = c.e!;
    if (c.t === 'h') say(`${c.id} h`, vec(sk, e)[1]);
    if (c.t === 'v') say(`${c.id} v`, vec(sk, e)[0]);
    if (c.t === 'eq') say(`${c.id} eq`, len(sk, e) - len(sk, c.f!));
    if (c.t === 'par') {
      const a = between(sk, e, c.f!);
      say(`${c.id} par`, Math.min(a, 180 - a));
    }
    if (c.t === 'perp') say(`${c.id} perp`, between(sk, e, c.f!) - 90);
    if (c.t === 'ang') {
      const [x, y] = vec(sk, e);
      const a = c.f ? between(sk, e, c.f) : Math.abs(Math.atan2(y, x)) * RAD;
      say(`${c.id} ang`, (c.r ? 180 - a : a) - c.v!);
    }
  }
  return out;
}

/** A small repeatable random number maker (mulberry32). */
export function dice(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
