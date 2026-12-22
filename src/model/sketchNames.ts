// Short names for the parts of a sketch, used on screen and in messages: "Line 2", "Circle 1".
import { ORIGIN_ID, type SketchItem } from './teenTypes';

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
